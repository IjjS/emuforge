import StatusIndicator from '@cloudscape-design/components/status-indicator';
import { useRef, type ReactNode } from 'react';

import type { AreaModalProps } from '../../../../components/area-modal';
import type { AreaConnection } from '../../../../components/emulator-line';
import { ReadFailure } from '../../../../components/failure-states';
import { readFailureState } from '../../queries';
import type { KeyChanges } from '../../reconcile';
import { AccessDialog } from '../access/access-dialog';
import { ActionNotice } from '../access/action-notice';
import type { SourceRead } from './use-source-read';

/** A dialog that asks for a regional change, from a description of the key read as it opened. */
export function ChangeDialog({
  title,
  size,
  changes,
  connection,
  source,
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
  /** Why nothing can be submitted, once the key has been read. */
  blockedReason: string | undefined;
  onDismiss: () => void;
  onSubmit: (isOpen: () => boolean) => void;
  children: ReactNode;
}) {
  const body = useRef<HTMLDivElement>(null);
  const ready = source.failure === undefined && !source.reading;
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
      {changes.failure !== undefined && (
        <ActionNotice failure={changes.failure} endpoint={connection.engineOrigin} focusOnFailure />
      )}
      <div role="status" aria-atomic="true">
        {source.reading ? (
          <StatusIndicator type="loading">Reading the key again…</StatusIndicator>
        ) : (
          ready && blockedReason !== undefined && <StatusIndicator type="warning">{blockedReason}</StatusIndicator>
        )}
      </div>
    </AccessDialog>
  );
}
