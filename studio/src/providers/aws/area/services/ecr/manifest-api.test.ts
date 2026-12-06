import { BatchGetImageCommand, ECRClient } from '@aws-sdk/client-ecr';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { createAwsClient } from '../../../../../lib/aws/client-factory';
import { readManifest } from './manifest-api';

vi.mock('../../../../../lib/aws/client-factory', () => ({ createAwsClient: vi.fn() }));

const send = vi.fn();
const endpoint = 'http://127.0.0.1:8313';
const name = 'team/app';
const digest = 'sha256:abcd';
const signal = new AbortController().signal;

beforeEach(() => {
  send.mockReset();
  vi.mocked(createAwsClient).mockReturnValue({ send } as unknown as ECRClient);
});

afterEach(() => vi.unstubAllGlobals());

const mediaType = 'application/vnd.oci.image.manifest.v1+json';
const text = '{\n   "label": "été"\n}\n';

it('requests the digest with no accepted media types and reads the manifest exactly as given', async () => {
  send.mockResolvedValueOnce({
    images: [{ imageManifest: text, imageManifestMediaType: mediaType, imageManifestSize: 900 }],
  });
  await expect(readManifest(endpoint, name, digest, signal)).resolves.toStrictEqual({
    kind: 'manifest',
    text,
    mediaType,
    size: 900,
  });
  expect(send).toHaveBeenCalledExactlyOnceWith(expect.any(BatchGetImageCommand), { abortSignal: signal });
  expect(send.mock.calls[0]?.[0]).toHaveProperty('input', {
    repositoryName: name,
    imageIds: [{ imageDigest: digest }],
  });
});

it('keeps the entire long manifest and leaves absent media type and size absent', async () => {
  const longManifest = text.padEnd(100_000, ' ');
  send.mockResolvedValueOnce({ images: [{ imageManifest: longManifest }] });
  await expect(readManifest(endpoint, name, digest, signal)).resolves.toStrictEqual({
    kind: 'manifest',
    text: longManifest,
    mediaType: undefined,
    size: undefined,
  });
});

it('keeps the emulator’s manifest size through SDK deserialization', async () => {
  const origin = 'http://127.0.0.1:8314';
  const actual = await vi.importActual<typeof import('../../../../../lib/aws/client-factory')>(
    '../../../../../lib/aws/client-factory',
  );
  vi.mocked(createAwsClient).mockReturnValueOnce(actual.createAwsClient(ECRClient, { endpoint: origin }));
  vi.stubGlobal('fetch', (input: RequestInfo | URL) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (url.pathname === '/__emuforge/session')
      return Promise.resolve(Response.json({ token: 'manifest-test-session' }));
    return Promise.resolve(
      Response.json({ images: [{ imageManifest: text, imageManifestMediaType: mediaType, imageManifestSize: 900 }] }),
    );
  });

  await expect(readManifest(origin, name, digest, signal)).resolves.toStrictEqual({
    kind: 'manifest',
    text,
    mediaType,
    size: 900,
  });
});

it.each([
  [
    { failures: [{ failureCode: 'ImageNotFound', failureReason: 'No such digest' }] },
    'ImageNotFound',
    'No such digest',
  ],
  [{}, undefined, undefined],
])('reads a successful answer without an image as refused', async (answer, code, reason) => {
  send.mockResolvedValueOnce(answer);
  await expect(readManifest(endpoint, name, digest, signal)).resolves.toStrictEqual({ kind: 'refused', code, reason });
});

it('keeps a rejected BatchGetImage request', async () => {
  send.mockRejectedValueOnce({
    name: 'RepositoryNotFoundException',
    $fault: 'client',
    $metadata: { httpStatusCode: 400 },
  });
  await expect(readManifest(endpoint, name, digest, signal)).rejects.toMatchObject({
    failure: { kind: 'other', operation: 'BatchGetImage', code: 'RepositoryNotFoundException' },
  });
});
