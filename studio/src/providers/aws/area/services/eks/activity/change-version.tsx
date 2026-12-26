import FormField from '@cloudscape-design/components/form-field';
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';
import RadioGroup from '@cloudscape-design/components/radio-group';
import type { SelectProps } from '@cloudscape-design/components/select';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';

import { ChoiceSelect } from '../../../components/choice-select';
import type { AreaConnection } from '../../../components/emulator-line';
import { NameText } from '../../../components/name-text';
import { ValueText } from '../../../components/value-text';
import { EMULATOR_DEFAULT, switchOptions } from '../choices/fixed';
import { versionTargetChoices } from '../choices/sources';
import type { useUpdateClusterVersion } from '../queries';
import type { ClusterRecord } from '../requests/clusters';
import type { UpdateClusterVersionInput } from '../requests/updates';
import { isVersionTarget, versionDirection, type ClusterVersion } from '../requests/versions';
import { NONE } from './parts';
import { WriteDialog } from './write-dialog';

const FORCE_OPTIONS = [EMULATOR_DEFAULT, ...switchOptions('force')];
const FORCE_EFFECT = 'Force can bypass a node group version check. It does not update the node group.';

/** What a rollback or a forced change does, naming both versions. It takes focus, since it replaces the choices. */
function Confirmation({
  name,
  from,
  to,
  rollback,
  forced,
}: {
  name: string;
  from: string | undefined;
  to: string;
  rollback: boolean;
  forced: boolean;
}) {
  const text = useRef<HTMLDivElement>(null);
  useEffect(() => text.current?.focus(), []);
  const change = rollback ? (forced ? 'Force the rollback of' : 'Roll back') : 'Force the upgrade of';
  return (
    <div ref={text} tabIndex={-1}>
      <SpaceBetween size="xs">
        <div>
          {change} <NameText name={name} /> from version {from} to version {to} in your local emulator?
        </div>
        {forced && <div>{FORCE_EFFECT}</div>}
      </SpaceBetween>
    </div>
  );
}

export type VersionChange = Omit<UpdateClusterVersionInput, 'name'>;

export function ChangeVersionDialog({
  connection,
  cluster,
  write,
  unavailable,
  onSubmit,
  onDismiss,
}: {
  connection: AreaConnection;
  cluster: ClusterRecord;
  write: Pick<ReturnType<typeof useUpdateClusterVersion>, 'pending' | 'failure' | 'clear'>;
  unavailable: string | undefined;
  onSubmit: (change: VersionChange) => void;
  onDismiss: () => void;
}) {
  const { name, version: current } = cluster;
  const [chosen, setChosen] = useState<ClusterVersion>();
  const [force, setForce] = useState<string>(EMULATOR_DEFAULT.value);
  const [tried, setTried] = useState(false);
  const [asked, setAsked] = useState(false);
  const select = useRef<SelectProps.Ref>(null);
  const source = useMemo(
    () => versionTargetChoices(connection.engineOrigin, current),
    [connection.engineOrigin, current],
  );

  // The cluster can be read again under an open dialog, and a target is one only for the version it was chosen for.
  const target = chosen !== undefined && isVersionTarget(current, chosen) ? chosen : undefined;
  const rollback = target !== undefined && versionDirection(current, target.clusterVersion) === 'rollback';
  const forced = force === 'true';
  const needsConfirmation = rollback || forced;
  // A refusal leads back to the choices, which are what can be changed about it.
  const confirming = asked && target !== undefined && needsConfirmation && write.failure === undefined;

  function handleSubmit() {
    setTried(true);
    if (target === undefined) {
      select.current?.focus();
      return;
    }
    if (needsConfirmation && !confirming) {
      write.clear();
      setAsked(true);
      return;
    }
    onSubmit({ version: target.clusterVersion, ...(force === EMULATOR_DEFAULT.value ? {} : { force: forced }) });
  }

  function handleBack() {
    flushSync(() => setAsked(false));
    select.current?.focus();
  }

  return (
    <WriteDialog
      header="Change version"
      action={needsConfirmation && !confirming ? 'Continue' : 'Change version'}
      pendingText="Requesting the version change"
      failedTitle="Could not change the version."
      pending={write.pending}
      failure={write.failure}
      blocked={unavailable}
      dismissText="Cancel"
      onBack={confirming ? handleBack : undefined}
      onSubmit={handleSubmit}
      onDismiss={onDismiss}
    >
      {confirming ? (
        <Confirmation name={name} from={current} to={target.clusterVersion} rollback={rollback} forced={forced} />
      ) : (
        <SpaceBetween size="m">
          <KeyValuePairs
            items={[{ label: 'Current version', value: <ValueText kind="fixed" value={current} none={NONE} /> }]}
          />
          <FormField
            label="New version"
            description="The supported versions one minor above or below the current one."
            errorText={tried && target === undefined ? 'Choose a new version.' : undefined}
          >
            <ChoiceSelect
              source={source}
              connection={connection}
              things="versions"
              none="No supported version is next to the current one"
              placeholder="Choose a version"
              triggerVariant="option"
              value={target}
              onChange={setChosen}
              selectRef={select}
              invalid={tried && target === undefined}
              held={write.pending ? 'Waiting for the answer to this change.' : undefined}
            />
          </FormField>
          <FormField label="Force" description={FORCE_EFFECT}>
            <RadioGroup
              items={FORCE_OPTIONS}
              value={force}
              readOnly={write.pending}
              onChange={({ detail }) => setForce(detail.value)}
            />
          </FormField>
        </SpaceBetween>
      )}
    </WriteDialog>
  );
}
