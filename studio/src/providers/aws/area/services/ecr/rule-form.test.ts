import { expect, it } from 'vitest';

import { checkRuleForm, createRuleInput, INITIAL_RULE_FORM, ruleFormDiffers, type RuleForm } from './rule-form';

const required = { prefix: 'Team/ignored', host: 'quay.io', upstreamPrefix: '' };
const credential = { name: 'credential', arn: 'secret-arn' };
const role = { name: 'role', arn: 'role-arn' };

it.each(['ab', 'a'.repeat(30), 'a_b', 'a__b', 'a.b', 'a---b', 'a/b.c_10/d/', 'ROOT', 'root'])(
  'accepts and preserves %s in both prefix fields',
  (value) => {
    const form = { ...INITIAL_RULE_FORM, ...required, prefix: value, upstreamPrefix: value };
    expect(Object.values(checkRuleForm(form))).toEqual([undefined, undefined, undefined]);
    expect(createRuleInput(form)).toStrictEqual({
      ecrRepositoryPrefix: value,
      upstreamRegistryUrl: required.host,
      upstreamRepositoryPrefix: value,
    });
  },
);

it.each([
  ['a', 'Use 2–30 characters.'],
  ['a'.repeat(31), 'Use 2–30 characters.'],
  ...['a//b', '/ab', 'a.b_', 'a./b', 'ab..cd', 'ab___cd', ' ab', 'ab ', 'ab\n', 'Ab', 'ROOT/'].map((value) => [
    value,
    'Use lowercase path segments that start and end with a letter or digit, or enter ROOT.',
  ]),
])('reports the failed constraint for %j in both prefixes', (value, message) => {
  const form = { ...INITIAL_RULE_FORM, ...required, prefix: value, upstreamPrefix: value };
  expect(checkRuleForm(form)).toEqual({ prefix: message, host: undefined, upstreamPrefix: message });
});

const subsets = Array.from({ length: 16 }, (_, index) => ({
  registry: Boolean(index & 1),
  upstreamPrefix: Boolean(index & 2),
  credential: Boolean(index & 4),
  role: Boolean(index & 8),
}));

it.each(subsets)('sends exactly the optional members chosen (%j)', (chosen) => {
  const form: RuleForm = {
    ...INITIAL_RULE_FORM,
    prefix: 'a/b/',
    host: 'Quay.example',
    registry: chosen.registry ? 'docker-hub' : undefined,
    upstreamPrefix: chosen.upstreamPrefix ? 'ROOT' : '',
    credential: chosen.credential ? credential : undefined,
    role: chosen.role ? role : undefined,
  };
  expect(checkRuleForm(form)).toEqual({ prefix: undefined, host: undefined, upstreamPrefix: undefined });
  expect(createRuleInput(form)).toStrictEqual({
    ecrRepositoryPrefix: 'a/b/',
    upstreamRegistryUrl: 'Quay.example',
    ...(chosen.registry && { upstreamRegistry: 'docker-hub' }),
    ...(chosen.upstreamPrefix && { upstreamRepositoryPrefix: 'ROOT' }),
    ...(chosen.credential && { credentialArn: credential.arn }),
    ...(chosen.role && { customRoleArn: role.arn }),
  });
  expect(ruleFormDiffers(form)).toBe(true);
  expect(ruleFormDiffers({ ...form, ...INITIAL_RULE_FORM })).toBe(false);
});

it.each([
  { prefix: 'ab' },
  { host: 'quay.io' },
  { registry: 'quay' },
  { upstreamPrefix: 'ROOT' },
  { credential },
  { role },
] satisfies Partial<RuleForm>[])('tracks a change to any field (%j)', (changed) => {
  expect(ruleFormDiffers({ ...INITIAL_RULE_FORM, ...changed })).toBe(true);
  expect(ruleFormDiffers(INITIAL_RULE_FORM)).toBe(false);
});
