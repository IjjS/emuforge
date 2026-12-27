import type { AcmeAccount } from '@aws-sdk/client-acm';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';
import Link from '@cloudscape-design/components/link';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import { useState } from 'react';

import { AreaModal } from '../../../../components/area-modal';
import { CopyValue } from '../../../../components/copy-value';
import type { AreaConnection } from '../../../../components/emulator-line';
import { creationDateText } from '../../../../components/format-date';
import { usePageFlash } from '../../../../components/page-flash';
import { useFollow } from '../../../../components/use-follow';
import { ValueText } from '../../../../components/value-text';
import { acmeBindingPath } from '../../paths';
import { AcmReadFailure } from '../../shared/read-failure';
import { useDialogWrite } from '../../shared/tags/use-dialog-write';
import { WriteDialog } from '../../shared/tags/write-dialog';
import { AccountStatus } from './account-status';
import { ACCOUNT_OPERATIONS, isAccountRevoked, revokeAcmeAccount } from './api';
import { useAccount } from './queries';

function Contacts({ contacts }: { contacts: readonly string[] | undefined }) {
  if (!contacts?.length) return '-';
  return contacts.map((contact, index) => (
    <div key={index}>
      <ValueText kind="text" value={contact} />
    </div>
  ));
}

function BindingOf({ arn }: { arn: string | undefined }) {
  const follow = useFollow();
  return (
    <>
      <CopyValue label="external account binding ARN" value={arn} none="-" />
      {arn && (
        <div>
          <Link href={acmeBindingPath(arn)} onFollow={follow}>
            View external account binding
          </Link>
        </div>
      )}
    </>
  );
}

function AccountPairs({ account }: { account: AcmeAccount }) {
  return (
    <KeyValuePairs
      columns={2}
      minColumnWidth={200}
      items={[
        { label: 'Account URL', value: <CopyValue label="account URL" value={account.AccountUrl} none="-" /> },
        { label: 'Status', value: <AccountStatus status={account.Status} /> },
        { label: 'Contacts', value: <Contacts contacts={account.Contacts} /> },
        { label: 'Created', value: <ValueText kind="fixed" value={creationDateText(account.CreatedAt)} /> },
        {
          label: 'Public key thumbprint',
          value: <CopyValue label="public key thumbprint" kind="name" value={account.PublicKeyThumbprint} none="-" />,
        },
        { label: 'External account binding', value: <BindingOf arn={account.AcmeExternalAccountBindingArn} /> },
      ]}
    />
  );
}

interface AccountDialogProps {
  endpointArn: string;
  accountUrl: string;
  connection: AreaConnection;
  /** The emulator answered an earlier revocation with 501. */
  unsupported: boolean;
  onUnsupported: () => void;
  /** Read the list again. */
  onRevoked: () => void;
  onDismiss: () => void;
}

function RevokeDialog({
  endpointArn,
  accountUrl,
  connection,
  unsupported,
  onUnsupported,
  onRevoked,
  onDismiss,
}: AccountDialogProps) {
  const { write, run } = useDialogWrite({
    operation: ACCOUNT_OPERATIONS.revoke,
    endpoint: connection.engineOrigin,
    unsupported,
    onUnsupported,
  });
  return (
    <WriteDialog
      header="Revoke ACME account"
      action="Revoke"
      pendingText="Revoking ACME account…"
      failedTitle="Could not revoke ACME account."
      write={write}
      word="revoke"
      onSubmit={() => void run((at, signal) => revokeAcmeAccount(at, endpointArn, accountUrl, signal), onRevoked)}
      onDismiss={onDismiss}
    >
      <SpaceBetween size="s">
        <div>
          Revoke ACME account <ValueText kind="address" value={accountUrl} /> in your local emulator?
        </div>
        <Box>This sets the status of the account to revoked. This cannot be undone.</Box>
      </SpaceBetween>
    </WriteDialog>
  );
}

/** One account, read when the dialog opens. The confirmation of its revocation takes the place of its details. */
export function AccountDialog(props: AccountDialogProps) {
  const { endpointArn, accountUrl, connection, unsupported, onRevoked, onDismiss } = props;
  const flash = usePageFlash();
  const read = useAccount(connection.engineOrigin, endpointArn, accountUrl);
  const [step, setStep] = useState<'details' | 'confirm' | 'revoked'>('details');
  const account = read.value?.found ? read.value.account : undefined;

  function handleRevoked() {
    setStep('revoked');
    flash.show([
      {
        type: 'success',
        content: (
          <>
            ACME account <ValueText kind="address" value={accountUrl} /> revoked.
          </>
        ),
      },
    ]);
    read.refresh();
    onRevoked();
  }

  if (step === 'confirm') return <RevokeDialog {...props} onRevoked={handleRevoked} />;

  const reason = unsupported
    ? `${ACCOUNT_OPERATIONS.revoke} is not implemented by the emulator.`
    : account && isAccountRevoked(account)
      ? 'This ACME account is already revoked.'
      : undefined;
  return (
    <AreaModal
      visible
      size="large"
      header="ACME account"
      closeAriaLabel="Close dialog"
      onDismiss={onDismiss}
      footer={
        <Box float="right">
          <SpaceBetween direction="horizontal" size="xs">
            <Button
              disabled={account === undefined || reason !== undefined}
              disabledReason={reason}
              onClick={() => setStep('confirm')}
            >
              Revoke account
            </Button>
            <Button variant="primary" onClick={onDismiss}>
              Close
            </Button>
          </SpaceBetween>
        </Box>
      }
    >
      <SpaceBetween size="m">
        {step === 'revoked' && <StatusIndicator type="success">ACME account revoked.</StatusIndicator>}
        {account !== undefined ? (
          <AccountPairs account={account} />
        ) : read.failure !== undefined ? (
          <AcmReadFailure
            failure={read.failure}
            connection={connection}
            resource="ACME account"
            onRetry={read.refresh}
          />
        ) : read.value === undefined ? (
          <StatusIndicator type="loading">Loading ACME account…</StatusIndicator>
        ) : (
          <Box>The local emulator could not find this ACME account.</Box>
        )}
      </SpaceBetween>
    </AreaModal>
  );
}
