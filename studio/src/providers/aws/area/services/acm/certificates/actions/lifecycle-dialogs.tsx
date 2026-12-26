import type { RevocationReason } from '@aws-sdk/client-acm';
import Box from '@cloudscape-design/components/box';
import FormField from '@cloudscape-design/components/form-field';
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';
import Select from '@cloudscape-design/components/select';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useState } from 'react';

import { ValueText } from '../../../../components/value-text';
import { useDialogWrite } from '../../shared/tags/use-dialog-write';
import { WriteDialog } from '../../shared/tags/write-dialog';
import type { ActionDialogProps } from './action-dialog-props';
import { ACTION_OPERATIONS, deleteCertificate, renewCertificate, revokeCertificate } from './api';
import { useOpenCertificate } from './use-open-certificate';

export function RenewDialog({ arn, connection, unsupported, onUnsupported, onDone, onDismiss }: ActionDialogProps) {
  const { certificate, notice } = useOpenCertificate(connection, arn, 'renew');
  const { write, run } = useDialogWrite({
    operation: ACTION_OPERATIONS.renew,
    endpoint: connection.engineOrigin,
    unsupported,
    onUnsupported,
  });
  return (
    <WriteDialog
      header="Renew certificate"
      action="Request renewal"
      pendingText="Requesting renewal…"
      failedTitle="Could not request the renewal."
      write={write}
      notReady={certificate === undefined}
      onSubmit={() =>
        void run(
          (endpoint, signal) => renewCertificate(endpoint, arn, signal),
          () =>
            onDone(
              <>
                <span>Renewal requested.</span> <span>Use Refresh to follow the renewal status.</span>
              </>,
            ),
        )
      }
      onDismiss={onDismiss}
    >
      {certificate === undefined ? (
        notice
      ) : (
        <SpaceBetween size="m">
          <Box>Export the private certificate before requesting renewal.</Box>
          <KeyValuePairs
            items={[
              { label: 'Certificate', value: <ValueText kind="address" value={arn} /> },
              {
                label: 'Renewal eligibility',
                value: <ValueText kind="fixed" value={certificate.RenewalEligibility} none="-" />,
              },
            ]}
          />
        </SpaceBetween>
      )}
    </WriteDialog>
  );
}

/** Every value of the model, both spellings of one reason included. */
const REASONS: readonly RevocationReason[] = [
  'UNSPECIFIED',
  'KEY_COMPROMISE',
  'CA_COMPROMISE',
  'A_A_COMPROMISE',
  'AFFILIATION_CHANGED',
  'SUPERCEDED',
  'SUPERSEDED',
  'CESSATION_OF_OPERATION',
  'CERTIFICATE_HOLD',
  'REMOVE_FROM_CRL',
  'PRIVILEGE_WITHDRAWN',
];
const REASON_OPTIONS = REASONS.map((value) => ({
  value,
  label: value,
  description: `Send ${value} as the revocation reason.`,
}));

export function RevokeDialog({ arn, connection, unsupported, onUnsupported, onDone, onDismiss }: ActionDialogProps) {
  const { certificate, notice } = useOpenCertificate(connection, arn, 'revoke');
  const { write, run } = useDialogWrite({
    operation: ACTION_OPERATIONS.revoke,
    endpoint: connection.engineOrigin,
    unsupported,
    onUnsupported,
  });
  const [reason, setReason] = useState<RevocationReason>();
  const [tried, setTried] = useState(false);
  const selected = REASON_OPTIONS.find(({ value }) => value === reason) ?? null;

  function handleSubmit() {
    setTried(true);
    if (reason === undefined) return;
    void run(
      (endpoint, signal) => revokeCertificate(endpoint, arn, reason, signal),
      (revoked) =>
        onDone(
          <>
            Certificate <ValueText kind="address" value={revoked} /> revoked.
          </>,
        ),
    );
  }

  return (
    <WriteDialog
      header="Revoke certificate"
      action="Revoke"
      pendingText="Revoking certificate…"
      failedTitle="Could not revoke certificate."
      write={write}
      notReady={certificate === undefined}
      word="revoke"
      onSubmit={handleSubmit}
      onDismiss={onDismiss}
    >
      {certificate === undefined ? (
        notice
      ) : (
        <SpaceBetween size="m">
          <FormField
            label="Revocation reason"
            constraintText={selected?.description}
            errorText={tried && reason === undefined ? 'Choose a revocation reason.' : undefined}
          >
            <Select
              placeholder="Choose a revocation reason"
              options={REASON_OPTIONS}
              selectedOption={selected}
              readOnly={write.pending}
              onChange={({ detail }) => setReason(REASONS.find((value) => value === detail.selectedOption.value))}
            />
          </FormField>
          <div>
            Revoke certificate <ValueText kind="address" value={arn} /> in your local emulator? This cannot be undone.
          </div>
        </SpaceBetween>
      )}
    </WriteDialog>
  );
}

/** Deleting needs no read of the certificate: the emulator refuses one that is in use. */
export function DeleteDialog({
  arn,
  connection,
  unsupported,
  onUnsupported,
  onDeleted,
  onDismiss,
}: Omit<ActionDialogProps, 'onDone'> & { onDeleted: () => void }) {
  const { write, run } = useDialogWrite({
    operation: ACTION_OPERATIONS.delete,
    endpoint: connection.engineOrigin,
    unsupported,
    onUnsupported,
  });
  return (
    <WriteDialog
      header="Delete certificate"
      action="Delete"
      pendingText="Deleting certificate…"
      failedTitle="Could not delete certificate."
      write={write}
      word="delete"
      onSubmit={() => void run((endpoint, signal) => deleteCertificate(endpoint, arn, signal), onDeleted)}
      onDismiss={onDismiss}
    >
      <div>
        Delete certificate <ValueText kind="address" value={arn} /> from your local emulator? This cannot be undone.
      </div>
    </WriteDialog>
  );
}
