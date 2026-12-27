import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useState } from 'react';

import type { AreaConnection } from '../../../../components/emulator-line';
import { usePageFlash } from '../../../../components/page-flash';
import { ValueText } from '../../../../components/value-text';
import { useDialogWrite } from '../../shared/tags/use-dialog-write';
import { WriteDialog } from '../../shared/tags/write-dialog';
import { useScopedHandOver } from '../validations/scoped-results';
import { BINDING_OPERATIONS, deleteAcmeExternalAccountBinding, revokeAcmeExternalAccountBinding } from './api';
import { BINDING_RESULTS } from './results';

interface BindingDialogProps {
  arn: string;
  connection: AreaConnection;
  unsupported: boolean;
  onUnsupported: (operation: string) => void;
  onDone: () => void;
  onDismiss: () => void;
}

function RevokeDialog({ arn, connection, unsupported, onUnsupported, onDone, onDismiss }: BindingDialogProps) {
  const { write, run } = useDialogWrite({
    operation: BINDING_OPERATIONS.revoke,
    endpoint: connection.engineOrigin,
    unsupported,
    onUnsupported,
  });
  return (
    <WriteDialog
      header="Revoke external account binding"
      action="Revoke"
      pendingText="Revoking external account binding…"
      failedTitle="Could not revoke external account binding."
      write={write}
      word="revoke"
      onSubmit={() => void run((at, signal) => revokeAcmeExternalAccountBinding(at, arn, signal), onDone)}
      onDismiss={onDismiss}
    >
      <SpaceBetween size="s">
        <div>
          Revoke ACME external account binding <ValueText kind="address" value={arn} /> in your local emulator?
        </div>
        <Box>Its credentials can no longer be shown afterwards. This cannot be undone.</Box>
      </SpaceBetween>
    </WriteDialog>
  );
}

function DeleteDialog({ arn, connection, unsupported, onUnsupported, onDone, onDismiss }: BindingDialogProps) {
  const { write, run } = useDialogWrite({
    operation: BINDING_OPERATIONS.delete,
    endpoint: connection.engineOrigin,
    unsupported,
    onUnsupported,
  });
  return (
    <WriteDialog
      header="Delete external account binding"
      action="Delete"
      pendingText="Deleting external account binding…"
      failedTitle="Could not delete external account binding."
      write={write}
      word="delete"
      onSubmit={() => void run((at, signal) => deleteAcmeExternalAccountBinding(at, arn, signal), onDone)}
      onDismiss={onDismiss}
    >
      <SpaceBetween size="s">
        <div>
          Delete ACME external account binding <ValueText kind="address" value={arn} /> from your local emulator?
        </div>
        <Box>This removes the external account binding from its ACME endpoint. This cannot be undone.</Box>
      </SpaceBetween>
    </WriteDialog>
  );
}

const ACTIONS = [
  { id: 'revoke', text: 'Revoke external account binding', operation: BINDING_OPERATIONS.revoke },
  { id: 'delete', text: 'Delete external account binding', operation: BINDING_OPERATIONS.delete },
] as const;
type BindingAction = (typeof ACTIONS)[number];

interface BindingActionsProps {
  arn: string;
  /** The endpoint the emulator returned with the binding, or `''` before it did. */
  endpointArn: string;
  connection: AreaConnection;
  /** The page's read found no binding, so no action is offered. A dialog already open stays. */
  missing: boolean;
  revoked: boolean;
  /** Read the binding and its tags again. */
  onChanged: () => void;
}

/** The actions on the open binding. The dialogs outlive the page's own reads, so no result is lost to them. */
export function BindingActions({ arn, endpointArn, connection, missing, revoked, onChanged }: BindingActionsProps) {
  const flash = usePageFlash();
  const handOver = useScopedHandOver(BINDING_RESULTS);
  const [open, setOpen] = useState<BindingAction>();
  const [unsupported, setUnsupported] = useState<readonly string[]>([]);

  const dialog = open && {
    arn,
    connection,
    unsupported: unsupported.includes(open.operation),
    onUnsupported: (operation: string) => setUnsupported((current) => [...current, operation]),
    onDismiss: () => setOpen(undefined),
  };

  function unavailableReason({ id, operation }: BindingAction): string | undefined {
    if (unsupported.includes(operation)) return `${operation} is not implemented by the emulator.`;
    return id === 'revoke' && revoked ? 'This external account binding is already revoked.' : undefined;
  }

  function handleRevoked() {
    setOpen(undefined);
    flash.show([
      {
        type: 'success',
        content: (
          <>
            ACME external account binding <ValueText kind="address" value={arn} /> revoked.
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
            const reason = unavailableReason(action);
            return (
              <Button
                key={action.id}
                disabled={reason !== undefined}
                disabledReason={reason}
                onClick={() => setOpen(action)}
              >
                {action.text}
              </Button>
            );
          })}
        </SpaceBetween>
      )}
      {dialog && open.id === 'revoke' && <RevokeDialog {...dialog} onDone={handleRevoked} />}
      {dialog && open.id === 'delete' && (
        <DeleteDialog {...dialog} onDone={() => handOver({ endpointArn, operation: BINDING_OPERATIONS.delete, arn })} />
      )}
    </>
  );
}
