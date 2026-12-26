import Container from '@cloudscape-design/components/container';
import ContentLayout from '@cloudscape-design/components/content-layout';
import Header from '@cloudscape-design/components/header';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useRef, useState } from 'react';

import type { AreaConnection } from '../../../../components/emulator-line';
import { usePageFlash } from '../../../../components/page-flash';
import { useShowsResources } from '../../../../components/page-resources';
import { TagsField } from '../../../../components/tags-field';
import type { ScreenPageProps } from '../../../../screens';
import { CERTIFICATES_PATH, REQUEST_CERTIFICATE_TITLE } from '../../paths';
import { FixedChoice } from './fixed-choice';
import { IssuerField } from './issuer-field';
import { DomainNames, Validation, type RequestSectionProps } from './names-and-validation';
import { ObtainForm } from './obtain-form';
import { Receipt } from './receipt';
import { REQUEST_CERTIFICATE, requestCertificate } from './request-api';
import { checkRequest, draftContent, EMPTY_REQUEST, type RequestDraft } from './request-draft';
import { useCertificateWrite } from './use-certificate-write';

function CertificateSettings({ draft, onChange }: Omit<RequestSectionProps, 'tried'>) {
  return (
    <Container header={<Header variant="h2">Settings</Header>}>
      <SpaceBetween size="l">
        <FixedChoice
          label="Key algorithm"
          member="the key algorithm"
          values={['RSA_1024', 'RSA_2048', 'RSA_3072', 'RSA_4096', 'EC_prime256v1', 'EC_secp384r1', 'EC_secp521r1']}
          value={draft.keyAlgorithm}
          onChange={(keyAlgorithm) => onChange({ keyAlgorithm })}
        />
        <FixedChoice
          label="Managed by"
          member="the managing service"
          values={['CLOUDFRONT']}
          value={draft.managedBy}
          onChange={(managedBy) => onChange({ managedBy })}
        />
        {draft.issuer === 'public' && (
          <>
            <FixedChoice
              label="Certificate transparency logging"
              member="the transparency logging preference"
              values={['ENABLED', 'DISABLED']}
              value={draft.transparency}
              onChange={(transparency) => onChange({ transparency })}
            />
            <FixedChoice
              label="Export"
              member="the export option"
              description="Choose export when requesting the certificate. It cannot be changed later."
              values={['ENABLED', 'DISABLED']}
              value={draft.exportOption}
              onChange={(exportOption) => onChange({ exportOption })}
            />
          </>
        )}
      </SpaceBetween>
    </Container>
  );
}

function RequestForm({ connection }: { connection: AreaConnection }) {
  const flash = usePageFlash();
  const [draft, setDraft] = useState(EMPTY_REQUEST);
  const [tried, setTried] = useState(false);
  const submission = useRef<{ content: string; token: string }>(undefined);
  const { pending, unsupported, run } = useCertificateWrite({
    operation: REQUEST_CERTIFICATE,
    failedTitle: 'Could not request certificate.',
    connection,
  });
  const check = checkRequest(draft);

  function handleChange(changes: Partial<RequestDraft>) {
    if (!pending) setDraft((current) => ({ ...current, ...changes }));
  }

  function handleSubmit() {
    setTried(true);
    const { request } = check;
    if (request === undefined) return false;
    const content = JSON.stringify(request);
    if (submission.current?.content !== content) {
      // The model takes up to 32 word characters.
      submission.current = { content, token: crypto.randomUUID().replaceAll('-', '') };
    }
    const { token } = submission.current;
    void run(
      (endpoint, signal) => requestCertificate(endpoint, request, token, signal),
      (arn) =>
        flash.handOver(CERTIFICATES_PATH, [
          { type: 'success', content: <Receipt result="Certificate requested." arn={arn} showArn /> },
        ]),
    );
    return true;
  }

  const section = { draft, onChange: handleChange };
  return (
    <ObtainForm
      dirty={draftContent(draft) !== draftContent(EMPTY_REQUEST)}
      returnTo={CERTIFICATES_PATH}
      submitText={REQUEST_CERTIFICATE_TITLE}
      pendingText="Requesting certificate…"
      pending={pending}
      unsupported={unsupported ? REQUEST_CERTIFICATE : undefined}
      onSubmit={handleSubmit}
    >
      <IssuerField {...section} connection={connection} error={tried ? check.authorityError : undefined} />
      <DomainNames {...section} error={tried ? check.primaryError : undefined} />
      <Validation {...section} tried={tried} />
      <CertificateSettings {...section} />
      <TagsField
        numberRemoveButtons
        rows={draft.tags}
        errors={tried ? check.tags.errors : undefined}
        onChange={(tags) => handleChange({ tags })}
      />
    </ObtainForm>
  );
}

export function RequestCertificatePage({ connection }: ScreenPageProps) {
  useShowsResources('certificates');
  return (
    <ContentLayout
      header={
        <Header
          variant="h1"
          description="Request a certificate for one or more domain names. Check validation on the certificate page."
        >
          {REQUEST_CERTIFICATE_TITLE}
        </Header>
      }
    >
      <RequestForm connection={connection} />
    </ContentLayout>
  );
}
