import {
  DeleteLifecyclePolicyCommand,
  GetLifecyclePolicyCommand,
  PutLifecyclePolicyCommand,
  StartLifecyclePolicyPreviewCommand,
  type ECRClient,
} from '@aws-sdk/client-ecr';
import { beforeEach, expect, it, vi } from 'vitest';

import { createAwsClient } from '../../../../../lib/aws/client-factory';
import { EngineCommandSessionRefusal } from '../../../../../lib/aws/engine-session';
import { RequestError } from '../../../../../lib/aws/request';
import {
  deleteLifecyclePolicy,
  putLifecyclePolicy,
  readLifecyclePolicy,
  startLifecyclePolicyPreview,
} from './lifecycle-api';

vi.mock('../../../../../lib/aws/client-factory', () => ({ createAwsClient: vi.fn() }));

const send = vi.fn();
const endpoint = 'http://127.0.0.1:8313';
const name = 'team/app';
const signal = new AbortController().signal;
const text = '{\n  "rules" : []\n}';
const readFailure = {
  kind: 'other',
  operation: 'GetLifecyclePolicy',
  code: 'LifecyclePolicyNotFoundException',
} as const;

beforeEach(() => {
  send.mockReset();
  vi.mocked(createAwsClient).mockReturnValue({ send } as unknown as ECRClient);
});

it('gets the lifecycle policy by repository name and preserves its text', async () => {
  send.mockResolvedValueOnce({ lifecyclePolicyText: text, lastEvaluatedAt: new Date(0) });
  await expect(readLifecyclePolicy(endpoint, name, signal)).resolves.toEqual({ kind: 'set', text });
  expect(send).toHaveBeenCalledExactlyOnceWith(expect.any(GetLifecyclePolicyCommand), { abortSignal: signal });
  expect(send.mock.calls[0]?.[0]).toHaveProperty('input', { repositoryName: name });
});

it('reads a missing lifecycle policy as none', async () => {
  send.mockRejectedValueOnce(new RequestError(readFailure));
  await expect(readLifecyclePolicy(endpoint, name, signal)).resolves.toEqual({ kind: 'none' });
});

it('keeps a session refusal carrying the lifecycle policy missing code', async () => {
  send.mockRejectedValueOnce(new EngineCommandSessionRefusal({ Code: readFailure.code }));
  await expect(readLifecyclePolicy(endpoint, name, signal)).rejects.toMatchObject({
    failure: { ...readFailure, sessionRefused: true },
  });
});

it('keeps the abort reason even when it carries the lifecycle policy missing code', async () => {
  const controller = new AbortController();
  const failure = new RequestError(readFailure);
  send.mockImplementationOnce(() => {
    controller.abort(failure);
    return Promise.reject(failure);
  });
  await expect(readLifecyclePolicy(endpoint, name, controller.signal)).rejects.toBe(failure);
});

it.each(['RepositoryNotFoundException', 'InvalidParameterException'])('keeps the refusal %s', async (code) => {
  const failure = { ...readFailure, code, message: 'Could not read' };
  send.mockRejectedValueOnce(new RequestError(failure));
  await expect(readLifecyclePolicy(endpoint, name, signal)).rejects.toMatchObject({ failure });
});

it('puts the lifecycle policy with the requested text and returns the response text', async () => {
  send.mockResolvedValueOnce({ lifecyclePolicyText: '{"rules":[]}' });
  await expect(putLifecyclePolicy(endpoint, name, text, signal)).resolves.toBe('{"rules":[]}');
  expect(send).toHaveBeenCalledExactlyOnceWith(expect.any(PutLifecyclePolicyCommand), { abortSignal: signal });
  expect(send.mock.calls[0]?.[0]).toHaveProperty('input', { repositoryName: name, lifecyclePolicyText: text });
});

it('keeps the put refusal code and message', async () => {
  const failure = {
    kind: 'other',
    operation: 'PutLifecyclePolicy',
    code: 'InvalidParameterException',
    message: 'Missing rules',
  } as const;
  send.mockRejectedValueOnce(new RequestError(failure));
  await expect(putLifecyclePolicy(endpoint, name, '{}', signal)).rejects.toMatchObject({ failure });
});

it('deletes the lifecycle policy by repository name', async () => {
  send.mockResolvedValueOnce({});
  await expect(deleteLifecyclePolicy(endpoint, name, signal)).resolves.toBeUndefined();
  expect(send).toHaveBeenCalledExactlyOnceWith(expect.any(DeleteLifecyclePolicyCommand), { abortSignal: signal });
  expect(send.mock.calls[0]?.[0]).toHaveProperty('input', { repositoryName: name });
});

it.each([undefined, text])('starts the lifecycle preview with text %j', async (lifecyclePolicyText) => {
  send.mockResolvedValueOnce({ status: 'IN_PROGRESS' });
  await expect(startLifecyclePolicyPreview(endpoint, name, lifecyclePolicyText, signal)).resolves.toEqual({
    kind: 'known',
    value: 'IN_PROGRESS',
  });
  expect(send).toHaveBeenCalledExactlyOnceWith(expect.any(StartLifecyclePolicyPreviewCommand), { abortSignal: signal });
  expect(send.mock.calls[0]?.[0]).toHaveProperty('input', {
    repositoryName: name,
    ...(lifecyclePolicyText === undefined ? {} : { lifecyclePolicyText }),
  });
});

it('keeps the preview start refusal code and message', async () => {
  const failure = {
    kind: 'other',
    operation: 'StartLifecyclePolicyPreview',
    code: 'LifecyclePolicyPreviewInProgressException',
    message: 'A preview is already running',
  } as const;
  send.mockRejectedValueOnce(new RequestError(failure));
  await expect(startLifecyclePolicyPreview(endpoint, name, undefined, signal)).rejects.toMatchObject({ failure });
});
