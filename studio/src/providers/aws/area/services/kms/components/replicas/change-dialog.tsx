import StatusIndicator from '@cloudscape-design/components/status-indicator';
import { useRef, type ReactNode } from 'react';

import type { AreaModalProps } from '../../../../components/area-modal';
import type { AreaConnection } from '../../../../components/emulator-line';
import { ReadFailure } from '../../../../components/failure-states';
import { readFailureState } from '../../queries';
import type { KeyChanges } from '../../reconcile';
import { AccessDialog } from '../access/access-dialog';
import { ActionNotice } from '../access/action-notice';
import type { ChoiceRead } from './use-choice-read';
import type { SourceRead } from './use-source-read';

/** The latest read of the choices, once one was made that depends on it. */
export interface HeldChoice extends Pick<ChoiceRead<unknown>, 'reading' | 'failure' | 'retry'> {
  /** The plural of what is chosen. */
  things: string;
}

/** A dialog that asks for a regional change, from a description of the key read as it opened. */
export function ChangeDialog({
  title,
  size,
  changes,
  connection,
  source,
  held,
  blockedReason,
  onDismiss,
  onSubmit,
  children,
}: {
  /** Names the submit button too. */
  title: string;
  size?: AreaModalProps['size'];
  changes: KeyChanges;
  connection: AreaConnection;
  source: SourceRead;
  /** Nothing can be submitted until its read has answered. */
  held?: HeldChoice | undefined;
  /** Why nothing can be submitted, once the key has been read. */
  blockedReason: string | undefined;
  onDismiss: () => void;
  onSubmit: (isOpen: () => boolean) => void;
  children: ReactNode;
}) {
  const body = useRef<HTMLDivElement>(null);
  const isRead = (read: Pick<HeldChoice, 'reading' | 'failure'>) => read.failure === undefined && !read.reading;
  const ready = isRead(source) && (held === undefined || isRead(held));
  return (
    <AccessDialog
      title={title}
      submitLabel={title}
      size={size}
      pending={changes.pending !== undefined}
      disabled={!ready || blockedReason !== undefined}
      onDismiss={onDismiss}
      onSubmit={() => onSubmit(() => body.current !== null)}
    >
      <div ref={body}>{children}</div>
      {source.failure !== undefined && (
        <ReadFailure
          state={readFailureState(source.failure, connection, `key (${source.failure.operation})`)}
          onRetry={source.retry}
        />
      )}
      {held?.failure !== undefined && (
        <ReadFailure
          state={readFailureState(held.failure, connection, `${held.things} (${held.failure.operation})`)}
          onRetry={held.retry}
        />
      )}
      {changes.failure !== undefined && (
        <ActionNotice failure={changes.failure} endpoint={connection.engineOrigin} focusOnFailure />
      )}
      <div role="status" aria-atomic="true">
        {source.reading ? (
          <StatusIndicator type="loading">Reading the key again…</StatusIndicator>
        ) : held?.reading ? (
          <StatusIndicator type="loading">Reading the {held.things} again…</StatusIndicator>
        ) : (
          ready && blockedReason !== undefined && <StatusIndicator type="warning">{blockedReason}</StatusIndicator>
        )}
      </div>
    </AccessDialog>
  );
}
