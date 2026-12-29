import type { KeyMetadata } from '@aws-sdk/client-kms';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import FormField from '@cloudscape-design/components/form-field';
import Input from '@cloudscape-design/components/input';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Textarea from '@cloudscape-design/components/textarea';
import { useEffect, useRef, useState } from 'react';

import { ValueText } from '../../../../components/value-text';
import { isSettling, takesDescriptionAndDeletion } from '../../api';
import {
  cancelKeyDeletion,
  DELETION_WINDOW,
  disableKey,
  enableKey,
  LIFECYCLE_OPERATIONS,
  scheduleKeyDeletion,
  updateKeyDescription,
  type LifecycleOperation,
} from '../../lifecycle-api';
import { LifecycleDialog } from './lifecycle-dialog';
import type { LifecycleAction } from './use-lifecycle-action';

type Dialog = 'describe' | 'disable' | 'schedule' | 'cancel';
type KeyOperation = Exclude<LifecycleOperation, typeof LIFECYCLE_OPERATIONS.create>;

const RANGE_TEXT = `From ${String(DELETION_WINDOW.min)} to ${String(DELETION_WINDOW.max)} days.`;
const CONFIRMING_STATE = 'Wait for Studio to confirm the current key state.';

/** The waiting period typed, when it is a whole number of days KMS accepts. */
function waitingDays(text: string): number | undefined {
  if (!/^\d+$/.test(text.trim())) return undefined;
  const days = Number(text.trim());
  return days >= DELETION_WINDOW.min && days <= DELETION_WINDOW.max ? days : undefined;
}

function KeyName({ keyId }: { keyId: string }) {
  return <ValueText kind="name" value={keyId} />;
}

/** What a confirmation of a multi-Region key adds: the same key ID names a key in each of its Regions. */
function OtherRegions({ metadata }: { metadata: KeyMetadata }) {
  if (metadata.MultiRegion !== true) return null;
  return <Box variant="p">The related keys in other Regions are not changed.</Box>;
}

export interface LifecycleProps {
  action: LifecycleAction;
  metadata: KeyMetadata & { KeyId: string };
  /** The Region the key is read and changed in. */
  region: string;
}

/** The lifecycle actions of a key, offered by the state DescribeKey last returned. */
export function Lifecycle({ action, metadata, region: home }: LifecycleProps) {
  const keyId = metadata.KeyId;
  const state = metadata.KeyState;
  const [dialog, setDialog] = useState<Dialog>();
  const [description, setDescription] = useState('');
  const [days, setDays] = useState(String(DELETION_WINDOW.max));
  const [restoreTo, setRestoreTo] = useState<LifecycleOperation>();
  const controls = useRef<HTMLDivElement>(null);
  const editable = takesDescriptionAndDeletion(state);
  const pendingDeletion = state === 'PendingDeletion';
  const allowedByState: Record<KeyOperation, boolean> = {
    [LIFECYCLE_OPERATIONS.describe]: editable,
    [LIFECYCLE_OPERATIONS.disable]: state === 'Enabled',
    [LIFECYCLE_OPERATIONS.enable]: state === 'Disabled',
    [LIFECYCLE_OPERATIONS.schedule]: editable,
    [LIFECYCLE_OPERATIONS.cancel]: pendingDeletion,
  };
  const canStart = (operation: KeyOperation) =>
    allowedByState[operation] && !action.disabled(operation) && !action.confirmingState;

  useEffect(() => {
    if (restoreTo === undefined) return;
    // Let the modal release focus before checking whether the opener needs to be restored.
    const frame = requestAnimationFrame(() => {
      const group = controls.current;
      if (group && group.ownerDocument.activeElement === group.ownerDocument.body) {
        const opener = group.querySelector<HTMLButtonElement>(
          `button[data-lifecycle-operation="${restoreTo}"]:not(:disabled)`,
        );
        const sibling = group.querySelector<HTMLButtonElement>('button:not(:disabled):not([aria-disabled="true"])');
        const target = opener ?? sibling ?? group;
        target.focus();
        target.scrollIntoView?.({ block: 'center', inline: 'nearest' });
      }
      setRestoreTo(undefined);
    });
    return () => cancelAnimationFrame(frame);
  }, [restoreTo]);

  const open = (next: Dialog) => {
    action.clearFailure();
    if (next === 'describe') setDescription(metadata.Description ?? '');
    if (next === 'schedule') setDays(String(DELETION_WINDOW.max));
    setDialog(next);
  };
  const close = (operation: LifecycleOperation) => {
    action.clearFailure();
    setDialog(undefined);
    setRestoreTo(operation);
  };

  const unavailableReason = (operation: LifecycleOperation) =>
    action.isUnavailable(operation) ? `Not implemented by the emulator (${operation})` : undefined;

  const blockedReason = (operation: KeyOperation, task: string, stateReason: string) =>
    unavailableReason(operation) ??
    (action.disabled(operation) ? `Reconnect to the emulator to ${task}.` : undefined) ??
    (action.confirmingState ? CONFIRMING_STATE : undefined) ??
    (allowedByState[operation] ? undefined : stateReason);

  const control = (operation: KeyOperation, label: string, onClick: () => void, stateReason?: string) => {
    const reason = unavailableReason(operation) ?? (action.confirmingState ? CONFIRMING_STATE : stateReason);
    const loading = dialog === undefined && action.pending === operation;
    return (
      <Button
        disabled={!canStart(operation) || (action.pending !== undefined && !loading)}
        {...(reason === undefined ? {} : { disabledReason: reason })}
        loading={loading}
        {...(operation === LIFECYCLE_OPERATIONS.enable ? { loadingText: 'Enabling key' } : {})}
        nativeButtonAttributes={{ 'data-lifecycle-operation': operation }}
        onClick={onClick}
      >
        {label}
      </Button>
    );
  };

  const handleEnable = () =>
    void action.run(
      LIFECYCLE_OPERATIONS.enable,
      (endpoint, signal, region) => enableKey(endpoint, keyId, signal, region),
      'Key enabled.',
    );

  const scheduledDays = waitingDays(days);
  const settlingReason = isSettling(state)
    ? `KMS is still changing this key (${state ?? ''}). Refresh to check its status.`
    : undefined;
  const pendingDeletionReason = pendingDeletion ? 'Cancel key deletion to use this action.' : settlingReason;
  const disableReason = blockedReason(
    LIFECYCLE_OPERATIONS.disable,
    'disable this key',
    state === 'Disabled' ? 'This key is already Disabled.' : 'You can disable this key only while it is Enabled.',
  );
  const enableControl = control(LIFECYCLE_OPERATIONS.enable, 'Enable key', handleEnable);
  const disableControl = control(
    LIFECYCLE_OPERATIONS.disable,
    'Disable key',
    () => open('disable'),
    state === 'PendingImport' ? disableReason : pendingDeletionReason,
  );
  const scheduleControl = control(
    LIFECYCLE_OPERATIONS.schedule,
    'Schedule key deletion',
    () => open('schedule'),
    settlingReason,
  );
  const cancelControl = control(LIFECYCLE_OPERATIONS.cancel, 'Cancel key deletion', () => open('cancel'));

  return (
    <>
      <div ref={controls} role="group" aria-label="Key lifecycle" tabIndex={-1}>
        <SpaceBetween direction="horizontal" size="xs">
          {control(LIFECYCLE_OPERATIONS.describe, 'Edit description', () => open('describe'), pendingDeletionReason)}
          {state === 'Disabled' ? enableControl : disableControl}
          {pendingDeletion ? cancelControl : scheduleControl}
          {state !== 'Disabled' && action.isUnavailable(LIFECYCLE_OPERATIONS.enable) && enableControl}
          {state === 'Disabled' && action.isUnavailable(LIFECYCLE_OPERATIONS.disable) && disableControl}
          {pendingDeletion && action.isUnavailable(LIFECYCLE_OPERATIONS.schedule) && scheduleControl}
          {!pendingDeletion && action.isUnavailable(LIFECYCLE_OPERATIONS.cancel) && cancelControl}
        </SpaceBetween>
      </div>

      {dialog === 'describe' && (
        <LifecycleDialog
          title="Edit description"
          submitLabel="Save"
          pending={action.pending !== undefined}
          disabled={description === (metadata.Description ?? '')}
          blockedReason={blockedReason(
            LIFECYCLE_OPERATIONS.describe,
            'save the key description',
            'You can edit the description only while the key is Enabled, Disabled or PendingImport.',
          )}
          failure={action.failure}
          onDismiss={() => close(LIFECYCLE_OPERATIONS.describe)}
          onSubmit={(isOpen) =>
            void action.run(
              LIFECYCLE_OPERATIONS.describe,
              (endpoint, signal, region) => updateKeyDescription(endpoint, keyId, description, signal, region),
              'Key description updated.',
              { close, isOpen },
            )
          }
        >
          <FormField label="Description" constraintText="Leave empty to clear the description.">
            <Textarea
              value={description}
              disabled={action.pending !== undefined}
              onChange={({ detail }) => setDescription(detail.value)}
            />
          </FormField>
        </LifecycleDialog>
      )}

      {dialog === 'disable' && (
        <LifecycleDialog
          title="Disable key"
          submitLabel="Disable key"
          pending={action.pending !== undefined}
          disabled={false}
          blockedReason={disableReason}
          failure={action.failure}
          onDismiss={() => close(LIFECYCLE_OPERATIONS.disable)}
          onSubmit={(isOpen) =>
            void action.run(
              LIFECYCLE_OPERATIONS.disable,
              (endpoint, signal, region) => disableKey(endpoint, keyId, signal, region),
              'Key disabled.',
              { close, isOpen },
            )
          }
        >
          <Box variant="p">
            Disable key <KeyName keyId={keyId} /> in <ValueText kind="fixed" value={home} />?
          </Box>
          {disableReason === undefined && (
            <Box variant="p">The key's state becomes Disabled in your local emulator. You can enable it again.</Box>
          )}
          {disableReason === undefined && <OtherRegions metadata={metadata} />}
        </LifecycleDialog>
      )}

      {dialog === 'schedule' && (
        <LifecycleDialog
          title="Schedule key deletion"
          submitLabel="Schedule deletion"
          pending={action.pending !== undefined}
          disabled={scheduledDays === undefined}
          blockedReason={blockedReason(
            LIFECYCLE_OPERATIONS.schedule,
            'schedule key deletion',
            'You can schedule key deletion only while the key is Enabled, Disabled or PendingImport.',
          )}
          failure={action.failure}
          onDismiss={() => close(LIFECYCLE_OPERATIONS.schedule)}
          onSubmit={(isOpen) => {
            if (scheduledDays === undefined) return;
            void action.run(
              LIFECYCLE_OPERATIONS.schedule,
              (endpoint, signal, region) => scheduleKeyDeletion(endpoint, keyId, scheduledDays, signal, region),
              'Key deletion scheduled.',
              { close, isOpen },
            );
          }}
        >
          <Box variant="p">
            Schedule the deletion of key <KeyName keyId={keyId} /> in <ValueText kind="fixed" value={home} />?
          </Box>
          <Box variant="p">
            The key's state becomes PendingDeletion in your local emulator, with the scheduled deletion date shown in
            Key metadata. You can cancel the scheduled deletion before that date.
          </Box>
          <OtherRegions metadata={metadata} />
          <FormField
            label="Waiting period (days)"
            constraintText={scheduledDays === undefined ? undefined : RANGE_TEXT}
            errorText={scheduledDays === undefined ? `Enter a whole number of days. ${RANGE_TEXT}` : undefined}
          >
            <Input
              type="number"
              inputMode="numeric"
              value={days}
              disabled={action.pending !== undefined}
              onChange={({ detail }) => setDays(detail.value)}
            />
          </FormField>
        </LifecycleDialog>
      )}

      {dialog === 'cancel' && (
        <LifecycleDialog
          title="Cancel key deletion"
          submitLabel="Cancel deletion"
          dismissLabel="Keep scheduled"
          pending={action.pending !== undefined}
          disabled={false}
          blockedReason={blockedReason(
            LIFECYCLE_OPERATIONS.cancel,
            'cancel key deletion',
            'You can cancel key deletion only while the key is PendingDeletion.',
          )}
          failure={action.failure}
          onDismiss={() => close(LIFECYCLE_OPERATIONS.cancel)}
          onSubmit={(isOpen) =>
            void action.run(
              LIFECYCLE_OPERATIONS.cancel,
              (endpoint, signal, region) => cancelKeyDeletion(endpoint, keyId, signal, region),
              'Key deletion canceled.',
              { close, isOpen },
            )
          }
        >
          <Box variant="p">
            Cancel the scheduled deletion of key <KeyName keyId={keyId} />?
          </Box>
          <Box variant="p">
            The key stays in your local emulator in the state KMS returns, usually disabled. Enable it to use it again.
          </Box>
        </LifecycleDialog>
      )}
    </>
  );
}
