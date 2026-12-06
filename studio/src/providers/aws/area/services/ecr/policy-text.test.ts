import { expect, it } from 'vitest';

import {
  checkLifecyclePolicy,
  checkRepositoryPolicy,
  codePointLength,
  EXAMPLE_LIFECYCLE_POLICY,
  EXAMPLE_REPOSITORY_POLICY,
  layOutLifecyclePolicy,
} from './policy-text';

it.each([
  ['abc', 3],
  ['é', 1],
  ['𝄞', 1],
  ['한글', 2],
] as const)('counts the code points in %j', (text, length) => {
  expect(codePointLength(text)).toBe(length);
});

function documentOfLength(length: number, character = 'x') {
  return `{"x":"${character.repeat(length - 8)}"}`;
}

it.each(['', '  \n'])('requires repository policy text for %j', (text) => {
  expect(checkRepositoryPolicy(text)).toBe('Enter a policy document.');
});

it('allows up to 10,240 code points in a repository policy, including supplementary characters', () => {
  const supplementary = documentOfLength(10240, '𝄞');
  expect(supplementary.length).toBeGreaterThan(10240);
  expect(checkRepositoryPolicy(documentOfLength(10240))).toBeUndefined();
  expect(checkRepositoryPolicy(supplementary)).toBeUndefined();
  expect(checkRepositoryPolicy(documentOfLength(10241))).toBe('The text is longer than 10,240 characters.');
});

it.each(['{', '[]', '"x"', '1'])('rejects repository policy text that is not a JSON object: %j', (text) => {
  expect(checkRepositoryPolicy(text)).toBe('The text is not a JSON object.');
});

it('leaves checking the members of the repository policy to the emulator', () => {
  expect(checkRepositoryPolicy('{}')).toBeUndefined();
});

it('checks the lifecycle policy code point bounds before checking the JSON object', () => {
  expect(checkLifecyclePolicy('')).toBe('Enter a policy document.');
  expect(checkLifecyclePolicy(documentOfLength(99))).toBe('The text is shorter than 100 characters.');
  expect(checkLifecyclePolicy(documentOfLength(100))).toBeUndefined();
  expect(checkLifecyclePolicy(documentOfLength(30720))).toBeUndefined();
  expect(checkLifecyclePolicy(documentOfLength(30721))).toBe('The text is longer than 30,720 characters.');
  expect(checkLifecyclePolicy(`"${'x'.repeat(98)}"`)).toBe('The text is not a JSON object.');
});

it('lays out compact text with two spaces and keeps literal characters', () => {
  const text = '{"rules":[{"description":"é"}]}';
  const laidOut = '{\n  "rules": [\n    {\n      "description": "é"\n    }\n  ]\n}';
  expect(layOutLifecyclePolicy(text)).toBe(laidOut);
  expect(JSON.stringify(JSON.parse(laidOut))).toBe(text);
});

it.each(['{"a" : 1}', '{"a":1,"a":2}', '{"a":1.0}', '{"a":1e2}', String.raw`{"a":"\u00e9"}`, '{'])(
  'preserves text that does not round-trip compactly: %j',
  (text) => {
    expect(layOutLifecyclePolicy(text)).toBe(text);
  },
);

it('offers the repository policy stored in the probe', () => {
  expect(checkRepositoryPolicy(EXAMPLE_REPOSITORY_POLICY)).toBeUndefined();
  expect(JSON.parse(EXAMPLE_REPOSITORY_POLICY)).toEqual({
    Version: '2012-10-17',
    Statement: [
      {
        Sid: 'Pull',
        Effect: 'Allow',
        Principal: '*',
        Action: ['ecr:BatchGetImage', 'ecr:GetDownloadUrlForLayer'],
      },
    ],
  });
});

it('offers the lifecycle policy stored in the probe', () => {
  expect(checkLifecyclePolicy(EXAMPLE_LIFECYCLE_POLICY)).toBeUndefined();
  expect(JSON.parse(EXAMPLE_LIFECYCLE_POLICY)).toEqual({
    rules: [
      {
        rulePriority: 1,
        description: 'untagged',
        selection: { tagStatus: 'untagged', countType: 'sinceImagePushed', countUnit: 'days', countNumber: 14 },
        action: { type: 'expire' },
      },
    ],
  });
});
