import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import CopyToClipboard from '@cloudscape-design/components/copy-to-clipboard';
import FormField from '@cloudscape-design/components/form-field';
import Header from '@cloudscape-design/components/header';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import Textarea from '@cloudscape-design/components/textarea';
import { useState } from 'react';

import type { AreaConnection } from '../../../../components/emulator-line';
import { AcmReadFailure } from '../../shared/read-failure';
import { DETAIL_OPERATIONS } from './api';
import { useCertificateBody } from './queries';

/** A PEM text to read and copy whole. */
export function PemText({ label, value }: { label: string; value: string | undefined }) {
  if (!value) {
    return (
      <div>
        <Box variant="awsui-key-label">{label}</Box>
        <Box>Not returned.</Box>
      </div>
    );
  }
  return (
    <SpaceBetween size="xs">
      <FormField label={label} stretch>
        <Textarea value={value} readOnly rows={8} spellcheck={false} ariaLabel={label} />
      </FormField>
      <CopyToClipboard
        variant="button"
        textToCopy={value}
        copyButtonText={`Copy ${label.toLowerCase()}`}
        copySuccessText={`${label} copied`}
        copyErrorText={`${label} could not be copied`}
        popoverRenderWithPortal={false}
      />
    </SpaceBetween>
  );
}

/** The certificate's PEM text, read when asked for and dropped again when hidden. */
export function CertificateContent({ connection, arn }: { connection: AreaConnection; arn: string }) {
  const [open, setOpen] = useState(false);
  const read = useCertificateBody(connection.engineOrigin, arn, open);
  const unsupported = read.failure?.kind === 'not-implemented';

  return (
    <Container
      header={
        <Header
          variant="h2"
          description="The PEM certificate and its chain."
          actions={
            <Button
              ariaExpanded={open}
              disabled={unsupported}
              disabledReason={unsupported ? `${DETAIL_OPERATIONS.body} is not implemented by the emulator.` : undefined}
              onClick={() => setOpen(!open)}
            >
              {open && !unsupported ? 'Hide certificate' : 'View certificate'}
            </Button>
          }
        >
          Certificate content
        </Header>
      }
    >
      {!open ? (
        <Box color="text-body-secondary">Choose View certificate to read it.</Box>
      ) : read.value !== undefined ? (
        <SpaceBetween size="l">
          <PemText label="Certificate body" value={read.value.certificate} />
          <PemText label="Certificate chain" value={read.value.chain} />
        </SpaceBetween>
      ) : read.failure === undefined ? (
        <StatusIndicator type="loading">Loading certificate content…</StatusIndicator>
      ) : (
        <AcmReadFailure
          failure={read.failure}
          connection={connection}
          resource="certificate content"
          onRetry={read.refresh}
        />
      )}
    </Container>
  );
}
