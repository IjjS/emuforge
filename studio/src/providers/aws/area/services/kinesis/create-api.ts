import { CreateStreamCommand, type CreateStreamCommandInput } from '@aws-sdk/client-kinesis';

import { RequestError, sendRequest, type RequestFailure } from '../../../../../lib/aws/request';
import { kinesisClient } from './client';

export const CREATE_STREAM = 'CreateStream';

export type CreateStreamResult =
  | { kind: 'created' }
  | { kind: 'name-held' | 'shard-limit'; failure: Extract<RequestFailure, { kind: 'other' }> };

export async function createStream(
  endpoint: string,
  input: CreateStreamCommandInput,
  signal: AbortSignal,
): Promise<CreateStreamResult> {
  const command = new CreateStreamCommand(input);
  try {
    await sendRequest(CREATE_STREAM, (abortSignal) => kinesisClient(endpoint).send(command, { abortSignal }), signal);
  } catch (error) {
    if (signal.aborted || !(error instanceof RequestError) || error.failure.kind !== 'other') throw error;
    const { failure } = error;
    if (failure.code === 'ResourceInUseException') return { kind: 'name-held', failure };
    if (failure.code === 'LimitExceededException') return { kind: 'shard-limit', failure };
    throw error;
  }
  return { kind: 'created' };
}
