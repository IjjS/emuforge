const TAG_MUTABILITY = new Map([
  ['MUTABLE', 'Mutable'],
  ['IMMUTABLE', 'Immutable'],
  ['MUTABLE_WITH_EXCLUSION', 'Mutable, with exclusions'],
  ['IMMUTABLE_WITH_EXCLUSION', 'Immutable, with exclusions'],
]);

const ENCRYPTION = new Map([
  ['AES256', 'AES-256'],
  ['KMS', 'KMS'],
  ['KMS_DSSE', 'KMS, dual-layer'],
]);

export function tagMutabilityText(value: string | undefined): string {
  return value === undefined ? '-' : (TAG_MUTABILITY.get(value) ?? value);
}

export function encryptionText(value: string | undefined): string {
  return value === undefined ? '-' : (ENCRYPTION.get(value) ?? value);
}

export function scanOnPushText(value: boolean | undefined): string {
  if (value === undefined) return '-';
  return value ? 'On' : 'Off';
}
