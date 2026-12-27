import type { AcmeContact, AcmeEndpoint, PublicKeyAlgorithm } from '@aws-sdk/client-acm';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import { useState } from 'react';

import type { AreaConnection } from '../../../../components/emulator-line';
import { usePageFlash, type FlashResult } from '../../../../components/page-flash';
import { ValueText } from '../../../../components/value-text';
import { ACME_ENDPOINTS_PATH } from '../../paths';
import { AcmReadFailure } from '../../shared/read-failure';
import { useDialogWrite } from '../../shared/tags/use-dialog-write';
import { WriteDialog } from '../../shared/tags/write-dialog';
import { deleteAcmeEndpoint, ENDPOINT_OPERATIONS, updateAcmeEndpoint, type EndpointChanges } from './api';
import { ContactField, KeyAlgorithmsField } from './fields';
import { useAcmeEndpoint } from './queries';

interface EndpointDialogProps {
  arn: string;
  connection: AreaConnection;
  unsupported: boolean;
  onUnsupported: (operation: string) => void;
  onDone: () => void;
  onDismiss: () => void;
}

function sameAlgorithms(one: readonly string[], other: readonly string[]): boolean {
  return one.length === other.length && one.every((each) => other.includes(each));
}

function algorithmsOutcome(changed: readonly PublicKeyAlgorithm[] | undefined): string {
  if (changed === undefined) return 'Unchanged. Leave the allowed key algorithms out of the request.';
  return changed.length === 0
    ? 'None selected. Send an empty public certificate authority, which clears the allowed key algorithms.'
    : `Send ${changed.join(', ')} as the allowed key algorithms.`;
}

function EndpointFields({
  held,
  changes,
  readOnly,
  onChange,
}: {
  held: AcmeEndpoint;
  changes: EndpointChanges;
  readOnly: boolean;
  onChange: (changes: EndpointChanges) => void;
}) {
  const start = held.CertificateAuthority?.PublicCertificateAuthority?.AllowedKeyAlgorithms ?? [];
  return (
    <SpaceBetween size="l">
      <KeyAlgorithmsField
        label="Allowed key algorithms"
        value={changes.algorithms ?? start}
        outcome={algorithmsOutcome(changes.algorithms)}
        readOnly={readOnly}
        onChange={(algorithms) =>
          onChange({ ...changes, algorithms: sameAlgorithms(algorithms, start) ? undefined : algorithms })
        }
      />
      <ContactField
        label="Contact"
        unsent={{
          label: held.Contact ?? 'Not set',
          description: 'Unchanged. Leave the contact requirement out of the request.',
        }}
        value={changes.contact}
        readOnly={readOnly}
        onChange={(contact: AcmeContact | undefined) => onChange({ ...changes, contact })}
      />
    </SpaceBetween>
  );
}

/** Edit the endpoint as it is when the dialog opens, sending only what differs from that. */
function EditDialog({ arn, connection, unsupported, onUnsupported, onDone, onDismiss }: EndpointDialogProps) {
  const endpoint = connection.engineOrigin;
  const read = useAcmeEndpoint(endpoint, arn);
  const { write, run } = useDialogWrite({
    operation: ENDPOINT_OPERATIONS.update,
    endpoint,
    unsupported,
    onUnsupported,
  });
  const [changes, setChanges] = useState<EndpointChanges>({});
  const held = read.value?.found ? read.value.endpoint : undefined;
  const unchanged = changes.contact === undefined && changes.algorithms === undefined;

  return (
    <WriteDialog
      header="Edit ACME endpoint"
      action="Save changes"
      pendingText="Saving ACME endpoint…"
      failedTitle="Could not update ACME endpoint."
      write={write}
      notReady={held === undefined}
      blocked={unchanged ? 'Change the contact or the key algorithms to save.' : undefined}
      onSubmit={() => void run((at, signal) => updateAcmeEndpoint(at, arn, changes, signal), onDone)}
      onDismiss={onDismiss}
    >
      {held !== undefined ? (
        <EndpointFields held={held} changes={changes} readOnly={write.pending} onChange={setChanges} />
      ) : read.failure !== undefined ? (
        <AcmReadFailure
          failure={read.failure}
          connection={connection}
          resource="ACME endpoint"
          onRetry={read.refresh}
        />
      ) : read.value === undefined ? (
        <StatusIndicator type="loading">Loading ACME endpoint…</StatusIndicator>
      ) : (
        <Box>The local emulator could not find this ACME endpoint.</Box>
      )}
    </WriteDialog>
  );
}

function DeleteDialog({ arn, connection, unsupported, onUnsupported, onDone, onDismiss }: EndpointDialogProps) {
  const { write, run } = useDialogWrite({
    operation: ENDPOINT_OPERATIONS.delete,
    endpoint: connection.engineOrigin,
    unsupported,
    onUnsupported,
  });
  return (
    <WriteDialog
      header="Delete ACME endpoint"
      action="Delete"
      pendingText="Deleting ACME endpoint…"
      failedTitle="Could not delete ACME endpoint."
      write={write}
      word="delete"
      onSubmit={() => void run((at, signal) => deleteAcmeEndpoint(at, arn, signal), onDone)}
      onDismiss={onDismiss}
    >
      <SpaceBetween size="s">
        <div>
          Delete ACME endpoint <ValueText kind="address" value={arn} /> from your local emulator?
        </div>
        <Box>
          This also removes the endpoint&apos;s domain validations and external account bindings. You will lose access
          to its ACME accounts through this endpoint. This cannot be undone.
        </Box>
      </SpaceBetween>
    </WriteDialog>
  );
}

const ACTIONS = [
  { id: 'edit', text: 'Edit ACME endpoint', operation: ENDPOINT_OPERATIONS.update },
  { id: 'delete', text: 'Delete ACME endpoint', operation: ENDPOINT_OPERATIONS.delete },
] as const;
type EndpointAction = (typeof ACTIONS)[number];

interface EndpointActionsProps {
  arn: string;
  connection: AreaConnection;
  /** The page's read found no endpoint, so no action is offered. A dialog already open stays. */
  missing: boolean;
  /** Read the endpoint again. */
  onChanged: () => void;
}

/** The actions on the open endpoint. The dialogs outlive the page's own reads, so no result is lost to them. */
export function EndpointActions({ arn, connection, missing, onChanged }: EndpointActionsProps) {
  const flash = usePageFlash();
  const [open, setOpen] = useState<EndpointAction>();
  const [unsupported, setUnsupported] = useState<readonly string[]>([]);

  const result = (done: string): FlashResult => [
    {
      type: 'success',
      content: (
        <>
          ACME endpoint <ValueText kind="address" value={arn} /> {done}.
        </>
      ),
    },
  ];

  const dialog = open && {
    arn,
    connection,
    unsupported: unsupported.includes(open.operation),
    onUnsupported: (operation: string) => setUnsupported((current) => [...current, operation]),
    onDismiss: () => setOpen(undefined),
  };

  function handleUpdated() {
    setOpen(undefined);
    flash.show(result('updated'));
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
        <DeleteDialog {...dialog} onDone={() => flash.handOver(ACME_ENDPOINTS_PATH, result('deleted'))} />
      )}
    </>
  );
}
