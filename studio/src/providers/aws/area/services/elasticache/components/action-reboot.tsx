import Box from '@cloudscape-design/components/box';
import FormField from '@cloudscape-design/components/form-field';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import { useState } from 'react';

import { ChoiceMultiselect } from '../../../components/choice-multiselect';
import type { AreaConnection } from '../../../components/emulator-line';
import { nameIdentity } from '../../../components/name-identity';
import { NameText } from '../../../components/name-text';
import type { ChoiceOption } from '../../../components/use-paged-choices';
import { isClusterAvailable, OPERATIONS, type CacheCluster } from '../api';
import { clusterChoiceSource } from '../choice-sources';
import { cacheNodeChoices } from '../modify-queries';
import type { useCluster } from '../queries';
import { ActionModal, ReplicationGroup, type ActionDialogState } from './action-modal';
import { ClusterReadFailure } from './read-failure';

const SELECTION_RULE = 'Select at least one node to reboot.';

interface ActionRebootProps extends ActionDialogState {
  cluster: CacheCluster;
  reading: ReturnType<typeof useCluster>;
  connection: AreaConnection;
  onConfirm: (nodes: string[]) => void;
}

export function ActionReboot({ cluster, reading, connection, onConfirm, ...dialog }: ActionRebootProps) {
  const [selected, setSelected] = useState<string[]>([]);
  const [confirming, setConfirming] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const current = reading.value?.found ? reading.value.cluster : undefined;
  const id = cluster.CacheClusterId;
  const available = current?.CacheClusterId === id && isClusterAvailable(current);
  const options = cacheNodeChoices(available ? current : undefined).map(
    ({ CacheNodeId, CustomerAvailabilityZone, CacheNodeStatus }): ChoiceOption => ({
      value: CacheNodeId,
      label: CacheNodeId,
      description: `Zone: ${CustomerAvailabilityZone ?? '-'} · Status: ${CacheNodeStatus ?? '-'}`,
    }),
  );
  // The detail read refreshed on opening supplies this list and also authorizes the write.
  const source = clusterChoiceSource(
    connection.engineOrigin,
    OPERATIONS.describeCacheClusters,
    ['nodes-to-reboot', id, options],
    () => Promise.resolve({ items: options }),
    (option) => option,
  );
  const choices = selected.flatMap((id) => options.filter((option) => option.value === id));
  if (available && choices.length !== selected.length) {
    setSelected(choices.map(({ value }) => value));
    setConfirming(false);
  }
  const ready = available && choices.length === selected.length && choices.length > 0;
  const selectionError = attempted && selected.length === 0;
  const confirm = confirming && (ready || reading.loading || dialog.pending);
  const selectedOptions = reading.loading ? selected.map((value) => ({ value, label: value })) : choices;

  function handleConfirm() {
    if (dialog.blocked || dialog.pending || !available) return;
    if (confirming) {
      if (ready) onConfirm(selected);
    } else if (ready) {
      setConfirming(true);
    } else {
      setAttempted(true);
    }
  }

  return (
    <ActionModal
      {...dialog}
      header={
        confirm ? (
          <>
            Reboot nodes {selected.map(nameIdentity).join(', ')} on <NameText name={id} /> in your local emulator?
          </>
        ) : (
          'Reboot nodes'
        )
      }
      action={confirm ? 'Reboot nodes' : 'Review reboot'}
      blocked={dialog.blocked || !available || (confirm && !ready)}
      onConfirm={handleConfirm}
    >
      {reading.failure !== undefined ? (
        <ClusterReadFailure
          failure={reading.failure}
          connection={connection}
          resource="cache nodes"
          title="Could not load cache nodes."
          onRetry={reading.refresh}
        />
      ) : !available && !reading.loading ? (
        <Box>Refresh to check the cluster status.</Box>
      ) : confirm ? (
        reading.loading && <StatusIndicator type="loading">Loading cache nodes</StatusIndicator>
      ) : (
        <FormField
          label="Cache nodes"
          constraintText={selectionError ? undefined : SELECTION_RULE}
          errorText={selectionError ? SELECTION_RULE : undefined}
        >
          <ChoiceMultiselect
            connection={connection}
            source={{ ...source, filtering: 'local', ready: available }}
            things="cache nodes"
            none="No cache nodes available"
            placeholder="Select cache nodes"
            held={reading.loading ? 'Loading cache nodes' : undefined}
            value={selectedOptions}
            onOpen={reading.refresh}
            onChange={(next) => setSelected(next.map(({ value }) => value))}
          />
          {!reading.loading && options.length === 0 && <Box color="text-status-inactive">No cache nodes available</Box>}
        </FormField>
      )}
      <ReplicationGroup name={(current ?? cluster).ReplicationGroupId} />
    </ActionModal>
  );
}
