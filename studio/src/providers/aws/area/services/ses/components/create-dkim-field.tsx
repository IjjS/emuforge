import type { DkimSigningKeyLength } from '@aws-sdk/client-sesv2';
import FormField from '@cloudscape-design/components/form-field';
import Select from '@cloudscape-design/components/select';

import { identityKind } from '../create-form';

const KEY_LENGTHS = [
  {
    label: 'Chosen by the emulator',
    value: '',
    description: 'Leave the signing key length out of the request.',
  },
  { label: '1024 bits', value: 'RSA_1024_BIT', description: 'Request a 1024-bit DKIM key.' },
  { label: '2048 bits', value: 'RSA_2048_BIT', description: 'Request a 2048-bit DKIM key.' },
] as const;

const LOCK_TEXT = {
  empty: 'Enter a domain first.',
  email: 'DKIM key length is available for domains only.',
  domain: undefined,
};

export function CreateDkimField({
  name,
  value,
  pending,
  onChange,
}: {
  name: string;
  value: DkimSigningKeyLength | undefined;
  pending: boolean;
  onChange: (keyLength: DkimSigningKeyLength | undefined) => void;
}) {
  const kind = identityKind(name);
  const selected = KEY_LENGTHS.find((option) => option.value === (value ?? '')) ?? KEY_LENGTHS[0];
  return (
    <FormField label="DKIM key length" description={LOCK_TEXT[kind]}>
      <Select
        selectedOption={selected}
        options={KEY_LENGTHS}
        disabled={kind !== 'domain' || pending}
        onChange={({ detail }) => {
          const choice = KEY_LENGTHS.find((option) => option.value === detail.selectedOption.value);
          if (choice !== undefined) onChange(choice.value === '' ? undefined : choice.value);
        }}
      />
    </FormField>
  );
}
