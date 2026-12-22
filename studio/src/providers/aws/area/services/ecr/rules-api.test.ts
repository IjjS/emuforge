import {
  CreatePullThroughCacheRuleCommand,
  DeletePullThroughCacheRuleCommand,
  DescribePullThroughCacheRulesCommand,
  UpdatePullThroughCacheRuleCommand,
  ValidatePullThroughCacheRuleCommand,
  type ECRClient,
} from '@aws-sdk/client-ecr';
import { beforeEach, expect, it, vi } from 'vitest';

import { createAwsClient } from '../../../../../lib/aws/client-factory';
import { EngineCommandSessionRefusal } from '../../../../../lib/aws/engine-session';
import { createRule, deleteRule, listRules, readRule, updateRule, validateRule } from './rules-api';

vi.mock('../../../../../lib/aws/client-factory', () => ({ createAwsClient: vi.fn() }));

const endpoint = 'http://127.0.0.1:8306';
const prefix = 'team/cache/';
const upstream = 'quay.io';
const credentialArn = 'arn:aws:secretsmanager:us-east-1:000000000000:secret:ecr-pullthroughcache/quay-Abcdef';
const customRoleArn = 'arn:aws:iam::000000000000:role/cache';
const identity = { ecrRepositoryPrefix: prefix };
const minimalCreate = { ...identity, upstreamRegistryUrl: upstream };
const send = vi.fn();

function serviceError(name: string, message: string, status = 400) {
  return { name, message, $fault: 'client', $metadata: { httpStatusCode: status } };
}

beforeEach(() => {
  send.mockReset();
  vi.mocked(createAwsClient).mockReturnValue({ send } as unknown as ECRClient);
});

it('lists pages of 25 in service order and preserves an opaque continuation', async () => {
  const signal = new AbortController().signal;
  const rows = [
    { ...identity, customRoleArn: '', createdAt: new Date('2026-12-22T00:00:00Z') },
    { ecrRepositoryPrefix: 'ROOT', updatedAt: new Date('2026-12-22T00:10:00Z') },
  ];
  const token = 'a/+= opaque token';
  send.mockResolvedValueOnce({ pullThroughCacheRules: rows, nextToken: token }).mockResolvedValueOnce({});

  await expect(listRules(endpoint, undefined, signal)).resolves.toStrictEqual({ items: rows, next: token });
  await expect(listRules(endpoint, token, signal)).resolves.toStrictEqual({ items: [] });
  expect(send).toHaveBeenNthCalledWith(1, expect.any(DescribePullThroughCacheRulesCommand), { abortSignal: signal });
  expect(send).toHaveBeenNthCalledWith(2, expect.any(DescribePullThroughCacheRulesCommand), { abortSignal: signal });
  expect(send.mock.calls.map(([command]) => command.input)).toStrictEqual([
    { maxResults: 25 },
    { maxResults: 25, nextToken: token },
  ]);
});

it('sends only the exact prefix and preserves omitted settings and an explicit empty role', async () => {
  const signal = new AbortController().signal;
  const anonymous = { ...minimalCreate, upstreamRepositoryPrefix: 'nested/' };
  const cleared = { ...anonymous, customRoleArn: '' };
  send
    .mockResolvedValueOnce({ pullThroughCacheRules: [{ ecrRepositoryPrefix: 'team/cache' }, anonymous] })
    .mockResolvedValueOnce({ pullThroughCacheRules: [cleared] });

  await expect(readRule(endpoint, prefix, signal)).resolves.toStrictEqual({ kind: 'found', rule: anonymous });
  await expect(readRule(endpoint, prefix, signal)).resolves.toStrictEqual({ kind: 'found', rule: cleared });
  expect(send).toHaveBeenNthCalledWith(1, expect.any(DescribePullThroughCacheRulesCommand), { abortSignal: signal });
  expect(send.mock.calls.map(([command]) => command.input)).toStrictEqual([
    { ecrRepositoryPrefixes: [prefix] },
    { ecrRepositoryPrefixes: [prefix] },
  ]);
});

it.each([{ rows: [] }, { rows: [{ ecrRepositoryPrefix: 'team/cache' }] }])(
  'reports an exact read with rows $rows as missing',
  async ({ rows }) => {
    send.mockResolvedValueOnce({ pullThroughCacheRules: rows });
    await expect(readRule(endpoint, prefix, new AbortController().signal)).resolves.toStrictEqual({
      kind: 'not-found',
    });
  },
);

const selectedRequests = {
  read: (signal: AbortSignal) => readRule(endpoint, prefix, signal),
  update: (signal: AbortSignal) => updateRule(endpoint, { ...identity, customRoleArn }, signal),
  delete: (signal: AbortSignal) => deleteRule(endpoint, prefix, signal),
  validate: (signal: AbortSignal) => validateRule(endpoint, prefix, signal),
};

it.each(Object.entries(selectedRequests))('reports the missing rule on %s', async (_name, request) => {
  send.mockRejectedValueOnce(serviceError('PullThroughCacheRuleNotFoundException', 'The rule was deleted.'));

  await expect(request(new AbortController().signal)).resolves.toStrictEqual({ kind: 'not-found' });
});

it.each([
  ['minimal', minimalCreate],
  [
    'with all optional fields',
    { ...minimalCreate, upstreamRegistry: 'quay', upstreamRepositoryPrefix: 'team/', credentialArn, customRoleArn },
  ],
] as const)('creates a rule %s and sends only supplied members', async (_name, input) => {
  const signal = new AbortController().signal;
  send.mockResolvedValueOnce(identity);

  await expect(createRule(endpoint, input, signal)).resolves.toStrictEqual(identity);
  expect(send).toHaveBeenCalledExactlyOnceWith(expect.any(CreatePullThroughCacheRuleCommand), { abortSignal: signal });
  expect(send.mock.calls[0]?.[0].input).toStrictEqual(input);
});

it.each([
  ['credential', { credentialArn }],
  ['role', { customRoleArn }],
  ['credential and role', { credentialArn, customRoleArn }],
  ['clear role', { customRoleArn: '' }],
  ['credential and clear role', { credentialArn, customRoleArn: '' }],
] as const)('updates only the supplied %s settings', async (_name, fields) => {
  const signal = new AbortController().signal;
  const input = { ...identity, ...fields };
  send.mockResolvedValueOnce({});

  await expect(updateRule(endpoint, input, signal)).resolves.toStrictEqual({ kind: 'updated' });
  expect(send).toHaveBeenCalledExactlyOnceWith(expect.any(UpdatePullThroughCacheRuleCommand), { abortSignal: signal });
  expect(send.mock.calls[0]?.[0].input).toStrictEqual(input);
});

it('distinguishes a missing replacement secret from a missing rule', async () => {
  const message = 'The specified secret ARN was not found.';
  send.mockRejectedValueOnce(serviceError('SecretNotFoundException', message));

  await expect(updateRule(endpoint, { ...identity, credentialArn }, new AbortController().signal)).resolves.toEqual({
    kind: 'credential-not-found',
    failure: { kind: 'other', operation: 'UpdatePullThroughCacheRule', code: 'SecretNotFoundException', message },
  });
});

it('deletes by the exact stored prefix alone', async () => {
  const signal = new AbortController().signal;
  send.mockResolvedValueOnce(identity);

  await expect(deleteRule(endpoint, prefix, signal)).resolves.toStrictEqual({ kind: 'deleted' });
  expect(send).toHaveBeenCalledExactlyOnceWith(expect.any(DeletePullThroughCacheRuleCommand), { abortSignal: signal });
  expect(send.mock.calls[0]?.[0].input).toStrictEqual(identity);
});

it.each([
  ['valid', { isValid: true, failure: '' }, { kind: 'valid' }],
  [
    'invalid with both fields',
    { isValid: false, failure: '{"failureCode":"Denied","failureReason":"Refused"}' },
    { kind: 'invalid', failureCode: 'Denied', failureReason: 'Refused' },
  ],
  [
    'invalid with a code',
    { isValid: false, failure: '{"failureCode":"Denied","failureReason":7}' },
    { kind: 'invalid', failureCode: 'Denied' },
  ],
  [
    'invalid with a reason',
    { isValid: false, failure: '{"failureReason":"Refused"}' },
    { kind: 'invalid', failureReason: 'Refused' },
  ],
  [
    'invalid with literal text',
    { isValid: false, failure: ' Refused ' },
    { kind: 'invalid', failureText: ' Refused ' },
  ],
  ['invalid with broken JSON', { isValid: false, failure: '{"why"' }, { kind: 'invalid', failureText: '{"why"' }],
  [
    'invalid with unknown JSON fields',
    { isValid: false, failure: '{"why":"Refused"}' },
    { kind: 'invalid', failureText: '{"why":"Refused"}' },
  ],
  ['invalid without details', { isValid: false }, { kind: 'invalid' }],
  ['no verdict', { failure: 'Uncertain' }, { kind: 'no-result' }],
] as const)('validates with the stored prefix only and reports %s', async (_name, output, result) => {
  const signal = new AbortController().signal;
  send.mockResolvedValueOnce(output);

  await expect(validateRule(endpoint, prefix, signal)).resolves.toStrictEqual(result);
  expect(send).toHaveBeenCalledExactlyOnceWith(expect.any(ValidatePullThroughCacheRuleCommand), {
    abortSignal: signal,
  });
  expect(send.mock.calls[0]?.[0].input).toStrictEqual(identity);
});

it('preserves the original service refusal and operation', async () => {
  const message = 'The rule already exists.';
  send.mockRejectedValueOnce(serviceError('PullThroughCacheRuleAlreadyExistsException', message));

  await expect(createRule(endpoint, minimalCreate, new AbortController().signal)).rejects.toMatchObject({
    failure: {
      kind: 'other',
      operation: 'CreatePullThroughCacheRule',
      code: 'PullThroughCacheRuleAlreadyExistsException',
      message,
    },
  });
});

it('keeps a missing-rule code from a session refusal separate', async () => {
  const code = 'PullThroughCacheRuleNotFoundException';
  const message = 'Refused by the session gate.';
  send.mockRejectedValueOnce(new EngineCommandSessionRefusal(serviceError(code, message, 401)));

  await expect(readRule(endpoint, prefix, new AbortController().signal)).rejects.toMatchObject({
    failure: { kind: 'other', operation: 'DescribePullThroughCacheRules', code, message, sessionRefused: true },
  });
});

it('preserves the shared not-implemented failure', async () => {
  send.mockRejectedValueOnce(serviceError('NotImplemented', 'Cannot validate rules.', 501));

  await expect(validateRule(endpoint, prefix, new AbortController().signal)).rejects.toMatchObject({
    failure: { kind: 'not-implemented', operation: 'ValidatePullThroughCacheRule' },
  });
});

it.each(
  Object.entries({
    ...selectedRequests,
    list: (signal: AbortSignal) => listRules(endpoint, undefined, signal),
    create: (signal: AbortSignal) => createRule(endpoint, minimalCreate, signal),
  }),
)('rejects an aborted %s without returning a result or sending again', async (_name, request) => {
  send.mockReturnValueOnce(new Promise(() => {}));
  const controller = new AbortController();
  const pending = request(controller.signal);
  controller.abort(new DOMException('The attempt was retired.', 'AbortError'));

  await expect(pending).rejects.toBe(controller.signal.reason);
  await expect(request(controller.signal)).rejects.toBe(controller.signal.reason);
  expect(send).toHaveBeenCalledOnce();
});
