import Container from '@cloudscape-design/components/container';
import ContentLayout from '@cloudscape-design/components/content-layout';
import FormField from '@cloudscape-design/components/form-field';
import Header from '@cloudscape-design/components/header';
import Input from '@cloudscape-design/components/input';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useState } from 'react';

import { useShowsResources } from '../../../../components/page-resources';
import { TagsField } from '../../../../components/tags-field';
import { checkTagRows, type TagRow } from '../../../../lib/tag-rows';
import type { ScreenPageProps } from '../../../../screens';
import { CREATE_ACME_VALIDATION_TITLE } from '../../paths';
import { createAcmeDomainValidation, VALIDATION_OPERATIONS, type NewValidation } from './api';
import { DnsFields } from './dns-fields';
import { dnsInput, EMPTY_DNS, type DnsDraft } from './dns-settings';
import { VALIDATION_RESULTS } from './results';
import { ScopedCreateForm } from './scoped-create-form';

interface ValidationDraft {
  domain: string;
  dns: DnsDraft;
  tags: readonly TagRow[];
}

const EMPTY_DRAFT: ValidationDraft = { domain: '', dns: EMPTY_DNS, tags: [] };

export function CreateAcmeValidationPage({ connection }: ScreenPageProps) {
  useShowsResources('ACME domain validations');
  const [draft, setDraft] = useState(EMPTY_DRAFT);
  const [tried, setTried] = useState(false);
  const { domain, dns } = draft;
  const tags = checkTagRows(draft.tags);
  const missingDomain = domain.trim() === '';

  function handleSubmit(): NewValidation | undefined {
    setTried(true);
    if (missingDomain || tags.firstInvalid !== undefined) return undefined;
    return {
      domain,
      dns: dnsInput(dns),
      tags: tags.tags.map(({ key, value }) => ({ key, value: value === '' ? undefined : value })),
    };
  }

  return (
    <ContentLayout header={<Header variant="h1">{CREATE_ACME_VALIDATION_TITLE}</Header>}>
      <ScopedCreateForm
        kind={VALIDATION_RESULTS}
        operation={VALIDATION_OPERATIONS.create}
        connection={connection}
        submitText={CREATE_ACME_VALIDATION_TITLE}
        pendingText="Creating domain validation…"
        failedTitle="Could not create domain validation."
        dirty={JSON.stringify(draft) !== JSON.stringify(EMPTY_DRAFT)}
        onSubmit={handleSubmit}
        create={createAcmeDomainValidation}
      >
        {(pending) => {
          const handleChange = (changes: Partial<ValidationDraft>) => {
            if (!pending) setDraft((current) => ({ ...current, ...changes }));
          };
          return (
            <SpaceBetween size="l">
              <Container header={<Header variant="h2">Domain</Header>}>
                <FormField
                  label="Domain name"
                  constraintText="Enter a lowercase domain name."
                  errorText={tried && missingDomain ? 'Enter a domain name.' : undefined}
                >
                  <Input
                    value={domain}
                    readOnly={pending}
                    autoComplete={false}
                    spellcheck={false}
                    onChange={({ detail }) => handleChange({ domain: detail.value })}
                  />
                </FormField>
              </Container>
              <Container header={<Header variant="h2">DNS settings</Header>}>
                <DnsFields
                  value={dns}
                  connection={connection}
                  onChange={(changes) => handleChange({ dns: { ...dns, ...changes } })}
                />
              </Container>
              <TagsField
                rows={draft.tags}
                numberRemoveButtons
                errors={tried ? tags.errors : undefined}
                readOnly={pending}
                onChange={(rows) => handleChange({ tags: rows })}
              />
            </SpaceBetween>
          );
        }}
      </ScopedCreateForm>
    </ContentLayout>
  );
}
