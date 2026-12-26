import type { CertificateDetail } from '@aws-sdk/client-acm';
import ButtonDropdown from '@cloudscape-design/components/button-dropdown';
import { useState, type ReactNode } from 'react';

import type { AreaConnection } from '../../../../components/emulator-line';
import { usePageFlash } from '../../../../components/page-flash';
import { ValueText } from '../../../../components/value-text';
import { CERTIFICATES_PATH } from '../../paths';
import { ACTION_OPERATIONS } from './api';
import { whyUnavailable, type CertificateAction } from './eligibility';
import { ExportDialog } from './export-dialog';
import { DeleteDialog, RenewDialog, RevokeDialog } from './lifecycle-dialogs';
import { OptionsDialog } from './options-dialog';
import { ResendDialog } from './resend-dialog';

const ACTIONS: readonly { id: CertificateAction; text: string }[] = [
  { id: 'options', text: 'Edit certificate options' },
  { id: 'resend', text: 'Resend validation email' },
  { id: 'export', text: 'Export certificate' },
  { id: 'renew', text: 'Renew certificate' },
  { id: 'revoke', text: 'Revoke certificate' },
  { id: 'delete', text: 'Delete certificate' },
];

interface CertificateActionsProps {
  arn: string;
  connection: AreaConnection;
  /** The certificate as the page last read it, `undefined` while that is not known. */
  certificate: CertificateDetail | undefined;
  /** The page's read found no certificate, so no action is offered. A dialog already open stays. */
  missing: boolean;
  /** Read the certificate again. */
  onChanged: () => void;
}

/** The actions on the open certificate. The dialogs outlive the page's own reads, so no result is lost to them. */
export function CertificateActions({ arn, connection, certificate, missing, onChanged }: CertificateActionsProps) {
  const flash = usePageFlash();
  const [open, setOpen] = useState<CertificateAction>();
  const [unsupported, setUnsupported] = useState<readonly string[]>([]);

  function showResult(result: ReactNode) {
    flash.show([{ type: 'success', content: result }]);
    onChanged();
  }

  const dialog = open && {
    arn,
    connection,
    unsupported: unsupported.includes(ACTION_OPERATIONS[open]),
    onUnsupported: (operation: string) => setUnsupported((current) => [...current, operation]),
    onDone: (result: ReactNode) => {
      setOpen(undefined);
      showResult(result);
    },
    onDismiss: () => setOpen(undefined),
  };

  function handleDeleted() {
    flash.handOver(CERTIFICATES_PATH, [
      {
        type: 'success',
        content: (
          <>
            Certificate <ValueText kind="address" value={arn} /> deleted.
          </>
        ),
      },
    ]);
  }

  return (
    <>
      {!missing && (
        <ButtonDropdown
          items={ACTIONS.map(({ id, text }) => {
            const operation = ACTION_OPERATIONS[id];
            const reason = unsupported.includes(operation)
              ? `${operation} is not implemented by the emulator.`
              : certificate && whyUnavailable(id, certificate);
            return { id, text, ...(reason !== undefined && { disabled: true, disabledReason: reason }) };
          })}
          onItemClick={({ detail }) => setOpen(ACTIONS.find(({ id }) => id === detail.id)?.id)}
        >
          Actions
        </ButtonDropdown>
      )}
      {dialog && open === 'options' && <OptionsDialog {...dialog} />}
      {dialog && open === 'resend' && <ResendDialog {...dialog} />}
      {dialog && open === 'export' && (
        <ExportDialog {...dialog} onExported={() => showResult('Certificate exported.')} />
      )}
      {dialog && open === 'renew' && <RenewDialog {...dialog} />}
      {dialog && open === 'revoke' && <RevokeDialog {...dialog} />}
      {dialog && open === 'delete' && <DeleteDialog {...dialog} onDeleted={handleDeleted} />}
    </>
  );
}
