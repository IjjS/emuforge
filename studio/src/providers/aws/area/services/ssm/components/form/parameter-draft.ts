import type { ParameterMetadata, ParameterType, PutParameterCommandInput } from '@aws-sdk/client-ssm';

import type { KmsKeyChoice } from '../../../../components/kms-key-choices';
import type { TagRow } from '../../../../lib/tag-rows';
import type { ImageChoice } from '../../image-choices';

export const TIERS = ['Standard', 'Advanced', 'Intelligent-Tiering'] as const;
export type ParameterTier = (typeof TIERS)[number];

export const DATA_TYPES = ['text', 'aws:ec2:image'] as const;
export type ParameterDataType = (typeof DATA_TYPES)[number];

/** The key an AWS managed parameter reports when it has none of its own; "Default key" sends it on an edit. */
export const DEFAULT_KEY = 'alias/aws/ssm';

export interface ParameterDraft {
  name: string;
  type: ParameterType;
  value: string;
  description: string;
  tier: ParameterTier;
  pattern: string;
  policies: string;
  dataType: ParameterDataType;
  image: ImageChoice | undefined;
  tags: TagRow[];
}

/** The most characters a value takes: 4096 on Standard, 8192 on Advanced and Intelligent-Tiering. */
export function valueLimit(tier: ParameterTier): number {
  return tier === 'Standard' ? 4096 : 8192;
}

/** The policies are offered on Advanced and on Intelligent-Tiering, not on Standard. */
export function takesPolicies(tier: ParameterTier): boolean {
  return tier !== 'Standard';
}

/** A name with a space, or one that begins `aws` or `ssm` in any case once one leading `/` is set aside. */
export function nameRefused(name: string): boolean {
  return /\s/.test(name) || /^(aws|ssm)/i.test(name.replace(/^\//, ''));
}

/** Whether a key as a parameter reports it is one of the listed keys. */
export function isKey(choice: KmsKeyChoice, reported: string): boolean {
  return choice.arn === reported || choice.id === reported || choice.aliases.includes(reported);
}

/** The key a parameter starts on: none (the default key) or the reported key's id until the list says more. */
export function startKeyOf(metadata: ParameterMetadata | undefined): string | undefined {
  const reported = metadata?.KeyId;
  return metadata?.Type !== 'SecureString' || reported === undefined || reported === '' || reported === DEFAULT_KEY
    ? undefined
    : reported;
}

export function policyObjects(text: string): string {
  const result: unknown = JSON.parse(text);
  if (
    !Array.isArray(result) ||
    !result.every((item: unknown) => item !== null && typeof item === 'object' && !Array.isArray(item))
  ) {
    throw new Error('Enter a JSON array of policy objects.');
  }
  return JSON.stringify(result);
}

function metadataPolicies(metadata: ParameterMetadata): string {
  const policies = metadata.Policies?.map(({ PolicyText }) => PolicyText ?? 'null') ?? [];
  return policies.length ? `[${policies.join(',')}]` : '';
}

function startTier(metadata: ParameterMetadata | undefined): ParameterTier {
  return TIERS.find((tier) => tier === metadata?.Tier) ?? 'Standard';
}

export function initialDraft(name: string, metadata?: ParameterMetadata): ParameterDraft {
  const policies = metadata ? metadataPolicies(metadata) : '';
  let formatted = policies;
  try {
    if (policies) formatted = JSON.stringify(JSON.parse(policies), null, 2);
  } catch {
    // Keep the returned text visible so the user can correct it.
  }
  return {
    name,
    type: metadata?.Type ?? 'String',
    value: '',
    description: metadata?.Description ?? '',
    tier: startTier(metadata),
    pattern: metadata?.AllowedPattern ?? '',
    policies: formatted,
    dataType: 'text',
    image: undefined,
    tags: [],
  };
}

/** The key a form sends: its ARN, or none for "Default key". */
export function createInput(
  draft: ParameterDraft,
  key: KmsKeyChoice | undefined,
  policies: string | undefined,
  tags: readonly TagRow[],
): PutParameterCommandInput {
  const image = draft.type === 'String' && draft.dataType === 'aws:ec2:image' ? draft.image : undefined;
  return {
    Name: draft.name,
    Value: image?.id ?? draft.value,
    Type: draft.type,
    Tier: draft.tier,
    Description: draft.description || undefined,
    KeyId: draft.type === 'SecureString' ? key?.arn : undefined,
    AllowedPattern: draft.pattern || undefined,
    Policies: takesPolicies(draft.tier) ? policies : undefined,
    ...(draft.type === 'String' && draft.dataType !== 'text' ? { DataType: draft.dataType } : {}),
    ...(tags.length > 0 ? { Tags: tags.map(({ key: Key, value: Value }) => ({ Key, Value })) } : {}),
    Overwrite: false,
  };
}

/** What the developer picked for the key of an edit: a key, or `undefined` for "Default key". */
export interface KeyPick {
  choice: KmsKeyChoice | undefined;
}

/**
 * The save of an edit: `Name`, `Value` and `Overwrite`, and of the other members only those that differ from what the
 * form started on. A member left out keeps its value. `Type`, `DataType` and `Tags` are never sent.
 */
export function editInput(
  name: string,
  value: string,
  changes: Partial<ParameterDraft>,
  keyPick: KeyPick | undefined,
  policies: string | undefined,
): PutParameterCommandInput {
  return {
    Name: name,
    Value: value,
    Overwrite: true,
    ...(changes.description === undefined ? {} : { Description: changes.description }),
    ...(changes.pattern === undefined ? {} : { AllowedPattern: changes.pattern }),
    ...(changes.tier === undefined ? {} : { Tier: changes.tier }),
    ...(keyPick === undefined ? {} : { KeyId: keyPick.choice?.arn ?? DEFAULT_KEY }),
    ...(changes.policies === undefined ? {} : { Policies: policies ?? '[]' }),
  };
}
