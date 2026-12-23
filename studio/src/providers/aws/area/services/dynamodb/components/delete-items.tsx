import Box from '@cloudscape-design/components/box';
import { useRef, useState } from 'react';

import { reportedNotImplementedMessage, reportedServiceCode, RequestError } from '../../../../../../lib/aws/request';
import { ConfirmDialog } from '../../../components/confirm-dialog';
import { actionFailureItem, CodeAndMessage } from '../../../components/failure-states';
import { usePageFlash, type FlashItem, type FlashResult } from '../../../components/page-flash';
import { ValueText } from '../../../components/value-text';
import type { Item, Keys } from '../api';
import { itemIdentity, itemKeyId } from '../item-identity';
import { useDeleteItems } from '../queries';

// "Delete" of S2's "Items" tab (issue 496, design.md task 3): the area's confirmation dialog, "delete" typed to confirm,
// then one `DeleteItem` per selected item, in the page's order, each after the previous answer and with no condition.
// The Flashbar reports how many were deleted and, one item each, every one that failed with its key and the code and
// message as they came. The page of items is read again either way.

/** Keep names and values together inside the formatted identity, including quoted strings and their escapes. */
export function ItemIdentityText({ identity }: { identity: string }) {
  // Capture quoted tokens, bare names and unquoted values. Keep each comma with the value before it.
  const parts = identity.split(/("(?:[^"\\]|\\.)*",?|[^\s]+(?= = )|(?<= = )[^,]+,?)/gu);
  return parts.map((part, index) => (index % 2 === 1 ? <ValueText key={index} kind="name" value={part} /> : part));
}

export interface DeleteItemsDialogProps {
  /** The table's name. */
  table: string;
  keys: Keys;
  /** The key of each item to delete, in the page's order; the dialog is shown while it is not `undefined`. */
  items: readonly Item[] | undefined;
  /** The engine's address the page is configured with. */
  engineOrigin: string | undefined;
  /** The deletes were answered, whatever each answer was: the selection is cleared. */
  onDeleted: () => void;
  /** The dialog is done: dismissed, or its requests answered. */
  onClose: () => void;
}

/** The dialog of deleting the selected items; while its requests are in flight neither of its buttons acts. */
export function DeleteItemsDialog({ table, keys, items, engineOrigin, onDeleted, onClose }: DeleteItemsDialogProps) {
  const flash = usePageFlash();
  const deletion = useDeleteItems(engineOrigin);
  // Set at the press itself, so a second press before the next render sends nothing.
  const inFlight = useRef(false);
  const [sending, setSending] = useState(false);
  const count = items?.length ?? 0;

  const handleConfirm = () => {
    if (items === undefined || inFlight.current) {
      return;
    }
    inFlight.current = true;
    setSending(true);
    const done = () => {
      inFlight.current = false;
      setSending(false);
      onClose();
      onDeleted();
    };
    deletion.run({ table, keys: items }).then(
      ({ deleted, failed }) => {
        done();
        const reported: FlashItem[] = [];
        const [firstDeleted] = deleted;
        if (deleted.length === 1 && firstDeleted !== undefined) {
          reported.push({
            type: 'success',
            content: (
              <>
                Item with <ValueText kind="name" value={itemIdentity(firstDeleted, keys)} /> deleted from {table}.
              </>
            ),
          });
        } else if (deleted.length > 1) {
          reported.push({ type: 'success', content: `${String(deleted.length)} items deleted from ${table}.` });
        }
        for (const { key, failure } of failed) {
          const item = actionFailureItem(failure, 'Deleting the item', engineOrigin);
          const code = reportedServiceCode(failure);
          const detail =
            failure.kind === 'not-implemented' ? (
              <>
                {item.content}
                {code !== undefined && (
                  <>
                    {' '}
                    <CodeAndMessage code={code} message={reportedNotImplementedMessage(failure)} />
                  </>
                )}
              </>
            ) : code !== undefined &&
              (failure.kind === 'access-denied' || failure.kind === 'emulator-did-not-answer') ? (
              <CodeAndMessage code={code} message={failure.message || undefined} />
            ) : (
              item.content
            );
          reported.push({
            ...item,
            content: (
              <>
                Item with <ValueText kind="name" value={itemIdentity(key, keys)} /> could not be deleted. {detail}
              </>
            ),
          });
        }
        const [first, ...rest] = reported;
        if (first !== undefined) {
          flash.show([first, ...rest] satisfies FlashResult);
        }
      },
      (reason: unknown) => {
        done();
        if (reason instanceof RequestError) {
          flash.show([actionFailureItem(reason.failure, 'Deleting the items', engineOrigin)]);
        }
      },
    );
  };

  return (
    <ConfirmDialog
      visible={items !== undefined}
      header={
        <>
          {count === 1 ? 'Delete 1 item from ' : `Delete ${String(count)} items from `}
          <ValueText kind="name" value={`${table}?`} />
        </>
      }
      body={
        <>
          {count === 1
            ? 'It is deleted from your local emulator. This cannot be undone.'
            : 'They are deleted from your local emulator. This cannot be undone.'}
          <Box variant="span" display="block" margin={{ top: 'xs' }} nativeAttributes={{ role: 'list' }}>
            {items?.map((item) => (
              <Box variant="span" display="block" key={itemKeyId(item, keys)} nativeAttributes={{ role: 'listitem' }}>
                <ItemIdentityText identity={itemIdentity(item, keys)} />
              </Box>
            ))}
          </Box>
        </>
      }
      word="delete"
      action="Delete"
      pending={sending || deletion.pending}
      onConfirm={handleConfirm}
      onDismiss={onClose}
    />
  );
}
