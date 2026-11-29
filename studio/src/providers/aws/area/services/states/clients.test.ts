import { SFNClient } from '@aws-sdk/client-sfn';
import { expect, it, vi } from 'vitest';

import { createAwsClient } from '../../../../../lib/aws/client-factory';
import { sendStates } from './clients';

vi.mock('../../../../../lib/aws/client-factory', () => ({ createAwsClient: vi.fn() }));

it('sends through a client the area factory made for the engine address, ending at once when the signal aborts', async () => {
  const endpoint = 'http://127.0.0.1:8401';
  const client = Object.create(SFNClient.prototype) as SFNClient;
  vi.mocked(createAwsClient).mockReturnValue(client);
  const controller = new AbortController();
  const call = vi.fn(() => new Promise<never>(() => undefined));
  const pending = sendStates(endpoint, 'ListStateMachines', call, controller.signal);
  expect(createAwsClient).toHaveBeenLastCalledWith(SFNClient, { endpoint });
  expect(call).toHaveBeenCalledExactlyOnceWith(client, controller.signal);
  const reason = new Error('Page left');
  controller.abort(reason);
  await expect(pending).rejects.toBe(reason);

  await expect(
    sendStates(
      endpoint,
      'ListStateMachines',
      async () => {
        throw { $metadata: { httpStatusCode: 501 } };
      },
      new AbortController().signal,
    ),
  ).rejects.toMatchObject({ failure: { kind: 'not-implemented', operation: 'ListStateMachines' } });
});

it('makes one client per engine address and reuses it for the same address', () => {
  vi.mocked(createAwsClient).mockClear();
  const send = (endpoint: string) =>
    sendStates(endpoint, 'ListStateMachines', () => new Promise<never>(() => undefined), new AbortController().signal);
  void send('http://127.0.0.1:8402');
  void send('http://127.0.0.1:8402');
  void send('http://127.0.0.1:8403');
  expect(createAwsClient).toHaveBeenCalledTimes(2);
});
