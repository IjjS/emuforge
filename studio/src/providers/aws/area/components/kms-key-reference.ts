import type { KmsKeyChoice } from './kms-key-choices';

/** Alias ARNs identify aliases in the key's own partition, region and account. */
export function matchesKmsKeyReference(key: KmsKeyChoice, reference: string): boolean {
  if (reference === key.id || reference === key.arn || key.aliases.includes(reference)) return true;
  const namespace = /^(arn:[^:]+:kms:[^:]+:[^:]+:)key\//.exec(key.arn)?.[1];
  return namespace !== undefined && key.aliases.some((alias) => reference === namespace + alias);
}
