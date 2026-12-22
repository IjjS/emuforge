import type { ImageTagMutability } from '@aws-sdk/client-ecr';

import type { KmsKeyChoice } from '../../components/kms-key-choices';
import type { RoleChoice } from '../../components/role-choices';
import { checkTagRows, type TagRow, type TagRowsCheck } from '../../lib/tag-rows';
import type { CreateTemplateInput, StoredTemplate, UpdateTemplateInput } from './template-api';
import { isTemplatePrefix } from './template-paths';

export const APPLICATIONS = ['REPLICATION', 'PULL_THROUGH_CACHE', 'CREATE_ON_PUSH'] as const;
export const MUTABILITY_MODES: readonly ImageTagMutability[] = [
  'MUTABLE',
  'IMMUTABLE',
  'MUTABLE_WITH_EXCLUSION',
  'IMMUTABLE_WITH_EXCLUSION',
];
export const ENCRYPTION_TYPES = ['AES256', 'KMS'] as const;

export const PREFIX_RULE =
  '1–256 characters. Use ROOT or slash-separated parts of lowercase letters and digits. Within a part, separate runs with a dot, one or two underscores, or one or more hyphens. An ordinary path may end in a slash.';
export const DESCRIPTION_RULE = 'Up to 256 characters.';
export const REPOSITORY_POLICY_RULE = 'Up to 10,240 characters.';
export const LIFECYCLE_POLICY_RULE = 'Up to 30,720 characters.';
export const FILTER_RULE =
  'Use 1–5 filters. Each takes 1–128 letters A–Z or a–z, digits, dots, underscores, hyphens or asterisks.';
export const EDIT_FILTER_RULE =
  'Changing the mode keeps stored filters. You can replace them, but you cannot save an empty filter list.';
export const TAG_LIMIT = 50;
export const FILTER_LIMIT = 5;

export interface TemplateFormValue {
  prefix: string;
  description: string;
  appliedFor: readonly string[];
  imageTagMutability: ImageTagMutability;
  filters: readonly string[];
  encryptionType: (typeof ENCRYPTION_TYPES)[number];
  key: KmsKeyChoice | undefined;
  role: RoleChoice | undefined;
  tags: readonly TagRow[];
  repositoryPolicy: string;
  lifecyclePolicy: string;
}

/** The controls' starting view. Untouched values stay in the emulator when Update omits them. */
export function startingTemplateForm(template?: StoredTemplate): TemplateFormValue {
  const keyArn = template?.encryptionConfiguration?.kmsKey;
  const roleArn = template?.customRoleArn;
  return {
    prefix: template?.prefix ?? '',
    description: template?.description ?? '',
    appliedFor: template?.appliedFor ?? [],
    imageTagMutability: template?.imageTagMutability ?? 'MUTABLE',
    filters: (template?.imageTagMutabilityExclusionFilters ?? []).map(({ filter }) => filter ?? ''),
    encryptionType: template?.encryptionConfiguration?.encryptionType === 'KMS' ? 'KMS' : 'AES256',
    key:
      template?.encryptionConfiguration?.encryptionType === 'KMS' && keyArn
        ? { arn: keyArn, id: keyArn, aliases: [] }
        : undefined,
    role: roleArn ? { arn: roleArn, name: roleArn } : undefined,
    tags: (template?.resourceTags ?? []).map(({ Key, Value }) => ({ key: Key ?? '', value: Value ?? '' })),
    repositoryPolicy: template?.repositoryPolicy ?? '',
    lifecyclePolicy: template?.lifecyclePolicy ?? '',
  };
}

function sameRows<T>(a: readonly T[], b: readonly T[], same: (left: T, right: T) => boolean): boolean {
  return (
    a.length === b.length &&
    a.every((row, index) => {
      const other = b[index];
      return other !== undefined && same(row, other);
    })
  );
}

const sameText = (a: string, b: string) => a === b;

function sameTags(a: TemplateFormValue, b: TemplateFormValue): boolean {
  return sameRows(a.tags, b.tags, (left, right) => left.key === right.key && left.value === right.value);
}

function selectedApplications(value: TemplateFormValue): (typeof APPLICATIONS)[number][] {
  return APPLICATIONS.filter((application) => value.appliedFor.includes(application));
}

function filtersToSend(
  value: TemplateFormValue,
): NonNullable<UpdateTemplateInput['imageTagMutabilityExclusionFilters']> {
  return value.filters.map((filter) => ({ filter, filterType: 'WILDCARD' }));
}

function tagsToSend(value: TemplateFormValue): NonNullable<UpdateTemplateInput['resourceTags']> {
  return value.tags.map(({ key, value: tagValue }) => ({ Key: key, Value: tagValue }));
}

function encryptionToSend(value: TemplateFormValue): NonNullable<UpdateTemplateInput['encryptionConfiguration']> {
  return {
    encryptionType: value.encryptionType,
    ...(value.encryptionType === 'KMS' && value.key !== undefined && { kmsKey: value.key.arn }),
  };
}

export function withTemplateEncryption(
  value: TemplateFormValue,
  start: TemplateFormValue,
  encryptionType: TemplateFormValue['encryptionType'],
): TemplateFormValue {
  return {
    ...value,
    encryptionType,
    key: encryptionType === 'AES256' ? undefined : start.key,
  };
}

export function hasExclusions(mode: ImageTagMutability): boolean {
  return mode === 'MUTABLE_WITH_EXCLUSION' || mode === 'IMMUTABLE_WITH_EXCLUSION';
}

export function createTemplateInput(value: TemplateFormValue): CreateTemplateInput {
  return {
    prefix: value.prefix,
    appliedFor: selectedApplications(value),
    ...(value.description !== '' && { description: value.description }),
    ...(value.imageTagMutability !== 'MUTABLE' && { imageTagMutability: value.imageTagMutability }),
    ...(hasExclusions(value.imageTagMutability) && { imageTagMutabilityExclusionFilters: filtersToSend(value) }),
    ...(value.encryptionType !== 'AES256' && { encryptionConfiguration: encryptionToSend(value) }),
    ...(value.role !== undefined && { customRoleArn: value.role.arn }),
    ...(value.tags.length > 0 && { resourceTags: tagsToSend(value) }),
    ...(value.repositoryPolicy !== '' && { repositoryPolicy: value.repositoryPolicy }),
    ...(value.lifecyclePolicy !== '' && { lifecyclePolicy: value.lifecyclePolicy }),
  };
}

export function updateTemplateChanges(
  value: TemplateFormValue,
  start: TemplateFormValue,
): Omit<UpdateTemplateInput, 'prefix'> {
  const appliedFor = selectedApplications(value);
  const changes: Omit<UpdateTemplateInput, 'prefix'> = {};
  if (value.description !== start.description) changes.description = value.description;
  if (!sameRows(appliedFor, selectedApplications(start), sameText)) changes.appliedFor = appliedFor;
  if (value.imageTagMutability !== start.imageTagMutability) changes.imageTagMutability = value.imageTagMutability;
  if (!sameRows(value.filters, start.filters, sameText))
    changes.imageTagMutabilityExclusionFilters = filtersToSend(value);
  if (value.encryptionType !== start.encryptionType || value.key?.arn !== start.key?.arn) {
    changes.encryptionConfiguration = encryptionToSend(value);
  }
  if (value.role?.arn !== start.role?.arn) changes.customRoleArn = value.role?.arn ?? '';
  if (!sameTags(value, start)) changes.resourceTags = tagsToSend(value);
  if (value.repositoryPolicy !== start.repositoryPolicy) changes.repositoryPolicy = value.repositoryPolicy;
  if (value.lifecyclePolicy !== start.lifecyclePolicy) changes.lifecyclePolicy = value.lifecyclePolicy;
  return changes;
}

interface TemplateFormErrors {
  prefix?: string;
  description?: string;
  filterList?: string;
  filters?: (string | undefined)[];
  tags?: TagRowsCheck;
  tagList?: string;
  repositoryPolicy?: string;
  lifecyclePolicy?: string;
}

const FILTER_CHARACTERS = /^[a-zA-Z0-9._*-]+$/;

function filterError(filter: string): string | undefined {
  if (filter.length < 1 || filter.length > 128) return 'Use 1–128 characters.';
  if (!FILTER_CHARACTERS.test(filter))
    return 'Use only letters A–Z or a–z, digits, dots, underscores, hyphens or asterisks.';
  return undefined;
}

const TAG_RULES = { blankRows: true, lengths: true, awsPrefix: true };

export function checkTemplateForm(value: TemplateFormValue, start?: TemplateFormValue): TemplateFormErrors {
  const errors: TemplateFormErrors = {};
  if (start === undefined && !isTemplatePrefix(value.prefix)) {
    errors.prefix =
      value.prefix === '' ? 'Enter a prefix.' : value.prefix.length > 256 ? 'Use 1–256 characters.' : PREFIX_RULE;
  }
  if (value.description !== start?.description && [...value.description].length > 256) {
    errors.description = DESCRIPTION_RULE;
  }
  if (value.repositoryPolicy !== start?.repositoryPolicy && [...value.repositoryPolicy].length > 10_240) {
    errors.repositoryPolicy = REPOSITORY_POLICY_RULE;
  }
  if (value.lifecyclePolicy !== start?.lifecyclePolicy && [...value.lifecyclePolicy].length > 30_720) {
    errors.lifecyclePolicy = LIFECYCLE_POLICY_RULE;
  }

  const filtersChanged = start !== undefined && !sameRows(value.filters, start.filters, sameText);
  const enteringExclusions =
    hasExclusions(value.imageTagMutability) && value.imageTagMutability !== start?.imageTagMutability;
  if (filtersChanged || enteringExclusions) {
    if (value.filters.length === 0) {
      errors.filterList = start?.filters.length
        ? 'Replace the stored filters with at least one filter.'
        : 'Add a filter.';
    } else if (filtersChanged || start === undefined) {
      if (value.filters.length > FILTER_LIMIT) errors.filterList = FILTER_RULE;
      const filters = value.filters.map(filterError);
      if (filters.some((error) => error !== undefined)) errors.filters = filters;
    }
  }

  if (start === undefined || !sameTags(value, start)) {
    if (value.tags.length > TAG_LIMIT) errors.tagList = 'You can add up to 50 tags.';
    const checked = checkTagRows(value.tags, undefined, TAG_RULES);
    if (checked.firstInvalid !== undefined) errors.tags = checked;
  }
  return errors;
}

export type { TemplateFormErrors };
