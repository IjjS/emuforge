import type { DnsPrevalidationDetails } from '@aws-sdk/client-acm';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import { useState } from 'react';

import type { AreaConnection } from '../../../../components/emulator-line';
import { usePageFlash } from '../../../../components/page-flash';
import { ValueText } from '../../../../components/value-text';
import { AcmReadFailure } from '../../shared/read-failure';
import { useDialogWrite } from '../../shared/tags/use-dialog-write';
import { WriteDialog } from '../../shared/tags/write-dialog';
import { deleteAcmeDomainValidation, updateAcmeDomainValidation, VALIDATION_OPERATIONS } from './api';
import { DnsFields } from './dns-fields';
import { dnsChanged, dnsInput, heldDns, type DnsDraft } from './dns-settings';
import { useValidation } from './queries';
import { VALIDATION_RESULTS } from './results';
import { useScopedHandOver } from './scoped-results';

interface ValidationDialogProps {
  arn: string;
  connection: AreaConnection;
  unsupported: boolean;
  onUnsupported: (operation: string) => void;
  onDone: () => void;
  onDismiss: () => void;
}

/** Edit the DNS settings as they are when the dialog opens, sending all of them once one differs. */
function EditDialog({ arn, connection, unsupported, onUnsupported, onDone, onDismiss }: ValidationDialogProps) {
  const endpoint = connection.engineOrigin;
  const read = useValidation(endpoint, arn);
  const { write, run } = useDialogWrite({
    operation: VALIDATION_OPERATIONS.update,
    endpoint,
    unsupported,
    onUnsupported,
  });
  const [edited, setEdited] = useState<DnsDraft>();
  const found = read.value?.found === true;
  const held: DnsPrevalidationDetails | undefined = read.value?.found
    ? read.value.validation.PrevalidationDetails?.DnsPrevalidation
    : undefined;
  const start = heldDns(held);
  const draft = edited ?? start;

  return (
    <WriteDialog
      header="Edit domain validation"
      action="Save changes"
      pendingText="Saving domain validation…"
      failedTitle="Could not update domain validation."
      write={write}
      notReady={!found}
      blocked={dnsChanged(held, draft) ? undefined : 'Change the scope or the hosted zone to save.'}
      onSubmit={() =>
        void run((at, signal) => updateAcmeDomainValidation(at, arn, dnsInput(draft, held), signal), onDone)
      }
      onDismiss={onDismiss}
    >
      {found ? (
        <SpaceBetween size="l">
          <Box>Saving starts validation again. It sends all the settings below, and clears each one you omit.</Box>
          <DnsFields
            value={draft}
            heldZone={start.zone}
            connection={connection}
            onChange={(changes) => {
              if (!write.pending) setEdited({ ...draft, ...changes });
            }}
          />
        </SpaceBetween>
      ) : read.failure !== undefined ? (
        <AcmReadFailure
          failure={read.failure}
          connection={connection}
          resource="ACME domain validation"
          onRetry={read.refresh}
        />
      ) : read.value === undefined ? (
        <StatusIndicator type="loading">Loading ACME domain validation…</StatusIndicator>
      ) : (
        <Box>The local emulator could not find this ACME domain validation.</Box>
      )}
    </WriteDialog>
  );
}

function DeleteDialog({ arn, connection, unsupported, onUnsupported, onDone, onDismiss }: ValidationDialogProps) {
  const { write, run } = useDialogWrite({
    operation: VALIDATION_OPERATIONS.delete,
    endpoint: connection.engineOrigin,
    unsupported,
    onUnsupported,
  });
  return (
    <WriteDialog
      header="Delete domain validation"
      action="Delete"
      pendingText="Deleting domain validation…"
      failedTitle="Could not delete domain validation."
      write={write}
      word="delete"
      onSubmit={() => void run((at, signal) => deleteAcmeDomainValidation(at, arn, signal), onDone)}
      onDismiss={onDismiss}
    >
      <SpaceBetween size="s">
        <div>
          Delete ACME domain validation <ValueText kind="address" value={arn} /> from your local emulator?
        </div>
        <Box>This removes the domain validation from its ACME endpoint. This cannot be undone.</Box>
      </SpaceBetween>
    </WriteDialog>
  );
}

const ACTIONS = [
  { id: 'edit', text: 'Edit domain validation', operation: VALIDATION_OPERATIONS.update },
  { id: 'delete', text: 'Delete domain validation', operation: VALIDATION_OPERATIONS.delete },
] as const;
type ValidationAction = (typeof ACTIONS)[number];

interface ValidationActionsProps {
  arn: string;
  /** The endpoint the emulator returned with the validation, or `''` before it did. */
  endpointArn: string;
  connection: AreaConnection;
  /** The page's read found no validation, so no action is offered. A dialog already open stays. */
  missing: boolean;
  /** Read the validation and its tags again. */
  onChanged: () => void;
}

/** The actions on the open validation. The dialogs outlive the page's own reads, so no result is lost to them. */
export function ValidationActions({ arn, endpointArn, connection, missing, onChanged }: ValidationActionsProps) {
  const flash = usePageFlash();
  const handOver = useScopedHandOver(VALIDATION_RESULTS);
  const [open, setOpen] = useState<ValidationAction>();
  const [unsupported, setUnsupported] = useState<readonly string[]>([]);

  const dialog = open && {
    arn,
    connection,
    unsupported: unsupported.includes(open.operation),
    onUnsupported: (operation: string) => setUnsupported((current) => [...current, operation]),
    onDismiss: () => setOpen(undefined),
  };

  function handleUpdated() {
    setOpen(undefined);
    flash.show([
      {
        type: 'success',
        content: (
          <>
            ACME domain validation <ValueText kind="address" value={arn} /> updated.
          </>
        ),
      },
    ]);
    onChanged();
  }

  return (
    <>
      {!missing && (
        <SpaceBetween direction="horizontal" size="xs">
          {ACTIONS.map((action) => {
            const unavailable = unsupported.includes(action.operation);
            return (
              <Button
                key={action.id}
                disabled={unavailable}
                disabledReason={unavailable ? `${action.operation} is not implemented by the emulator.` : undefined}
                onClick={() => setOpen(action)}
              >
                {action.text}
              </Button>
            );
          })}
        </SpaceBetween>
      )}
      {dialog && open.id === 'edit' && <EditDialog {...dialog} onDone={handleUpdated} />}
      {dialog && open.id === 'delete' && (
        <DeleteDialog
          {...dialog}
          onDone={() => handOver({ endpointArn, operation: VALIDATION_OPERATIONS.delete, arn })}
        />
      )}
    </>
  );
}
