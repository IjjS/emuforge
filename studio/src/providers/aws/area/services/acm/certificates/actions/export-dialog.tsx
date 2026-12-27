import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import FormField from '@cloudscape-design/components/form-field';
import Input, { type InputProps } from '@cloudscape-design/components/input';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useRef, useState } from 'react';

import { AreaModal } from '../../../../components/area-modal';
import { useDialogWrite } from '../../shared/tags/use-dialog-write';
import { WriteDialog } from '../../shared/tags/write-dialog';
import { PemText } from '../detail/body';
import type { ActionDialogProps } from './action-dialog-props';
import { ACTION_OPERATIONS, exportCertificate, passphraseBytes, type ExportedCertificate } from './api';
import { useOpenCertificate } from './use-open-certificate';

const MIN_BYTES = 4;

/** What the export returned, held by this dialog alone and gone when it closes. */
function ExportResult({ exported, onDismiss }: { exported: ExportedCertificate; onDismiss: () => void }) {
  return (
    <AreaModal
      visible
      size="large"
      header="Exported certificate"
      closeAriaLabel="Close dialog"
      onDismiss={onDismiss}
      footer={
        <Box float="right">
          <Button variant="primary" onClick={onDismiss}>
            Close
          </Button>
        </Box>
      }
    >
      <div role="group" aria-label="Exported certificate">
        <SpaceBetween size="l">
          <Box>The private key is encrypted with your passphrase. Closing this dialog clears what it shows.</Box>
          <PemText label="Certificate body" value={exported.certificate} />
          <PemText label="Certificate chain" value={exported.chain} />
          <PemText label="Encrypted private key" value={exported.privateKey} />
        </SpaceBetween>
      </div>
    </AreaModal>
  );
}

function ExportForm({
  arn,
  connection,
  unsupported,
  onUnsupported,
  onExported,
  onDismiss,
}: Omit<ActionDialogProps, 'onDone'> & { onExported: (exported: ExportedCertificate) => void }) {
  const { certificate, notice } = useOpenCertificate(connection, arn, 'export');
  const { write, run } = useDialogWrite({
    operation: ACTION_OPERATIONS.export,
    endpoint: connection.engineOrigin,
    unsupported,
    onUnsupported,
  });
  const [passphrase, setPassphrase] = useState('');
  const [tried, setTried] = useState(false);
  const input = useRef<InputProps.Ref>(null);
  const short = passphraseBytes(passphrase).length < MIN_BYTES;

  function handleSubmit() {
    setTried(true);
    if (short) {
      input.current?.focus();
      return;
    }
    void run((endpoint, signal) => exportCertificate(endpoint, arn, passphrase, signal), onExported);
  }

  return (
    <WriteDialog
      header="Export certificate"
      action="Export"
      pendingText="Exporting certificate…"
      failedTitle="Could not export certificate."
      write={write}
      notReady={certificate === undefined}
      onSubmit={handleSubmit}
      onDismiss={onDismiss}
    >
      {certificate === undefined ? (
        notice
      ) : (
        <FormField
          label="Passphrase"
          description="The returned private key is encrypted with this passphrase. Studio does not keep it."
          constraintText="Use at least 4 bytes for the passphrase."
          errorText={tried && short ? 'The passphrase is shorter than 4 bytes.' : undefined}
        >
          <Input
            ref={input}
            type="password"
            value={passphrase}
            readOnly={write.pending}
            autoComplete="new-password"
            ariaRequired
            onChange={({ detail }) => setPassphrase(detail.value)}
          />
        </FormField>
      )}
    </WriteDialog>
  );
}

export function ExportDialog({ onExported, ...props }: Omit<ActionDialogProps, 'onDone'> & { onExported: () => void }) {
  const [exported, setExported] = useState<ExportedCertificate>();
  if (exported !== undefined) return <ExportResult exported={exported} onDismiss={props.onDismiss} />;
  return (
    <ExportForm
      {...props}
      onExported={(answer) => {
        setExported(answer);
        onExported();
      }}
    />
  );
}
