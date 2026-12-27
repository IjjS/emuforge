import Box from '@cloudscape-design/components/box';
import Container from '@cloudscape-design/components/container';
import ContentLayout from '@cloudscape-design/components/content-layout';
import FormField from '@cloudscape-design/components/form-field';
import Header from '@cloudscape-design/components/header';
import SpaceBetween from '@cloudscape-design/components/space-between';
import type { AcmeContact, PublicKeyAlgorithm } from '@aws-sdk/client-acm';
import { useRef, useState } from 'react';

import type { AreaConnection } from '../../../../components/emulator-line';
import { usePageFlash } from '../../../../components/page-flash';
import { useShowsResources } from '../../../../components/page-resources';
import { TagsField } from '../../../../components/tags-field';
import { checkTagRows, type TagRow } from '../../../../lib/tag-rows';
import type { ScreenPageProps } from '../../../../screens';
import { ObtainForm } from '../../certificates/obtain/obtain-form';
import { useCertificateWrite } from '../../certificates/obtain/use-certificate-write';
import { ACME_ENDPOINTS_PATH, CREATE_ACME_ENDPOINT_TITLE } from '../../paths';
import type { ChangedTag } from '../../shared/tags/changes';
import { createAcmeEndpoint, ENDPOINT_OPERATIONS, type NewEndpoint } from './api';
import { ContactField, KeyAlgorithmsField } from './fields';
import { CreatedReceipt } from './receipt';

interface EndpointDraft {
  contact: AcmeContact | undefined;
  algorithms: readonly PublicKeyAlgorithm[];
  endpointTags: readonly TagRow[];
  certificateTags: readonly TagRow[];
}

const EMPTY_DRAFT: EndpointDraft = { contact: undefined, algorithms: [], endpointTags: [], certificateTags: [] };

function enteredTags(rows: readonly TagRow[]): ChangedTag[] {
  return rows.map(({ key, value }) => ({ key, value: value === '' ? undefined : value }));
}

function algorithmsOutcome(algorithms: readonly PublicKeyAlgorithm[]): string {
  return algorithms.length === 0
    ? 'None selected. Leave the allowed key algorithms out of the request.'
    : `Send ${algorithms.join(', ')} as the allowed key algorithms.`;
}

function CreateEndpointForm({ connection }: { connection: AreaConnection }) {
  const flash = usePageFlash();
  const [draft, setDraft] = useState(EMPTY_DRAFT);
  const [tried, setTried] = useState(false);
  const submission = useRef<{ content: string; token: string }>(undefined);
  const { pending, unsupported, run } = useCertificateWrite({
    operation: ENDPOINT_OPERATIONS.create,
    failedTitle: 'Could not create ACME endpoint.',
    connection,
  });
  const endpointTags = checkTagRows(draft.endpointTags);
  const certificateTags = checkTagRows(draft.certificateTags);

  function handleChange(changes: Partial<EndpointDraft>) {
    if (!pending) setDraft((current) => ({ ...current, ...changes }));
  }

  function handleSubmit() {
    setTried(true);
    if (endpointTags.firstInvalid !== undefined || certificateTags.firstInvalid !== undefined) return false;
    const created: NewEndpoint = {
      contact: draft.contact,
      algorithms: draft.algorithms,
      endpointTags: enteredTags(endpointTags.tags),
      certificateTags: enteredTags(certificateTags.tags),
    };
    const content = JSON.stringify(created);
    if (submission.current?.content !== content) {
      submission.current = { content, token: crypto.randomUUID().replaceAll('-', '') };
    }
    const { token } = submission.current;
    void run(
      (endpoint, signal) => createAcmeEndpoint(endpoint, created, token, signal),
      (arn) => flash.handOver(ACME_ENDPOINTS_PATH, [{ type: 'success', content: <CreatedReceipt arn={arn} /> }]),
    );
    return true;
  }

  return (
    <ObtainForm
      dirty={JSON.stringify(draft) !== JSON.stringify(EMPTY_DRAFT)}
      returnTo={ACME_ENDPOINTS_PATH}
      submitText={CREATE_ACME_ENDPOINT_TITLE}
      pendingText="Creating ACME endpoint…"
      pending={pending}
      unsupported={unsupported ? ENDPOINT_OPERATIONS.create : undefined}
      onSubmit={handleSubmit}
    >
      <Container header={<Header variant="h2">Settings</Header>}>
        <SpaceBetween size="l">
          <FormField label="Authorization">
            <Box>Authorization is pre-approved. PRE_APPROVED is sent as the authorization behavior.</Box>
          </FormField>
          <FormField label="Certificate authority">
            <Box>This endpoint uses a public certificate authority.</Box>
          </FormField>
          <KeyAlgorithmsField
            label="Allowed key algorithms - optional"
            value={draft.algorithms}
            outcome={algorithmsOutcome(draft.algorithms)}
            readOnly={pending}
            onChange={(algorithms) => handleChange({ algorithms })}
          />
          <ContactField
            label="Contact - optional"
            unsent={{ label: 'Omit', description: 'Leave the contact requirement out of the request.' }}
            value={draft.contact}
            readOnly={pending}
            onChange={(contact) => handleChange({ contact })}
          />
        </SpaceBetween>
      </Container>
      <div role="group" aria-label="Endpoint tags">
        <TagsField
          header="Endpoint tags - optional"
          addButtonText="Add endpoint tag"
          numberRemoveButtons
          rows={draft.endpointTags}
          errors={tried ? endpointTags.errors : undefined}
          readOnly={pending}
          onChange={(rows) => handleChange({ endpointTags: rows })}
        />
      </div>
      <div role="group" aria-label="Tags for certificates">
        <TagsField
          header="Tags for certificates - optional"
          addButtonText="Add certificate tag"
          numberRemoveButtons
          rows={draft.certificateTags}
          errors={tried ? certificateTags.errors : undefined}
          readOnly={pending}
          onChange={(rows) => handleChange({ certificateTags: rows })}
        />
      </div>
    </ObtainForm>
  );
}

export function CreateAcmeEndpointPage({ connection }: ScreenPageProps) {
  useShowsResources('ACME endpoints');
  return (
    <ContentLayout
      header={
        <Header
          variant="h1"
          description="Endpoint tags stay on the endpoint. Tags for certificates are kept apart from them and cannot be changed later."
        >
          {CREATE_ACME_ENDPOINT_TITLE}
        </Header>
      }
    >
      <CreateEndpointForm connection={connection} />
    </ContentLayout>
  );
}
