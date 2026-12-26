import type { Tag } from '@aws-sdk/client-acm';
import Box from '@cloudscape-design/components/box';
import Button, { type ButtonProps } from '@cloudscape-design/components/button';
import Header from '@cloudscape-design/components/header';
import Table, { type TableProps } from '@cloudscape-design/components/table';
import { useEffect, useRef, useState } from 'react';

import type { AreaConnection } from '../../../../components/emulator-line';
import { nameIdentity } from '../../../../components/name-identity';
import { NameText } from '../../../../components/name-text';
import { usePageFlash } from '../../../../components/page-flash';
import { ValueText } from '../../../../components/value-text';
import type { useResourceRead } from '../queries';
import { AcmReadFailure } from '../read-failure';
import { EditTagsDialog, RemoveTagDialog, type TagOperations } from './tag-dialogs';

export interface TagEditing {
  /** The exact resource the tags are written to. */
  arn: string;
  operations: TagOperations;
  /** Read again what a change of the tags touches, the tags included. */
  onChanged: () => void;
}

interface TagsSectionProps {
  read: ReturnType<typeof useResourceRead<Tag[]>>;
  connection: AreaConnection;
  /** The kind of resource, as in "No tags for this certificate." */
  kind: string;
  /** Left out, the tags are only shown. */
  editing?: TagEditing | undefined;
}

type OpenDialog = { kind: 'edit' } | { kind: 'remove'; key: string };

const columns: readonly TableProps.ColumnDefinition<Tag>[] = [
  {
    id: 'key',
    header: 'Key',
    isRowHeader: true,
    minWidth: '24ch',
    cell: ({ Key }) => <NameText name={Key} none="-" />,
  },
  {
    id: 'value',
    header: 'Value',
    cell: ({ Value }) => <ValueText kind="text" value={Value} none={Value === undefined ? '-' : undefined} />,
  },
];

/** The tags of one resource and, with `editing`, the dialogs that change and remove them. */
export function TagsSection({ read, connection, kind, editing }: TagsSectionProps) {
  const flash = usePageFlash();
  const editButton = useRef<ButtonProps.Ref>(null);
  const [open, setOpen] = useState<OpenDialog>();
  const [unsupported, setUnsupported] = useState<readonly string[]>([]);
  const [changes, setChanges] = useState(0);

  // The row whose button opened a removal goes with its tag, so focus moves to the button that stays.
  useEffect(() => {
    if (changes > 0) editButton.current?.focus();
  }, [changes]);

  const saveUnsupported = editing !== undefined && unsupported.includes(editing.operations.save.operation);
  const removeUnsupported = editing !== undefined && unsupported.includes(editing.operations.remove.operation);
  const reasonOf = (operation: string) => `${operation} is not implemented by the emulator.`;

  function handleChanged() {
    flash.show([{ type: 'success', content: 'Tags updated.' }]);
    setOpen(undefined);
    setChanges((current) => current + 1);
    editing?.onChanged();
  }

  const dialog = editing && {
    arn: editing.arn,
    connection,
    operations: editing.operations,
    onUnsupported: (operation: string) => setUnsupported((current) => [...current, operation]),
    onChanged: handleChanged,
    onDismiss: () => setOpen(undefined),
  };

  return (
    <>
      <Table<Tag>
        ariaLabels={{ tableLabel: 'Tags' }}
        header={
          <Header
            variant="h2"
            actions={
              editing && (
                <Button
                  ref={editButton}
                  disabled={saveUnsupported}
                  disabledReason={saveUnsupported ? reasonOf(editing.operations.save.operation) : undefined}
                  onClick={() => setOpen({ kind: 'edit' })}
                >
                  Edit tags
                </Button>
              )
            }
          >
            Tags
          </Header>
        }
        items={read.value ?? []}
        wrapLines
        loading={read.value === undefined && read.failure === undefined}
        loadingText="Loading tags…"
        empty={
          read.failure === undefined ? (
            <Box textAlign="center" color="inherit">
              No tags for this {kind}.
            </Box>
          ) : (
            <AcmReadFailure failure={read.failure} connection={connection} resource="tags" onRetry={read.refresh} />
          )
        }
        columnDefinitions={[
          ...columns,
          ...(editing === undefined
            ? []
            : [
                {
                  id: 'actions',
                  header: 'Actions',
                  minWidth: '16ch',
                  cell: ({ Key: key }: Tag) =>
                    key !== undefined && (
                      <Button
                        variant="inline-link"
                        ariaLabel={`Remove tag ${nameIdentity(key)}`}
                        disabled={removeUnsupported}
                        disabledReason={removeUnsupported ? reasonOf(editing.operations.remove.operation) : undefined}
                        onClick={() => setOpen({ kind: 'remove', key })}
                      >
                        Remove
                      </Button>
                    ),
                },
              ]),
        ]}
      />
      {dialog && open?.kind === 'edit' && <EditTagsDialog {...dialog} unsupported={saveUnsupported} />}
      {dialog && open?.kind === 'remove' && (
        <RemoveTagDialog {...dialog} tagKey={open.key} unsupported={removeUnsupported} />
      )}
    </>
  );
}
