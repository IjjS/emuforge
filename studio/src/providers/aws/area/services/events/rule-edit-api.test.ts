import { DescribeRuleCommand, EventBridgeClient, PutRuleCommand } from '@aws-sdk/client-eventbridge';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { createAwsClient } from '../../../../../lib/aws/client-factory';
import * as ruleApi from './rule-api';
import { saveRule } from './rule-edit-api';
import { editRuleInput, INITIAL_RULE_FORM } from './rule-form';

vi.mock('../../../../../lib/aws/client-factory', () => ({ createAwsClient: vi.fn() }));

const endpoint = 'http://127.0.0.1:8306';
const send =
  vi.fn<(command: DescribeRuleCommand | PutRuleCommand, options: { abortSignal: AbortSignal }) => Promise<unknown>>();
const form = { ...INITIAL_RULE_FORM, name: 'route', pattern: '{ "source": ["shop"] }' };
const read = { State: 'DISABLED' } as const;
const address = { Name: 'route', EventBusName: 'orders' };

beforeEach(() => {
  send.mockReset();
  const client = Object.assign(Object.create(EventBridgeClient.prototype) as EventBridgeClient, { send });
  vi.mocked(createAwsClient).mockReturnValue(client);
});

afterEach(() => vi.restoreAllMocks());

function save(signal = new AbortController().signal) {
  return saveRule(endpoint, 'orders', 'route', form, signal);
}

function refusal(name: string, message: string) {
  return { name, message, $fault: 'client', $metadata: { httpStatusCode: 400 } };
}

it('reads the named rule, then replaces it using the state from that read', async () => {
  send.mockResolvedValueOnce(read).mockResolvedValueOnce({});
  const { signal } = new AbortController();
  await expect(save(signal)).resolves.toStrictEqual({ kind: 'saved' });
  expect(send.mock.calls).toEqual([
    [expect.any(DescribeRuleCommand), { abortSignal: signal }],
    [expect.any(PutRuleCommand), { abortSignal: signal }],
  ]);
  expect(send.mock.calls.map(([{ input }]) => input)).toStrictEqual([
    address,
    editRuleInput(form, 'orders', 'route', read),
  ]);
});

it('reports the missing rule with the returned message and sends no PutRule', async () => {
  send.mockRejectedValueOnce(refusal('ResourceNotFoundException', 'Rule route does not exist.'));
  await expect(save()).resolves.toStrictEqual({ kind: 'gone', message: 'Rule route does not exist.' });
  expect(send).toHaveBeenCalledExactlyOnceWith(expect.any(DescribeRuleCommand), expect.anything());
});

it('propagates a write refusal naming PutRule', async () => {
  send.mockResolvedValueOnce(read).mockRejectedValueOnce(refusal('InvalidEventPatternException', 'Bad pattern'));
  await expect(save()).rejects.toMatchObject({
    failure: { operation: 'PutRule', code: 'InvalidEventPatternException', message: 'Bad pattern' },
  });
  expect(send).toHaveBeenCalledTimes(2);
});

it('propagates a read refusal naming DescribeRule and sends no PutRule', async () => {
  send.mockRejectedValueOnce({ $metadata: { httpStatusCode: 501 } });
  await expect(save()).rejects.toMatchObject({ failure: { operation: 'DescribeRule', kind: 'not-implemented' } });
  expect(send).toHaveBeenCalledExactlyOnceWith(expect.any(DescribeRuleCommand), expect.anything());
});

it('sends no PutRule if the signal aborts after the rule was read', async () => {
  const controller = new AbortController();
  const reason = new Error('Page left');
  const getRule = ruleApi.getRule;
  vi.spyOn(ruleApi, 'getRule').mockImplementationOnce(async (...args) => {
    const answer = await getRule(...args);
    controller.abort(reason);
    return answer;
  });
  send.mockResolvedValueOnce(read);

  await expect(save(controller.signal)).rejects.toBe(reason);
  expect(send).toHaveBeenCalledExactlyOnceWith(expect.any(DescribeRuleCommand), { abortSignal: controller.signal });
});
