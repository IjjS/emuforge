import { describe, expect, it } from 'vitest';

import { classifyTargetAccess } from './target-access-identity';

const account = '000000000000';
const address = `us-east-1:${account}`;
const defaultRule = `arn:aws:events:${address}:rule/deliver.orders`;
const customRule = `arn:aws:events:${address}:rule/orders-bus/deliver.orders`;
const queueArn = `arn:aws:sqs:${address}:orders`;
const logsArn = `arn:aws:logs:${address}:log-group:/orders/new`;
const functionArn = `arn:aws:lambda:${address}:function:deliver-orders`;

describe.each([
  { eventBusName: 'default', ruleArn: defaultRule },
  { eventBusName: 'orders-bus', ruleArn: customRule },
])('$eventBusName rule', ({ eventBusName, ruleArn }) => {
  it.each([
    ['sqs', queueArn, 'orders', queueArn],
    ['sqs', `${queueArn}.fifo`, 'orders.fifo', `${queueArn}.fifo`],
    ['sns', `arn:aws:sns:${address}:orders_updates`, 'orders_updates', `arn:aws:sns:${address}:orders_updates`],
    ['logs', logsArn, '/orders/new', logsArn],
    ['logs', `${logsArn}:*`, '/orders/new', logsArn],
    ['lambda', functionArn, 'deliver-orders', functionArn],
  ])('identifies %s %s', (kind, targetArn, name, arn) => {
    expect(classifyTargetAccess(ruleArn, targetArn)).toEqual({
      kind,
      account,
      name,
      arn,
      ruleArn,
      ruleName: 'deliver.orders',
      eventBusName,
    });
  });
});

it.each([
  ['a different account', queueArn.replace(account, '111122223333')],
  ['a different region', queueArn.replace('us-east-1', 'us-west-2')],
  ['a different partition', queueArn.replace(':aws:', ':aws-cn:')],
  ['a missing ARN', undefined],
  ['an empty ARN', ''],
  ['a malformed ARN', 'arn:aws:sqs::000000000000:orders'],
  ['a missing name', `arn:aws:sns:${address}:`],
  ['an unrelated service', `arn:aws:kinesis:${address}:stream/orders`],
  ['a log stream', `${logsArn}:log-stream:deliver.orders`],
  ['a Lambda alias', `${functionArn}:production`],
  ['a Lambda version', `${functionArn}:42`],
  ['a Lambda $LATEST qualifier', `${functionArn}:$LATEST`],
] as const)('rejects %s', (_description, targetArn) => {
  expect(classifyTargetAccess(customRule, targetArn)).toBeUndefined();
});

it.each([
  undefined,
  '',
  `arn:aws:events:${address}:event-bus/orders-bus`,
  `arn:aws:events:${address}:rule/`,
  `arn:aws:events:${address}:rule//deliver.orders`,
  `arn:aws:events:${address}:rule/orders-bus/deliver orders`,
])('rejects a missing or malformed rule identity %s', (ruleArn) => {
  expect(classifyTargetAccess(ruleArn, queueArn)).toBeUndefined();
});
