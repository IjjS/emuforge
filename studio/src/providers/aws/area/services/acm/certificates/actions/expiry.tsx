import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import FormField from '@cloudscape-design/components/form-field';
import Input, { type InputProps } from '@cloudscape-design/components/input';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import { useRef, useState } from 'react';

import type { AreaConnection } from '../../../../components/emulator-line';
import { usePageFlash } from '../../../../components/page-flash';
import { useResourceRead } from '../../shared/queries';
import { AcmReadFailure } from '../../shared/read-failure';
import { useDialogWrite } from '../../shared/tags/use-dialog-write';
import { WriteDialog } from '../../shared/tags/write-dialog';
import { ACTION_OPERATIONS, getAccountConfiguration, putAccountConfiguration } from './api';

const EXPIRY_EVENTS = 'Expiry events';
const EXPIRY_UPDATED = 'Expiry settings updated.';
const MIN_DAYS = 1;
const MAX_DAYS = 45;

/** The whole number of days typed, or `undefined` when it is none the setting takes. */
function daysOf(text: string): number | undefined {
  const days = /^\d+$/.test(text.trim()) ? Number(text) : Number.NaN;
  return days >= MIN_DAYS && days <= MAX_DAYS ? days : undefined;
}

interface ExpiryDialogProps {
  connection: AreaConnection;
  unsupported: boolean;
  onUnsupported: () => void;
  onDismiss: () => void;
}

function ExpiryDialog({ connection, unsupported, onUnsupported, onDismiss }: ExpiryDialogProps) {
  const endpoint = connection.engineOrigin;
  const flash = usePageFlash();
  // The setting belongs to the account, so the read names no resource.
  const read = useResourceRead(endpoint, '', ACTION_OPERATIONS.readAccount, (at, _account, signal) =>
    getAccountConfiguration(at, signal),
  );
  const { write, run } = useDialogWrite({
    operation: ACTION_OPERATIONS.saveAccount,
    endpoint,
    unsupported,
    onUnsupported,
    staysOpen: true,
  });
  const [typed, setTyped] = useState<string>();
  const [tried, setTried] = useState(false);
  const [updated, setUpdated] = useState(false);
  const submission = useRef<{ days: number; token: string }>(undefined);
  const input = useRef<InputProps.Ref>(null);
  const current = read.value?.daysBeforeExpiry;
  const text = typed ?? (current === undefined ? '' : String(current));
  const days = daysOf(text);
  const unchanged = typed === undefined || typed === String(current ?? '') || (days !== undefined && days === current);

  function handleSubmit() {
    setTried(true);
    if (days === undefined) {
      input.current?.focus();
      return;
    }
    setUpdated(false);
    if (submission.current?.days !== days) {
      submission.current = { days, token: crypto.randomUUID().replaceAll('-', '') };
    }
    const { token } = submission.current;
    void run(
      (at, signal) => putAccountConfiguration(at, days, token, signal),
      () => {
        submission.current = undefined;
        setTyped(undefined);
        setTried(false);
        setUpdated(true);
        flash.show([{ type: 'success', content: EXPIRY_UPDATED }]);
        read.refresh();
      },
    );
  }

  return (
    <WriteDialog
      header={EXPIRY_EVENTS}
      action="Save"
      pendingText="Saving expiry settings…"
      failedTitle="Could not update expiry settings."
      write={write}
      blocked={
        read.value === undefined
          ? 'Expiry settings are not loaded.'
          : unchanged
            ? 'Change the number of days to save.'
            : undefined
      }
      cancelText={updated ? 'Close' : 'Cancel'}
      onSubmit={handleSubmit}
      onDismiss={onDismiss}
    >
      <Box>This is one setting for the whole account.</Box>
      {updated && <StatusIndicator type="success">{EXPIRY_UPDATED}</StatusIndicator>}
      {read.failure !== undefined ? (
        <AcmReadFailure
          failure={read.failure}
          connection={connection}
          resource="expiry settings"
          onRetry={read.refresh}
        />
      ) : read.value === undefined ? (
        <StatusIndicator type="loading">Loading expiry settings…</StatusIndicator>
      ) : (
        <FormField
          label="Days before expiry"
          description={`Current setting: ${current === undefined ? 'not returned' : String(current)}`}
          constraintText="Enter 1 to 45 days before expiry."
          errorText={tried && days === undefined ? 'Enter a whole number from 1 to 45.' : undefined}
        >
          <Input
            ref={input}
            value={text}
            inputMode="numeric"
            autoComplete={false}
            readOnly={write.pending}
            onChange={({ detail }) => setTyped(detail.value)}
          />
        </FormField>
      )}
    </WriteDialog>
  );
}

/** The account's expiry setting, opened from the certificates it is about. */
export function ExpiryEvents({ connection }: { connection: AreaConnection }) {
  const [open, setOpen] = useState(false);
  const [unsupported, setUnsupported] = useState(false);
  return (
    <>
      <Button onClick={() => setOpen(true)}>{EXPIRY_EVENTS}</Button>
      {open && (
        <ExpiryDialog
          connection={connection}
          unsupported={unsupported}
          onUnsupported={() => setUnsupported(true)}
          onDismiss={() => setOpen(false)}
        />
      )}
    </>
  );
}
