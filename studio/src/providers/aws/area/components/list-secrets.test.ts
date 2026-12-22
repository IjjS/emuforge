import { ListSecretsCommand, SecretsManagerClient } from '@aws-sdk/client-secrets-manager';
import { expect, it, vi } from 'vitest';

import { createAwsClient } from '../../../../lib/aws/client-factory';
import { listSecrets } from './list-secrets';

vi.mock('../../../../lib/aws/client-factory', () => ({ createAwsClient: vi.fn() }));

it('passes Secrets Manager listing inputs, its abort signal and the answer through unchanged', async () => {
  const endpoint = 'http://127.0.0.1:8306';
  const input = { IncludePlannedDeletion: true, MaxResults: 50, NextToken: 'opaque token' };
  const output = {
    SecretList: [{ Name: 'scheduled', DeletedDate: new Date('2026-12-22T00:00:00Z') }],
    NextToken: 'more',
  };
  const signal = new AbortController().signal;
  const send = vi.fn().mockResolvedValue(output);
  vi.mocked(createAwsClient).mockReturnValue({ send } as unknown as SecretsManagerClient);

  await expect(listSecrets(endpoint, input, signal)).resolves.toBe(output);
  expect(createAwsClient).toHaveBeenCalledExactlyOnceWith(SecretsManagerClient, { endpoint });
  expect(send).toHaveBeenCalledExactlyOnceWith(expect.any(ListSecretsCommand), { abortSignal: signal });
  expect(send.mock.calls[0]?.[0].input).toBe(input);
});
