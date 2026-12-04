import type {
  CreateRepositoryCommandInput,
  EncryptionType,
  ImageTagMutability,
  ImageTagMutabilityExclusionFilter,
} from '@aws-sdk/client-ecr';

import type { KmsKeyChoice } from '../../components/kms-key-choices';
import { checkTagRows, type TagRow } from '../../lib/tag-rows';
import { isRepositoryName } from './paths';

export const NAME_RULE =
  '2 to 256 characters. Lower-case letters and digits, with . _ __ or hyphens between them, and / between parts.';
export const FILTER_RULE = '1 to 128 characters. Letters, digits and . _ - only; * stands for any characters.';
export const MAX_EXCLUSION_FILTERS = 5;
export const MAX_RESOURCE_TAGS = 50;
export const RESOURCE_TAG_RULES = { awsPrefix: true, lengths: true, blankRows: true };

export interface RepositorySettings {
  mutability: ImageTagMutability;
  filters: readonly string[];
  scanOnPush: boolean;
  tags: readonly TagRow[];
}

export interface RepositoryEncryption {
  encryptionType: EncryptionType;
  kmsKey: KmsKeyChoice | undefined;
}

export interface RepositoryForm extends RepositorySettings, RepositoryEncryption {
  name: string;
}

export const initialRepositoryForm: RepositoryForm = {
  name: '',
  mutability: 'MUTABLE',
  filters: [],
  scanOnPush: false,
  encryptionType: 'AES256',
  kmsKey: undefined,
  tags: [],
};

export function checkRepositoryName(name: string): string | undefined {
  if (name === '') return 'Enter a name.';
  if (name.length < 2 || name.length > 256) return 'Use 2 to 256 characters.';
  if (!isRepositoryName(name))
    return 'Use lower-case letters and digits, with . _ __ or hyphens between them, and / between parts.';
  return undefined;
}

export function checkExclusionFilter(filter: string): string | undefined {
  if (filter.length < 1 || filter.length > 128) return 'Use 1 to 128 characters.';
  if (/[^0-9a-zA-Z._*-]/.test(filter)) return 'Use only letters, digits, periods, underscores, hyphens and asterisks.';
  return undefined;
}

export function hasExclusions(mutability: ImageTagMutability): boolean {
  return mutability === 'MUTABLE_WITH_EXCLUSION' || mutability === 'IMMUTABLE_WITH_EXCLUSION';
}

export function addExclusionFilter(filters: readonly string[]): readonly string[] {
  return filters.length >= MAX_EXCLUSION_FILTERS ? filters : [...filters, ''];
}

export function withMutability<T extends RepositorySettings>(form: T, mutability: ImageTagMutability): T {
  return { ...form, mutability, filters: hasExclusions(mutability) ? form.filters : [] };
}

export function withEncryptionType<T extends RepositoryEncryption>(form: T, encryptionType: EncryptionType): T {
  return { ...form, encryptionType, kmsKey: encryptionType === 'AES256' ? undefined : form.kmsKey };
}

export function checkRepositorySettings({ mutability, filters, tags }: RepositorySettings) {
  const filterErrors = hasExclusions(mutability) ? filters.map(checkExclusionFilter) : [];
  const tagCheck = checkTagRows(tags, undefined, RESOURCE_TAG_RULES);
  return { filterErrors, tagCheck };
}

export function exclusionFilterInputs(
  mutability: ImageTagMutability,
  filters: readonly string[],
): ImageTagMutabilityExclusionFilter[] | undefined {
  if (!hasExclusions(mutability) || filters.length === 0) return undefined;
  return filters.map((filter) => ({ filterType: 'WILDCARD', filter }));
}

export function createRepositoryInput(form: RepositoryForm): CreateRepositoryCommandInput {
  const filters = exclusionFilterInputs(form.mutability, form.filters);
  const kmsKey = form.encryptionType === 'AES256' ? undefined : form.kmsKey?.arn;
  return {
    repositoryName: form.name,
    imageTagMutability: form.mutability,
    ...(filters === undefined ? {} : { imageTagMutabilityExclusionFilters: filters }),
    imageScanningConfiguration: { scanOnPush: form.scanOnPush },
    encryptionConfiguration: {
      encryptionType: form.encryptionType,
      ...(kmsKey === undefined ? {} : { kmsKey }),
    },
    ...(form.tags.length === 0 ? {} : { tags: form.tags.map(({ key, value }) => ({ Key: key, Value: value })) }),
  };
}

export function repositoryFormDiffers(form: RepositoryForm): boolean {
  return (
    form.name !== initialRepositoryForm.name ||
    form.mutability !== initialRepositoryForm.mutability ||
    form.filters.length !== 0 ||
    form.scanOnPush !== initialRepositoryForm.scanOnPush ||
    form.encryptionType !== initialRepositoryForm.encryptionType ||
    form.kmsKey !== undefined ||
    form.tags.length !== 0
  );
}
