import { expect, it } from 'vitest';

import { apiFormChanged, apiNameError, checkApiTags, initialApiForm, newApi } from './api-form';

it.each([
  ['REST', 512],
  ['HTTP', 128],
] as const)('validates %s names against the kind’s length rule', (kind, limit) => {
  const rule = `1 to ${limit} characters.`;
  expect(apiNameError('', kind)).toBe(rule);
  expect(apiNameError('x'.repeat(limit + 1), kind)).toBe(rule);
  expect(apiNameError('x'.repeat(limit), kind)).toBeUndefined();
});

it('detects changes to each field and treats a restored value as unchanged', () => {
  const form = { ...initialApiForm };
  expect(apiFormChanged(form)).toBe(false);
  expect(apiFormChanged({ ...form, kind: 'REST' })).toBe(true);
  expect(apiFormChanged({ ...form, description: 'Local description' })).toBe(true);
  expect(apiFormChanged({ ...form, endpointType: 'PRIVATE' })).toBe(true);
  expect(apiFormChanged({ ...form, defaultStage: 'skip' })).toBe(true);
  form.name = 'local API';
  expect(apiFormChanged(form)).toBe(true);
  form.name = '';
  expect(apiFormChanged(form)).toBe(false);
});

it.each([
  [{ key: 'owner', value: 'second' }, undefined, 'This key is already used.'],
  [{ key: 'aws:owner', value: '' }, undefined, 'A key cannot begin with “aws:”.'],
  [{ key: 'k'.repeat(129), value: '' }, undefined, 'A key can have up to 128 characters.'],
  [{ key: 'purpose', value: 'v'.repeat(257) }, 'A value can have up to 256 characters.', undefined],
])('flags an invalid tag row %j while keeping a valid empty value', (row, valueError, keyError) => {
  const valid = { key: 'owner', value: '' };
  expect(checkApiTags([valid, row])).toEqual({
    firstInvalid: 1,
    errors: [undefined, keyError],
    valueErrors: [undefined, valueError],
    tags: [valid],
  });
});

it('drops the REST source from the HTTP request while retaining the tags', () => {
  const tags = { owner: '' };
  const form = {
    ...initialApiForm,
    name: 'new-api',
    source: {
      id: 'original',
      name: 'Original',
      kind: 'REST' as const,
      description: undefined,
      createdDate: undefined,
      endpointTypes: [],
    },
    tags: [{ key: 'owner', value: '' }],
  };
  expect(newApi(form, 'REST', tags)).toMatchObject({ cloneFrom: 'original', tags });
  expect(newApi({ ...form, kind: 'HTTP' }, 'HTTP', tags)).toStrictEqual({
    kind: 'HTTP',
    name: 'new-api',
    description: '',
    defaultStage: 'create',
    tags,
  });
});
