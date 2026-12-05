import { expect, it } from 'vitest';

import { checkConsumerForm, consumerFormChanged, INITIAL_CONSUMER_FORM, registerConsumerInput } from './consumer-form';

const NAME_RULE = '1 to 128 characters. Letters, digits and _ . - only.';

it.each(['a', 'Az09_.-'.repeat(18) + 'a0', '.', '..', '-a', '_a'])('accepts the name %j', (name) => {
  expect(checkConsumerForm({ ...INITIAL_CONSUMER_FORM, name }).nameError).toBeUndefined();
});

it.each([
  ['', 'Enter a consumer name.'],
  [' ', NAME_RULE],
  ['/', NAME_RULE],
  [':', NAME_RULE],
  ['@', NAME_RULE],
  ['é', NAME_RULE],
  ['a'.repeat(129), NAME_RULE],
])('validates the name %j', (name, message) => {
  expect(checkConsumerForm({ ...INITIAL_CONSUMER_FORM, name }).nameError).toBe(message);
});

it('checks changes against the opening name and tag rows', () => {
  expect(consumerFormChanged(INITIAL_CONSUMER_FORM)).toBe(false);
  const typed = { ...INITIAL_CONSUMER_FORM, name: 'app-1' };
  expect(consumerFormChanged(typed)).toBe(true);
  expect(consumerFormChanged({ ...typed, name: '' })).toBe(false);
  expect(consumerFormChanged({ ...INITIAL_CONSUMER_FORM, tags: [{ key: '', value: '' }] })).toBe(true);
});

it('passes the read ARN, name and ordered rows to the request', () => {
  const streamArn = 'arn:aws:kinesis:us-east-1:123456789012:stream/orders';
  const tags = [
    { key: 'stage', value: 'test' },
    { key: 'owner', value: '' },
  ];
  expect(registerConsumerInput(streamArn, { name: '.', tags })).toEqual({ streamArn, name: '.', tags });
  expect(registerConsumerInput(streamArn, { name: '.', tags: [] })).toEqual({ streamArn, name: '.', tags: [] });
});

it('rejects more than fifty tag rows', () => {
  const tags = Array.from({ length: 51 }, (_, index) => ({ key: `key-${index}`, value: '' }));
  expect(checkConsumerForm({ name: 'app-1', tags }).tagLimit).toBe('You can add up to 50 tags.');
});
