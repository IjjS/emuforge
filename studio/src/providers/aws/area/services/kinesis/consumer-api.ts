import {
  DeregisterStreamConsumerCommand,
  DescribeStreamConsumerCommand,
  ListStreamConsumersCommand,
  ListTagsForResourceCommand,
  RegisterStreamConsumerCommand,
  TagResourceCommand,
  UntagResourceCommand,
  type Consumer,
} from '@aws-sdk/client-kinesis';

import { RequestError, sendRequest, UNREADABLE_ANSWER, type RequestFailure } from '../../../../../lib/aws/request';
import { tagsToRecord, type Tag } from '../../components/tags';
import type { TokenPage } from '../../components/use-token-listing';
import { kinesisClient } from './client';

export const CONSUMER_OPERATIONS = {
  listConsumers: 'ListStreamConsumers',
  readConsumer: 'DescribeStreamConsumer',
  registerConsumer: 'RegisterStreamConsumer',
  deregisterConsumer: 'DeregisterStreamConsumer',
  listConsumerTags: 'ListTagsForResource',
  tagConsumer: 'TagResource',
  untagConsumer: 'UntagResource',
} as const;

export interface ConsumerRow {
  name: string;
  arn: string;
  status: string | undefined;
  registeredAt: Date | undefined;
}

export type ConsumerRead =
  { found: true; consumer: ConsumerRow & { streamArn: string | undefined } } | { found: false };

export type RegisterResult =
  { kind: 'registered'; consumer: ConsumerRow } | { kind: 'in-use'; failure: RequestFailure };

function rowOf(consumer: Consumer | undefined): ConsumerRow | undefined {
  if (!consumer?.ConsumerName || !consumer.ConsumerARN) return undefined;

  return {
    name: consumer.ConsumerName,
    arn: consumer.ConsumerARN,
    status: consumer.ConsumerStatus,
    registeredAt: consumer.ConsumerCreationTimestamp,
  };
}

export async function listConsumers(
  endpoint: string,
  streamArn: string,
  token: string | undefined,
  signal: AbortSignal,
): Promise<TokenPage<ConsumerRow>> {
  const command = new ListStreamConsumersCommand({
    StreamARN: streamArn,
    MaxResults: 10,
    ...(token === undefined ? {} : { NextToken: token }),
  });
  const answer = await sendRequest(
    CONSUMER_OPERATIONS.listConsumers,
    (abortSignal) => kinesisClient(endpoint).send(command, { abortSignal }),
    signal,
  );
  const items = (answer.Consumers ?? []).map(rowOf).filter((row) => row !== undefined);
  return { items, ...(answer.NextToken === undefined ? {} : { next: answer.NextToken }) };
}

export async function readConsumer(
  endpoint: string,
  streamArn: string,
  consumerName: string,
  signal: AbortSignal,
): Promise<ConsumerRead> {
  const operation = CONSUMER_OPERATIONS.readConsumer;
  const command = new DescribeStreamConsumerCommand({ StreamARN: streamArn, ConsumerName: consumerName });
  const answer = await sendRequest(
    operation,
    (abortSignal) => kinesisClient(endpoint).send(command, { abortSignal }),
    signal,
  ).catch((error: unknown) => {
    if (
      !signal.aborted &&
      error instanceof RequestError &&
      error.failure.kind === 'other' &&
      error.failure.code === 'ResourceNotFoundException'
    ) {
      return undefined;
    }
    throw error;
  });

  if (answer === undefined) return { found: false };
  const description = answer.ConsumerDescription;
  const row = rowOf(description);
  if (row === undefined) {
    throw new RequestError({
      kind: 'other',
      operation,
      code: UNREADABLE_ANSWER,
      message: 'No complete consumer description returned.',
    });
  }
  return { found: true, consumer: { ...row, streamArn: description?.StreamARN } };
}

export async function registerConsumer(
  endpoint: string,
  streamArn: string,
  name: string,
  tags: readonly Tag[],
  signal: AbortSignal,
): Promise<RegisterResult> {
  const operation = CONSUMER_OPERATIONS.registerConsumer;
  const command = new RegisterStreamConsumerCommand({
    StreamARN: streamArn,
    ConsumerName: name,
    ...(tags.length > 0 ? { Tags: tagsToRecord(tags) } : {}),
  });
  try {
    const answer = await sendRequest(
      operation,
      (abortSignal) => kinesisClient(endpoint).send(command, { abortSignal }),
      signal,
    );
    const consumer = rowOf(answer.Consumer);
    if (consumer === undefined) {
      throw new RequestError({
        kind: 'other',
        operation,
        code: UNREADABLE_ANSWER,
        message: 'No complete consumer returned.',
      });
    }
    return { kind: 'registered', consumer };
  } catch (error) {
    if (
      !signal.aborted &&
      error instanceof RequestError &&
      error.failure.kind === 'other' &&
      error.failure.code === 'ResourceInUseException'
    ) {
      return { kind: 'in-use', failure: error.failure };
    }
    throw error;
  }
}

export async function deregisterConsumer(endpoint: string, consumerArn: string, signal: AbortSignal): Promise<void> {
  const command = new DeregisterStreamConsumerCommand({ ConsumerARN: consumerArn });
  await sendRequest(
    CONSUMER_OPERATIONS.deregisterConsumer,
    (abortSignal) => kinesisClient(endpoint).send(command, { abortSignal }),
    signal,
  );
}

export async function listConsumerTags(endpoint: string, consumerArn: string, signal: AbortSignal): Promise<Tag[]> {
  const command = new ListTagsForResourceCommand({ ResourceARN: consumerArn });
  const answer = await sendRequest(
    CONSUMER_OPERATIONS.listConsumerTags,
    (abortSignal) => kinesisClient(endpoint).send(command, { abortSignal }),
    signal,
  );
  return (answer.Tags ?? []).map(({ Key, Value }) => ({ key: Key ?? '', value: Value ?? '' }));
}

export async function tagConsumer(
  endpoint: string,
  consumerArn: string,
  tags: Record<string, string>,
  signal: AbortSignal,
): Promise<void> {
  const command = new TagResourceCommand({ ResourceARN: consumerArn, Tags: tags });
  await sendRequest(
    CONSUMER_OPERATIONS.tagConsumer,
    (abortSignal) => kinesisClient(endpoint).send(command, { abortSignal }),
    signal,
  );
}

export async function untagConsumer(
  endpoint: string,
  consumerArn: string,
  keys: string[],
  signal: AbortSignal,
): Promise<void> {
  const command = new UntagResourceCommand({ ResourceARN: consumerArn, TagKeys: keys });
  await sendRequest(
    CONSUMER_OPERATIONS.untagConsumer,
    (abortSignal) => kinesisClient(endpoint).send(command, { abortSignal }),
    signal,
  );
}
