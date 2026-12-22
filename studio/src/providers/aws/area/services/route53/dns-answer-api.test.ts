import { Route53Client, TestDNSAnswerCommand } from '@aws-sdk/client-route-53';
import { afterEach, assert, expect, it, vi } from 'vitest';

import { RequestError } from '../../../../../lib/aws/request';
import { route53Client } from './client';
import { isMissingDnsAnswerZone, testDnsAnswer, TEST_DNS_ANSWER } from './dns-answer-api';

const endpoint = 'http://127.0.0.1:8323';
const zoneId = 'Z0123456789ABCD';
const name = 'www.example.test.';
const sdk = Route53Client.prototype as {
  send: (command: TestDNSAnswerCommand, options: { abortSignal: AbortSignal }) => Promise<unknown>;
};

afterEach(() => vi.restoreAllMocks());

it('sends the three required members through the engine and keeps the six answer fields in their returned order', async () => {
  const answer = {
    RecordName: 'www.example.test',
    RecordType: 'A',
    ResponseCode: 'NOERROR',
    RecordData: ['192.0.2.2', '192.0.2.1', '192.0.2.2'],
    Nameserver: 'ns-1.example.test.',
    Protocol: 'UDP',
  };
  const send = vi.spyOn(sdk, 'send').mockResolvedValue({ ...answer, $metadata: { httpStatusCode: 200 } });
  const signal = new AbortController().signal;

  await expect(testDnsAnswer(endpoint, zoneId, name, 'A', signal)).resolves.toStrictEqual(answer);
  expect(send).toHaveBeenCalledOnce();
  const [command, options] = send.mock.calls[0] ?? [];
  expect(command).toBeInstanceOf(TestDNSAnswerCommand);
  expect(command?.input).toStrictEqual({ HostedZoneId: zoneId, RecordName: name, RecordType: 'A' });
  expect(options).toStrictEqual({ abortSignal: signal });
  expect(send.mock.contexts[0]).toBe(route53Client(endpoint));
});

it.each([
  ['NoSuchHostedZone', 404, true],
  ['InvalidInput', 400, false],
  ['AccessDenied', 403, false],
] as const)('distinguishes %s and preserves the reason', async (code, httpStatusCode, isMissing) => {
  const message = 'Reason returned by Route 53.';
  vi.spyOn(sdk, 'send').mockRejectedValue({ name: code, message, $fault: 'client', $metadata: { httpStatusCode } });

  const error: unknown = await testDnsAnswer(endpoint, zoneId, name, 'AAAA', new AbortController().signal).catch(
    (error: unknown) => error,
  );
  assert(error instanceof RequestError);
  expect(error.failure).toMatchObject({ operation: TEST_DNS_ANSWER, message });
  expect(isMissingDnsAnswerZone(error.failure)).toBe(isMissing);
});
