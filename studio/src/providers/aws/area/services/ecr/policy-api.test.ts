import {
  DeleteRepositoryPolicyCommand,
  GetRepositoryPolicyCommand,
  SetRepositoryPolicyCommand,
  type ECRClient,
} from '@aws-sdk/client-ecr';
import { beforeEach, expect, it, vi } from 'vitest';

import { createAwsClient } from '../../../../../lib/aws/client-factory';
import { EngineCommandSessionRefusal } from '../../../../../lib/aws/engine-session';
import { RequestError } from '../../../../../lib/aws/request';
import { deleteRepositoryPolicy, readRepositoryPolicy, setRepositoryPolicy } from './policy-api';

vi.mock('../../../../../lib/aws/client-factory', () => ({ createAwsClient: vi.fn() }));

const send = vi.fn();
const endpoint = 'http://127.0.0.1:8313';
const name = 'team/app';
const signal = new AbortController().signal;
const text = '{\n  "Sid" : "한글 café"\n}';
const readFailure = {
  kind: 'other',
  operation: 'GetRepositoryPolicy',
  code: 'RepositoryPolicyNotFoundException',
} as const;

beforeEach(() => {
  send.mockReset();
  vi.mocked(createAwsClient).mockReturnValue({ send } as unknown as ECRClient);
});

it('gets the repository policy by name and preserves its text', async () => {
  send.mockResolvedValueOnce({ policyText: text });
  await expect(readRepositoryPolicy(endpoint, name, signal)).resolves.toEqual({ kind: 'set', text });
  expect(send).toHaveBeenCalledExactlyOnceWith(expect.any(GetRepositoryPolicyCommand), { abortSignal: signal });
  expect(send.mock.calls[0]?.[0]).toHaveProperty('input', { repositoryName: name });
});

it('reads a missing policy as none', async () => {
  send.mockRejectedValueOnce(new RequestError(readFailure));
  await expect(readRepositoryPolicy(endpoint, name, signal)).resolves.toEqual({ kind: 'none' });
});

it('keeps a session refusal carrying the policy missing code', async () => {
  send.mockRejectedValueOnce(new EngineCommandSessionRefusal({ Code: readFailure.code }));
  await expect(readRepositoryPolicy(endpoint, name, signal)).rejects.toMatchObject({
    failure: { ...readFailure, sessionRefused: true },
  });
});

it('keeps the abort reason even when it carries the policy missing code', async () => {
  const controller = new AbortController();
  const failure = new RequestError(readFailure);
  send.mockImplementationOnce(() => {
    controller.abort(failure);
    return Promise.reject(failure);
  });
  await expect(readRepositoryPolicy(endpoint, name, controller.signal)).rejects.toBe(failure);
});

it.each(['RepositoryNotFoundException', 'InvalidParameterException'])('keeps the refusal %s', async (code) => {
  const failure = new RequestError({ ...readFailure, code, message: 'Could not read' });
  send.mockRejectedValueOnce(failure);
  await expect(readRepositoryPolicy(endpoint, name, signal)).rejects.toMatchObject({ failure: failure.failure });
});

it.each([false, true])('sets the policy with force %s and returns the response text', async (force) => {
  send.mockResolvedValueOnce({ policyText: text });
  await expect(setRepositoryPolicy(endpoint, name, '{}', force, signal)).resolves.toBe(text);
  expect(send).toHaveBeenCalledExactlyOnceWith(expect.any(SetRepositoryPolicyCommand), { abortSignal: signal });
  expect(send.mock.calls[0]?.[0]).toHaveProperty('input', {
    repositoryName: name,
    policyText: '{}',
    ...(force ? { force: true } : {}),
  });
});

it.each([
  ['AccessDeniedException', { kind: 'access-denied', message: 'Explicit deny' }],
  ['InvalidParameterException', { kind: 'other', code: 'InvalidParameterException', message: 'Explicit deny' }],
])('reports the set refusal %s with its reason', async (Code, failure) => {
  send.mockRejectedValueOnce({ Code, message: 'Explicit deny', $metadata: { httpStatusCode: 400 } });
  await expect(setRepositoryPolicy(endpoint, name, text, false, signal)).rejects.toMatchObject({
    failure: { ...failure, operation: 'SetRepositoryPolicy' },
  });
});

it('deletes the policy by repository name and keeps any refusal', async () => {
  send.mockResolvedValueOnce({ policyText: text });
  await expect(deleteRepositoryPolicy(endpoint, name, signal)).resolves.toBeUndefined();
  expect(send).toHaveBeenCalledExactlyOnceWith(expect.any(DeleteRepositoryPolicyCommand), { abortSignal: signal });
  expect(send.mock.calls[0]?.[0]).toHaveProperty('input', { repositoryName: name });
  const failure = { ...readFailure, operation: 'DeleteRepositoryPolicy', message: 'No policy' };
  send.mockRejectedValueOnce(new RequestError(failure));
  await expect(deleteRepositoryPolicy(endpoint, name, signal)).rejects.toMatchObject({ failure });
});
