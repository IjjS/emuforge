import { expect, it } from 'vitest';

import {
  addExclusionFilter,
  checkExclusionFilter,
  checkRepositoryName,
  createRepositoryInput,
  initialRepositoryForm,
  repositoryFormDiffers,
  withEncryptionType,
  withMutability,
  type RepositoryForm,
} from './repository-form';

const form = initialRepositoryForm;
const kmsKey = {
  id: 'key-id',
  arn: 'arn:aws:kms:us-east-1:000000000000:key/key-id',
  aliases: [],
};

it('opens with the default choices and no input rows', () => {
  expect(form).toEqual({
    name: '',
    mutability: 'MUTABLE',
    filters: [],
    scanOnPush: false,
    encryptionType: 'AES256',
    kmsKey: undefined,
    tags: [],
  });
});

it.each(['ab', 'team/app', 'p1.dots_and-dash', 'p1__x', '9p1--x', 'a'.repeat(256)])('accepts the name %s', (name) => {
  expect(checkRepositoryName(name)).toBeUndefined();
});

it.each([
  ['', /^Enter a name\.$/],
  ['a', /2 to 256 characters/],
  ['a'.repeat(257), /2 to 256 characters/],
  ['Team/app', /lower-case letters and digits/],
  ['team//app', /between parts/],
])('describes the rule that the name %s fails', (name, message) => {
  expect(checkRepositoryName(name)).toMatch(message);
});

it.each(['dev-*', 'A.b_c-*', '***', 'a'.repeat(128)])('accepts the filter %s', (filter) => {
  expect(checkExclusionFilter(filter)).toBeUndefined();
});

it.each([
  ['', /1 to 128 characters/],
  ['a'.repeat(129), /1 to 128 characters/],
  ['a b', /letters, digits, periods, underscores, hyphens and asterisks/],
  ['a/b', /letters, digits, periods, underscores, hyphens and asterisks/],
  ['a?', /letters, digits, periods, underscores, hyphens and asterisks/],
  ['é', /letters, digits, periods, underscores, hyphens and asterisks/],
])('describes the rule that the filter %s fails', (filter, message) => {
  expect(checkExclusionFilter(filter)).toMatch(message);
});

it('adds only through the fifth filter row', () => {
  const four = ['a', 'b', 'c', 'd'];
  const five = addExclusionFilter(four);

  expect(five).toEqual([...four, '']);
  expect(addExclusionFilter(five)).toEqual(five);
});

it('keeps rows between choices with exclusions and clears them when exclusions are turned off', () => {
  const values = { ...withMutability(form, 'MUTABLE_WITH_EXCLUSION'), filters: ['dev-*'] };

  expect(withMutability(values, 'IMMUTABLE_WITH_EXCLUSION').filters).toEqual(['dev-*']);
  expect(withMutability(values, 'IMMUTABLE').filters).toEqual([]);
});

it('clears the chosen key and sends AES-256 alone, as for the default, when switching from KMS', () => {
  const values = withEncryptionType({ ...withEncryptionType(form, 'KMS'), kmsKey }, 'AES256');

  expect(values.kmsKey).toBeUndefined();
  expect(createRepositoryInput({ ...values, name: 'ab' })).toStrictEqual(
    createRepositoryInput({ ...form, name: 'ab' }),
  );
  expect(createRepositoryInput(values).encryptionConfiguration).toStrictEqual({ encryptionType: 'AES256' });
});

it('sends exactly the ordinary named form and its default choices', () => {
  expect(createRepositoryInput({ ...form, name: 'ab' })).toStrictEqual({
    repositoryName: 'ab',
    imageTagMutability: 'MUTABLE',
    imageScanningConfiguration: { scanOnPush: false },
    encryptionConfiguration: { encryptionType: 'AES256' },
  });
});

it('sends the wildcard filters in order and omits the member when there are no rows', () => {
  const values = withMutability(form, 'IMMUTABLE_WITH_EXCLUSION');
  expect(createRepositoryInput({ ...values, filters: ['dev-*', 'rc.1'] })).toMatchObject({
    imageTagMutability: 'IMMUTABLE_WITH_EXCLUSION',
    imageTagMutabilityExclusionFilters: [
      { filterType: 'WILDCARD', filter: 'dev-*' },
      { filterType: 'WILDCARD', filter: 'rc.1' },
    ],
  });
  expect(createRepositoryInput(values)).not.toHaveProperty('imageTagMutabilityExclusionFilters');
});

it('sends the selected KMS key by ARN and omits it when chosen by the emulator', () => {
  const values = withEncryptionType(form, 'KMS');
  expect(createRepositoryInput({ ...values, kmsKey }).encryptionConfiguration).toStrictEqual({
    encryptionType: 'KMS',
    kmsKey: kmsKey.arn,
  });
  expect(createRepositoryInput(values).encryptionConfiguration).toStrictEqual({ encryptionType: 'KMS' });
});

it('sends the tag rows in order and keeps an empty value', () => {
  expect(
    createRepositoryInput({
      ...form,
      tags: [
        { key: 'z', value: 'dev' },
        { key: 'a', value: '' },
      ],
    }).tags,
  ).toEqual([
    { Key: 'z', Value: 'dev' },
    { Key: 'a', Value: '' },
  ]);
});

it('stops differing when the entered value is removed', () => {
  expect(repositoryFormDiffers(form)).toBe(false);
  const typed = { ...form, name: 'team/app' };
  expect(repositoryFormDiffers(typed)).toBe(true);
  expect(repositoryFormDiffers({ ...typed, name: '' })).toBe(false);
});

it.each<Partial<RepositoryForm>>([
  { mutability: 'IMMUTABLE' },
  { filters: [''] },
  { scanOnPush: true },
  { encryptionType: 'KMS' },
  { kmsKey },
  { tags: [{ key: '', value: '' }] },
])('detects a changed choice or row: %o', (changes) => {
  expect(repositoryFormDiffers({ ...form, ...changes })).toBe(true);
});
