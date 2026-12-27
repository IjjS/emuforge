import type { AcmeContact, PublicKeyAlgorithm } from '@aws-sdk/client-acm';
import Checkbox from '@cloudscape-design/components/checkbox';
import FormField from '@cloudscape-design/components/form-field';
import RadioGroup from '@cloudscape-design/components/radio-group';
import SpaceBetween from '@cloudscape-design/components/space-between';

const CONTACTS: readonly AcmeContact[] = ['REQUIRED', 'NOT_REQUIRED'];
const ALGORITHMS: readonly PublicKeyAlgorithm[] = ['RSA_2048', 'EC_prime256v1', 'EC_secp384r1'];

interface ContactFieldProps {
  label: string;
  /** The choice that sends nothing: "Omit" on a new endpoint, the endpoint's own contact on a held one. */
  unsent: { label: string; description: string };
  /** The contact to send, or `undefined` to send none. */
  value: AcmeContact | undefined;
  readOnly: boolean;
  onChange: (value: AcmeContact | undefined) => void;
}

/** Whether an account needs a contact, each choice shown with what it sends. */
export function ContactField({ label, unsent, value, readOnly, onChange }: ContactFieldProps) {
  return (
    <FormField label={label}>
      <RadioGroup
        value={value ?? ''}
        readOnly={readOnly}
        items={[
          { value: '', ...unsent },
          ...CONTACTS.filter((contact) => contact !== unsent.label).map((contact) => ({
            value: contact,
            label: contact,
            description: `Send ${contact} as the contact requirement.`,
          })),
        ]}
        onChange={({ detail }) => onChange(CONTACTS.find((contact) => contact === detail.value))}
      />
    </FormField>
  );
}

interface KeyAlgorithmsFieldProps {
  label: string;
  value: readonly PublicKeyAlgorithm[];
  /** What the selection as a whole sends. */
  outcome: string;
  readOnly: boolean;
  onChange: (value: PublicKeyAlgorithm[]) => void;
}

/** The key algorithms the endpoint allows, in the order of the API whatever order they are chosen in. */
export function KeyAlgorithmsField({ label, value, outcome, readOnly, onChange }: KeyAlgorithmsFieldProps) {
  return (
    <FormField label={label} constraintText={outcome}>
      <SpaceBetween size="xs">
        {ALGORITHMS.map((algorithm) => (
          <Checkbox
            key={algorithm}
            checked={value.includes(algorithm)}
            readOnly={readOnly}
            description={`Add ${algorithm} to the allowed key algorithms sent.`}
            onChange={({ detail }) =>
              onChange(ALGORITHMS.filter((each) => (each === algorithm ? detail.checked : value.includes(each))))
            }
          >
            {algorithm}
          </Checkbox>
        ))}
      </SpaceBetween>
    </FormField>
  );
}
