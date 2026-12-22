import {
  DescribeAccountSettingsCommand,
  DisableEnhancedMonitoringCommand,
  EnableEnhancedMonitoringCommand,
  KinesisClient,
  UpdateMaxRecordSizeCommand,
  UpdateStreamWarmThroughputCommand,
} from '@aws-sdk/client-kinesis';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import {
  allowsWarmThroughput,
  disableShardMetrics,
  enableShardMetrics,
  readAccountSettings,
  updateMaxRecordSize,
  updateWarmThroughput,
} from './settings-updates';

const endpoint = 'http://127.0.0.1:8310';
const arn = 'arn:aws:kinesis:us-east-1:000000000000:stream/orders';
type Send = (command: object, options: { abortSignal: AbortSignal }) => Promise<unknown>;
const send = vi.fn<Send>();

beforeEach(() => {
  send.mockReset().mockResolvedValue({});
  vi.spyOn(KinesisClient.prototype as { send: Send }, 'send').mockImplementation(send);
});
afterEach(() => vi.restoreAllMocks());

const calls = [
  {
    operation: 'UpdateMaxRecordSize',
    command: UpdateMaxRecordSizeCommand,
    request: (signal: AbortSignal) => updateMaxRecordSize(endpoint, arn, 1025, signal),
    input: { StreamARN: arn, MaxRecordSizeInKiB: 1025 },
  },
  {
    operation: 'EnableEnhancedMonitoring',
    command: EnableEnhancedMonitoringCommand,
    request: (signal: AbortSignal) => enableShardMetrics(endpoint, arn, ['OutgoingBytes'], signal),
    input: { StreamARN: arn, ShardLevelMetrics: ['OutgoingBytes'] },
  },
  {
    operation: 'DisableEnhancedMonitoring',
    command: DisableEnhancedMonitoringCommand,
    request: (signal: AbortSignal) => disableShardMetrics(endpoint, arn, ['IncomingBytes'], signal),
    input: { StreamARN: arn, ShardLevelMetrics: ['IncomingBytes'] },
  },
  {
    operation: 'DescribeAccountSettings',
    command: DescribeAccountSettingsCommand,
    request: (signal: AbortSignal) => readAccountSettings(endpoint, signal),
    input: {},
  },
  {
    operation: 'UpdateStreamWarmThroughput',
    command: UpdateStreamWarmThroughputCommand,
    request: (signal: AbortSignal) => updateWarmThroughput(endpoint, arn, 0, signal),
    input: { StreamARN: arn, WarmThroughputMiBps: 0 },
  },
];

it.each(calls)('sends $operation with only its input members and signal', async ({ command, request, input }) => {
  const { signal } = new AbortController();
  await request(signal);
  expect(send).toHaveBeenCalledExactlyOnceWith(expect.any(command), { abortSignal: signal });
  expect(send.mock.calls[0]?.[0]).toHaveProperty('input', input);
});

it.each(calls)('preserves the actual operation on $operation refusal', async ({ operation, request }) => {
  send.mockRejectedValue({
    name: 'ValidationException',
    message: 'Operation refused.',
    $fault: 'client',
    $metadata: { httpStatusCode: 400 },
  });
  await expect(request(new AbortController().signal)).rejects.toMatchObject({
    failure: { operation, code: 'ValidationException', message: 'Operation refused.' },
  });
});

it.each([
  [undefined, false],
  ['DISABLED', false],
  ['UNRECOGNIZED', false],
  ['ENABLED', true],
  ['ENABLED_UNTIL_EARLIEST_ALLOWED_END', true],
] as const)('reports the account commitment %s and its eligibility', async (status, eligible) => {
  send.mockResolvedValue(status === undefined ? {} : { MinimumThroughputBillingCommitment: { Status: status } });
  const answer = await readAccountSettings(endpoint, new AbortController().signal);
  expect(answer.commitmentStatus).toBe(status);
  expect(allowsWarmThroughput(answer.commitmentStatus)).toBe(eligible);
});
