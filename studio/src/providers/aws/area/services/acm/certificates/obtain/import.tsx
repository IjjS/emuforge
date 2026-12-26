import ContentLayout from '@cloudscape-design/components/content-layout';
import Header from '@cloudscape-design/components/header';
import { useState } from 'react';

import type { AreaConnection } from '../../../../components/emulator-line';
import { usePageFlash } from '../../../../components/page-flash';
import { useShowsResources } from '../../../../components/page-resources';
import { TagsField } from '../../../../components/tags-field';
import { checkTagRows, type TagRow } from '../../../../lib/tag-rows';
import type { ScreenPageProps } from '../../../../screens';
import { CERTIFICATES_PATH, IMPORT_CERTIFICATE_TITLE } from '../../paths';
import { bundleErrors, EMPTY_BUNDLE, holdsMaterial } from './bundle';
import { BundleFields } from './bundle-fields';
import { IMPORT_CERTIFICATE, importCertificate, type CertificateBundle } from './import-api';
import { ObtainForm } from './obtain-form';
import { Receipt } from './receipt';
import { useCertificateWrite } from './use-certificate-write';

function ImportForm({ connection }: { connection: AreaConnection }) {
  const flash = usePageFlash();
  const [bundle, setBundle] = useState(EMPTY_BUNDLE);
  const [tagRows, setTagRows] = useState<readonly TagRow[]>([]);
  const [tried, setTried] = useState(false);
  const { pending, unsupported, run } = useCertificateWrite({
    operation: IMPORT_CERTIFICATE,
    failedTitle: 'Could not import certificate.',
    connection,
  });
  const errors = bundleErrors(bundle);
  const tags = checkTagRows(tagRows);

  function handleChange(changes: Partial<CertificateBundle>) {
    if (!pending) setBundle((current) => ({ ...current, ...changes }));
  }

  function handleSubmit() {
    setTried(true);
    if (errors.certificate !== undefined || errors.privateKey !== undefined || tags.firstInvalid !== undefined) {
      return false;
    }
    void run(
      (endpoint, signal) => importCertificate(endpoint, bundle, { kind: 'new', tags: tags.tags }, signal),
      (arn) =>
        flash.handOver(CERTIFICATES_PATH, [
          { type: 'success', content: <Receipt result="Certificate imported." arn={arn} /> },
        ]),
    );
    return true;
  }

  return (
    <ObtainForm
      dirty={holdsMaterial(bundle) || tagRows.length > 0}
      returnTo={CERTIFICATES_PATH}
      submitText={IMPORT_CERTIFICATE_TITLE}
      pendingText="Importing certificate…"
      pending={pending}
      unsupported={unsupported ? IMPORT_CERTIFICATE : undefined}
      onSubmit={handleSubmit}
    >
      <BundleFields bundle={bundle} errors={tried ? errors : undefined} onChange={handleChange} />
      <TagsField
        numberRemoveButtons
        rows={tagRows}
        errors={tried ? tags.errors : undefined}
        onChange={(rows) => {
          if (!pending) setTagRows(rows);
        }}
      />
    </ObtainForm>
  );
}

export function ImportCertificatePage({ connection }: ScreenPageProps) {
  useShowsResources('certificates');
  return (
    <ContentLayout
      header={
        <Header variant="h1" description="Provide a PEM certificate and its matching unencrypted private key.">
          {IMPORT_CERTIFICATE_TITLE}
        </Header>
      }
    >
      <ImportForm connection={connection} />
    </ContentLayout>
  );
}
