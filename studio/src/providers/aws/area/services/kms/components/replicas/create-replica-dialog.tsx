import Alert from '@cloudscape-design/components/alert';
import FormField from '@cloudscape-design/components/form-field';
import type { SelectProps } from '@cloudscape-design/components/select';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useRef, useState } from 'react';

import { ChoiceSelect } from '../../../../components/choice-select';
import type { ChoiceSource } from '../../../../components/use-paged-choices';
import { ValueText } from '../../../../components/value-text';
import { DESCRIBE_REGIONS, listRoutingRegions, type RoutingRegion } from '../../../../lib/ec2-regions';
import { relatedKeys, REPLICA_OPERATIONS } from '../../replica-api';
import { regionSource } from '../../region';
import { checkInitialSettings, EMPTY_INITIAL_SETTINGS } from '../initial-settings/initial-settings';
import { InitialSettingsFields, type InitialSettingsRef } from '../initial-settings/initial-settings-fields';
import { ChangeDialog } from './change-dialog';
import { replicaChange, type RegionalDialogProps } from './regional-change';
import { useChoiceRead } from './use-choice-read';
import { useSourceRead } from './use-source-read';

export const CREATE_REPLICA = 'Create replica';
export const REPLICA_SETTINGS = 'The replica has its own description, tags and policy.';

/** What is left to do for a replica of imported material, which KMS creates without any. */
function ReplicaImportNote({ primary, replica }: { primary: string; replica: string | undefined }) {
  return (
    <Alert type="info">
      The replica starts in <ValueText kind="fixed" value="PendingImport" />. To use it, import the same key material as
      the primary in <ValueText kind="fixed" value={primary} />, wrapped for{' '}
      {replica === undefined ? "the replica's Region" : <ValueText kind="fixed" value={replica} />}.
    </Alert>
  );
}

/** The answers of two reads. When both fail the first is told of, whichever failed sooner. */
async function bothOf<A, B>(first: Promise<A>, second: Promise<B>): Promise<[A, B]> {
  second.catch(() => undefined);
  return [await first, await second];
}

/** The unoccupied Regions and the initial settings of a new replica, blank on each opening. */
export function CreateReplicaDialog({
  connection,
  metadata,
  place,
  changes,
  blockedReason,
  onDismiss,
}: RegionalDialogProps) {
  const [destination, setDestination] = useState<RoutingRegion>();
  /** The names of the Regions that the latest successful read of the choices left. */
  const [offered, setOffered] = useState<ReadonlySet<string>>();
  const [draft, setDraft] = useState(EMPTY_INITIAL_SETTINGS);
  const [tried, setTried] = useState(false);
  const select = useRef<SelectProps.Ref>(null);
  const settings = useRef<InitialSettingsRef>(null);
  const source = useSourceRead(connection.engineOrigin, place.source);
  const pending = changes.pending !== undefined;
  const check = checkInitialSettings(draft);

  const occupied = relatedKeys(metadata).some(({ region }) => region === destination?.name);
  const omitted = destination !== undefined && offered?.has(destination.name) === false;
  const destinationError = occupied
    ? `A related key is already in ${destination?.name ?? ''}. Choose another Region.`
    : omitted
      ? `${destination.name} is no longer listed. Choose another Region.`
      : tried && destination === undefined
        ? 'Choose a Region for the replica.'
        : undefined;

  const choices = useChoiceRead(connection.engineOrigin, DESCRIBE_REGIONS, async (at, signal) => {
    const [current, all] = await bothOf(source.read(at, signal), listRoutingRegions(at, signal));
    const taken = new Set((current === null ? [] : relatedKeys(current)).map(({ region }) => region));
    const items = all.filter(({ name }) => name !== place.home && !taken.has(name));
    signal.throwIfAborted();
    setOffered(new Set(items.map(({ name }) => name)));
    return { items };
  });
  const destinations: ChoiceSource<RoutingRegion> = {
    ...regionSource(connection.engineOrigin),
    key: ['kms', 'replica-destinations', place.source.keyId, place.home],
    read: choices.read,
  };

  const configuration = JSON.stringify([destination?.name, draft.policyMode, draft.bypassLockoutCheck]);
  const unavailable = changes.isUnavailable({ operation: REPLICA_OPERATIONS.replicate, configuration });

  const handleSubmit = (isOpen: () => boolean) => {
    setTried(true);
    if (destination === undefined) {
      select.current?.focus();
      return;
    }
    if (check.firstInvalid !== undefined) {
      settings.current?.focusInvalid(check);
      return;
    }
    void changes.submit(replicaChange(place, destination.name, configuration, check.settings), {
      isOpen,
      close: onDismiss,
    });
  };

  return (
    <ChangeDialog
      title={CREATE_REPLICA}
      size="large"
      changes={changes}
      connection={connection}
      source={source}
      held={destination === undefined ? undefined : { ...choices, things: 'Regions' }}
      invalid={occupied || omitted}
      blockedReason={
        blockedReason ??
        (unavailable
          ? `Not implemented by the emulator (${REPLICA_OPERATIONS.replicate}) for these choices.`
          : undefined)
      }
      onDismiss={onDismiss}
      onSubmit={handleSubmit}
    >
      <SpaceBetween size="l">
        <FormField label="Replica Region" description={REPLICA_SETTINGS} errorText={destinationError}>
          <ChoiceSelect<RoutingRegion>
            source={destinations}
            connection={connection}
            things="Regions"
            none="No other Regions available."
            placeholder="Choose a Region"
            triggerVariant="option"
            invalid={destinationError !== undefined}
            held={pending ? 'The replica is being requested.' : undefined}
            selectRef={select}
            value={destination}
            onChange={setDestination}
          />
        </FormField>
        {metadata.Origin === 'EXTERNAL' && <ReplicaImportNote primary={place.home} replica={destination?.name} />}
        <InitialSettingsFields
          ref={settings}
          value={draft}
          check={check}
          showErrors={tried}
          disabled={pending}
          onChange={(change) => setDraft((current) => ({ ...current, ...change }))}
        />
      </SpaceBetween>
    </ChangeDialog>
  );
}
