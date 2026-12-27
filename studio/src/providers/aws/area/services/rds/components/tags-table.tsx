import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Header from '@cloudscape-design/components/header';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Table, { type TableProps } from '@cloudscape-design/components/table';
import type { ReactNode } from 'react';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import { holdsHiddenWhiteSpace, nameIdentity } from '../../../components/name-identity';
import { NameText } from '../../../components/name-text';
import { ValueText } from '../../../components/value-text';
import { unsupportedControl } from '../db-snapshot-unsupported';
import type { ResourceTag } from '../resource-tag-api';

/** The value as returned; no value and the empty string each say which they are. */
function TagValue({ value }: { value: string | undefined }) {
  if (value === undefined || value === '') {
    return (
      <Box variant="span" color="text-body-secondary">
        {value === undefined ? 'No value returned' : 'Empty string'}
      </Box>
    );
  }
  // A name's breaking also stops one long word, such as an ARN or a token, from widening the column past a 390 page.
  return holdsHiddenWhiteSpace(value) ? <NameText name={value} /> : <ValueText kind="name" value={value} />;
}

/** The two floors and the selection column fit a 390 page together, so neither text is cut there. */
const columns: TableProps.ColumnDefinition<ResourceTag>[] = [
  { id: 'key', header: 'Key', isRowHeader: true, minWidth: '16ch', cell: ({ key }) => <NameText name={key} /> },
  { id: 'value', header: 'Value', minWidth: '17ch', cell: ({ value }) => <TagValue value={value} /> },
];

/** A control of the section, with the reason it is unavailable when it is. */
export interface TagControl {
  reason: string | undefined;
  onPress: () => void;
}

function ControlButton({ label, control: { reason, onPress } }: { label: string; control: TagControl }) {
  return (
    <Button
      ariaHaspopup="dialog"
      disabled={reason !== undefined}
      {...(reason === undefined ? {} : { disabledReason: reason })}
      onClick={() => {
        if (reason === undefined) onPress();
      }}
    >
      {label}
    </Button>
  );
}

export interface TagsTableProps {
  /** The kind and the identifier of the resource whose tags they are. */
  target: ReactNode;
  /** The tags as read; `undefined` while there is no answer. */
  tags: readonly ResourceTag[] | undefined;
  loading: boolean;
  /** Why there are no tags to show, in the place of the rows. */
  problem: ReactNode;
  selectedKey: string | undefined;
  onSelect: (key: string | undefined) => void;
  /** Why the tags could not be read; one the emulator does not implement is not asked for again. */
  failure?: RequestFailure | undefined;
  /** Reads the tags again; without it nothing can be read. */
  onRefresh: (() => void) | undefined;
  add: TagControl;
  edit: TagControl;
  remove: TagControl;
}

/** "Tags" of one resource: a row each, as text, and the controls that change one of them. */
export function TagsTable({
  target,
  tags = [],
  loading,
  problem,
  selectedKey,
  onSelect,
  failure,
  onRefresh,
  add,
  edit,
  remove,
}: TagsTableProps) {
  return (
    <Table<ResourceTag>
      variant="container"
      items={tags}
      trackBy="key"
      selectionType="single"
      selectedItems={tags.filter(({ key }) => key === selectedKey)}
      onSelectionChange={({ detail }) => onSelect(detail.selectedItems[0]?.key)}
      ariaLabels={{
        tableLabel: 'Tags',
        selectionGroupLabel: 'Tag selection',
        itemSelectionLabel: (_, { key }) => nameIdentity(key),
      }}
      columnDefinitions={columns}
      wrapLines
      loading={loading}
      loadingText="Loading tags"
      empty={
        problem ?? (
          <Box textAlign="center" variant="strong" color="inherit">
            No tags found.
          </Box>
        )
      }
      header={
        <Header
          variant="h2"
          description={target}
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button
                iconName="refresh"
                ariaLabel="Refresh tags"
                disabled={onRefresh === undefined}
                loading={loading}
                {...unsupportedControl(failure)}
                onClick={() => onRefresh?.()}
              />
              <ControlButton label="Edit value" control={edit} />
              <ControlButton label="Remove tag" control={remove} />
              <ControlButton label="Add tag" control={add} />
            </SpaceBetween>
          }
        >
          Tags
        </Header>
      }
    />
  );
}
