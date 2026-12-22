import { CreateCacheClusterCommand, type CreateCacheClusterCommandInput } from '@aws-sdk/client-elasticache';

import { RequestError, sendRequest } from '../../../../../lib/aws/request';
import { elasticacheClient } from './api';

export const CREATE_CLUSTER = 'CreateCacheCluster';

export function isClusterId(value: string): boolean {
  return /^[a-zA-Z][a-zA-Z0-9-]{0,49}$/.test(value) && !value.endsWith('-') && !value.includes('--');
}

export function positiveInteger(value: string): number | undefined {
  const count = Number(value);
  return /^\d+$/.test(value) && Number.isSafeInteger(count) && count >= 1 ? count : undefined;
}

export function clusterPort(value: string): number | undefined {
  const port = positiveInteger(value);
  return port !== undefined && port <= 65535 ? port : undefined;
}

export async function createCluster(endpoint: string, input: CreateCacheClusterCommandInput, signal: AbortSignal) {
  const command = new CreateCacheClusterCommand(input);
  try {
    const result = await sendRequest(
      CREATE_CLUSTER,
      (abortSignal) => elasticacheClient(endpoint).send(command, { abortSignal }),
      signal,
    );
    const id = result.CacheCluster?.CacheClusterId;
    if (!id || id.toLowerCase() !== input.CacheClusterId?.toLowerCase()) {
      throw new RequestError({ kind: 'other', operation: CREATE_CLUSTER, code: 'Unexpected cluster ID' });
    }
    return id;
  } catch (error) {
    throw redactTokenFailure(error, input.AuthToken);
  }
}

/** Keep the shared failure kind and replace any reflected token before it reaches screen state. */
export function redactTokenFailure(error: unknown, token: string | undefined): unknown {
  if (!(error instanceof RequestError) || !token) return error;
  const redact = (text: string) => text.split(token).join('[redacted]');
  const failure = error.failure;
  if (failure.kind === 'other') {
    const { code, message } = failure;
    return new RequestError({
      ...failure,
      code: redact(code),
      ...(message === undefined ? {} : { message: redact(message) }),
    });
  }
  if ('message' in failure) return new RequestError({ ...failure, message: redact(failure.message) });
  return new RequestError({ ...failure });
}
