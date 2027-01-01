import type { DeliveryStreamEncryptionConfigurationInput, KeyType } from '@aws-sdk/client-firehose';

import type { KmsKeyChoice } from '../../../components/kms-key-choices';
import type { StreamDescription } from '../requests/streams';

/** What the encryption fields hold. The chosen key stays while another key type is selected, and is not sent then. */
export interface EncryptionDraft {
  /** `undefined` while nothing is chosen: a new stream is then created without stream encryption. */
  keyType: KeyType | undefined;
  key: KmsKeyChoice | undefined;
}

export const NO_ENCRYPTION: EncryptionDraft = { keyType: undefined, key: undefined };

/** The key in use. A stream that is not encrypted starts empty, since the key it still names is the last one it had. */
export function currentEncryption(stream: StreamDescription | undefined): EncryptionDraft {
  const { Status, KeyType: keyType, KeyARN: arn } = stream?.DeliveryStreamEncryptionConfiguration ?? {};
  if (Status !== 'ENABLED') return NO_ENCRYPTION;
  return { keyType, key: arn === undefined ? undefined : { id: arn.split('/').at(-1) ?? arn, arn, aliases: [] } };
}

/** The message of the key field, when the draft lacks the key its type needs. */
export function encryptionKeyError({ keyType, key }: EncryptionDraft): string | undefined {
  return keyType === 'CUSTOMER_MANAGED_CMK' && key === undefined ? 'Choose a KMS key.' : undefined;
}

/** The request's encryption member, for a create and for a start alike. `undefined` when nothing is chosen. */
export function encryptionInput({
  keyType,
  key,
}: EncryptionDraft): DeliveryStreamEncryptionConfigurationInput | undefined {
  if (keyType === undefined) return undefined;
  return keyType === 'CUSTOMER_MANAGED_CMK' && key !== undefined
    ? { KeyType: keyType, KeyARN: key.arn }
    : { KeyType: keyType };
}

export function sameEncryption(one: EncryptionDraft, other: EncryptionDraft): boolean {
  const [a, b] = [encryptionInput(one), encryptionInput(other)];
  return a?.KeyType === b?.KeyType && a?.KeyARN === b?.KeyARN;
}
