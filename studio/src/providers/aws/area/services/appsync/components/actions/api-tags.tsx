import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Header from '@cloudscape-design/components/header';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Table, { type TableProps } from '@cloudscape-design/components/table';
import { useSyncExternalStore } from 'react';

import type { AreaConnection } from '../../../../components/emulator-line';
import { nameIdentity } from '../../../../components/name-identity';
import { NameText } from '../../../../components/name-text';
import type { TagRow } from '../../../../lib/tag-rows';
import { ACTION_OPERATIONS } from '../../actions-api';
import type { useApiTags } from '../../actions-queries';
import { AppSyncReadFailure } from '../read-failure';
import { ReadValue } from '../read-value';

export const TAG_LIMIT = 50;
const COMPACT_TAGS = '(width < 688px)';

function subscribeToCompactTags(onChange: () => void) {
  const media = window.matchMedia(COMPACT_TAGS);
  media.addEventListener('change', onChange);
  return () => media.removeEventListener('change', onChange);
}

function isCompactTags() {
  return window.matchMedia(COMPACT_TAGS).matches;
}

function compareTagKeys(left: string, right: string) {
  const order = left.localeCompare(right, 'en');
  if (order !== 0 || left === right) return order;
  return left < right ? -1 : 1;
}

function TagValue({ value }: { value: string }) {
  return (
    // Let the table allocate the width before an unbroken tag value wraps within it.
    <div style={{ contain: 'inline-size' }}>
      <ReadValue value={value} kind="text" />
    </div>
  );
}

export function ApiTags({
  arn,
  reading,
  connection,
  pending,
  saveUnavailable,
  removeUnavailable,
  onAdd,
  onEdit,
  onRemove,
}: {
  arn: string | undefined;
  reading: ReturnType<typeof useApiTags>;
  connection: AreaConnection;
  pending: boolean;
  saveUnavailable: boolean;
  removeUnavailable: boolean;
  onAdd: () => void;
  onEdit: (tag: TagRow) => void;
  onRemove: (key: string) => void;
}) {
  const compact = useSyncExternalStore(subscribeToCompactTags, isCompactTags);
  const items = Object.entries(reading.value ?? {})
    .sort(([left], [right]) => compareTagKeys(left, right))
    .map(([key, value]) => ({ key, value }));
  const canUseTags = arn !== undefined && reading.fresh && !pending;
  const readUnavailable = reading.failure?.kind === 'not-implemented';
  const atLimit = items.length >= TAG_LIMIT;
  const saveReason = saveUnavailable ? `Not implemented by the emulator (${ACTION_OPERATIONS.saveTag}).` : undefined;
  const removeReason = removeUnavailable
    ? `Not implemented by the emulator (${ACTION_OPERATIONS.removeTag}).`
    : undefined;

  function tagActions(tag: TagRow) {
    return (
      <SpaceBetween direction="horizontal" size="xs">
        <Button
          variant="inline-link"
          wrapText={false}
          ariaLabel={`Edit tag ${nameIdentity(tag.key)}`}
          disabled={!canUseTags || saveUnavailable}
          disabledReason={saveReason}
          onClick={() => onEdit(tag)}
        >
          Edit tag
        </Button>
        <Button
          variant="inline-link"
          wrapText={false}
          ariaLabel={`Remove tag ${nameIdentity(tag.key)}`}
          disabled={!canUseTags || removeUnavailable}
          disabledReason={removeReason}
          onClick={() => onRemove(tag.key)}
        >
          Remove tag
        </Button>
      </SpaceBetween>
    );
  }

  const columns: TableProps.ColumnDefinition<TagRow>[] = compact
    ? [
        {
          id: 'key',
          header: 'Tag',
          isRowHeader: true,
          cell: (tag) => (
            <SpaceBetween size="xs">
              <NameText name={tag.key} none="Empty" />
              <div>
                <Box variant="awsui-key-label">Value</Box>
                <TagValue value={tag.value} />
              </div>
              {tagActions(tag)}
            </SpaceBetween>
          ),
        },
      ]
    : [
        {
          id: 'key',
          header: 'Key',
          isRowHeader: true,
          minWidth: '42ch',
          cell: ({ key }) => <NameText name={key} none="Empty" />,
        },
        {
          id: 'value',
          header: 'Value',
          width: '45%',
          cell: ({ value }) => <TagValue value={value} />,
        },
        { id: 'actions', header: 'Actions', minWidth: '16ch', cell: tagActions },
      ];

  return (
    <Table
      variant={compact ? 'borderless' : 'container'}
      items={items}
      trackBy="key"
      wrapLines
      loading={reading.loading}
      loadingText="Loading tags"
      header={
        <Header
          variant="h2"
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button
                iconName="refresh"
                ariaLabel="Refresh tags"
                disabled={arn === undefined || pending || readUnavailable}
                onClick={reading.refresh}
              />
              <Button
                disabled={!canUseTags || saveUnavailable || atLimit}
                disabledReason={saveReason ?? (atLimit ? 'This API already has 50 tags.' : undefined)}
                onClick={onAdd}
              >
                Add tag
              </Button>
            </SpaceBetween>
          }
        >
          Tags
        </Header>
      }
      columnDefinitions={columns}
      empty={
        reading.failure ? (
          <AppSyncReadFailure
            failure={reading.failure}
            connection={connection}
            resource="tags"
            onRetry={reading.refresh}
          />
        ) : (
          <Box textAlign="center">{arn === undefined ? 'Tags unavailable without an API ARN.' : 'No tags'}</Box>
        )
      }
    />
  );
}
