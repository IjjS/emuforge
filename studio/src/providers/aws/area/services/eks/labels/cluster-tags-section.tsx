import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Header from '@cloudscape-design/components/header';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Table, { type TableProps } from '@cloudscape-design/components/table';
import { useEffect, useEffectEvent, useRef, useState } from 'react';

import { nameIdentity } from '../../../components/name-identity';
import { NameText } from '../../../components/name-text';
import { ValueText } from '../../../components/value-text';
import type { TagRow } from '../../../lib/tag-rows';
import type { ClusterSectionProps } from '../contracts';
import { useClusterTags, useTagCluster, useUntagCluster } from '../queries';
import { EksReadFailure } from '../requests/read-failure';
import { EditTagsDialog, RemoveTagsDialog } from './tag-dialogs';
import { unavailableReason } from './unavailable-reason';

const COLUMNS: readonly TableProps.ColumnDefinition<TagRow>[] = [
  { id: 'key', header: 'Key', isRowHeader: true, minWidth: '24ch', cell: ({ key }) => <NameText name={key} /> },
  { id: 'value', header: 'Value', cell: ({ value }) => <ValueText kind="text" value={value} none="–" /> },
];

const NO_ARN = 'The emulator returned no ARN for this cluster.';

type OpenDialog = { kind: 'edit' } | { kind: 'remove'; keys: readonly string[] };

/**
 * The tags of a managed or registered cluster, read by its ARN, and the two ways to change them. A result reaches
 * `onResult` even when this section is gone by then, so the page drops one of a visit that has ended.
 */
export function ClusterTagsSection(props: ClusterSectionProps) {
  const { connection, cluster } = props;
  // Another cluster or engine starts without the selection, the dialog and the refusals of this one.
  return <TagsOfCluster key={JSON.stringify([connection.engineOrigin, cluster.name, cluster.arn])} {...props} />;
}

function TagsOfCluster({ connection, cluster, refreshes, onResult }: ClusterSectionProps) {
  const { name, arn } = cluster;
  const endpoint = connection.engineOrigin;
  const read = useClusterTags(endpoint, arn);
  const save = useTagCluster(endpoint, { name, arn: arn ?? '' });
  const removal = useUntagCluster(endpoint, { name, arn: arn ?? '' });
  const [selected, setSelected] = useState<readonly string[]>([]);
  const [open, setOpen] = useState<OpenDialog>();

  const seen = useRef(refreshes);
  const refresh = useEffectEvent(read.refresh);
  useEffect(() => {
    if (seen.current === refreshes) return;
    seen.current = refreshes;
    refresh();
  }, [refreshes]);

  const tags = Object.entries(read.value ?? {}).map(([key, value]) => ({ key, value }));
  const selectedTags = tags.filter(({ key }) => selected.includes(key));
  const noArn = arn === undefined ? NO_ARN : undefined;
  const editBlocked = noArn ?? unavailableReason(save.failure);
  const removeBlocked =
    noArn ??
    unavailableReason(removal.failure) ??
    (selectedTags.length === 0 ? 'Select the tags to remove.' : undefined);

  function finish(content: string) {
    onResult([{ type: 'success', content }]);
    setOpen(undefined);
  }

  return (
    <>
      <Table<TagRow>
        ariaLabels={{
          tableLabel: 'Tags',
          selectionGroupLabel: 'Tags to remove',
          allItemsSelectionLabel: () => 'Select all tags',
          itemSelectionLabel: (_, { key }) => `Select tag ${nameIdentity(key)}`,
        }}
        header={
          <Header
            variant="h2"
            {...(read.value !== undefined && { counter: `(${String(tags.length)})` })}
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button
                  disabled={removeBlocked !== undefined}
                  disabledReason={removeBlocked}
                  onClick={() => {
                    removal.clear();
                    setOpen({ kind: 'remove', keys: selectedTags.map(({ key }) => key) });
                  }}
                >
                  Remove tags
                </Button>
                <Button
                  disabled={editBlocked !== undefined}
                  disabledReason={editBlocked}
                  onClick={() => {
                    save.clear();
                    setOpen({ kind: 'edit' });
                  }}
                >
                  Edit tags
                </Button>
              </SpaceBetween>
            }
          >
            Tags
          </Header>
        }
        items={tags}
        trackBy="key"
        selectionType="multi"
        selectedItems={selectedTags}
        onSelectionChange={({ detail }) => setSelected(detail.selectedItems.map(({ key }) => key))}
        columnDefinitions={COLUMNS}
        wrapLines
        loading={read.loading}
        loadingText="Loading tags"
        empty={
          read.failure === undefined ? (
            <Box textAlign="center" color="inherit">
              {noArn ?? 'No tags'}
            </Box>
          ) : (
            <EksReadFailure failure={read.failure} connection={connection} resource="tags" onRetry={read.refresh} />
          )
        }
      />
      {open?.kind === 'edit' && arn !== undefined && (
        <EditTagsDialog
          connection={connection}
          arn={arn}
          write={save}
          onSave={(changed) => save.submit(changed, () => finish(`Tags saved for ${name}.`))}
          onDismiss={() => setOpen(undefined)}
        />
      )}
      {open?.kind === 'remove' && (
        <RemoveTagsDialog
          name={name}
          keys={open.keys}
          write={removal}
          onRemove={() =>
            removal.submit(open.keys, () => {
              finish(`Tags removed from ${name}.`);
              setSelected([]);
            })
          }
          onDismiss={() => setOpen(undefined)}
        />
      )}
    </>
  );
}
