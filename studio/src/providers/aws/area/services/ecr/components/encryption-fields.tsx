import Container from '@cloudscape-design/components/container';
import FormField from '@cloudscape-design/components/form-field';
import Header from '@cloudscape-design/components/header';
import RadioGroup from '@cloudscape-design/components/radio-group';
import SpaceBetween from '@cloudscape-design/components/space-between';
import type { EncryptionType } from '@aws-sdk/client-ecr';

import { ChoiceSelect } from '../../../components/choice-select';
import type { AreaConnection } from '../../../components/emulator-line';
import { kmsKeyChoices } from '../../../components/kms-key-choices';
import { encryptionText } from '../format';
import { withEncryptionType, type RepositoryEncryption } from '../repository-form';

const ENCRYPTION_TYPES: readonly EncryptionType[] = ['AES256', 'KMS', 'KMS_DSSE'];
const KEY_DESCRIPTION = "It reports the key it used on the repository's page when it names one.";

interface EncryptionFieldsProps {
  encryption: RepositoryEncryption;
  onChange: (encryption: RepositoryEncryption) => void;
  connection: AreaConnection;
  disabled?: boolean;
}

export function EncryptionFields({ encryption, onChange, connection, disabled = false }: EncryptionFieldsProps) {
  return (
    <Container header={<Header variant="h2">Encryption</Header>}>
      <SpaceBetween size="l">
        <FormField label="Encryption type">
          <RadioGroup
            value={encryption.encryptionType}
            items={ENCRYPTION_TYPES.map((value) => ({
              value,
              label: encryptionText(value),
              description: `The emulator stores the type as ${value}.${value === 'AES256' ? '' : ` ${KEY_DESCRIPTION}`}`,
              disabled,
            }))}
            onChange={({ detail }) => onChange(withEncryptionType(encryption, detail.value as EncryptionType))}
          />
        </FormField>
        {encryption.encryptionType !== 'AES256' && (
          <fieldset disabled={disabled} style={{ border: 0, margin: 0, padding: 0, minInlineSize: 0 }}>
            <FormField label="KMS key">
              <ChoiceSelect
                source={kmsKeyChoices(connection.engineOrigin, { spec: 'SYMMETRIC_DEFAULT' })}
                connection={connection}
                things="KMS keys"
                ariaLabel="KMS key"
                fixed="Chosen by the emulator"
                fixedDescription="No key is sent."
                value={encryption.kmsKey}
                onChange={(kmsKey) => onChange({ ...encryption, kmsKey })}
              />
            </FormField>
          </fieldset>
        )}
      </SpaceBetween>
    </Container>
  );
}
