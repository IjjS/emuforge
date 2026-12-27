import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import FormField from '@cloudscape-design/components/form-field';
import Header from '@cloudscape-design/components/header';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Textarea, { type TextareaProps } from '@cloudscape-design/components/textarea';
import { useRef, type CSSProperties } from 'react';

import type { BundleErrors } from './bundle';
import type { CertificateBundle } from './import-api';

const ROWS = 6;

/** Inherited by the text area inside: its text is drawn as discs, and its line breaks stay as pasted. */
const MASKED: CSSProperties = { WebkitTextSecurity: 'disc' } as CSSProperties;

function PrivateKeyField({
  value,
  error,
  onChange,
}: {
  value: string;
  error: string | undefined;
  onChange: (value: string) => void;
}) {
  const field = useRef<TextareaProps.Ref>(null);
  const lines = value.trimEnd().split('\n').length;
  return (
    <SpaceBetween size="xs">
      <FormField
        label="Private key"
        description="Paste the matching unencrypted private key in PEM format. Its characters stay hidden."
        constraintText={value === '' ? undefined : `Lines entered: ${String(lines)}`}
        errorText={error}
        stretch
      >
        <div style={MASKED}>
          <Textarea
            ref={field}
            value={value}
            rows={ROWS}
            autoComplete={false}
            spellcheck={false}
            ariaRequired
            onChange={({ detail }) => onChange(detail.value)}
          />
        </div>
      </FormField>
      <Button
        formAction="none"
        disabled={value === ''}
        onClick={() => {
          onChange('');
          field.current?.focus();
        }}
      >
        Clear private key
      </Button>
    </SpaceBetween>
  );
}

/** The three parts of a PEM bundle, always entered afresh. */
export function BundleFields({
  bundle,
  errors,
  onChange,
}: {
  bundle: CertificateBundle;
  errors: BundleErrors | undefined;
  onChange: (changes: Partial<CertificateBundle>) => void;
}) {
  return (
    <Container header={<Header variant="h2">Certificate and private key</Header>}>
      <SpaceBetween size="l">
        <FormField
          label="Certificate body"
          description={
            <>
              Paste the certificate in PEM format, from <Box variant="code">-----BEGIN CERTIFICATE-----</Box> on.
            </>
          }
          errorText={errors?.certificate}
          stretch
        >
          <Textarea
            value={bundle.certificate}
            rows={ROWS}
            autoComplete={false}
            spellcheck={false}
            ariaRequired
            onChange={({ detail }) => onChange({ certificate: detail.value })}
          />
        </FormField>
        <PrivateKeyField
          value={bundle.privateKey}
          error={errors?.privateKey}
          onChange={(privateKey) => onChange({ privateKey })}
        />
        <FormField
          label="Certificate chain - optional"
          description="Paste the issuing certificates in PEM format. A blank chain is left out of the request."
          stretch
        >
          <Textarea
            value={bundle.chain}
            rows={ROWS}
            autoComplete={false}
            spellcheck={false}
            onChange={({ detail }) => onChange({ chain: detail.value })}
          />
        </FormField>
      </SpaceBetween>
    </Container>
  );
}
