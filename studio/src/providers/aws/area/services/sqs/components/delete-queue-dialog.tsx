import SpaceBetween from '@cloudscape-design/components/space-between';
import { Fragment } from 'react';

import { ValueText } from '../../../components/value-text';
import { ConfirmDialog } from '../../../components/confirm-dialog';
import type { QueueSettings } from '../format';
import { messages } from './counts';

// "Delete" of a queue (issue 490, design task 8), from the queue list and from the queue's page: S2's `ConfirmDialog`,
// confirmed by typing `delete`, as every removal that cannot be undone asks (`aws-area.md`). On a dead-letter queue it
// names the queues whose redrive policies name it, which the emulator leaves as they are (requirement, probe-2 §5).
// It says how many messages the queue held when the screen last read it (issue 505), and reads nothing itself.

/** The counts that add up to what a queue holds: each message is in one of them. */
export type MessageCounts = Pick<QueueSettings, 'available' | 'inFlight' | 'delayed'>;

export interface DeleteQueueDialogProps {
  visible: boolean;
  name: string;
  /** The names of the queues it is the dead-letter queue of; `undefined` when they are not known. */
  sources: readonly string[] | undefined;
  /** The queue's counts as the screen last read them; `undefined` when its read failed. */
  counts: MessageCounts | undefined;
  /** `DeleteQueue` is in flight: neither button acts, and the dialog stays. */
  pending: boolean;
  onConfirm: () => void;
  onDismiss: () => void;
}

/** What the queue held in all; `undefined` when any of its counts is not known, never a partial sum. */
function totalOf(counts: MessageCounts | undefined): number | undefined {
  if (counts?.available === undefined || counts.inFlight === undefined || counts.delayed === undefined) {
    return undefined;
  }
  return counts.available + counts.inFlight + counts.delayed;
}

/** The sentence that names a dead-letter queue's sources, each name a name value, joined ", ". */
function SourcesSentence({ sources }: { sources: readonly string[] }) {
  return (
    <span>
      <ValueText kind="text" value="It is the dead-letter queue of " />
      {sources.map((source, index) => (
        <Fragment key={source}>
          {index > 0 && ', '}
          <ValueText kind="name" value={source} />
        </Fragment>
      ))}
      <ValueText kind="text" value=". Their redrive policies keep naming it." />
    </span>
  );
}

export function DeleteQueueDialog({
  visible,
  name,
  sources,
  counts,
  pending,
  onConfirm,
  onDismiss,
}: DeleteQueueDialogProps) {
  const total = totalOf(counts);
  return (
    <ConfirmDialog
      visible={visible}
      header={
        <>
          <ValueText kind="text" value="Delete " />
          <ValueText kind="name" value={name} />
          <ValueText kind="text" value="?" />
        </>
      }
      body={
        <SpaceBetween size="xs">
          <span>The queue and every message in it are deleted from the local emulator. This cannot be undone.</span>
          {total !== undefined && total > 0 && (
            <span>{`At the last refresh, this queue held approximately ${messages(total)}.`}</span>
          )}
          {sources !== undefined && sources.length > 0 && <SourcesSentence sources={sources} />}
        </SpaceBetween>
      }
      word="delete"
      action="Delete"
      pending={pending}
      onConfirm={onConfirm}
      onDismiss={onDismiss}
    />
  );
}
