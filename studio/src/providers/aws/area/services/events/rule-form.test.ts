import { expect, it } from 'vitest';

import {
  chooseRuleBus,
  createRuleInput,
  editRuleInput,
  EVENT_PATTERN_RULE,
  INITIAL_RULE_FORM,
  RATE_NUMBER_RULE,
  rateExpression,
  ruleEditForm,
  ruleFormDiffers,
  RULE_NAME_RULE,
  ruleRefusalField,
  validateRule,
} from './rule-form';

const pattern = '{"source":["shop"]}';
const form = { ...INITIAL_RULE_FORM, name: 'route', pattern };

it('checks a rule name and description at their limits', () => {
  expect(validateRule({ ...form, name: '' }).name).toBe('Enter a rule name.');
  for (const name of ['a'.repeat(65), 'a b', 'a/b', 'a\n']) {
    expect(validateRule({ ...form, name }).name).toBe(RULE_NAME_RULE);
  }
  for (const name of ['.', '..', 'a-0_'.repeat(16)]) {
    expect(validateRule({ ...form, name })).toEqual({});
  }
  expect(validateRule({ ...form, description: '🙂'.repeat(512) })).toEqual({});
  expect(validateRule({ ...form, description: 'a'.repeat(513) }).description).toBe(
    'Enter a description of up to 512 characters.',
  );
});

it('accepts only a JSON object of up to 2048 characters', () => {
  const object = JSON.stringify({ key: 'x'.repeat(2038) });
  expect(object).toHaveLength(2048);
  expect(validateRule({ ...form, pattern: object })).toEqual({});
  for (const invalid of ['not json', '[]', 'null', object + ' ']) {
    expect(validateRule({ ...form, pattern: invalid }).pattern).toBe(EVENT_PATTERN_RULE);
  }
});

it.each(['minute', 'hour', 'day'] as const)('writes singular and plural for the %s unit', (unit) => {
  expect(rateExpression('1', unit)).toBe(`rate(1 ${unit})`);
  expect(rateExpression('5', unit)).toBe(`rate(5 ${unit}s)`);
});

it('rejects an empty, fractional or zero rate and empty cron text', () => {
  const schedule = { ...form, trigger: 'schedule' as const };
  for (const rate of ['0', '1.5', '']) {
    expect(validateRule({ ...schedule, rate }).rate).toBe(RATE_NUMBER_RULE);
  }
  expect(validateRule({ ...schedule, scheduleKind: 'cron', cron: '' }).cron).toBe('Enter a cron expression.');
});

it('sends only the selected trigger and omits an empty description', () => {
  expect(createRuleInput(form, 'orders')).toStrictEqual({
    Name: 'route',
    EventBusName: 'orders',
    State: 'ENABLED',
    EventPattern: pattern,
  });
  const scheduled = {
    ...form,
    trigger: 'schedule',
    description: 'Routes orders',
    rate: '5',
    state: 'DISABLED',
  } as const;
  expect(createRuleInput(scheduled, 'default')).toStrictEqual({
    Name: 'route',
    EventBusName: 'default',
    State: 'DISABLED',
    ScheduleExpression: 'rate(5 minutes)',
    Description: 'Routes orders',
  });
  const cron = 'cron(0 12 * * ? *)';
  expect(createRuleInput({ ...scheduled, scheduleKind: 'cron', cron }, 'default').ScheduleExpression).toBe(cron);
});

it('returns to an event pattern when leaving the default bus', () => {
  const scheduled = { ...form, trigger: 'schedule' as const };
  expect(chooseRuleBus(scheduled, 'default')).toBe(scheduled);
  expect(chooseRuleBus(scheduled, 'orders')).toEqual(form);
});

const storedPattern = '{\n  "source": ["shop"], "detail-type": ["order"]\n}';
const role = { name: 'publish', arn: 'arn:aws:iam::111122223333:role/publish' };
const cronText = 'cron(0 12 * * ? *)';

it('starts editing a pattern rule with its text and description as stored and no role', () => {
  expect(ruleEditForm({ Name: 'route', Description: 'Orders', EventPattern: storedPattern })).toMatchObject({
    name: 'route',
    description: 'Orders',
    trigger: 'pattern',
    pattern: storedPattern,
    role: undefined,
    tags: [],
  });
});

it.each([
  ['rate(1 minute)', '1', 'minute'],
  ['rate(5 minutes)', '5', 'minute'],
  ['rate(1 hour)', '1', 'hour'],
  ['rate(12 hours)', '12', 'hour'],
  ['rate(1 day)', '1', 'day'],
  ['rate(2 days)', '2', 'day'],
])('starts editing %s with its rate and unit', (ScheduleExpression, rate, unit) => {
  expect(ruleEditForm({ ScheduleExpression })).toMatchObject({ trigger: 'schedule', scheduleKind: 'rate', rate, unit });
});

it.each([cronText, 'rate(5 fortnights)'])('keeps %s as the stored schedule text', (ScheduleExpression) => {
  expect(ruleEditForm({ ScheduleExpression })).toMatchObject({
    trigger: 'schedule',
    scheduleKind: 'cron',
    cron: ScheduleExpression,
  });
});

it('starts editing with both triggers when the rule holds both', () => {
  expect(ruleEditForm({ EventPattern: storedPattern, ScheduleExpression: cronText })).toMatchObject({
    trigger: 'both',
    pattern: storedPattern,
    cron: cronText,
  });
});

it.each([role.arn, 'not-an-arn'])('holds the stored role %s', (RoleArn) => {
  expect(ruleEditForm({ RoleArn }).role).toStrictEqual({ name: RoleArn, arn: RoleArn });
});

it('compares form fields, role identity, and ordered tag values', () => {
  const start = ruleEditForm({ EventPattern: storedPattern });
  const described = { ...start, description: 'Orders' };
  expect(ruleFormDiffers(start, start)).toBe(false);
  expect(ruleFormDiffers(start, described)).toBe(true);
  expect(ruleFormDiffers(start, { ...described, description: '' })).toBe(false);
  expect(ruleFormDiffers(start, { ...start, role })).toBe(true);
  expect(ruleFormDiffers(start, { ...start, pattern: storedPattern + ' ' })).toBe(true);
  expect(ruleFormDiffers(start, { ...start, trigger: 'both' })).toBe(true);
  const tag = { key: 'owner', value: 'shop' };
  const tagged = { ...start, role, tags: [tag] };
  expect(ruleFormDiffers(tagged, { ...tagged, role: { ...role, name: 'new label' }, tags: [{ ...tag }] })).toBe(false);
  expect(ruleFormDiffers(tagged, { ...tagged, tags: [{ key: 'owner', value: '' }] })).toBe(true);
  expect(ruleFormDiffers(tagged, { ...tagged, tags: [] })).toBe(true);
});

it('skips the edit name check and checks both active triggers', () => {
  const start = ruleEditForm({ EventPattern: storedPattern, ScheduleExpression: cronText });
  expect(validateRule(start, { edit: true })).toStrictEqual({});
  expect(validateRule({ ...start, pattern: '[]', cron: '' }, { edit: true })).toStrictEqual({
    pattern: EVENT_PATTERN_RULE,
    cron: 'Enter a cron expression.',
  });
  const pattern = JSON.stringify({ key: '🙂'.repeat(2038) });
  expect([...pattern]).toHaveLength(2048);
  expect(validateRule({ ...start, pattern }, { edit: true })).toStrictEqual({});
  expect(validateRule({ ...start, pattern: pattern + ' ' }, { edit: true })).toStrictEqual({
    pattern: EVENT_PATTERN_RULE,
  });
});

it('writes an edited rule as a replacement, keeping the state from the fresh read', () => {
  const draft = { ...ruleEditForm({ EventPattern: storedPattern, Description: 'Orders' }), role };
  expect(editRuleInput(draft, 'orders', 'route', { State: 'DISABLED' })).toStrictEqual({
    Name: 'route',
    EventBusName: 'orders',
    State: 'DISABLED',
    Description: 'Orders',
    EventPattern: storedPattern,
    RoleArn: role.arn,
  });
  expect(
    editRuleInput({ ...draft, description: '', role: undefined }, 'orders', 'route', {
      State: 'ENABLED_WITH_ALL_CLOUDTRAIL_MANAGEMENT_EVENTS',
    }),
  ).toStrictEqual({
    Name: 'route',
    EventBusName: 'orders',
    State: 'ENABLED_WITH_ALL_CLOUDTRAIL_MANAGEMENT_EVENTS',
    EventPattern: storedPattern,
  });
});

it('writes the schedule alone or with the pattern according to the chosen trigger', () => {
  const draft = ruleEditForm({ EventPattern: storedPattern, ScheduleExpression: 'rate(1 hour)' });
  const read = { State: 'ENABLED' } as const;
  const scheduled = { Name: 'route', EventBusName: 'default', State: 'ENABLED', ScheduleExpression: 'rate(1 hour)' };
  expect(editRuleInput({ ...draft, trigger: 'schedule' }, 'default', 'route', read)).toStrictEqual(scheduled);
  expect(editRuleInput(draft, 'default', 'route', read)).toStrictEqual({ ...scheduled, EventPattern: storedPattern });
});

it('adds the new rule role and sends tags in row order with empty values intact', () => {
  expect(
    createRuleInput(
      {
        ...form,
        role,
        tags: [
          { key: 'owner', value: '' },
          { key: 'env', value: 'test' },
        ],
      },
      'orders',
    ),
  ).toStrictEqual({
    Name: 'route',
    EventBusName: 'orders',
    State: 'ENABLED',
    EventPattern: pattern,
    RoleArn: role.arn,
    Tags: [
      { Key: 'owner', Value: '' },
      { Key: 'env', Value: 'test' },
    ],
  });
});

it.each([
  ['InvalidEventPatternException', {}, 'pattern'],
  ['ValidationException', { ScheduleExpression: cronText }, 'schedule'],
  ['ValidationException', { EventPattern: storedPattern }, undefined],
  ['OtherError', { ScheduleExpression: cronText }, undefined],
] as const)('places a %s refusal by its code and the submitted input', (code, fields, expected) => {
  expect(ruleRefusalField({ kind: 'other', operation: 'PutRule', code }, { Name: 'route', ...fields })).toBe(expected);
});
