import Box from '@cloudscape-design/components/box';
import FormField from '@cloudscape-design/components/form-field';
import Multiselect, { type MultiselectProps } from '@cloudscape-design/components/multiselect';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import { useState } from 'react';

import type { AreaConnection } from '../../../components/emulator-line';
import { nameIdentity } from '../../../components/name-identity';
import { NameText } from '../../../components/name-text';
import { isClusterAvailable, type CacheCluster } from '../api';
import type { useCluster } from '../queries';
import { ActionModal, ReplicationGroup, type ActionDialogState } from './action-modal';
import { ClusterReadFailure } from './read-failure';

interface ActionRebootProps extends ActionDialogState {
  cluster: CacheCluster;
  reading: ReturnType<typeof useCluster>;
  connection: AreaConnection;
  onConfirm: (nodes: string[]) => void;
}

interface NodeOption extends MultiselectProps.Option {
  value: string;
}

export function ActionReboot({ cluster, reading, connection, onConfirm, ...dialog }: ActionRebootProps) {
  const [selected, setSelected] = useState<string[]>([]);
  const [confirming, setConfirming] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const current = reading.value?.found ? reading.value.cluster : undefined;
  const available = current?.CacheClusterId === cluster.CacheClusterId && isClusterAvailable(current);
  const options: NodeOption[] = available
    ? (current?.CacheNodes ?? []).flatMap(({ CacheNodeId, CustomerAvailabilityZone, CacheNodeStatus }) =>
        CacheNodeId
          ? [
              {
                value: CacheNodeId,
                label: nameIdentity(CacheNodeId),
                description: `Zone: ${CustomerAvailabilityZone ?? '-'} · Status: ${CacheNodeStatus ?? '-'}`,
              },
            ]
          : [],
      )
    : [];
  const choices = selected.flatMap((id) => options.filter((option) => option.value === id));
  if (available && choices.length !== selected.length) {
    setSelected(choices.map(({ value }) => value));
    setConfirming(false);
  }
  const ready = available && choices.length === selected.length && choices.length > 0;
  const confirm = confirming && (ready || reading.loading || dialog.pending);
  const id = cluster.CacheClusterId;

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
      {reading.loading ? (
        <StatusIndicator type="loading">Loading cache nodes</StatusIndicator>
      ) : reading.failure !== undefined ? (
        <ClusterReadFailure
          failure={reading.failure}
          connection={connection}
          resource="cache nodes"
          title="Could not load cache nodes."
          onRetry={reading.refresh}
        />
      ) : !available ? (
        <Box>Refresh to check the cluster status.</Box>
      ) : confirm ? null : (
        <FormField
          label="Cache nodes"
          errorText={attempted && selected.length === 0 ? 'Select at least one node to reboot.' : undefined}
        >
          <Multiselect
            options={options}
            selectedOptions={choices}
            onChange={({ detail }) =>
              setSelected(detail.selectedOptions.flatMap(({ value }) => (value === undefined ? [] : [value])))
            }
            placeholder="Select cache nodes"
            selectedAriaLabel="Selected"
            deselectAriaLabel={(option) => `Remove node ${option.label ?? ''}`}
            empty="No cache nodes available"
            filteringType="auto"
            filteringPlaceholder="Find cache nodes"
            filteringAriaLabel="Find cache nodes"
            filteringClearAriaLabel="Clear cache node filter"
            disabled={dialog.pending || options.length === 0}
          />
          {options.length === 0 && <Box color="text-status-inactive">No cache nodes available</Box>}
        </FormField>
      )}
      <ReplicationGroup name={(current ?? cluster).ReplicationGroupId} />
    </ActionModal>
  );
}
