import { expect, it } from 'vitest';

import { checkV2StageTags, V2_STAGE_NAME_RULE, v2StageNameError } from './v2-stage-form';

it.each(['$default', 'Dev-01_test'])('accepts %j as a stage name', (name) => {
  expect(v2StageNameError(name)).toBeUndefined();
});

it.each(['', 'two words', 'dev.', '$another'])('rejects %j with the stage name rule', (name) => {
  expect(v2StageNameError(name)).toBe(V2_STAGE_NAME_RULE);
});

it.each([
  [{ key: 'owner', value: 'second' }, undefined, 'This key is already used.'],
  [{ key: 'aws:owner', value: '' }, undefined, 'A key cannot begin with “aws:”.'],
  [{ key: 'k'.repeat(129), value: '' }, undefined, 'A key can have up to 128 characters.'],
  [{ key: 'purpose', value: 'v'.repeat(257) }, 'A value can have up to 256 characters.', undefined],
])('flags an invalid tag row %j while keeping a valid empty value', (row, valueError, keyError) => {
  const valid = { key: 'owner', value: '' };
  expect(checkV2StageTags([valid, row])).toEqual({
    firstInvalid: 1,
    errors: [undefined, keyError],
    valueErrors: [undefined, valueError],
    tags: [valid],
  });
});
