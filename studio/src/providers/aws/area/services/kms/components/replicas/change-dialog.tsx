import StatusIndicator from '@cloudscape-design/components/status-indicator';
import { colorBorderItemFocused } from '@cloudscape-design/design-tokens';
import { type ReactNode } from 'react';

import type { AreaModalProps } from '../../../../components/area-modal';
import type { AreaConnection } from '../../../../components/emulator-line';
import { ReadFailure } from '../../../../components/failure-states';
import { DESCRIBE_REGIONS } from '../../../../lib/ec2-regions';
import { KMS_OPERATIONS } from '../../api';
import { MATERIAL_OPERATIONS } from '../../material-api';
import { readFailureState } from '../../queries';
import type { KeyChanges } from '../../reconcile';
import { AccessDialog } from '../access/access-dialog';
import { ActionNotice } from '../access/action-notice';
import type { ChoiceRead } from './use-choice-read';
import { useDialogRetryFocus } from './use-dialog-retry-focus';
import type { SourceRead } from './use-source-read';

/** The latest read of the choices, while a choice made depends on it or it has to be done again. */
export interface HeldChoice extends Pick<ChoiceRead<unknown>, 'reading' | 'failure' | 'retry'> {
  /** The plural of what is chosen. */
  things: string;
}

/** What an operation reads. A read of the choices can fail in one that reads something else. */
const SUBJECTS: Readonly<Record<string, string>> = {
  [KMS_OPERATIONS.describeKey]: 'key',
  [MATERIAL_OPERATIONS.list]: 'key material',
  [DESCRIBE_REGIONS]: 'Regions',
};

/** A dialog that asks for a regional change, from a description of the key read as it opened. */
export function ChangeDialog({
  title,
  size,
  changes,
  connection,
  source,
  held,
  blockedReason,
  invalid = false,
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
  /** Nothing can be submitted, for a reason that a field gives. */
  invalid?: boolean;
  onDismiss: () => void;
  onSubmit: (isOpen: () => boolean) => void;
  children: ReactNode;
}) {
  const isRead = (read: Pick<HeldChoice, 'reading' | 'failure'>) => read.failure === undefined && !read.reading;
  const ready = isRead(source) && (held === undefined || isRead(held));
  const { form, resumed, formEvents, line, lineEvents, retryRegion, retrying } = useDialogRetryFocus(ready);
  // Both are needed, so one prompt names the first that failed and its Retry does again what failed.
  const failed = source.failure ?? held?.failure;
  // The replicas are described by the operation that describes the key.
  const ofReplicas = source.failure === undefined && held?.things === 'replicas';
  const subject = ofReplicas ? held.things : (SUBJECTS[failed?.operation ?? ''] ?? 'key');
  const handleRetry = () => {
    retrying();
    if (source.failure !== undefined) source.retry();
    if (held?.failure !== undefined) held.retry();
  };
  return (
    <AccessDialog
      title={title}
      submitLabel={title}
      size={size}
      pending={changes.pending !== undefined}
      disabled={!ready || invalid || blockedReason !== undefined}
      onDismiss={onDismiss}
      onSubmit={() => onSubmit(() => form.current !== null)}
    >
      {/* Where the keyboard resumes, before the fields, once the read of a pressed Retry has succeeded. */}
      <div
        ref={form}
        role="group"
        aria-label={`${title} form`}
        {...formEvents}
        style={{
          scrollMarginBlockStart: '96px',
          ...(resumed && {
            outlineStyle: 'solid',
            outlineWidth: '2px',
            outlineColor: colorBorderItemFocused,
            outlineOffset: '6px',
            borderRadius: '4px',
          }),
        }}
      >
        {children}
      </div>
      {changes.failure !== undefined && (
        <ActionNotice failure={changes.failure} endpoint={connection.engineOrigin} focusOnFailure />
      )}
      {/* Mounted for as long as the dialog is, so each read, failure and reason that comes is said. */}
      <div role="status" aria-atomic="true">
        {/* Takes the focus of a Retry while its read goes on. The next Retry follows it. */}
        <span ref={line} tabIndex={-1} {...lineEvents}>
          {source.reading ? (
            <StatusIndicator type="loading">Reading the key again…</StatusIndicator>
          ) : held?.reading ? (
            <StatusIndicator type="loading">Reading the {held.things} again…</StatusIndicator>
          ) : (
            ready && blockedReason !== undefined && <StatusIndicator type="warning">{blockedReason}</StatusIndicator>
          )}
        </span>
        {failed !== undefined && (
          <div ref={retryRegion}>
            <ReadFailure
              state={readFailureState(failed, connection, `${subject} (${failed.operation})`)}
              onRetry={handleRetry}
            />
          </div>
        )}
      </div>
    </AccessDialog>
  );
}
