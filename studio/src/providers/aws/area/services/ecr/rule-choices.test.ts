import { ListSecretsCommand, type SecretsManagerClient } from '@aws-sdk/client-secrets-manager';
import { beforeEach, expect, it, vi } from 'vitest';

import { createAwsClient } from '../../../../../lib/aws/client-factory';
import { readRuleSecretPage, ruleSecretChoices } from './rule-choices';

vi.mock('../../../../../lib/aws/client-factory', () => ({ createAwsClient: vi.fn() }));

const endpoint = 'http://127.0.0.1:8306';
const first = {
  Name: 'ecr-pullthroughcache/first',
  ARN: 'arn:aws:secretsmanager:us-east-1:000000000000:secret:ecr-pullthroughcache/first-Abcdef',
};
const second = {
  Name: 'ecr-pullthroughcache/second',
  ARN: 'arn:aws:secretsmanager:us-east-1:000000000000:secret:ecr-pullthroughcache/second-Abcdef',
};
const send = vi.fn();

beforeEach(() => {
  send.mockReset();
  vi.mocked(createAwsClient).mockReturnValue({ send } as unknown as SecretsManagerClient);
});

it('reads filtered pages of 50 and displays the name and ARN of each usable choice', async () => {
  const signal = new AbortController().signal;
  const token = 'next+opaque';
  const input = { MaxResults: 50, Filters: [{ Key: 'name', Values: ['ecr-pullthroughcache/'] }] };
  send
    .mockResolvedValueOnce({ SecretList: [first, { Name: 'missing-arn' }], NextToken: token })
    .mockResolvedValueOnce({ SecretList: [second] });

  const source = ruleSecretChoices(endpoint);
  const choice = { name: first.Name, arn: first.ARN };
  await expect(source.read(endpoint, '', undefined, signal)).resolves.toStrictEqual({ items: [choice], next: token });
  await expect(readRuleSecretPage(endpoint, token, signal)).resolves.toStrictEqual({
    items: [{ name: second.Name, arn: second.ARN }],
  });
  expect(source.optionOf(choice)).toEqual({ label: first.Name, value: first.ARN, description: first.ARN });
  expect(source).toMatchObject({ endpoint, operation: 'ListSecrets', readAgainOnOpen: true });
  expect(send).toHaveBeenCalledTimes(2);
  expect(send).toHaveBeenNthCalledWith(1, expect.any(ListSecretsCommand), { abortSignal: signal });
  expect(send).toHaveBeenNthCalledWith(2, expect.any(ListSecretsCommand), { abortSignal: signal });
  expect(send.mock.calls.map(([command]) => command.input)).toStrictEqual([input, { ...input, NextToken: token }]);
});

it('preserves the shared list failure', async () => {
  const message = 'The local session may not list secrets.';
  send.mockRejectedValueOnce({
    name: 'AccessDeniedException',
    message,
    $fault: 'client',
    $metadata: { httpStatusCode: 403 },
  });

  await expect(readRuleSecretPage(endpoint, undefined, new AbortController().signal)).rejects.toMatchObject({
    failure: { kind: 'access-denied', operation: 'ListSecrets', message },
  });
});

it('rejects with the abort reason while waiting for the list', async () => {
  send.mockReturnValueOnce(new Promise(() => {}));
  const controller = new AbortController();
  const pending = readRuleSecretPage(endpoint, 'next', controller.signal);
  controller.abort();

  await expect(pending).rejects.toBe(controller.signal.reason);
  expect(send).toHaveBeenCalledOnce();
});
