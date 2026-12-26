import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Header from '@cloudscape-design/components/header';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Table, { type TableProps } from '@cloudscape-design/components/table';
import type { ReactNode, Ref } from 'react';

import { holdsHiddenWhiteSpace, nameIdentity } from '../../../components/name-identity';
import { NameText } from '../../../components/name-text';
import { ValueText } from '../../../components/value-text';
import type { Tag } from '../../../lib/ec2-client';
import type { ResourceTagWrites, TagTarget } from '../resource-tag-queries';

// "Tags" of one security group or key pair (issue 868, requirement R4): the tags its own read returned, with one
// action per tag as an instance's have. The dialog of an open action is the page's (`resource-tag-dialog.tsx`).

/** A tag's value: free text, but one with white space a browser would collapse is drawn with its exact identity. */
function TagValue({ value }: { value: string }) {
  if (value === '') return <Box color="text-body-secondary">Empty value</Box>;
  return holdsHiddenWhiteSpace(value) ? <NameText name={value} /> : <ValueText kind="text" value={value} />;
}

interface ResourceTagTableProps {
  tags: readonly Tag[];
  /** The resource, or the reason its tags cannot change. */
  target: TagTarget | string;
  description?: ReactNode;
  /** The heading's text, for a page that brings it into view. */
  headingRef?: Ref<HTMLSpanElement>;
  writes: ResourceTagWrites;
}

export function ResourceTagTable({ tags, target, description, headingRef, writes }: ResourceTagTableProps) {
  const blocked = typeof target === 'string' ? target : undefined;
  const putReason = blocked ?? writes.unavailable('put');
  const deleteReason = blocked ?? writes.unavailable('delete');

  const actionButton = (kind: 'edit' | 'delete', label: string, tag: Tag, reason: string | undefined) => (
    <Button
      variant="inline-link"
      ariaLabel={`${label} ${nameIdentity(tag.key)}`}
      disabled={reason !== undefined || writes.pending}
      disabledReason={reason}
      onClick={() => {
        if (typeof target !== 'string') writes.open({ kind, tag, target });
      }}
    >
      {label}
    </Button>
  );

  const columns: TableProps.ColumnDefinition<Tag>[] = [
    {
      id: 'key',
      header: 'Key',
      isRowHeader: true,
      minWidth: '24ch',
      cell: (tag) => (
        <SpaceBetween size="xxs">
          <NameText name={tag.key} />
          <SpaceBetween size="xs" direction="horizontal">
            {actionButton('edit', 'Edit tag', tag, putReason)}
            {actionButton('delete', 'Delete tag', tag, deleteReason)}
          </SpaceBetween>
        </SpaceBetween>
      ),
    },
    { id: 'value', header: 'Value', cell: (tag) => <TagValue value={tag.value} /> },
  ];

  return (
    <Table<Tag>
      variant="container"
      items={tags}
      trackBy="key"
      columnDefinitions={columns}
      wrapLines
      ariaLabels={{ tableLabel: 'Tags' }}
      header={
        <Header
          variant="h2"
          description={description}
          actions={
            <Button
              disabled={putReason !== undefined || writes.pending}
              disabledReason={putReason}
              onClick={() => {
                if (typeof target !== 'string') writes.open({ kind: 'add', target });
              }}
            >
              Add tag
            </Button>
          }
        >
          <span ref={headingRef}>Tags</span>
        </Header>
      }
      empty={
        <Box textAlign="center" color="inherit" variant="strong">
          No tags
        </Box>
      }
    />
  );
}
