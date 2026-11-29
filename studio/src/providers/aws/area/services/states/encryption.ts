import type { KmsKeyChoice } from '../../components/kms-key-choices';
import type { CustomerKey } from './create-api';
import { reusePeriodError, reusePeriodSeconds } from './format';

// A state machine's encryption as the forms hold it (issue 86, requirement "The forms", S2 and S4): the type, the key
// chosen and the reuse period as typed; its messages, and what a create sends of it.

export type EncryptionType = 'AWS_OWNED_KEY' | 'CUSTOMER_MANAGED_KMS_KEY';

/** What the encryption field holds. */
export interface EncryptionValue {
  type: EncryptionType;
  key: KmsKeyChoice | undefined;
  reusePeriod: string;
}

/** "AWS owned key", the form's first choice. */
export const AWS_OWNED: EncryptionValue = { type: 'AWS_OWNED_KEY', key: undefined, reusePeriod: '' };

/** The key's and the reuse period's messages; none for an AWS owned key. */
export interface EncryptionErrors {
  key?: string;
  reusePeriod?: string;
}

export function encryptionErrors(value: EncryptionValue): EncryptionErrors {
  if (value.type !== 'CUSTOMER_MANAGED_KMS_KEY') return {};
  const errors: EncryptionErrors = {};
  if (value.key === undefined) errors.key = 'Choose a KMS key.';
  const reusePeriod = reusePeriodError(value.reusePeriod);
  if (reusePeriod !== undefined) errors.reusePeriod = reusePeriod;
  return errors;
}

/** The customer managed key a create sends, or none for an AWS owned key. */
export function customerKeyOf(value: EncryptionValue): CustomerKey | undefined {
  if (value.type !== 'CUSTOMER_MANAGED_KMS_KEY' || value.key === undefined) return undefined;
  const seconds = reusePeriodSeconds(value.reusePeriod);
  return seconds === undefined ? { keyArn: value.key.arn } : { keyArn: value.key.arn, reusePeriodSeconds: seconds };
}
