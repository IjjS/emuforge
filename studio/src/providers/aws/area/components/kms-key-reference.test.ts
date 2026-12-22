import { expect, it } from 'vitest';

import { matchesKmsKeyReference } from './kms-key-reference';

const key = {
  id: 'orders-key',
  arn: 'arn:aws:kms:us-east-1:123456789012:key/orders-key',
  aliases: ['alias/orders', 'alias/shared'],
};

it.each([key.id, key.arn, ...key.aliases, 'arn:aws:kms:us-east-1:123456789012:alias/orders'])(
  'matches the key reference %s',
  (reference) => {
    expect(matchesKmsKeyReference(key, reference)).toBe(true);
  },
);

it.each([
  'another-key',
  'arn:aws:kms:us-east-1:123456789012:key/another-key',
  'arn:aws:kms:us-east-1:000000000000:alias/orders',
  'arn:aws:kms:us-east-2:123456789012:alias/orders',
  'arn:aws-cn:kms:us-east-1:123456789012:alias/orders',
])('does not match the other reference %s', (reference) => {
  expect(matchesKmsKeyReference(key, reference)).toBe(false);
});
