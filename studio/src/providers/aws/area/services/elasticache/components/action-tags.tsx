import type { Tag } from '@aws-sdk/client-elasticache';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Header from '@cloudscape-design/components/header';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Table from '@cloudscape-design/components/table';

import { nameIdentity } from '../../../components/name-identity';
import { NameText } from '../../../components/name-text';
import type { TagRow } from '../../../lib/tag-rows';
import { isTagKey } from '../actions-api';
import { ReadValue } from './read-value';

interface ActionTagsProps {
  tags: readonly Tag[];
  saveDisabled: boolean;
  removeDisabled: boolean;
  onAdd: () => void;
  onEdit: (tag: TagRow) => void;
  onRemove: (key: string) => void;
}

export function ActionTags({ tags, saveDisabled, removeDisabled, onAdd, onEdit, onRemove }: ActionTagsProps) {
  return (
    <Table
      header={
        <Header
          variant="h2"
          actions={
            <Button disabled={saveDisabled} onClick={onAdd}>
              Add tag
            </Button>
          }
        >
          Tags
        </Header>
      }
      items={tags.map((tag, index) => ({ ...tag, index }))}
      trackBy="index"
      wrapLines
      columnDefinitions={[
        {
          id: 'key',
          header: 'Key',
          isRowHeader: true,
          // Leave room for 24 characters and the table cell padding.
          minWidth: '28ch',
          cell: ({ Key, Value }) =>
            isTagKey(Key) ? (
              <SpaceBetween direction="horizontal" alignItems="center" size="xxs">
                <NameText name={Key} />
                <SpaceBetween direction="horizontal" size="xs">
                  <Button
                    variant="inline-link"
                    wrapText={false}
                    disabled={saveDisabled}
                    ariaLabel={`Edit tag ${nameIdentity(Key)}`}
                    onClick={() => onEdit({ key: Key, value: Value ?? '' })}
                  >
                    Edit tag
                  </Button>
                  <Button
                    variant="inline-link"
                    wrapText={false}
                    disabled={removeDisabled}
                    ariaLabel={`Remove tag ${nameIdentity(Key)}`}
                    onClick={() => onRemove(Key)}
                  >
                    Remove tag
                  </Button>
                </SpaceBetween>
              </SpaceBetween>
            ) : (
              <NameText name={Key} none="-" />
            ),
        },
        {
          id: 'value',
          header: 'Value',
          cell: (tag) => (tag.Value === '' ? '' : <ReadValue value={tag.Value} kind="text" />),
        },
      ]}
      empty={<Box textAlign="center">No tags</Box>}
    />
  );
}
