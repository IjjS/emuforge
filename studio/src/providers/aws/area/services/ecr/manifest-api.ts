import { BatchGetImageCommand, type Image } from '@aws-sdk/client-ecr';

import { sendEcr } from './client';

export const BATCH_GET_IMAGE = 'BatchGetImage';

export type ManifestRead =
  | { kind: 'manifest'; text: string | undefined; mediaType: string | undefined; size: number | undefined }
  | { kind: 'refused'; code?: string | undefined; reason?: string | undefined };

type ManifestImage = Image & { imageManifestSize?: number };

export async function readManifest(
  endpoint: string,
  name: string,
  digest: string,
  signal: AbortSignal,
): Promise<ManifestRead> {
  let size: number | undefined;
  const command = new BatchGetImageCommand({ repositoryName: name, imageIds: [{ imageDigest: digest }] });
  const output = await sendEcr(
    endpoint,
    BATCH_GET_IMAGE,
    (client, abortSignal) => {
      // The SDK's Image schema omits imageManifestSize, which the emulator includes in its JSON answer.
      command.middlewareStack.add(
        (next) => async (args) => {
          const result = await next(args);
          const response = result.response as { statusCode: number; body?: unknown };
          if (response.statusCode === 200 && response.body != null) {
            const body = await client.config.streamCollector(response.body);
            response.body = body;
            try {
              const raw = JSON.parse(new TextDecoder().decode(body)) as { images?: ManifestImage[] } | null;
              const reportedSize = raw?.images?.[0]?.imageManifestSize;
              size = typeof reportedSize === 'number' ? reportedSize : undefined;
            } catch {
              // The SDK handles an unreadable response.
            }
          }
          return result;
        },
        { name: 'readImageManifestSize', step: 'deserialize', priority: 'low' },
      );
      return client.send(command, { abortSignal });
    },
    signal,
  );
  const image: ManifestImage | undefined = output.images?.[0];
  if (image !== undefined) {
    return {
      kind: 'manifest',
      text: image.imageManifest,
      mediaType: image.imageManifestMediaType,
      size: image.imageManifestSize ?? size,
    };
  }

  const failure = output.failures?.[0];
  return { kind: 'refused', code: failure?.failureCode, reason: failure?.failureReason };
}
