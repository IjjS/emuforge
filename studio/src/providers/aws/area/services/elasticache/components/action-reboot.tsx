import Box from '@cloudscape-design/components/box';
import FormField from '@cloudscape-design/components/form-field';
import Multiselect, { type MultiselectProps } from '@cloudscape-design/components/multiselect';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { flushSync } from 'react-dom';

import type { AreaConnection } from '../../../components/emulator-line';
import { nameIdentity } from '../../../components/name-identity';
import { NameText } from '../../../components/name-text';
import { isClusterAvailable, type CacheCluster } from '../api';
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

interface NodeOption extends MultiselectProps.Option {
  value: string;
}

interface RebootNodePickerProps {
  options: NodeOption[];
  selectedOptions: NodeOption[];
  loading: boolean;
  pending: boolean;
  onOpen: () => void;
  onChange: (ids: string[]) => void;
}

function RebootNodePicker({ options, selectedOptions, loading, pending, onOpen, onChange }: RebootNodePickerProps) {
  const field = useRef<HTMLDivElement>(null);
  const handleOpening = useEffectEvent(() => flushSync(onOpen));

  useEffect(() => {
    const trigger = field.current?.querySelector('button[aria-haspopup][aria-expanded]');
    if (!trigger) return;

    // Cloudscape deduplicates onLoadItems by filter text. Its trigger reports every opening.
    const observer = new MutationObserver((records) => {
      const expanded = trigger.getAttribute('aria-expanded');
      for (const [index, record] of records.entries()) {
        const next = index + 1 < records.length ? records[index + 1]?.oldValue : expanded;
        if (record.oldValue !== 'true' && next === 'true') handleOpening();
      }
    });
    observer.observe(trigger, { attributes: true, attributeOldValue: true, attributeFilter: ['aria-expanded'] });
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={field}>
      <Multiselect
        options={options}
        selectedOptions={selectedOptions}
        onChange={({ detail }) => {
          if (!loading && !pending) {
            onChange(detail.selectedOptions.flatMap(({ value }) => (value === undefined ? [] : [value])));
          }
        }}
        placeholder="Select cache nodes"
        selectedAriaLabel="Selected"
        deselectAriaLabel={(option) => `Remove node ${option.label ?? ''}`}
        empty="No cache nodes available"
        filteringType="auto"
        filteringPlaceholder="Find cache nodes"
        filteringAriaLabel="Find cache nodes"
        filteringClearAriaLabel="Clear cache node filter"
        statusType={loading ? 'loading' : 'finished'}
        loadingText="Loading cache nodes"
        disabled={pending}
      />
    </div>
  );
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
  const selectionError = attempted && selected.length === 0;
  const confirm = confirming && (ready || reading.loading || dialog.pending);
  const id = cluster.CacheClusterId;
  const selectedOptions = reading.loading
    ? selected.map((value) => ({ value, label: nameIdentity(value), disabled: true }))
    : choices;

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
          <RebootNodePicker
            options={options}
            selectedOptions={selectedOptions}
            loading={reading.loading}
            pending={dialog.pending}
            onOpen={reading.refresh}
            onChange={setSelected}
          />
          {!reading.loading && options.length === 0 && <Box color="text-status-inactive">No cache nodes available</Box>}
        </FormField>
      )}
      <ReplicationGroup name={(current ?? cluster).ReplicationGroupId} />
    </ActionModal>
  );
}
