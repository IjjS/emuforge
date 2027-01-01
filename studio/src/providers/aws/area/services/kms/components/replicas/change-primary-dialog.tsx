import Box from '@cloudscape-design/components/box';
import FormField from '@cloudscape-design/components/form-field';
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useState } from 'react';

import type { RequestFailure } from '../../../../../../../lib/aws/request';
import { ChoiceSelect } from '../../../../components/choice-select';
import type { ChoiceSource } from '../../../../components/use-paged-choices';
import { failureOf } from '../../../../components/use-token-listing';
import { ValueText } from '../../../../components/value-text';
import { describeKey, KMS_OPERATIONS } from '../../api';
import { canBecomePrimary, relatedKeys, REPLICA_OPERATIONS, type RelatedKey } from '../../replica-api';
import { KeyState } from '../lifecycle/key-state';
import { ChangeDialog } from './change-dialog';
import { primaryChange, type RegionalDialogProps } from './regional-change';
import { useChoiceRead } from './use-choice-read';
import { useSourceRead } from './use-source-read';

export const CHANGE_PRIMARY = 'Change primary Region';

/** A replica as its own Region describes it. */
interface ReplicaState extends RelatedKey {
  state: string | undefined;
  failure?: RequestFailure;
}

function stateText({ state, failure }: ReplicaState): string {
  if (failure === undefined) return state ?? 'Not found';
  return `${failure.operation} failed${failure.kind === 'other' ? ` (${failure.code})` : ''}`;
}

const isEligible = ({ state }: ReplicaState) => canBecomePrimary(state);

/** Why a replica cannot be chosen. One whose read failed can be Enabled for all that is known. */
const disabledReason = ({ failure }: ReplicaState) =>
  failure === undefined
    ? 'Only an Enabled replica can be the primary.'
    : 'Its state could not be read. Open the list again to retry.';

/** The replicas of the key, each read in its Region as the choices open, and the confirmation of one. */
export function ChangePrimaryDialog({
  connection,
  metadata,
  place,
  changes,
  blockedReason,
  onDismiss,
}: RegionalDialogProps) {
  const [chosen, setChosen] = useState<ReplicaState>();
  const [latest, setLatest] = useState<readonly ReplicaState[]>();
  const source = useSourceRead(connection.engineOrigin, place.source);
  const pending = changes.pending !== undefined;

  const choices = useChoiceRead(connection.engineOrigin, KMS_OPERATIONS.describeKey, async (at, signal) => {
    const current = await source.read(at, signal);
    const listed = current === null ? [] : relatedKeys(current).filter(({ role }) => role === 'replica');
    let refused: unknown;
    const states = await Promise.all(
      listed.map(async (replica): Promise<ReplicaState> => {
        try {
          const answer = await describeKey(at, replica.keyId, signal, replica.region);
          return { ...replica, state: answer?.KeyState };
        } catch (error) {
          signal.throwIfAborted();
          refused ??= error;
          return { ...replica, state: undefined, failure: failureOf(error, KMS_OPERATIONS.describeKey) };
        }
      }),
    );
    signal.throwIfAborted();
    setLatest(states);
    if (states.some(isEligible)) return { items: states };
    // Without every answer, that no replica is Enabled is not known.
    if (refused !== undefined) throw refused;
    return { items: [] };
  });

  const replicas: ChoiceSource<ReplicaState> = {
    key: ['kms', 'primary-candidates', place.source.keyId, place.home],
    endpoint: connection.engineOrigin,
    operation: KMS_OPERATIONS.describeKey,
    filtering: 'local',
    readAgainOnOpen: true,
    read: choices.read,
    optionOf: (replica) => ({
      value: replica.region,
      label: replica.region,
      description: `${stateText(replica)} · ${replica.arn}`,
      ...(isEligible(replica) ? {} : { disabled: true, disabledReason: disabledReason(replica) }),
    }),
  };

  const related = chosen === undefined || relatedKeys(metadata).some(({ arn }) => arn === chosen.arn);
  const value = latest?.find(({ arn }) => arn === chosen?.arn) ?? chosen;
  // The other replicas can have answered when the chosen one did not, which says nothing of its state.
  const unread = choices.failure ?? value?.failure;
  // The list has its own words for a first read, so without a choice only a read that failed is told of here.
  const held =
    value === undefined && !choices.recovering
      ? undefined
      : { ...choices, failure: choices.reading ? undefined : unread, things: 'replicas' };
  const lost = value !== undefined && !(related && (isEligible(value) || value.failure !== undefined));
  const destination = value === undefined || lost ? undefined : value.region;
  const unavailable =
    destination !== undefined &&
    changes.isUnavailable({ operation: REPLICA_OPERATIONS.promote, configuration: destination });

  return (
    <ChangeDialog
      title={CHANGE_PRIMARY}
      changes={changes}
      connection={connection}
      source={source}
      held={held}
      invalid={lost}
      blockedReason={
        blockedReason ??
        (unavailable
          ? `Not implemented by the emulator (${REPLICA_OPERATIONS.promote}) for this Region.`
          : value === undefined
            ? 'Choose an Enabled replica.'
            : undefined)
      }
      onDismiss={onDismiss}
      onSubmit={(isOpen) => {
        if (destination === undefined) return;
        void changes.submit(primaryChange(place, destination), { isOpen, close: onDismiss });
      }}
    >
      <SpaceBetween size="m">
        <FormField
          label="New primary Region"
          errorText={lost ? `The replica in ${value.region} is no longer Enabled. Choose another Region.` : undefined}
        >
          <ChoiceSelect<ReplicaState>
            source={replicas}
            connection={connection}
            things="replicas"
            none="No enabled replicas available."
            placeholder="Choose a replica"
            invalid={lost}
            held={pending ? 'The change is being requested.' : undefined}
            value={value}
            onChange={setChosen}
          />
        </FormField>
        {value !== undefined && destination !== undefined && unread === undefined && (
          <>
            {/* The closed field has no room for an ARN. */}
            <KeyValuePairs
              ariaLabel="New primary"
              items={[
                { label: 'ARN', value: <ValueText kind="address" value={value.arn} /> },
                { label: 'Status', value: <KeyState state={value.state} /> },
              ]}
            />
            <Box variant="p">
              Make {destination} the primary and {place.home} a replica?
            </Box>
          </>
        )}
      </SpaceBetween>
    </ChangeDialog>
  );
}
