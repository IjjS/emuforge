import { GetLifecyclePolicyPreviewCommand, type ECRClient } from '@aws-sdk/client-ecr';
import { beforeEach, expect, it, vi } from 'vitest';

import { createAwsClient } from '../../../../../lib/aws/client-factory';
import { EngineCommandSessionRefusal } from '../../../../../lib/aws/engine-session';
import { RequestError } from '../../../../../lib/aws/request';
import { isPreviewRunning, readLifecyclePolicyPreview } from './preview-api';

vi.mock('../../../../../lib/aws/client-factory', () => ({ createAwsClient: vi.fn() }));

const send = vi.fn();
const endpoint = 'http://127.0.0.1:8313';
const name = 'team/app';
const signal = new AbortController().signal;
const failure = {
  kind: 'other',
  operation: 'GetLifecyclePolicyPreview',
  code: 'LifecyclePolicyPreviewNotFoundException',
} as const;
const known = (value: string) => ({ kind: 'known', value });
const given = (value: unknown) => ({ kind: 'given', value });

beforeEach(() => {
  send.mockReset();
  vi.mocked(createAwsClient).mockReturnValue({ send } as unknown as ECRClient);
});

it.each([
  ['all', undefined, {}],
  ['all', 'next', { nextToken: 'next' }],
  ['tagged', undefined, { filter: { tagStatus: 'TAGGED' } }],
  ['untagged', undefined, { filter: { tagStatus: 'UNTAGGED' } }],
] as const)('reads %s preview images with token %s', async (choice, token, extra) => {
  send.mockResolvedValueOnce({ status: 'COMPLETE' });
  await readLifecyclePolicyPreview(endpoint, name, { choice, token }, signal);
  expect(send).toHaveBeenCalledExactlyOnceWith(expect.any(GetLifecyclePolicyPreviewCommand), { abortSignal: signal });
  const command: unknown = send.mock.calls[0]?.[0];
  expect(command).toBeInstanceOf(GetLifecyclePolicyPreviewCommand);
  expect((command as GetLifecyclePolicyPreviewCommand).input).toStrictEqual({
    repositoryName: name,
    maxResults: 25,
    ...extra,
  });
});

it('reads a missing preview as none', async () => {
  send.mockRejectedValueOnce(new RequestError(failure));
  await expect(readLifecyclePolicyPreview(endpoint, name, { choice: 'all' }, signal)).resolves.toEqual({
    kind: 'none',
  });
});

it('keeps a session refusal carrying the missing preview code', async () => {
  send.mockRejectedValueOnce(new EngineCommandSessionRefusal({ Code: failure.code }));
  await expect(readLifecyclePolicyPreview(endpoint, name, { choice: 'all' }, signal)).rejects.toMatchObject({
    failure: { ...failure, sessionRefused: true },
  });
});

it('keeps the abort reason even when it carries the missing preview code', async () => {
  const controller = new AbortController();
  const reason = new RequestError(failure);
  send.mockImplementationOnce(() => {
    controller.abort(reason);
    return Promise.reject(reason);
  });
  await expect(readLifecyclePolicyPreview(endpoint, name, { choice: 'all' }, controller.signal)).rejects.toBe(reason);
});

it('keeps any other refusal', async () => {
  const other = { ...failure, code: 'RepositoryNotFoundException', message: 'No repository' };
  send.mockRejectedValueOnce(new RequestError(other));
  await expect(readLifecyclePolicyPreview(endpoint, name, { choice: 'all' }, signal)).rejects.toMatchObject({
    failure: other,
  });
});

it('reads a running preview without rows, summary or text', async () => {
  send.mockResolvedValueOnce({ status: 'IN_PROGRESS' });
  await expect(readLifecyclePolicyPreview(endpoint, name, { choice: 'all' }, signal)).resolves.toEqual({
    kind: 'preview',
    status: known('IN_PROGRESS'),
    rows: [],
    summary: undefined,
    text: undefined,
    next: undefined,
  });
});

it('reads the complete preview in the emulator order with classified values and summary entries', async () => {
  const first = {
    imageDigest: 'sha256:1',
    imageTags: ['v2', 'latest'],
    imagePushedAt: new Date(1000),
    appliedRulePriority: 1,
  };
  const second = { imageDigest: 'sha256:2', appliedRulePriority: 2 };
  const otherTransition = { type: 'TRANSITION', targetStorageClass: 'OTHER' };
  const otherAction = { type: 'DELETE' };
  send.mockResolvedValueOnce({
    status: 'COMPLETE',
    lifecyclePolicyText: '{"rules":[]}',
    previewResults: [
      { ...first, action: { type: 'EXPIRE' }, storageClass: 'STANDARD' },
      { ...second, action: { type: 'TRANSITION', targetStorageClass: 'ARCHIVE' }, storageClass: 'ARCHIVE' },
      { action: otherTransition, storageClass: 'GLACIER' },
      { action: otherAction },
    ],
    summary: {
      expiringImageTotalCount: 2,
      transitioningImageTotalCounts: [
        { targetStorageClass: 'ARCHIVE', imageTotalCount: 3 },
        { targetStorageClass: 'GLACIER', imageTotalCount: 1 },
      ],
    },
    nextToken: 'next',
  });
  await expect(readLifecyclePolicyPreview(endpoint, name, { choice: 'all' }, signal)).resolves.toEqual({
    kind: 'preview',
    status: known('COMPLETE'),
    text: '{"rules":[]}',
    rows: [
      { ...first, action: known('EXPIRE'), storageClass: known('STANDARD') },
      { ...second, imageTags: [], action: known('TRANSITION'), storageClass: known('ARCHIVE') },
      { imageTags: [], action: given(otherTransition), storageClass: given('GLACIER') },
      { imageTags: [], action: given(otherAction), storageClass: given(undefined) },
    ],
    summary: {
      expiringImageTotalCount: 2,
      transitioningImageTotalCounts: [
        { targetStorageClass: known('ARCHIVE'), imageTotalCount: 3 },
        { targetStorageClass: given('GLACIER'), imageTotalCount: 1 },
      ],
    },
    next: 'next',
  });
});

it.each([
  ['IN_PROGRESS', known('IN_PROGRESS'), true],
  ['COMPLETE', known('COMPLETE'), false],
  ['EXPIRED', known('EXPIRED'), false],
  ['FAILED', known('FAILED'), false],
  ['PAUSED', given('PAUSED'), false],
] as const)('classifies %s and decides whether to read again', async (status, expected, running) => {
  send.mockResolvedValueOnce({ status });
  const preview = await readLifecyclePolicyPreview(endpoint, name, { choice: 'all' }, signal);
  expect(preview).toMatchObject({ kind: 'preview', status: expected });
  if (preview.kind === 'none') throw new Error('Expected a preview');
  expect(isPreviewRunning(preview.status)).toBe(running);
});
