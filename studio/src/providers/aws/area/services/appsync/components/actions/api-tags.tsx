import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Header from '@cloudscape-design/components/header';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Table from '@cloudscape-design/components/table';

import type { AreaConnection } from '../../../../components/emulator-line';
import { nameIdentity } from '../../../../components/name-identity';
import { NameText } from '../../../../components/name-text';
import type { TagRow } from '../../../../lib/tag-rows';
import { ACTION_OPERATIONS } from '../../actions-api';
import type { useApiTags } from '../../actions-queries';
import { AppSyncReadFailure } from '../read-failure';
import { ReadValue } from '../read-value';

export const TAG_LIMIT = 50;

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
  const items = Object.entries(reading.value ?? {}).map(([key, value]) => ({ key, value }));
  const canUseTags = arn !== undefined && reading.fresh && !pending;
  const readUnavailable = reading.failure?.kind === 'not-implemented';
  const atLimit = items.length >= TAG_LIMIT;
  const saveReason = saveUnavailable ? `Not implemented by the emulator (${ACTION_OPERATIONS.saveTag}).` : undefined;
  const removeReason = removeUnavailable
    ? `Not implemented by the emulator (${ACTION_OPERATIONS.removeTag}).`
    : undefined;

  return (
    <Table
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
      columnDefinitions={[
        {
          id: 'key',
          header: 'Key',
          isRowHeader: true,
          minWidth: '26ch',
          cell: ({ key }) => <NameText name={key} none="Empty" />,
        },
        {
          id: 'value',
          header: 'Value',
          cell: ({ value }) => <ReadValue value={value} kind="text" />,
        },
        {
          id: 'actions',
          header: 'Actions',
          minWidth: '16ch',
          cell: (tag) => (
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
          ),
        },
      ]}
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
