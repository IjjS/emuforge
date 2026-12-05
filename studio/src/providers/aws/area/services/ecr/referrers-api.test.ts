import { ListImageReferrersCommand, type ECRClient } from '@aws-sdk/client-ecr';
import { beforeEach, expect, it, vi } from 'vitest';

import { createAwsClient } from '../../../../../lib/aws/client-factory';
import { listReferrers } from './referrers-api';

vi.mock('../../../../../lib/aws/client-factory', () => ({ createAwsClient: vi.fn() }));

const send = vi.fn();
const endpoint = 'http://127.0.0.1:8313';
const name = 'team/app';
const digest = 'sha256:abcd';
const signal = new AbortController().signal;
const known = (value: string) => ({ kind: 'known', value });
const given = (value: string | undefined) => ({ kind: 'given', value });

beforeEach(() => {
  send.mockReset();
  vi.mocked(createAwsClient).mockReturnValue({ send } as unknown as ECRClient);
});

it.each([undefined, 'next'])('requests any artifact status with token %s', async (token) => {
  send.mockResolvedValueOnce({});
  await listReferrers(endpoint, name, digest, token, signal);
  expect(send).toHaveBeenCalledExactlyOnceWith(expect.any(ListImageReferrersCommand), { abortSignal: signal });
  expect(send.mock.calls[0]?.[0]).toHaveProperty('input', {
    repositoryName: name,
    subjectId: { imageDigest: digest },
    filter: { artifactStatus: 'ANY' },
    maxResults: 25,
    ...(token === undefined ? {} : { nextToken: token }),
  });
});

it('keeps referrer order and values, sorting each row’s annotations by key', async () => {
  const rows = [
    {
      digest: 'sha256:2',
      artifactType: 'application/example',
      mediaType: 'application/vnd.oci.image.manifest.v1+json',
      size: 900,
    },
    { digest: 'sha256:1', artifactType: undefined, mediaType: undefined, size: undefined },
    { digest: 'sha256:3', artifactType: undefined, mediaType: undefined, size: 0 },
    { digest: 'sha256:4', artifactType: undefined, mediaType: undefined, size: 1 },
  ] as const;
  send.mockResolvedValueOnce({
    referrers: [
      { ...rows[0], artifactStatus: 'ARCHIVED', annotations: { z: 'last', a: 'first' } },
      { ...rows[1], artifactStatus: 'ACTIVE' },
      { ...rows[2], artifactStatus: 'ACTIVATING' },
      { ...rows[3], artifactStatus: 'NEW' },
    ],
    nextToken: 'page-two',
  });
  await expect(listReferrers(endpoint, name, digest, undefined, signal)).resolves.toStrictEqual({
    items: [
      {
        ...rows[0],
        status: known('ARCHIVED'),
        annotations: [
          { key: 'a', value: 'first' },
          { key: 'z', value: 'last' },
        ],
      },
      { ...rows[1], status: known('ACTIVE'), annotations: [] },
      { ...rows[2], status: known('ACTIVATING'), annotations: [] },
      { ...rows[3], status: given('NEW'), annotations: [] },
    ],
    next: 'page-two',
  });
});

it('reads an empty last page', async () => {
  send.mockResolvedValueOnce({ referrers: [] });
  await expect(listReferrers(endpoint, name, digest, undefined, signal)).resolves.toStrictEqual({ items: [] });
});

it('keeps a rejected ListImageReferrers request', async () => {
  const code = 'ImageNotFoundException';
  send.mockRejectedValueOnce({ name: code, $fault: 'client', $metadata: { httpStatusCode: 400 } });
  await expect(listReferrers(endpoint, name, digest, undefined, signal)).rejects.toMatchObject({
    failure: { kind: 'other', operation: 'ListImageReferrers', code },
  });
});
