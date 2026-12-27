import {
  CreateDeliveryStreamCommand,
  DeleteDeliveryStreamCommand,
  DescribeDeliveryStreamCommand,
  ListDeliveryStreamsCommand,
  StartDeliveryStreamEncryptionCommand,
  StopDeliveryStreamEncryptionCommand,
  UpdateDestinationCommand,
  type CreateDeliveryStreamInput,
  type DeliveryStreamDescription,
  type DeliveryStreamEncryptionConfigurationInput,
  type DeliveryStreamType,
  type UpdateDestinationInput,
} from '@aws-sdk/client-firehose';

import { RequestError, type RequestFailure } from '../../../../../../lib/aws/request';
import type { TokenPage } from '../../../components/use-token-listing';
import { OPERATIONS, sendFirehose, unreadable } from './client';
import { isMissingStream } from './failures';
import { withoutSecrets } from './secrets';

/** How many names a page asks for unless the caller chooses another size. */
export const STREAM_PAGE_SIZE = 25;

/** A stream as returned, absent members absent. A Splunk destination holds its token in clear: never show it unasked. */
export type StreamDescription = DeliveryStreamDescription & { DeliveryStreamName: string };

/** `found: false` only when the emulator said that it holds no such stream, with what it said. */
export type StreamRead = { found: true; stream: StreamDescription } | { found: false; failure: RequestFailure };

export interface StreamPageRequest {
  /** One source type, or every type when absent. */
  type?: DeliveryStreamType | undefined;
  /** The last name of the page before. */
  after?: string | undefined;
  limit?: number;
}

/** S3 goes as Extended S3, which the emulator returns and updates as the same destination. */
export type CreateStreamInput = Omit<CreateDeliveryStreamInput, 'DeliveryStreamName' | 'S3DestinationConfiguration'> & {
  DeliveryStreamName: string;
};

/** One family's update with only its changed members. */
export type DestinationUpdate = Omit<
  UpdateDestinationInput,
  'DeliveryStreamName' | 'CurrentDeliveryStreamVersionId' | 'DestinationId' | 'S3DestinationUpdate'
>;

export interface UpdateDestinationRequest {
  name: string;
  /** The version the edit started from. */
  versionId: string;
  destinationId: string;
  update: DestinationUpdate;
}

export interface CreatedStream {
  name: string;
  arn: string | undefined;
}

/** Stream names in the emulator's order. The last one starts the next page when the emulator holds more. */
export async function listDeliveryStreams(
  endpoint: string,
  { type, after, limit = STREAM_PAGE_SIZE }: StreamPageRequest,
  signal: AbortSignal,
): Promise<TokenPage<string>> {
  const command = new ListDeliveryStreamsCommand({
    Limit: limit,
    ...(type !== undefined && { DeliveryStreamType: type }),
    ...(after !== undefined && { ExclusiveStartDeliveryStreamName: after }),
  });
  const answer = await sendFirehose(
    endpoint,
    OPERATIONS.listDeliveryStreams,
    (client, abortSignal) => client.send(command, { abortSignal }),
    signal,
  );
  const items = answer.DeliveryStreamNames ?? [];
  const last = items.at(-1);
  return { items, ...(answer.HasMoreDeliveryStreams === true && last !== undefined && { next: last }) };
}

export async function describeDeliveryStream(endpoint: string, name: string, signal: AbortSignal): Promise<StreamRead> {
  const operation = OPERATIONS.describeDeliveryStream;
  const command = new DescribeDeliveryStreamCommand({ DeliveryStreamName: name });
  try {
    const { DeliveryStreamDescription: stream } = await sendFirehose(
      endpoint,
      operation,
      (client, abortSignal) => client.send(command, { abortSignal }),
      signal,
    );
    if (stream?.DeliveryStreamName !== name) {
      throw unreadable(operation, 'The response did not identify the requested delivery stream.');
    }
    return { found: true, stream: { ...stream, DeliveryStreamName: name } };
  } catch (error) {
    if (error instanceof RequestError && isMissingStream(error.failure))
      return { found: false, failure: error.failure };
    throw error;
  }
}

/** The accepted stream, usually still being created. */
export async function createDeliveryStream(
  endpoint: string,
  input: CreateStreamInput,
  signal: AbortSignal,
): Promise<CreatedStream> {
  const command = new CreateDeliveryStreamCommand(input);
  try {
    const { DeliveryStreamARN: arn } = await sendFirehose(
      endpoint,
      OPERATIONS.createDeliveryStream,
      (client, abortSignal) => client.send(command, { abortSignal }),
      signal,
    );
    return { name: input.DeliveryStreamName, arn };
  } catch (error) {
    throw withoutSecrets(error, input);
  }
}

export async function updateDestination(
  endpoint: string,
  { name, versionId, destinationId, update }: UpdateDestinationRequest,
  signal: AbortSignal,
): Promise<void> {
  const command = new UpdateDestinationCommand({
    ...update,
    DeliveryStreamName: name,
    CurrentDeliveryStreamVersionId: versionId,
    DestinationId: destinationId,
  });
  try {
    await sendFirehose(
      endpoint,
      OPERATIONS.updateDestination,
      (client, abortSignal) => client.send(command, { abortSignal }),
      signal,
    );
  } catch (error) {
    throw withoutSecrets(error, update);
  }
}

/** Accepted before the stream is gone: it stays listed while it is deleted. */
export async function deleteDeliveryStream(endpoint: string, name: string, signal: AbortSignal): Promise<void> {
  const command = new DeleteDeliveryStreamCommand({ DeliveryStreamName: name });
  await sendFirehose(
    endpoint,
    OPERATIONS.deleteDeliveryStream,
    (client, abortSignal) => client.send(command, { abortSignal }),
    signal,
  );
}

/** Turn encryption on, or change its key. */
export async function startDeliveryStreamEncryption(
  endpoint: string,
  name: string,
  encryption: DeliveryStreamEncryptionConfigurationInput,
  signal: AbortSignal,
): Promise<void> {
  const command = new StartDeliveryStreamEncryptionCommand({
    DeliveryStreamName: name,
    DeliveryStreamEncryptionConfigurationInput: encryption,
  });
  await sendFirehose(
    endpoint,
    OPERATIONS.startDeliveryStreamEncryption,
    (client, abortSignal) => client.send(command, { abortSignal }),
    signal,
  );
}

export async function stopDeliveryStreamEncryption(endpoint: string, name: string, signal: AbortSignal): Promise<void> {
  const command = new StopDeliveryStreamEncryptionCommand({ DeliveryStreamName: name });
  await sendFirehose(
    endpoint,
    OPERATIONS.stopDeliveryStreamEncryption,
    (client, abortSignal) => client.send(command, { abortSignal }),
    signal,
  );
}
