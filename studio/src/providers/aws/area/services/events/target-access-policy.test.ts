import { describe, expect, it } from 'vitest';

import { classifyTargetAccess } from './target-access-identity';
import { prepareTargetGrant, readTargetPolicy, targetGrantScope } from './target-access-policy';

const account = '000000000000';
const address = `us-east-1:${account}`;
const ruleArn = `arn:aws:events:${address}:rule/orders-bus/deliver.orders`;
const queueArn = `arn:aws:sqs:${address}:orders.fifo`;
const topicArn = `arn:aws:sns:${address}:orders`;
const groupArn = `arn:aws:logs:${address}:log-group:/orders/new`;
const functionArn = `arn:aws:lambda:${address}:function:deliver-orders`;
const streamArn = `${groupArn}:log-stream:deliver.orders`;

function identityFor(arn: string) {
  const identity = classifyTargetAccess(ruleArn, arn);
  if (identity === undefined) throw new Error(`Invalid test destination ${arn}`);
  return identity;
}

function policy(Statement: unknown): string {
  return JSON.stringify({ Version: '2012-10-17', Statement });
}

const principal = { Service: 'events.amazonaws.com' };
const queueAllow = { Effect: 'Allow', Principal: principal, Action: 'sqs:SendMessage', Resource: queueArn };
const logAllow = { Effect: 'Allow', Principal: principal, Resource: streamArn };
const createStream = { ...logAllow, Action: 'logs:CreateLogStream' };
const putEvents = { ...logAllow, Action: 'logs:PutLogEvents' };

describe('reads target policies', () => {
  it('finds permission missing when a queue has no policy', () => {
    expect(readTargetPolicy(identityFor(queueArn), [undefined])).toBe('missing');
  });

  it.each([
    { Principal: { AWS: `arn:aws:iam::${account}:root` } },
    { Principal: { AWS: [account, `arn:aws:iam::${account}:role/producer`] } },
    { Principal: { Service: 'sns.amazonaws.com' } },
    { Resource: `arn:aws:sqs:${address}:another-queue` },
    { Action: 'sqs:DeleteMessage' },
    { Condition: { ArnEquals: { 'aws:SourceArn': `${ruleArn}-other` } } },
  ])('leaves access missing for an unrelated allow %j', (fields) => {
    expect(readTargetPolicy(identityFor(queueArn), [policy({ ...queueAllow, ...fields })])).toBe('missing');
  });

  it('ignores the SNS default owner Allow for this topic owner only', () => {
    const ownerAllow = {
      Sid: '__default_statement_ID',
      Effect: 'Allow',
      Principal: { AWS: '*' },
      Action: ['SNS:GetTopicAttributes', 'SNS:Publish'],
      Resource: topicArn,
      Condition: { StringEquals: { 'AWS:SourceOwner': account } },
    };
    const topic = identityFor(topicArn);
    expect(readTargetPolicy(topic, [policy([ownerAllow])])).toBe('missing');
    expect(prepareTargetGrant(topic, policy([ownerAllow]))?.kind).toBe('policy');
    const otherOwner = { ...ownerAllow, Condition: { StringEquals: { 'AWS:SourceOwner': '111122223333' } } };
    expect(readTargetPolicy(topic, [policy(otherOwner)])).toBe('unknown');
    expect(prepareTargetGrant(topic, policy(otherOwner))).toBeUndefined();
  });

  it.each([
    ['ArnEquals', ruleArn],
    ['StringEquals', ruleArn],
    ['ArnLike', ruleArn.replace('deliver.orders', 'deliver.*')],
    ['StringLike', ruleArn.replace('orders-bus', 'order?-*')],
  ])('recognizes %s with mixed-case keys and arrays', (operator, condition) => {
    const document = policy([
      {
        ...queueAllow,
        Principal: { Service: ['sns.amazonaws.com', 'events.amazonaws.com'] },
        Action: ['sqs:DeleteMessage', 'SQS:sendMESSAGE'],
        Resource: [`${queueArn}-other`, queueArn],
        Condition: { [operator]: { 'AwS:SoUrCeArN': [`${ruleArn}-other`, condition] } },
      },
    ]);
    expect(readTargetPolicy(identityFor(queueArn), [document])).toBe('allowed');
    expect(prepareTargetGrant(identityFor(queueArn), document)).toBeUndefined();
  });

  it.each(['ArnEquals', 'StringEquals'])('compares %s literally', (operator) => {
    const document = policy({
      ...queueAllow,
      Condition: { [operator]: { 'aws:SourceArn': ruleArn.replace('deliver.orders', 'deliver.*') } },
    });
    expect(readTargetPolicy(identityFor(queueArn), [document])).toBe('missing');
  });

  it.each(['ArnLike', 'StringLike'])('keeps %s wildcards bounded by the whole pattern', (operator) => {
    const document = policy({
      ...queueAllow,
      Condition: { [operator]: { 'aws:SourceArn': ruleArn.replace('/orders-bus/', '/other-bus/') + '*' } },
    });
    expect(readTargetPolicy(identityFor(queueArn), [document])).toBe('missing');
  });

  it('recognizes the condition returned by Lambda AddPermission', () => {
    const document = policy({
      Sid: 'deliver',
      Effect: 'Allow',
      Principal: principal,
      Action: 'lambda:InvokeFunction',
      Resource: functionArn,
      Condition: { ArnLike: { 'AWS:SourceArn': ruleArn } },
    });
    expect(readTargetPolicy(identityFor(functionArn), [document])).toBe('allowed');
    expect(prepareTargetGrant(identityFor(functionArn), document)).toBeUndefined();
  });

  it.each([
    ['sqs:Send*', queueArn.replace('orders', 'order?'), 'allowed'],
    ['SQS:*', '*', 'allowed'],
    ['sqs:Receive*', queueArn, 'missing'],
    ['sqs:Send*', queueArn.replace('.fifo', '-*'), 'missing'],
    ['sqs:Send*', queueArn.replace('.fifo', '[.]fifo'), 'missing'],
  ])('matches action %s and resource %s against the destination', (Action, Resource, verdict) => {
    const document = policy({ ...queueAllow, Action, Resource });
    expect(readTargetPolicy(identityFor(queueArn), [document])).toBe(verdict);
  });
});

describe.each([groupArn, `${groupArn}:*`])('Logs destination %s', (targetArn) => {
  const group = identityFor(targetArn);

  it.each([
    [streamArn, 'allowed'],
    [`${groupArn}:log-stream:*`, 'allowed'],
    [`${groupArn}:*`, 'allowed'],
    ['*', 'allowed'],
    [groupArn, 'missing'],
    [`${groupArn}:log-stream:another-rule`, 'missing'],
    [`${groupArn}:*:log-stream:*`, 'missing'],
  ])('evaluates both actions against the rule stream using %s', (Resource, verdict) => {
    const document = policy({ ...logAllow, Action: ['logs:CreateLogStream', 'logs:PutLogEvents'], Resource });
    expect(readTargetPolicy(group, [document])).toBe(verdict);
  });

  it('combines actions across scopes and gives a matching deny precedence in either order', () => {
    const accountPolicy = policy(createStream);
    expect(readTargetPolicy(group, [accountPolicy, undefined])).toBe('missing');
    expect(readTargetPolicy(group, [accountPolicy, policy(putEvents)])).toBe('allowed');
    expect(prepareTargetGrant(group, policy(putEvents), [accountPolicy])).toBeUndefined();

    for (const deniedAction of [createStream, putEvents]) {
      const deny = { ...deniedAction, Effect: 'Deny' };
      const groupPolicy = policy([putEvents, deny]);
      expect(readTargetPolicy(group, [accountPolicy, groupPolicy])).toBe('denied');
      expect(readTargetPolicy(group, [policy([deny, putEvents]), accountPolicy])).toBe('denied');
      expect(prepareTargetGrant(group, groupPolicy, [accountPolicy])).toBeUndefined();
    }
  });

  it('ignores a deny for a different stream or rule', () => {
    const otherStream = { ...putEvents, Effect: 'Deny', Resource: `${groupArn}:log-stream:another-rule` };
    const otherRule = {
      ...createStream,
      Effect: 'Deny',
      Condition: { ArnEquals: { 'aws:SourceArn': `${ruleArn}-other` } },
    };
    expect(readTargetPolicy(group, [policy([createStream, otherStream]), policy([putEvents, otherRule])])).toBe(
      'allowed',
    );
  });
});

describe('uncertain access', () => {
  const queue = identityFor(queueArn);

  it.each([
    { ...queueAllow, Principal: '*' },
    { ...queueAllow, Principal: { AWS: '*' } },
    { ...queueAllow, Principal: { Federated: 'issuer' } },
    { ...queueAllow, Condition: { ArnNotEquals: { 'aws:SourceArn': ruleArn } } },
    { ...queueAllow, Condition: { StringEquals: { 'aws:SourceAccount': account } } },
    { ...queueAllow, Resource: `${queueArn}/${'${aws:username}'}` },
    { ...queueAllow, Action: ['sqs:SendMessage', null] },
    { ...queueAllow, Action: undefined, NotAction: 'sqs:DeleteMessage' },
    { ...queueAllow, Resource: undefined },
  ])('returns unknown and offers no write for %j', (statement) => {
    const document = policy(statement);
    expect(readTargetPolicy(queue, [document])).toBe('unknown');
    expect(prepareTargetGrant(queue, document)).toBeUndefined();
  });

  it.each([
    '',
    '{',
    '{}',
    '{"Statement":[null]}',
    '{"Statement":[],"Statement":[]}',
    '{"Statement":[],"Extra":{"x":1,"\\u0078":2}}',
  ])('rejects malformed, incomplete or ambiguous policy text %j', (document) => {
    expect(readTargetPolicy(queue, [document])).toBe('unknown');
    expect(prepareTargetGrant(queue, document)).toBeUndefined();
  });

  it('lets independent evidence exclude an unsupported condition', () => {
    const unsupported = { NumericEquals: { anotherKey: 7 } };
    const unrelatedDeny = { ...queueAllow, Effect: 'Deny', Action: 'sqs:DeleteMessage', Condition: unsupported };
    const wrongSource = {
      ...queueAllow,
      Effect: 'Deny',
      Condition: { ...unsupported, ArnEquals: { 'aws:SourceArn': `${ruleArn}-other` } },
    };
    expect(readTargetPolicy(queue, [policy([unrelatedDeny, wrongSource])])).toBe('missing');
    expect(readTargetPolicy(queue, [policy([wrongSource, queueAllow])])).toBe('allowed');
  });

  it('only counts an uncertain statement when its effect can change access', () => {
    const uncertain = { ...queueAllow, Principal: '*' };
    expect(readTargetPolicy(queue, [policy([queueAllow, uncertain])])).toBe('allowed');
    expect(readTargetPolicy(queue, [policy([queueAllow, { ...uncertain, Effect: 'Deny' }])])).toBe('unknown');
    expect(readTargetPolicy(queue, [policy([{ ...queueAllow, Effect: 'Deny' }, uncertain])])).toBe('denied');
  });
});

describe('prepares one grant after confirmed missing access', () => {
  it.each([
    [queueArn, queueArn, 'sqs:SendMessage'],
    [topicArn, topicArn, 'sns:Publish'],
    [groupArn, `${groupArn}:*`, ['logs:CreateLogStream', 'logs:PutLogEvents']],
  ] as const)('starts a policy for %s with the exact grant', (targetArn, Resource, Action) => {
    const identity = identityFor(targetArn);
    const result = prepareTargetGrant(identity, undefined);
    if (result?.kind !== 'policy') throw new Error('Expected a policy grant');
    expect(JSON.parse(result.document)).toEqual({
      Version: '2012-10-17',
      Statement: [
        {
          Sid: expect.stringMatching(/^[A-Za-z0-9]+$/),
          Effect: 'Allow',
          Principal: principal,
          Action,
          Resource,
          Condition: { ArnEquals: { 'aws:SourceArn': ruleArn } },
        },
      ],
    });
    expect(readTargetPolicy(identity, [result.document])).toBe('allowed');
    expect(prepareTargetGrant(identity, result.document)).toBeUndefined();
  });

  const sid = 'EmuForgeEventBridgedeliverorders';
  const unrelated = { ...queueAllow, Sid: sid, Action: 'sqs:ReceiveMessage', Extra: ['spare', { enabled: true }] };

  it.each([[unrelated], [[unrelated, { ...unrelated, Sid: `${sid}2` }]]] as const)(
    'preserves the existing members and order of %j',
    (Statement) => {
      const prior = { Id: 'keep me', Version: '2008-10-17', Statement, Extra: { count: 3, tag: 'value' } };
      const result = prepareTargetGrant(identityFor(queueArn), JSON.stringify(prior));
      if (result?.kind !== 'policy') throw new Error('Expected a policy grant');
      const existing = Array.isArray(Statement) ? Statement : [Statement];
      expect(JSON.parse(result.document)).toEqual({
        ...prior,
        Statement: [
          ...existing,
          {
            ...queueAllow,
            Sid: `${sid}${existing.length + 1}`,
            Condition: { ArnEquals: { 'aws:SourceArn': ruleArn } },
          },
        ],
      });
    },
  );

  it('retains original numeric literals and nested values when wrapping a singleton', () => {
    const original = `{ "Extra": { "deci:mal": 999999999999999999999 }, "\\u0053tatement": ${JSON.stringify(unrelated)} }`;
    const result = prepareTargetGrant(identityFor(queueArn), original);
    if (result?.kind !== 'policy') throw new Error('Expected a policy grant');
    expect(result.document).toContain('999999999999999999999');
    expect(result.document).toContain(`"\\u0053tatement": [${JSON.stringify(unrelated)},`);
    expect(readTargetPolicy(identityFor(queueArn), [result.document])).toBe('allowed');
  });

  it('appends both Logs actions to the group policy when only one is allowed in account scope', () => {
    const group = identityFor(`${groupArn}:*`);
    const document = '{ "Statement": [ ], "Id": "group-policy" }';
    const result = prepareTargetGrant(group, document, [policy(createStream)]);
    if (result?.kind !== 'policy') throw new Error('Expected a policy grant');
    expect(JSON.parse(result.document)).toEqual({
      Id: 'group-policy',
      Statement: [
        {
          ...logAllow,
          Sid: sid,
          Action: ['logs:CreateLogStream', 'logs:PutLogEvents'],
          Resource: `${groupArn}:*`,
          Condition: { ArnEquals: { 'aws:SourceArn': ruleArn } },
        },
      ],
    });
    expect(readTargetPolicy(group, [policy(createStream), result.document])).toBe('allowed');
  });

  it('prepares additive Lambda permission with an unused ID and unqualified scope', () => {
    const fn = identityFor(functionArn);
    const document = policy({
      Sid: sid,
      Effect: 'Allow',
      Principal: { Service: 'sns.amazonaws.com' },
      Action: 'lambda:InvokeFunction',
      Resource: functionArn,
    });
    expect(targetGrantScope(fn)).toEqual({
      principal: 'events.amazonaws.com',
      actions: ['lambda:InvokeFunction'],
      resource: functionArn,
      sourceArn: ruleArn,
    });
    expect(prepareTargetGrant(fn, document)).toEqual({
      kind: 'lambda',
      statementId: `${sid}2`,
      principal: 'events.amazonaws.com',
      action: 'lambda:InvokeFunction',
      sourceArn: ruleArn,
    });
  });
});
