import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import ContentLayout from '@cloudscape-design/components/content-layout';
import Header from '@cloudscape-design/components/header';
import Link from '@cloudscape-design/components/link';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import { useState } from 'react';

import type { AreaConnection } from '../../../../components/emulator-line';
import { NameText } from '../../../../components/name-text';
import { useShowsResources } from '../../../../components/page-resources';
import { useFollow } from '../../../../components/use-follow';
import { ValueText } from '../../../../components/value-text';
import type { ScreenPageProps } from '../../../../screens';
import { certificateId, CERTIFICATES_PATH, REIMPORT_CERTIFICATE_TITLE, reimportCertificatePath } from '../../paths';
import { AcmReadFailure } from '../../shared/read-failure';
import { CertificateActions } from '../actions/certificate-actions';
import { isImportedCertificate } from '../obtain/import-api';
import { httpRedirects } from './api';
import { CertificateContent } from './body';
import { useCertificate, useCertificateTags, useDomainValidations } from './queries';
import {
  CertificateOptions,
  CertificateRenewal,
  CertificateSubject,
  CertificateSummary,
  CertificateTags,
  CertificateUse,
} from './sections';
import { DomainValidations, HttpRedirects } from './validations';

function CertificateView({ connection, arn }: { connection: AreaConnection; arn: string }) {
  const follow = useFollow();
  const endpoint = connection.engineOrigin;
  const read = useCertificate(endpoint, arn);
  const validations = useDomainValidations(endpoint, arn);
  const tags = useCertificateTags(endpoint, arn);
  // Refresh closes the PEM text, which is read only when it is asked for.
  const [refreshes, setRefreshes] = useState(0);
  const missing = read.value?.found === false;
  const certificate = read.value?.found ? read.value.certificate : undefined;
  const redirects = httpRedirects(certificate?.DomainValidationOptions);

  function handleRefresh() {
    setRefreshes((current) => current + 1);
    read.refresh();
    validations.refreshFromStart();
    tags.refresh();
  }

  return (
    <ContentLayout
      header={
        <Header
          variant="h1"
          description={certificate && <ValueText kind="name" value={certificate.DomainName} />}
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button iconName="refresh" ariaLabel="Refresh" onClick={handleRefresh} />
              {certificate !== undefined && isImportedCertificate(certificate) && (
                <Button href={reimportCertificatePath(arn)} onFollow={follow}>
                  {REIMPORT_CERTIFICATE_TITLE}
                </Button>
              )}
              <CertificateActions
                arn={arn}
                connection={connection}
                certificate={certificate}
                missing={missing}
                onChanged={handleRefresh}
              />
            </SpaceBetween>
          }
        >
          <NameText name={certificateId(arn)} />
        </Header>
      }
    >
      <SpaceBetween size="l">
        {certificate !== undefined ? (
          <CertificateSummary certificate={certificate} />
        ) : (
          <Container>
            {missing ? (
              <SpaceBetween size="s">
                <Box>The local emulator could not find this certificate.</Box>
                <Link href={CERTIFICATES_PATH} onFollow={follow}>
                  Go to Certificates
                </Link>
              </SpaceBetween>
            ) : read.failure === undefined ? (
              <StatusIndicator type="loading">Loading certificate…</StatusIndicator>
            ) : (
              <AcmReadFailure
                failure={read.failure}
                connection={connection}
                resource="certificate"
                onRetry={read.refresh}
              />
            )}
          </Container>
        )}
        {!missing && <DomainValidations listing={validations} connection={connection} />}
        {/* One child each: SpaceBetween puts no gap between the parts of a fragment. */}
        {redirects.length > 0 && <HttpRedirects redirects={redirects} />}
        {certificate !== undefined && <CertificateUse uses={certificate.InUseBy} />}
        {certificate !== undefined && <CertificateSubject certificate={certificate} />}
        {!missing && <CertificateContent key={refreshes} connection={connection} arn={arn} />}
        {certificate !== undefined && <CertificateOptions options={certificate.Options} type={certificate.Type} />}
        {certificate !== undefined && <CertificateRenewal certificate={certificate} />}
        {!missing && (
          <CertificateTags
            read={tags}
            connection={connection}
            editing={{
              arn,
              onChanged: () => {
                read.refresh();
                tags.refresh();
              },
            }}
          />
        )}
      </SpaceBetween>
    </ContentLayout>
  );
}

export function CertificatePage({ params, connection }: ScreenPageProps) {
  useShowsResources('certificates');
  const arn = params.arn ?? '';
  return <CertificateView key={arn} arn={arn} connection={connection} />;
}
