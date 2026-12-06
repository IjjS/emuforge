import { CreateHostedZoneCommand, Route53Client } from '@aws-sdk/client-route-53';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { RequestError, UNREADABLE_ANSWER } from '../../../../../lib/aws/request';
import { route53Client } from './client';
import { createHostedZone } from './create-api';

const ENDPOINT = 'http://127.0.0.1:8315';
const input = { name: 'Example.test', comment: 'c', vpcId: 'vpc-1' };

function mockSend() {
  return vi.spyOn(
    Route53Client.prototype as {
      send: (command: CreateHostedZoneCommand, options: { abortSignal: AbortSignal }) => Promise<unknown>;
    },
    'send',
  );
}

let send: ReturnType<typeof mockSend>;
const signal = () => new AbortController().signal;

beforeEach(() => {
  send = mockSend();
});
afterEach(() => vi.restoreAllMocks());

it('sends the form request in the configured region and returns the answer’s name and bare ID', async () => {
  send.mockResolvedValue({
    HostedZone: { Id: '/hostedzone/Z2', Name: 'example.test.' },
    $metadata: { httpStatusCode: 201 },
  });
  const client = route53Client(ENDPOINT);
  vi.spyOn(client.config, 'region').mockResolvedValue('us-west-2');
  const abortSignal = signal();

  await expect(createHostedZone(ENDPOINT, input, abortSignal)).resolves.toStrictEqual({
    kind: 'created',
    id: 'Z2',
    name: 'example.test.',
  });
  expect(send).toHaveBeenCalledTimes(1);
  const [command, options] = send.mock.calls[0] ?? [];
  expect(command).toBeInstanceOf(CreateHostedZoneCommand);
  expect(command?.input).toStrictEqual({
    Name: 'Example.test',
    HostedZoneConfig: { Comment: 'c', PrivateZone: true },
    VPC: { VPCId: 'vpc-1', VPCRegion: 'us-west-2' },
    CallerReference: expect.any(String) as string,
  });
  expect(options).toStrictEqual({ abortSignal });
});

it.each([
  ['InvalidDomainName', 'name-refused'],
  ['InvalidVPCId', 'vpc-refused'],
])('returns %s with its failure', async (code, kind) => {
  const failure = { kind: 'other', operation: 'CreateHostedZone', code, message: 'Emulator refusal' } as const;
  send.mockRejectedValue(new RequestError(failure));
  await expect(createHostedZone(ENDPOINT, input, signal())).resolves.toStrictEqual({ kind, failure });
});

it.each(['HostedZoneAlreadyExists', 'InvalidInput'])('throws other refusals such as %s', async (code) => {
  const failure = { kind: 'other', operation: 'CreateHostedZone', code, message: 'Emulator refusal' } as const;
  send.mockRejectedValue(new RequestError(failure));
  await expect(createHostedZone(ENDPOINT, input, signal())).rejects.toMatchObject({ failure });
});

it('throws a CreateHostedZone failure when the success has no zone ID', async () => {
  send.mockResolvedValue({ HostedZone: { Name: 'example.test.' }, $metadata: { httpStatusCode: 201 } });
  await expect(createHostedZone(ENDPOINT, input, signal())).rejects.toMatchObject({
    failure: { kind: 'other', operation: 'CreateHostedZone', code: UNREADABLE_ANSWER },
  });
});

it('throws the 501 failure of CreateHostedZone', async () => {
  send.mockRejectedValue({ Code: 'NotImplemented', $metadata: { httpStatusCode: 501 } });
  await expect(createHostedZone(ENDPOINT, input, signal())).rejects.toMatchObject({
    failure: { kind: 'not-implemented', operation: 'CreateHostedZone' },
  });
});

it('rejects an already-aborted request without sending', async () => {
  const abortSignal = AbortSignal.abort();
  await expect(createHostedZone(ENDPOINT, input, abortSignal)).rejects.toBe(abortSignal.reason);
  expect(send).not.toHaveBeenCalled();
});

it('rejects a pending request on abort', async () => {
  const controller = new AbortController();
  let markDispatched!: () => void;
  const dispatched = new Promise<void>((resolve) => {
    markDispatched = resolve;
  });
  send.mockImplementationOnce(() => {
    markDispatched();
    return new Promise(() => undefined);
  });
  const pending = createHostedZone(ENDPOINT, input, controller.signal);
  await dispatched;
  controller.abort();
  await expect(pending).rejects.toBe(controller.signal.reason);
  expect(send).toHaveBeenCalledTimes(1);
});
