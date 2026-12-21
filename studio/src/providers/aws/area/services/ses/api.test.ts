import { GetEmailIdentityCommand, NotFoundException, SESv2Client } from '@aws-sdk/client-sesv2';
import { afterEach, expect, it, vi } from 'vitest';

import { EngineCommandSessionRefusal } from '../../../../../lib/aws/engine-session';
import { getEmailIdentity, senderKind, sesClient } from './api';

const endpoint = 'http://127.0.0.1:8310';
const name = 'Mixed+sender@Example.test';
const signal = new AbortController().signal;
const missingMessage = 'Identity is missing';
const ses = SESv2Client.prototype as { send: (command: GetEmailIdentityCommand) => Promise<unknown> };

afterEach(() => vi.restoreAllMocks());

it.each([
  ['EMAIL_ADDRESS', 'fixed-address'],
  ['DOMAIN', 'local-part'],
  ['MANAGED_DOMAIN', 'local-part'],
  ['UNKNOWN', 'unavailable'],
  [undefined, 'unavailable'],
] as const)('reads a sender of type %s', async (IdentityType, kind) => {
  const send = vi.spyOn(ses, 'send').mockResolvedValueOnce({ IdentityType });

  const read = await getEmailIdentity(endpoint, name, signal);

  expect(send).toHaveBeenCalledExactlyOnceWith(expect.any(GetEmailIdentityCommand), { abortSignal: signal });
  expect(send.mock.calls[0]?.[0]).toHaveProperty('input', { EmailIdentity: name });
  expect(read).toEqual({ found: true, identity: { IdentityType } });
  if (!read.found) throw new Error('Expected an identity');
  expect(senderKind(read.identity.IdentityType)).toBe(kind);
});

it('distinguishes a service NotFoundException from a session refusal with the same code and message', async () => {
  const send = vi.spyOn(ses, 'send');
  send
    .mockRejectedValueOnce(new NotFoundException({ $metadata: { httpStatusCode: 404 }, message: missingMessage }))
    .mockRejectedValueOnce(new EngineCommandSessionRefusal({ Code: 'NotFoundException', message: missingMessage }));

  await expect(getEmailIdentity(endpoint, name, signal)).resolves.toEqual({ found: false });
  await expect(getEmailIdentity(endpoint, name, signal)).rejects.toMatchObject({
    failure: {
      kind: 'other',
      operation: 'GetEmailIdentity',
      code: 'NotFoundException',
      message: missingMessage,
      sessionRefused: true,
    },
  });
});

it('reuses the loopback engine client and configures one SDK attempt', async () => {
  const client = sesClient(endpoint);
  expect(sesClient(endpoint)).toBe(client);
  expect(sesClient('http://127.0.0.1:8311')).not.toBe(client);
  await expect(client.config.maxAttempts()).resolves.toBe(1);
});
