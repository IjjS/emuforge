// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { allowTargetAccess, readTargetAccess } from './target-access-api';

const account = '000000000000';
const ruleArn = `arn:aws:events:us-east-1:${account}:rule/orders/route`;
const queue = `arn:aws:sqs:us-east-1:${account}:jobs`;
const queueUrl = `https://sqs.us-east-1.amazonaws.com/${account}/jobs`;
const topic = `arn:aws:sns:us-east-1:${account}:notifications`;
const group = `arn:aws:logs:us-east-1:${account}:log-group:/orders/route`;
const fn = `arn:aws:lambda:us-east-1:${account}:function:worker`;
const principal = 'events.amazonaws.com';

type Body = Record<string, unknown>;
type Reply = (body: Body) => Response | Promise<Response>;

let endpoint: string;
let port = 9730;
let selection: { bus: string; ruleName: string; ruleArn: string; targetId: string; targetArn: string };
const requests: { operation: string; body: Body }[] = [];
const replies = new Map<string, Reply>();

function read(signal = new AbortController().signal) {
  return readTargetAccess(endpoint, selection, signal);
}

function allow(signal = new AbortController().signal) {
  return allowTargetAccess(endpoint, selection, signal);
}

function operations() {
  return requests.map(({ operation }) => operation);
}

function bodies(operation: string) {
  return requests.filter((item) => item.operation === operation).map(({ body }) => body);
}

function answers(operation: string, ...responses: Response[]) {
  replies.set(operation, () => {
    const response = responses.shift();
    if (response === undefined) throw new Error(`Too many ${operation} requests`);
    return response;
  });
}

function json(body: Body, status = 200, headers = {}) {
  return Response.json(body, { status, headers });
}

function refusal(code: string, status = 400) {
  return json({ __type: code, message: 'Request refused' }, status, { 'x-amzn-errortype': code });
}

function topicAttributes(arn?: string, policy?: string) {
  const entries = [
    ...(arn === undefined ? [] : [`<entry><key>TopicArn</key><value>${arn}</value></entry>`]),
    ...(policy === undefined ? [] : [`<entry><key>Policy</key><value>${policy}</value></entry>`]),
  ];
  return new Response(
    `<GetTopicAttributesResponse><GetTopicAttributesResult><Attributes>${entries.join('')}</Attributes></GetTopicAttributesResult></GetTopicAttributesResponse>`,
    { headers: { 'content-type': 'text/xml' } },
  );
}

function queueAttributes(arn = queue, Policy?: string) {
  return json({ Attributes: { QueueArn: arn, Policy } });
}

function statement(Action: string | string[], Resource: string, Effect = 'Allow') {
  return {
    Effect,
    Principal: { Service: principal },
    Action,
    Resource,
    Condition: { ArnEquals: { 'aws:SourceArn': selection.ruleArn } },
  };
}

function document(...Statement: Body[]): string {
  return JSON.stringify({ Version: '2012-10-17', Statement });
}

function noWrites() {
  expect(operations().filter((operation) => /^(Set|Put|Remove|Add)/.test(operation))).toEqual([]);
}

beforeEach(() => {
  endpoint = `http://127.0.0.1:${port++}`;
  selection = { bus: 'orders', ruleName: 'route', ruleArn, targetId: 'delivery', targetArn: queue };
  requests.length = 0;
  replies.clear();
  replies.set('DescribeRule', () =>
    json({ Arn: selection.ruleArn, Name: selection.ruleName, EventBusName: selection.bus }),
  );
  replies.set('ListTargetsByRule', () => json({ Targets: [{ Id: selection.targetId, Arn: selection.targetArn }] }));
  replies.set('GetQueueUrl', () => json({ QueueUrl: queueUrl }));
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = input instanceof Request ? input : new Request(String(input), init);
    const url = new URL(request.url);
    expect(url.origin).toBe(endpoint);
    if (url.pathname === '/__emuforge/session') return json({ token: 'emuforge-test-token' });

    const text = await request.text();
    const target = request.headers.get('x-amz-target');
    let operation: string;
    let body: Body;
    if (target !== null) {
      operation = target.split('.').at(-1) ?? '';
      body = JSON.parse(text) as Body;
    } else if (url.pathname.startsWith('/2015-03-31/')) {
      operation = url.pathname.endsWith('/policy')
        ? request.method === 'GET'
          ? 'GetPolicy'
          : 'AddPermission'
        : 'GetFunction';
      body = { path: url.pathname, query: url.search, ...(text === '' ? {} : (JSON.parse(text) as Body)) };
    } else {
      const params = new URLSearchParams(text);
      operation = params.get('Action') ?? '';
      params.delete('Action');
      params.delete('Version');
      body = Object.fromEntries(params);
    }
    requests.push({ operation, body });
    const reply = replies.get(operation);
    if (reply === undefined) throw new Error(`Unexpected operation ${operation}`);
    return reply(body);
  });
});

afterEach(() => vi.unstubAllGlobals());

it('reads the named rule and every target page before inspecting the saved queue through the engine', async () => {
  answers(
    'ListTargetsByRule',
    json({ Targets: [{ Id: 'other', Arn: topic }], NextToken: 'second' }),
    json({ Targets: [{ Id: 'delivery', Arn: queue }] }),
  );
  answers('GetQueueAttributes', queueAttributes());
  await expect(read()).resolves.toEqual({
    kind: 'missing',
    grant: { principal, actions: ['sqs:SendMessage'], resource: queue, sourceArn: ruleArn },
  });
  expect(operations()).toEqual([
    'DescribeRule',
    'ListTargetsByRule',
    'ListTargetsByRule',
    'GetQueueUrl',
    'GetQueueAttributes',
  ]);
  expect(bodies('DescribeRule')).toEqual([{ EventBusName: 'orders', Name: 'route' }]);
  expect(bodies('ListTargetsByRule')).toEqual([
    { EventBusName: 'orders', Rule: 'route' },
    { EventBusName: 'orders', Rule: 'route', NextToken: 'second' },
  ]);
  expect(bodies('GetQueueUrl')).toEqual([{ QueueName: 'jobs' }]);
  expect(bodies('GetQueueAttributes')).toEqual([{ QueueUrl: queueUrl, AttributeNames: ['QueueArn', 'Policy'] }]);
});

it.each([
  ['rule disappeared', 'DescribeRule', () => refusal('ResourceNotFoundException')],
  ['rule ARN changed', 'DescribeRule', () => json({ Arn: ruleArn + '-different' })],
  ['rule ARN missing', 'DescribeRule', () => json({})],
  ['target disappeared', 'ListTargetsByRule', () => json({ Targets: [] })],
  ['rule disappeared between reads', 'ListTargetsByRule', () => refusal('ResourceNotFoundException')],
  ['same ID now has a different ARN', 'ListTargetsByRule', () => json({ Targets: [{ Id: 'delivery', Arn: topic }] })],
] as const)('stops before the destination when the %s', async (_label, operation, answer) => {
  answers('GetQueueAttributes', queueAttributes());
  await expect(read()).resolves.toMatchObject({ kind: 'missing' });
  requests.length = 0;
  answers(operation, answer());
  await expect(allow()).resolves.toEqual({ kind: 'changed' });
  expect(operations()).toEqual(operation === 'DescribeRule' ? ['DescribeRule'] : ['DescribeRule', 'ListTargetsByRule']);
});

it.each([
  `${fn}:$LATEST`,
  `${fn}:4`,
  `${fn}:live`,
  queue.replace('us-east-1', 'us-west-2'),
  queue.replace(account, '100000000000'),
  queue.replace('arn:aws:', 'arn:aws-cn:'),
  `arn:aws:kinesis:us-east-1:${account}:stream/jobs`,
])('does not inspect or write an unsupported destination %s', async (arn) => {
  selection.targetArn = arn;
  await expect(read()).resolves.toEqual({ kind: 'unsupported' });
  await expect(allow()).resolves.toEqual({ kind: 'unsupported' });
  expect(operations()).toEqual(['DescribeRule', 'ListTargetsByRule', 'DescribeRule', 'ListTargetsByRule']);
});

describe('queue reads and grants', () => {
  it.each([
    ['missing attributes', () => json({}), 'unknown'],
    ['missing queue ARN', () => json({ Attributes: { Policy: document() } }), 'unknown'],
    ['wrong queue ARN', () => queueAttributes(queue + '-other'), 'unknown'],
    ['invalid policy document', () => queueAttributes(queue, '{'), 'unknown'],
    ['queue went away', () => refusal('QueueDoesNotExist'), 'destination-missing'],
    [
      'access was granted elsewhere',
      () => queueAttributes(queue, document(statement('sqs:SendMessage', queue))),
      'allowed',
    ],
    [
      'an explicit deny was added',
      () => queueAttributes(queue, document(statement('sqs:SendMessage', queue, 'Deny'))),
      'denied',
    ],
  ] as const)('rechecks submit and skips a write after %s', async (_label, answer, kind) => {
    answers('GetQueueAttributes', queueAttributes(), answer());
    await expect(read()).resolves.toMatchObject({ kind: 'missing' });
    await expect(allow()).resolves.toEqual({ kind });
    expect(operations()).toEqual([
      'DescribeRule',
      'ListTargetsByRule',
      'GetQueueUrl',
      'GetQueueAttributes',
      'DescribeRule',
      'ListTargetsByRule',
      'GetQueueUrl',
      'GetQueueAttributes',
    ]);
  });

  it('distinguishes the queue URL being absent from a missing queue', async () => {
    answers('GetQueueUrl', json({}), refusal('QueueDoesNotExist'));
    await expect(read()).resolves.toEqual({ kind: 'unknown' });
    await expect(allow()).resolves.toEqual({ kind: 'destination-missing' });
    expect(operations()).not.toContain('GetQueueAttributes');
    noWrites();
  });

  it('propagates a failed read with the operation and reason', async () => {
    answers('GetQueueAttributes', refusal('AccessDenied', 403));
    await expect(allow()).rejects.toMatchObject({
      failure: { operation: 'GetQueueAttributes', kind: 'access-denied', message: 'Request refused' },
    });
    noWrites();
  });

  it('keeps new unrelated data, writes only Policy, then repeats the entire read', async () => {
    const older = { Sid: 'Owner', ...statement('sqs:ReceiveMessage', queue) };
    const recent = { Sid: 'EmuForgeEventBridgeroute', ...statement('sqs:PurgeQueue', queue) };
    const policy = { Version: '2012-10-17', Id: 'held', Statement: [older, recent] };
    selection.bus = 'default';
    selection.ruleArn = `arn:aws:events:us-east-1:${account}:rule/route`;
    const grant = { Sid: 'EmuForgeEventBridgeroute2', ...statement('sqs:SendMessage', queue) };
    let saved: string | undefined;
    answers('GetQueueAttributes', queueAttributes(), queueAttributes(queue, JSON.stringify(policy)));
    await expect(read()).resolves.toMatchObject({ kind: 'missing' });
    replies.set('SetQueueAttributes', (request) => {
      saved = (request.Attributes as { Policy: string }).Policy;
      replies.set('GetQueueAttributes', () => queueAttributes(queue, saved));
      return json({});
    });
    await expect(allow()).resolves.toEqual({ kind: 'confirmed' });
    expect(saved).toBeDefined();
    expect(JSON.parse(saved ?? '')).toEqual({ ...policy, Statement: [older, recent, grant] });
    expect(bodies('SetQueueAttributes')).toEqual([{ QueueUrl: queueUrl, Attributes: { Policy: saved } }]);
    expect(operations().slice(-5)).toEqual([
      'SetQueueAttributes',
      'DescribeRule',
      'ListTargetsByRule',
      'GetQueueUrl',
      'GetQueueAttributes',
    ]);
    await expect(allow()).resolves.toEqual({ kind: 'allowed' });
    expect(bodies('SetQueueAttributes')).toHaveLength(1);
  });

  it('abandons a pending policy read on abort and ignores its late answer', async () => {
    const controller = new AbortController();
    const stop = new DOMException('Target changed', 'AbortError');
    replies.set('GetQueueAttributes', () => {
      controller.abort(stop);
      return queueAttributes();
    });
    await expect(allow(controller.signal)).rejects.toBe(stop);
    expect(operations().at(-1)).toBe('GetQueueAttributes');
    noWrites();
  });

  it.each([
    [
      'service refusal',
      () => refusal('ValidationException'),
      { kind: 'refused', failure: { code: 'ValidationException' } },
    ],
    [
      'transient refusal',
      () => refusal('ServiceUnavailable', 503),
      { kind: 'refused', failure: { code: 'ServiceUnavailable' } },
    ],
    ['grant absent', () => json({}), { kind: 'unconfirmed', access: { kind: 'missing' } }],
    [
      'verification unavailable',
      () => json({}),
      { kind: 'unconfirmed', failure: { kind: 'not-implemented', operation: 'GetQueueAttributes' } },
    ],
  ] as const)('does not write twice when the result is %s', async (label, writeAnswer, expected) => {
    answers(
      'GetQueueAttributes',
      queueAttributes(),
      label === 'verification unavailable' ? refusal('NotImplemented', 501) : queueAttributes(),
    );
    replies.set('SetQueueAttributes', writeAnswer);
    await expect(allow()).resolves.toMatchObject(expected);
    expect(bodies('SetQueueAttributes')).toHaveLength(1);
    expect(bodies('GetQueueAttributes')).toHaveLength(expected.kind === 'refused' ? 1 : 2);
  });
});

describe('topic reads and grants', () => {
  beforeEach(() => {
    selection.targetArn = topic;
  });

  it('preserves a singleton owner statement and every outer member when appending to Policy alone', async () => {
    const owner = {
      Sid: 'Owner',
      Effect: 'Allow',
      Principal: { AWS: '*' },
      Action: 'sns:*',
      Resource: topic,
      Condition: { StringEquals: { 'AWS:SourceOwner': account } },
    };
    const policy = { Id: 'topic-policy', Statement: owner };
    answers('GetTopicAttributes', topicAttributes(topic), topicAttributes(topic, JSON.stringify(policy)));
    replies.set('SetTopicAttributes', ({ AttributeValue }) => {
      replies.set('GetTopicAttributes', () => topicAttributes(topic, String(AttributeValue)));
      return new Response('<SetTopicAttributesResponse/>', { headers: { 'content-type': 'text/xml' } });
    });
    await expect(read()).resolves.toMatchObject({ kind: 'missing' });
    expect(bodies('GetTopicAttributes')).toEqual([{ TopicArn: topic }]);
    await expect(allow()).resolves.toEqual({ kind: 'confirmed' });
    const [saved] = bodies('SetTopicAttributes');
    expect(saved).toEqual({ TopicArn: topic, AttributeName: 'Policy', AttributeValue: expect.any(String) });
    expect(JSON.parse(String(saved?.AttributeValue))).toEqual({
      ...policy,
      Statement: [owner, { Sid: expect.any(String), ...statement('sns:Publish', topic) }],
    });
  });

  it('distinguishes missing attributes, mismatched identity and topic not found', async () => {
    const missing = new Response(
      '<ErrorResponse><Error><Code>NotFoundException</Code><Message>Topic does not exist</Message></Error></ErrorResponse>',
      { status: 404, headers: { 'content-type': 'text/xml' } },
    );
    answers('GetTopicAttributes', topicAttributes(), topicAttributes(topic + '-other'), missing);
    await expect(allow()).resolves.toEqual({ kind: 'unknown' });
    await expect(allow()).resolves.toEqual({ kind: 'unknown' });
    await expect(allow()).resolves.toEqual({ kind: 'destination-missing' });
    noWrites();
  });

  it('recognizes the SNS Query NotFound code and surfaces a generic 404 as a failed read', async () => {
    const headers = { 'content-type': 'text/xml' };
    const missingTopic = () =>
      new Response(
        '<ErrorResponse xmlns="http://sns.amazonaws.com/doc/2010-03-31/"><Error><Type>Sender</Type><Code>NotFound</Code><Message>Topic does not exist</Message></Error><RequestId>r</RequestId></ErrorResponse>',
        { status: 404, headers },
      );
    answers('GetTopicAttributes', missingTopic(), missingTopic(), new Response('', { status: 404, headers }));
    await expect(read()).resolves.toEqual({ kind: 'destination-missing' });
    await expect(allow()).resolves.toEqual({ kind: 'destination-missing' });
    await expect(read()).rejects.toMatchObject({ failure: { operation: 'GetTopicAttributes', kind: 'other' } });
    noWrites();
  });
});

describe('log group reads and grants', () => {
  const [logName, createStream, putEvents] = ['/orders/route', 'logs:CreateLogStream', 'logs:PutLogEvents'];
  const logResource = `${group}:*`;

  function resourcePolicy(policyDocument: string, revisionId?: string, policyName = 'held-group-policy') {
    return { policyScope: 'RESOURCE', resourceArn: group, policyName, revisionId, policyDocument };
  }

  beforeEach(() => {
    selection.targetArn = logResource;
    replies.set('DescribeLogGroups', () => json({ logGroups: [{ logGroupName: logName, arn: logResource }] }));
    replies.set('DescribeResourcePolicies', () => json({ resourcePolicies: [] }));
  });

  it.each([group, logResource])(
    'finds the exact group on a later page and scopes its policy request for %s',
    async (arn) => {
      selection.targetArn = arn;
      answers(
        'DescribeLogGroups',
        json({
          logGroups: [{ logGroupName: logName + '-suffix', logGroupArn: group + '-suffix' }],
          nextToken: 'group-next',
        }),
        json({ logGroups: [{ logGroupName: logName, logGroupArn: group }] }),
      );
      await expect(read()).resolves.toMatchObject({
        kind: 'missing',
        grant: { resource: logResource, actions: [createStream, putEvents] },
      });
      expect(bodies('DescribeLogGroups')).toEqual([
        { logGroupNamePrefix: logName },
        { logGroupNamePrefix: logName, nextToken: 'group-next' },
      ]);
      expect(bodies('DescribeResourcePolicies')).toEqual([
        { policyScope: 'ACCOUNT' },
        { policyScope: 'RESOURCE', resourceArn: group },
      ]);
      noWrites();
    },
  );

  it.each([
    [
      'similar group only',
      { logGroups: [{ logGroupName: logName + '-suffix', logGroupArn: group + '-suffix' }] },
      'destination-missing',
    ],
    ['missing group list', {}, 'unknown'],
    ['exact name with no ARN', { logGroups: [{ logGroupName: logName }] }, 'unknown'],
    ['exact name with wrong ARN', { logGroups: [{ logGroupName: logName, arn: group + '-suffix' }] }, 'unknown'],
  ] as const)('stops before reading policies for %s', async (_label, response, kind) => {
    answers('DescribeLogGroups', json(response));
    await expect(allow()).resolves.toEqual({ kind });
    expect(operations()).toEqual(['DescribeRule', 'ListTargetsByRule', 'DescribeLogGroups']);
  });

  it.each(['ACCOUNT', 'RESOURCE'])('follows both policy token chains and sees a late %s deny', async (denyScope) => {
    const stream = `${group}:log-stream:route`;
    const base = { policyScope: 'ACCOUNT', policyDocument: document(statement(createStream, stream)) };
    const allowed = document(statement(putEvents, logResource));
    const denied = statement(putEvents, stream, 'Deny');
    replies.set('DescribeResourcePolicies', ({ policyScope, nextToken }) => {
      const response = (resourcePolicies: Body[], token?: string) => json({ resourcePolicies, nextToken: token });
      if (policyScope === 'ACCOUNT') {
        if (nextToken === undefined) return response([base], 'account-next');
        return response(denyScope === 'ACCOUNT' ? [{ ...base, policyDocument: document(denied) }] : []);
      }
      if (nextToken === undefined) return response([], 'resource-next');
      const policy = denyScope === 'RESOURCE' ? document(statement(putEvents, logResource), denied) : allowed;
      return response([resourcePolicy(policy, '2')]);
    });
    await expect(allow()).resolves.toEqual({ kind: 'denied' });
    expect(bodies('DescribeResourcePolicies')).toEqual([
      { policyScope: 'ACCOUNT' },
      { policyScope: 'ACCOUNT', nextToken: 'account-next' },
      { policyScope: 'RESOURCE', resourceArn: group },
      { policyScope: 'RESOURCE', resourceArn: group, nextToken: 'resource-next' },
    ]);
    noWrites();
  });

  it('combines permissions from the group and account without granting again', async () => {
    answers(
      'DescribeResourcePolicies',
      json({ resourcePolicies: [{ policyDocument: document(statement(createStream, logResource)) }] }),
      json({ resourcePolicies: [resourcePolicy(document(statement(putEvents, logResource)), '1')] }),
    );
    await expect(allow()).resolves.toEqual({ kind: 'allowed' });
    noWrites();
  });

  it.each([
    [
      'a missing list on a later account page',
      () => [{ resourcePolicies: [], nextToken: 'more' }, {}, { resourcePolicies: [] }],
    ],
    ['a missing resource list', () => [{ resourcePolicies: [] }, {}]],
    ['a missing group revision', () => [{ resourcePolicies: [] }, { resourcePolicies: [resourcePolicy(document())] }]],
    [
      'a missing group policy name',
      () => [{ resourcePolicies: [] }, { resourcePolicies: [resourcePolicy(document(), '1', '')] }],
    ],
    [
      'a mismatched resource policy ARN',
      () => [
        { resourcePolicies: [] },
        { resourcePolicies: [{ ...resourcePolicy(document(), '1'), resourceArn: group + '-other' }] },
      ],
    ],
  ] as const)('prevents replacement after %s', async (_label, pages) => {
    answers('DescribeResourcePolicies', ...pages().map((page) => json(page)));
    await expect(allow()).resolves.toEqual({ kind: 'unknown' });
    noWrites();
  });

  it.each(['create', 'update', 'conflict'] as const)(
    '%s uses only the group policy and the latest revision on update',
    async (mode) => {
      const earlier = { Sid: 'Older', ...statement(putEvents, logResource) };
      const fresh = { Sid: 'Newer', ...statement(putEvents, `${group}:log-stream:another`) };
      const initial = mode === 'create' ? [] : [resourcePolicy(document(earlier), '1', 'old-name')];
      const current = mode === 'create' ? [] : [resourcePolicy(document(earlier, fresh), '3')];
      const accountPolicies = [{ policyScope: 'ACCOUNT', policyDocument: document(statement(putEvents, logResource)) }];
      answers(
        'DescribeResourcePolicies',
        json({ resourcePolicies: accountPolicies }),
        json({ resourcePolicies: initial }),
        json({ resourcePolicies: accountPolicies }),
        json({ resourcePolicies: current }),
      );
      let accepted: string | undefined;
      replies.set('PutResourcePolicy', ({ policyDocument }) => {
        if (mode === 'conflict') return refusal('InvalidParameterException');
        accepted = String(policyDocument);
        replies.set('DescribeResourcePolicies', ({ policyScope }) =>
          json({
            resourcePolicies: policyScope === 'ACCOUNT' ? accountPolicies : [resourcePolicy(accepted ?? '', '4')],
          }),
        );
        return json({});
      });
      await expect(read()).resolves.toMatchObject({ kind: 'missing' });
      await expect(allow()).resolves.toMatchObject(
        mode === 'conflict'
          ? { kind: 'refused', failure: { operation: 'PutResourcePolicy', code: 'InvalidParameterException' } }
          : { kind: 'confirmed' },
      );
      expect(bodies('PutResourcePolicy')).toEqual([
        {
          resourceArn: group,
          policyName:
            mode === 'create' ? expect.stringMatching(/^EmuForgeEventBridge-[a-f0-9-]+$/) : 'held-group-policy',
          policyDocument: expect.any(String),
          ...(mode !== 'create' && { expectedRevisionId: '3' }),
        },
      ]);
      const written = String(bodies('PutResourcePolicy')[0]?.policyDocument);
      expect(JSON.parse(written)).toEqual({
        Version: '2012-10-17',
        Statement: [
          ...(mode !== 'create' ? [earlier, fresh] : []),
          { Sid: expect.any(String), ...statement([createStream, putEvents], logResource) },
        ],
      });
      if (mode === 'conflict') expect(operations().at(-1)).toBe('PutResourcePolicy');
    },
  );
});

describe('function reads and grants', () => {
  const path = '/2015-03-31/functions/worker';
  const policyPath = path + '/policy';
  const found = (arn = fn) =>
    json({ Configuration: { FunctionArn: arn }, Code: { Location: 'https://invalid.example/function' } });
  const noPolicy = () => refusal('ResourceNotFoundException', 404);

  beforeEach(() => {
    selection.targetArn = fn;
    replies.set('GetFunction', () => found());
  });

  it('confirms the same unqualified function before treating a policy as absent', async () => {
    answers('GetPolicy', noPolicy());
    await expect(read()).resolves.toMatchObject({
      kind: 'missing',
      grant: { resource: fn, actions: ['lambda:InvokeFunction'] },
    });
    expect(operations()).toEqual(['DescribeRule', 'ListTargetsByRule', 'GetFunction', 'GetPolicy', 'GetFunction']);
    expect(bodies('GetFunction')).toEqual([
      { path, query: '' },
      { path, query: '' },
    ]);
    expect(bodies('GetPolicy')).toEqual([{ path: policyPath, query: '' }]);
  });

  it.each([
    ['disappeared', noPolicy, 'destination-missing'],
    ['changed identity', () => found(fn + '-other'), 'unknown'],
    ['lost identity', () => json({ Configuration: {} }), 'unknown'],
  ] as const)('skips a grant if the function %s during policy reads', async (_label, confirm, kind) => {
    answers('GetFunction', found(), confirm());
    answers('GetPolicy', noPolicy());
    await expect(allow()).resolves.toEqual({ kind });
    noWrites();
  });

  it('ends an incomplete or failed policy read without assuming an empty policy', async () => {
    answers('GetPolicy', json({}), refusal('AccessDeniedException', 403));
    await expect(allow()).resolves.toEqual({ kind: 'unknown' });
    await expect(allow()).rejects.toMatchObject({
      failure: { kind: 'access-denied', operation: 'GetPolicy', message: 'Request refused' },
    });
    expect(bodies('GetFunction')).toHaveLength(2);
    noWrites();
  });

  it.each(['accepted', 'duplicate'] as const)('reports an %s additive permission once', async (mode) => {
    const held = {
      Sid: 'EmuForgeEventBridgeroute',
      ...statement('lambda:InvokeFunction', fn),
      Principal: { Service: 'sns.amazonaws.com' },
    };
    answers('GetPolicy', json({ Policy: document(held) }));
    replies.set('AddPermission', ({ StatementId }) => {
      if (mode === 'duplicate') return refusal('ResourceConflictException', 409);
      const grant = {
        Sid: StatementId,
        Effect: 'Allow',
        Resource: fn,
        Principal: { Service: principal },
        Action: 'lambda:InvokeFunction',
        Condition: { ArnLike: { 'AWS:SourceArn': ruleArn } },
      };
      replies.set('GetPolicy', () => json({ Policy: document(held, grant) }));
      return json({ Statement: JSON.stringify(grant) }, 201);
    });
    await expect(allow()).resolves.toMatchObject(
      mode === 'accepted'
        ? { kind: 'confirmed' }
        : { kind: 'refused', failure: { operation: 'AddPermission', code: 'ResourceConflictException' } },
    );
    expect(bodies('AddPermission')).toEqual([
      {
        path: policyPath,
        query: '',
        StatementId: 'EmuForgeEventBridgeroute2',
        Action: 'lambda:InvokeFunction',
        Principal: principal,
        SourceArn: ruleArn,
      },
    ]);
    expect(bodies('GetPolicy')).toHaveLength(mode === 'accepted' ? 2 : 1);
  });
});
