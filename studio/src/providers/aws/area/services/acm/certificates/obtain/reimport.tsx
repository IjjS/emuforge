import type { CertificateDetail } from '@aws-sdk/client-acm';
import Box from '@cloudscape-design/components/box';
import Container from '@cloudscape-design/components/container';
import ContentLayout from '@cloudscape-design/components/content-layout';
import Header from '@cloudscape-design/components/header';
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';
import Link from '@cloudscape-design/components/link';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import { useState } from 'react';

import { ConfirmDialog } from '../../../../components/confirm-dialog';
import { CopyValue } from '../../../../components/copy-value';
import type { AreaConnection } from '../../../../components/emulator-line';
import { creationDateText } from '../../../../components/format-date';
import { NameText } from '../../../../components/name-text';
import { usePageFlash } from '../../../../components/page-flash';
import { useShowsResources } from '../../../../components/page-resources';
import { useFollow } from '../../../../components/use-follow';
import { ValueText } from '../../../../components/value-text';
import type { ScreenPageProps } from '../../../../screens';
import { certificateId, certificatePath, CERTIFICATES_PATH, REIMPORT_CERTIFICATE_TITLE } from '../../paths';
import { AcmReadFailure } from '../../shared/read-failure';
import { CertificateContent } from '../detail/body';
import { useCertificate, useCertificateTags } from '../detail/queries';
import { CertificateTags } from '../detail/sections';
import { bundleErrors, EMPTY_BUNDLE, holdsMaterial } from './bundle';
import { BundleFields } from './bundle-fields';
import { IMPORT_CERTIFICATE, importCertificate, isImportedCertificate, type CertificateBundle } from './import-api';
import { ObtainForm } from './obtain-form';
import { useCertificateWrite } from './use-certificate-write';

function CurrentCertificate({ certificate }: { certificate: CertificateDetail }) {
  return (
    <Container
      header={
        <Header variant="h2" description="This certificate keeps its ARN and tags.">
          Current certificate
        </Header>
      }
    >
      <KeyValuePairs
        columns={3}
        minColumnWidth={200}
        items={[
          { label: 'ARN', value: <CopyValue label="ARN" value={certificate.CertificateArn} none="-" /> },
          {
            label: 'Domain name',
            value: <CopyValue label="domain name" kind="name" value={certificate.DomainName} none="-" />,
          },
          { label: 'Status', value: <ValueText kind="fixed" value={certificate.Status} none="-" /> },
          {
            label: 'Serial number',
            value: <CopyValue label="serial number" kind="address" value={certificate.Serial} none="-" />,
          },
          { label: 'Expires', value: <ValueText kind="fixed" value={creationDateText(certificate.NotAfter)} /> },
        ]}
      />
    </Container>
  );
}

function ReimportForm({ connection, arn }: { connection: AreaConnection; arn: string }) {
  const flash = usePageFlash();
  const [bundle, setBundle] = useState(EMPTY_BUNDLE);
  const [tried, setTried] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const { pending, unsupported, run } = useCertificateWrite({
    operation: IMPORT_CERTIFICATE,
    failedTitle: 'Could not reimport certificate.',
    connection,
  });
  const errors = bundleErrors(bundle);

  function handleChange(changes: Partial<CertificateBundle>) {
    if (!pending) setBundle((current) => ({ ...current, ...changes }));
  }

  function handleSubmit() {
    setTried(true);
    if (errors.certificate !== undefined || errors.privateKey !== undefined) return false;
    setConfirming(true);
    return true;
  }

  async function handleConfirm() {
    const failed = await run(
      (endpoint, signal) => importCertificate(endpoint, bundle, { kind: 'replacement', arn }, signal),
      () => flash.handOver(certificatePath(arn), [{ type: 'success', content: 'Certificate reimported.' }]),
    );
    // A refusal is corrected in the form behind the dialog.
    if (failed) setConfirming(false);
  }

  return (
    <>
      <ObtainForm
        dirty={holdsMaterial(bundle)}
        returnTo={certificatePath(arn)}
        submitText={REIMPORT_CERTIFICATE_TITLE}
        pendingText="Reimporting certificate…"
        pending={pending}
        unsupported={unsupported ? IMPORT_CERTIFICATE : undefined}
        onSubmit={handleSubmit}
      >
        <BundleFields bundle={bundle} errors={tried ? errors : undefined} onChange={handleChange} />
      </ObtainForm>
      <ConfirmDialog
        visible={confirming}
        header="Replace certificate?"
        body={
          <>
            Replace the certificate and private key for <ValueText kind="address" value={arn} /> in your local emulator?
            Leaving out the chain replaces the old chain too.
          </>
        }
        word="replace"
        action="Replace"
        pending={pending}
        pendingText="Replacing…"
        onConfirm={() => void handleConfirm()}
        onDismiss={() => setConfirming(false)}
      />
    </>
  );
}

function ReimportView({ connection, arn }: { connection: AreaConnection; arn: string }) {
  const follow = useFollow();
  const read = useCertificate(connection.engineOrigin, arn);
  const tags = useCertificateTags(connection.engineOrigin, arn);

  if (read.failure !== undefined) {
    return (
      <Container>
        <AcmReadFailure failure={read.failure} connection={connection} resource="certificate" onRetry={read.refresh} />
      </Container>
    );
  }
  if (read.value === undefined) {
    return (
      <Container>
        <StatusIndicator type="loading">Loading certificate…</StatusIndicator>
      </Container>
    );
  }
  if (!read.value.found || !isImportedCertificate(read.value.certificate)) {
    const { found } = read.value;
    return (
      <Container>
        <SpaceBetween size="s">
          <Box>
            {found
              ? 'Only an imported certificate can be reimported.'
              : 'The local emulator could not find this certificate.'}
          </Box>
          <Link href={found ? certificatePath(arn) : CERTIFICATES_PATH} onFollow={follow}>
            {found ? 'Go to the certificate' : 'Go to Certificates'}
          </Link>
        </SpaceBetween>
      </Container>
    );
  }
  return (
    <SpaceBetween size="l">
      <CurrentCertificate certificate={read.value.certificate} />
      <CertificateContent connection={connection} arn={arn} />
      <CertificateTags read={tags} connection={connection} />
      <ReimportForm connection={connection} arn={arn} />
    </SpaceBetween>
  );
}

export function ReimportCertificatePage({ params, connection }: ScreenPageProps) {
  useShowsResources('certificates');
  const arn = params.arn ?? '';
  return (
    <ContentLayout
      header={
        <Header
          variant="h1"
          description={
            <>
              Provide a PEM certificate and its matching unencrypted private key for{' '}
              <NameText name={certificateId(arn)} />.
            </>
          }
        >
          {REIMPORT_CERTIFICATE_TITLE}
        </Header>
      }
    >
      <ReimportView key={arn} connection={connection} arn={arn} />
    </ContentLayout>
  );
}
