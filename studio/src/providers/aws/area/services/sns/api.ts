import { DescribeDeliveryStreamCommand, FirehoseClient, ListDeliveryStreamsCommand } from '@aws-sdk/client-firehose';
import { AddPermissionCommand, GetFunctionCommand, GetPolicyCommand, LambdaClient } from '@aws-sdk/client-lambda';
import {
  ConfirmSubscriptionCommand,
  CreateTopicCommand,
  DeleteTopicCommand,
  GetSubscriptionAttributesCommand,
  GetTopicAttributesCommand,
  ListEndpointsByPlatformApplicationCommand,
  ListPlatformApplicationsCommand,
  ListSubscriptionsByTopicCommand,
  ListTagsForResourceCommand,
  ListTopicsCommand,
  PublishBatchCommand,
  PublishCommand,
  SetSubscriptionAttributesCommand,
  SetTopicAttributesCommand,
  SNSClient,
  SubscribeCommand,
  TagResourceCommand,
  UnsubscribeCommand,
  UntagResourceCommand,
  type MessageAttributeValue,
} from '@aws-sdk/client-sns';
import {
  GetQueueAttributesCommand,
  GetQueueUrlCommand,
  SQSClient,
  SetQueueAttributesCommand,
} from '@aws-sdk/client-sqs';

import { createAwsClient } from '../../../../../lib/aws/client-factory';
import { RequestError, sendRequest } from '../../../../../lib/aws/request';
import { endpointName, FIFO_SUFFIX, redrivePolicyOf, topicName } from './format';
import { permissionStatementId, policySids, queuePolicyWithStatement, readPolicy, type PolicyReading } from './policy';

// The calls of SNS's screens (issue 536, design tasks 1 to 6), through the engine, mapped to plain typed results: the
// SNS client, an SQS and a Lambda client made by the same factory for the policies of the queues and functions a topic
// delivers to, and a Firehose client for the delivery streams a subscription can name (issue 546, R2). Every command goes through the shared `sendRequest` with its operation's name, so a failed
// request rejects with its `RequestError` and an aborted one with the signal's reason. Every value is the emulator's,
// as it came; a queue URL is never followed (`useQueueUrlAsEndpoint: false`).

/** The operations of the SNS screens, as a failure names them. */
export const OPERATIONS = {
  listTopics: 'ListTopics',
  getTopicAttributes: 'GetTopicAttributes',
  setTopicAttributes: 'SetTopicAttributes',
  listTagsForResource: 'ListTagsForResource',
  tagResource: 'TagResource',
  untagResource: 'UntagResource',
  listSubscriptionsByTopic: 'ListSubscriptionsByTopic',
  getSubscriptionAttributes: 'GetSubscriptionAttributes',
  setSubscriptionAttributes: 'SetSubscriptionAttributes',
  createTopic: 'CreateTopic',
  deleteTopic: 'DeleteTopic',
  subscribe: 'Subscribe',
  confirmSubscription: 'ConfirmSubscription',
  unsubscribe: 'Unsubscribe',
  listPlatformApplications: 'ListPlatformApplications',
  listEndpointsByPlatformApplication: 'ListEndpointsByPlatformApplication',
  listDeliveryStreams: 'ListDeliveryStreams',
  describeDeliveryStream: 'DescribeDeliveryStream',
  publish: 'Publish',
  publishBatch: 'PublishBatch',
  getQueueUrl: 'GetQueueUrl',
  getQueueAttributes: 'GetQueueAttributes',
  setQueueAttributes: 'SetQueueAttributes',
  getPolicy: 'GetPolicy',
  getFunction: 'GetFunction',
  addPermission: 'AddPermission',
} as const;

/** SNS's answer for a topic it does not hold. */
export const TOPIC_NOT_FOUND = 'NotFound';

/** The codes with which SQS says it holds no such queue: the query code, and the JSON protocol's own. */
const NO_SUCH_QUEUE_CODES: ReadonlySet<string> = new Set([
  'AWS.SimpleQueueService.NonExistentQueue',
  'QueueDoesNotExist',
]);

/** Lambda's answer for a function it does not hold, and for a function without a policy. */
const LAMBDA_NOT_FOUND = 'ResourceNotFoundException';

/** Firehose's answer for a delivery stream it does not hold. */
const STREAM_NOT_FOUND = 'ResourceNotFoundException';

const snsClients = new Map<string, SNSClient>();
/** The clients that publish: they send once, so a publish the emulator may have taken is never sent again. */
const publishClients = new Map<string, SNSClient>();
const sqsClients = new Map<string, SQSClient>();
const lambdaClients = new Map<string, LambdaClient>();
const firehoseClients = new Map<string, FirehoseClient>();

function snsClient(endpoint: string): SNSClient {
  let client = snsClients.get(endpoint);
  if (client === undefined) {
    client = createAwsClient(SNSClient, { endpoint });
    snsClients.set(endpoint, client);
  }
  return client;
}

function publishClient(endpoint: string): SNSClient {
  let client = publishClients.get(endpoint);
  if (client === undefined) {
    client = createAwsClient(SNSClient, { endpoint }, { maxAttempts: 1 });
    publishClients.set(endpoint, client);
  }
  return client;
}

function sqsClient(endpoint: string): SQSClient {
  let client = sqsClients.get(endpoint);
  if (client === undefined) {
    client = createAwsClient(SQSClient, { endpoint }, { useQueueUrlAsEndpoint: false });
    sqsClients.set(endpoint, client);
  }
  return client;
}

function lambdaClient(endpoint: string): LambdaClient {
  let client = lambdaClients.get(endpoint);
  if (client === undefined) {
    client = createAwsClient(LambdaClient, { endpoint });
    lambdaClients.set(endpoint, client);
  }
  return client;
}

function firehoseClient(endpoint: string): FirehoseClient {
  let client = firehoseClients.get(endpoint);
  if (client === undefined) {
    client = createAwsClient(FirehoseClient, { endpoint });
    firehoseClients.set(endpoint, client);
  }
  return client;
}

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value !== '' ? value : undefined;
}

function wholeNumber(value: string | undefined): number | undefined {
  return value !== undefined && /^\d+$/.test(value) ? Number(value) : undefined;
}

/** The error is a failure answered with one of `codes`. */
function isCode(error: unknown, codes: ReadonlySet<string> | string): boolean {
  if (!(error instanceof RequestError) || error.failure.kind !== 'other') {
    return false;
  }
  return typeof codes === 'string' ? error.failure.code === codes : codes.has(error.failure.code);
}

/** `pending`, with an answer of one of `codes` as `fallback`; every other failure rejects as it came. */
async function orWhen<T, const F>(
  pending: Promise<T>,
  codes: ReadonlySet<string> | string,
  fallback: F,
): Promise<T | F> {
  try {
    return await pending;
  } catch (error) {
    if (isCode(error, codes)) {
      return fallback;
    }
    throw error;
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Topics

/** One page of `ListTopics`: the topics' ARNs in the emulator's order, and its token when more follow. */
export interface TopicPage {
  arns: string[];
  nextToken?: string;
}

export async function listTopics(endpoint: string, token: string | undefined, signal: AbortSignal): Promise<TopicPage> {
  const output = await sendRequest(
    OPERATIONS.listTopics,
    (abortSignal) =>
      snsClient(endpoint).send(new ListTopicsCommand(token === undefined ? {} : { NextToken: token }), { abortSignal }),
    signal,
  );
  const page: TopicPage = {
    arns: (output.Topics ?? []).flatMap((topic) => {
      const arn = text(topic.TopicArn);
      return arn === undefined ? [] : [arn];
    }),
  };
  const next = text(output.NextToken);
  if (next !== undefined) {
    page.nextToken = next;
  }
  return page;
}

/** A topic as its page shows it, from `GetTopicAttributes`. A value the answer lacks is absent. */
export interface Topic {
  arn: string;
  /** `DisplayName`; absent when empty. */
  displayName?: string;
  /** The raw `Policy` document. */
  policy?: string;
  fifo: boolean;
  contentBasedDeduplication: boolean;
  /** `KmsMasterKeyId` as the topic reports it, whatever form it was given in; absent when empty. */
  kmsKeyId?: string;
  /** `SubscriptionsConfirmed`. */
  confirmed?: number;
  /** `SubscriptionsPending`. */
  pending?: number;
}

/** A topic read: the topic, or "not found" (404 `NotFound`). */
export type TopicRead = { found: true; topic: Topic } | { found: false };

export async function getTopic(endpoint: string, arn: string, signal: AbortSignal): Promise<TopicRead> {
  const read = await orWhen(
    sendRequest(
      OPERATIONS.getTopicAttributes,
      (abortSignal) => snsClient(endpoint).send(new GetTopicAttributesCommand({ TopicArn: arn }), { abortSignal }),
      signal,
    ),
    TOPIC_NOT_FOUND,
    undefined,
  );
  if (read === undefined) {
    return { found: false };
  }
  const attributes = read.Attributes ?? {};
  const topic: Topic = {
    arn: text(attributes['TopicArn']) ?? arn,
    fifo: attributes['FifoTopic'] === 'true',
    contentBasedDeduplication: attributes['ContentBasedDeduplication'] === 'true',
  };
  const displayName = text(attributes['DisplayName']);
  if (displayName !== undefined) {
    topic.displayName = displayName;
  }
  const policy = attributes['Policy'];
  if (policy !== undefined) {
    topic.policy = policy;
  }
  const kmsKeyId = text(attributes['KmsMasterKeyId']);
  if (kmsKeyId !== undefined) {
    topic.kmsKeyId = kmsKeyId;
  }
  const confirmed = wholeNumber(attributes['SubscriptionsConfirmed']);
  if (confirmed !== undefined) {
    topic.confirmed = confirmed;
  }
  const pending = wholeNumber(attributes['SubscriptionsPending']);
  if (pending !== undefined) {
    topic.pending = pending;
  }
  return { found: true, topic };
}

/** A setting saved by its own `SetTopicAttributes`; `KmsMasterKeyId` holds a key's ARN, or `''` to remove the key. */
export interface TopicSetting {
  name: 'DisplayName' | 'Policy' | 'KmsMasterKeyId';
  value: string;
}

export async function setTopicSetting(
  endpoint: string,
  arn: string,
  setting: TopicSetting,
  signal: AbortSignal,
): Promise<void> {
  await sendRequest(
    OPERATIONS.setTopicAttributes,
    (abortSignal) =>
      snsClient(endpoint).send(
        new SetTopicAttributesCommand({
          TopicArn: arn,
          AttributeName: setting.name,
          AttributeValue: setting.value,
        }),
        { abortSignal },
      ),
    signal,
  );
}

export interface TopicTag {
  key: string;
  value: string;
}

export async function listTopicTags(endpoint: string, arn: string, signal: AbortSignal): Promise<TopicTag[]> {
  const output = await sendRequest(
    OPERATIONS.listTagsForResource,
    (abortSignal) => snsClient(endpoint).send(new ListTagsForResourceCommand({ ResourceArn: arn }), { abortSignal }),
    signal,
  );
  return (output.Tags ?? []).flatMap(({ Key, Value }) => (Key === undefined ? [] : [{ key: Key, value: Value ?? '' }]));
}

export async function tagTopic(endpoint: string, arn: string, tag: TopicTag, signal: AbortSignal): Promise<void> {
  await sendRequest(
    OPERATIONS.tagResource,
    (abortSignal) =>
      snsClient(endpoint).send(
        new TagResourceCommand({ ResourceArn: arn, Tags: [{ Key: tag.key, Value: tag.value }] }),
        { abortSignal },
      ),
    signal,
  );
}

export async function untagTopic(endpoint: string, arn: string, key: string, signal: AbortSignal): Promise<void> {
  await sendRequest(
    OPERATIONS.untagResource,
    (abortSignal) =>
      snsClient(endpoint).send(new UntagResourceCommand({ ResourceArn: arn, TagKeys: [key] }), { abortSignal }),
    signal,
  );
}

/** What "Create topic" sends. */
export interface NewTopic {
  name: string;
  /** Sent only when not empty. */
  displayName?: string;
  fifo: boolean;
  /** Sent for a FIFO topic only. */
  contentBasedDeduplication: boolean;
  /** The ARN of the key the topic is encrypted with; sent only when given. */
  kmsKeyId?: string;
  /** Sent only when there are some, an empty value kept. */
  tags?: readonly TopicTag[];
}

/** `CreateTopic`: the topic's ARN as the emulator answered it. */
export async function createTopic(endpoint: string, topic: NewTopic, signal: AbortSignal): Promise<string> {
  const attributes: Record<string, string> = {};
  if (topic.displayName !== undefined && topic.displayName !== '') {
    attributes['DisplayName'] = topic.displayName;
  }
  if (topic.fifo) {
    attributes['FifoTopic'] = 'true';
    attributes['ContentBasedDeduplication'] = topic.contentBasedDeduplication ? 'true' : 'false';
  }
  if (topic.kmsKeyId !== undefined && topic.kmsKeyId !== '') {
    attributes['KmsMasterKeyId'] = topic.kmsKeyId;
  }
  const output = await sendRequest(
    OPERATIONS.createTopic,
    (abortSignal) =>
      snsClient(endpoint).send(
        new CreateTopicCommand({
          Name: topic.name,
          ...(Object.keys(attributes).length === 0 ? {} : { Attributes: attributes }),
          ...(topic.tags === undefined || topic.tags.length === 0
            ? {}
            : { Tags: topic.tags.map(({ key, value }) => ({ Key: key, Value: value })) }),
        }),
        { abortSignal },
      ),
    signal,
  );
  return output.TopicArn ?? '';
}

export async function deleteTopic(endpoint: string, arn: string, signal: AbortSignal): Promise<void> {
  await sendRequest(
    OPERATIONS.deleteTopic,
    (abortSignal) => snsClient(endpoint).send(new DeleteTopicCommand({ TopicArn: arn }), { abortSignal }),
    signal,
  );
}

// ---------------------------------------------------------------------------------------------------------------
// Subscriptions

/** The `SubscriptionArn` of a subscription that waits for a confirmation. */
export const PENDING_CONFIRMATION = 'PendingConfirmation';

/** One subscription of a topic, as `ListSubscriptionsByTopic` gives it. */
export interface Subscription {
  /** `SubscriptionArn`, as it came: `PendingConfirmation` for a pending one. */
  arn: string;
  protocol: string;
  endpoint: string;
  /** The subscription waits for a confirmation, so it has no ARN. */
  pending: boolean;
}

/**
 * Whether the subscription takes FIFO dead-letter queues: an SQS subscription takes queues of its own endpoint queue's
 * kind, any other one queues of the topic's.
 */
export function usesFifoDeadLetterQueue(
  subscription: Pick<Subscription, 'protocol' | 'endpoint'>,
  topicFifo: boolean,
): boolean {
  return subscription.protocol === 'sqs' ? subscription.endpoint.endsWith(FIFO_SUFFIX) : topicFifo;
}

/** One page of a topic's subscriptions, in the emulator's order, and its token when more follow. */
export interface SubscriptionPage {
  subscriptions: Subscription[];
  nextToken?: string;
}

export async function listSubscriptions(
  endpoint: string,
  topicArn: string,
  token: string | undefined,
  signal: AbortSignal,
): Promise<SubscriptionPage> {
  const output = await sendRequest(
    OPERATIONS.listSubscriptionsByTopic,
    (abortSignal) =>
      snsClient(endpoint).send(
        new ListSubscriptionsByTopicCommand({
          TopicArn: topicArn,
          ...(token === undefined ? {} : { NextToken: token }),
        }),
        { abortSignal },
      ),
    signal,
  );
  const page: SubscriptionPage = {
    subscriptions: (output.Subscriptions ?? []).map((subscription) => {
      const arn = subscription.SubscriptionArn ?? '';
      return {
        arn,
        protocol: subscription.Protocol ?? '',
        endpoint: subscription.Endpoint ?? '',
        pending: arn === PENDING_CONFIRMATION,
      };
    }),
  };
  const next = text(output.NextToken);
  if (next !== undefined) {
    page.nextToken = next;
  }
  return page;
}

/** Settings as the emulator returned them. An omitted attribute stays absent. */
export interface SubscriptionSettingsAttributes {
  FilterPolicy?: string;
  FilterPolicyScope?: string;
  RawMessageDelivery?: string;
  /** The raw `RedrivePolicy` document, as the emulator reports it. */
  RedrivePolicy?: string;
}

export type SubscriptionSetting =
  | { name: 'FilterPolicy'; value: string }
  | { name: 'FilterPolicyScope'; value: 'MessageAttributes' | 'MessageBody' }
  | { name: 'RawMessageDelivery'; value: 'true' | 'false' }
  /** The `RedrivePolicy` JSON; `''` removes the dead-letter queue (the attribute is sent with no value). */
  | { name: 'RedrivePolicy'; value: string };

export async function getSubscriptionSettings(
  endpoint: string,
  arn: string,
  signal: AbortSignal,
): Promise<SubscriptionSettingsAttributes> {
  const output = await sendRequest(
    OPERATIONS.getSubscriptionAttributes,
    (abortSignal) =>
      snsClient(endpoint).send(new GetSubscriptionAttributesCommand({ SubscriptionArn: arn }), { abortSignal }),
    signal,
  );
  const attributes = output.Attributes;
  const settings: SubscriptionSettingsAttributes = {};
  for (const name of ['FilterPolicy', 'FilterPolicyScope', 'RawMessageDelivery', 'RedrivePolicy'] as const) {
    const value = attributes?.[name];
    if (value !== undefined) {
      settings[name] = value;
    }
  }
  return settings;
}

export async function setSubscriptionSetting(
  endpoint: string,
  arn: string,
  setting: SubscriptionSetting,
  signal: AbortSignal,
): Promise<void> {
  await sendRequest(
    OPERATIONS.setSubscriptionAttributes,
    (abortSignal) =>
      snsClient(endpoint).send(
        new SetSubscriptionAttributesCommand({
          SubscriptionArn: arn,
          AttributeName: setting.name,
          // The emulator refuses `""` and `{}` for a policy that is removed: the attribute goes with no value.
          ...(setting.name === 'RedrivePolicy' && setting.value === '' ? {} : { AttributeValue: setting.value }),
        }),
        { abortSignal },
      ),
    signal,
  );
}

/** The two protocols whose delivery the subscriptions table reads and whose policy "Allow delivery" changes. */
export type DeliveryProtocol = 'sqs' | 'lambda';

/** The protocols whose endpoint is typed: an address no list of the emulator holds. */
export type AddressProtocol = 'email' | 'email-json' | 'http' | 'https' | 'sms';

/** Every protocol S4 subscribes (issue 546, R2). */
export type SubscriptionProtocol = DeliveryProtocol | AddressProtocol | 'application' | 'firehose';

/** What `Subscribe` sends. */
export interface NewSubscription {
  topicArn: string;
  protocol: SubscriptionProtocol;
  /** The ARN of the queue, the function, the platform endpoint or the delivery stream, or the address as typed. */
  endpoint: string;
  /** The role a `firehose` subscription delivers with: `Attributes.SubscriptionRoleArn`. */
  subscriptionRoleArn?: string;
  /** The queue the subscription records for the messages it cannot deliver: `Attributes.RedrivePolicy`. */
  deadLetterTargetArn?: string;
}

/** `Subscribe` with `ReturnSubscriptionArn`: the subscription's ARN as it came. */
export async function subscribe(
  endpoint: string,
  subscription: NewSubscription,
  signal: AbortSignal,
): Promise<string | undefined> {
  const attributes: Record<string, string> = {};
  if (subscription.subscriptionRoleArn !== undefined) {
    attributes['SubscriptionRoleArn'] = subscription.subscriptionRoleArn;
  }
  if (subscription.deadLetterTargetArn !== undefined) {
    attributes['RedrivePolicy'] = redrivePolicyOf(subscription.deadLetterTargetArn);
  }
  const output = await sendRequest(
    OPERATIONS.subscribe,
    (abortSignal) =>
      snsClient(endpoint).send(
        new SubscribeCommand({
          TopicArn: subscription.topicArn,
          Protocol: subscription.protocol,
          Endpoint: subscription.endpoint,
          ReturnSubscriptionArn: true,
          ...(Object.keys(attributes).length === 0 ? {} : { Attributes: attributes }),
        }),
        { abortSignal },
      ),
    signal,
  );
  return text(output.SubscriptionArn);
}

/** What `ConfirmSubscription` sends. The token, not the topic, decides which subscription is confirmed. */
export interface SubscriptionConfirmation {
  topicArn: string;
  token: string;
  /** `AuthenticateOnUnsubscribe`, sent only when on. */
  authenticateOnUnsubscribe?: boolean;
}

/** `ConfirmSubscription`: the ARN of the subscription the token confirmed, as it came. */
export async function confirmSubscription(
  endpoint: string,
  confirmation: SubscriptionConfirmation,
  signal: AbortSignal,
): Promise<string | undefined> {
  const output = await sendRequest(
    OPERATIONS.confirmSubscription,
    (abortSignal) =>
      snsClient(endpoint).send(
        new ConfirmSubscriptionCommand({
          TopicArn: confirmation.topicArn,
          Token: confirmation.token,
          ...(confirmation.authenticateOnUnsubscribe === true ? { AuthenticateOnUnsubscribe: 'true' } : {}),
        }),
        { abortSignal },
      ),
    signal,
  );
  return text(output.SubscriptionArn);
}

export async function unsubscribe(endpoint: string, subscriptionArn: string, signal: AbortSignal): Promise<void> {
  await sendRequest(
    OPERATIONS.unsubscribe,
    (abortSignal) =>
      snsClient(endpoint).send(new UnsubscribeCommand({ SubscriptionArn: subscriptionArn }), { abortSignal }),
    signal,
  );
}

// ---------------------------------------------------------------------------------------------------------------
// Platform applications, their endpoints and delivery streams: what a subscription can name (issue 546, R2)

/** A platform application or a platform endpoint, as its list gives it. */
export interface PlatformItem {
  arn: string;
  /** `Attributes.Enabled` as reported; absent when the answer lacks it. */
  enabled?: string;
}

/** One page of platform applications or endpoints, in the emulator's order, and its token when more follow. */
export interface PlatformPage {
  items: PlatformItem[];
  nextToken?: string;
}

function platformPage(
  items: readonly { arn: string | undefined; attributes: Record<string, string> | undefined }[],
  nextToken: string | undefined,
): PlatformPage {
  const page: PlatformPage = {
    items: items.flatMap(({ arn, attributes }): PlatformItem[] => {
      if (arn === undefined || arn === '') {
        return [];
      }
      const enabled = text(attributes?.['Enabled']);
      return [enabled === undefined ? { arn } : { arn, enabled }];
    }),
  };
  const next = text(nextToken);
  if (next !== undefined) {
    page.nextToken = next;
  }
  return page;
}

export async function listPlatformApplications(
  endpoint: string,
  token: string | undefined,
  signal: AbortSignal,
): Promise<PlatformPage> {
  const output = await sendRequest(
    OPERATIONS.listPlatformApplications,
    (abortSignal) =>
      snsClient(endpoint).send(new ListPlatformApplicationsCommand(token === undefined ? {} : { NextToken: token }), {
        abortSignal,
      }),
    signal,
  );
  return platformPage(
    (output.PlatformApplications ?? []).map((each) => ({
      arn: each.PlatformApplicationArn,
      attributes: each.Attributes,
    })),
    output.NextToken,
  );
}

/** One page of the endpoints of the platform application `applicationArn`. */
export async function listPlatformEndpoints(
  endpoint: string,
  applicationArn: string,
  token: string | undefined,
  signal: AbortSignal,
): Promise<PlatformPage> {
  const output = await sendRequest(
    OPERATIONS.listEndpointsByPlatformApplication,
    (abortSignal) =>
      snsClient(endpoint).send(
        new ListEndpointsByPlatformApplicationCommand({
          PlatformApplicationArn: applicationArn,
          ...(token === undefined ? {} : { NextToken: token }),
        }),
        { abortSignal },
      ),
    signal,
  );
  return platformPage(
    (output.Endpoints ?? []).map((each) => ({ arn: each.EndpointArn, attributes: each.Attributes })),
    output.NextToken,
  );
}

/** One page of delivery stream names: the list gives no ARN. */
export interface DeliveryStreamPage {
  names: string[];
  /** The page's last name while more streams follow: the next page starts after it. */
  nextStart?: string;
  /** More streams follow, and the page named none to go on from: the list cannot be read to its end. */
  unfinished?: true;
}

/** `ListDeliveryStreams`, from after the stream named `start` when given. */
export async function listDeliveryStreams(
  endpoint: string,
  start: string | undefined,
  signal: AbortSignal,
): Promise<DeliveryStreamPage> {
  const output = await sendRequest(
    OPERATIONS.listDeliveryStreams,
    (abortSignal) =>
      firehoseClient(endpoint).send(
        new ListDeliveryStreamsCommand(start === undefined ? {} : { ExclusiveStartDeliveryStreamName: start }),
        { abortSignal },
      ),
    signal,
  );
  const names = output.DeliveryStreamNames ?? [];
  const last = names.at(-1);
  if (output.HasMoreDeliveryStreams !== true) {
    return { names };
  }
  return last === undefined ? { names, unfinished: true } : { names, nextStart: last };
}

/** A delivery stream as `DescribeDeliveryStream` gives it; a value the answer lacks is absent. */
export interface DeliveryStream {
  name: string;
  arn?: string;
  type?: string;
  status?: string;
}

export async function describeDeliveryStream(
  endpoint: string,
  name: string,
  signal: AbortSignal,
): Promise<DeliveryStream> {
  const output = await sendRequest(
    OPERATIONS.describeDeliveryStream,
    (abortSignal) =>
      firehoseClient(endpoint).send(new DescribeDeliveryStreamCommand({ DeliveryStreamName: name }), { abortSignal }),
    signal,
  );
  const description = output.DeliveryStreamDescription;
  const stream: DeliveryStream = { name };
  const arn = text(description?.DeliveryStreamARN);
  if (arn !== undefined) {
    stream.arn = arn;
  }
  const type = text(description?.DeliveryStreamType);
  if (type !== undefined) {
    stream.type = type;
  }
  const status = text(description?.DeliveryStreamStatus);
  if (status !== undefined) {
    stream.status = status;
  }
  return stream;
}

/** `describeDeliveryStream` failed because the emulator holds no such stream; any other failure says nothing of it. */
export function isMissingStream(error: unknown): boolean {
  return isCode(error, STREAM_NOT_FOUND);
}

// ---------------------------------------------------------------------------------------------------------------
// Queues and functions: their policies

/** A queue's ARN and policy, as `GetQueueAttributes` gave them; a value it lacks is absent. */
export interface QueuePolicy {
  arn?: string;
  policy?: string;
}

/** The emulator holds no such queue or function. */
export const NOT_FOUND = 'not-found';
export type NotFound = typeof NOT_FOUND;

/** `GetQueueAttributes` (`QueueArn`, `Policy`) of the queue at `url`, or `NOT_FOUND`. */
export async function readQueue(endpoint: string, url: string, signal: AbortSignal): Promise<QueuePolicy | NotFound> {
  const output = await orWhen(
    sendRequest(
      OPERATIONS.getQueueAttributes,
      (abortSignal) =>
        sqsClient(endpoint).send(
          new GetQueueAttributesCommand({ QueueUrl: url, AttributeNames: ['QueueArn', 'Policy'] }),
          { abortSignal },
        ),
      signal,
    ),
    NO_SUCH_QUEUE_CODES,
    NOT_FOUND,
  );
  if (output === NOT_FOUND) {
    return NOT_FOUND;
  }
  const read: QueuePolicy = {};
  const arn = text(output.Attributes?.QueueArn);
  if (arn !== undefined) {
    read.arn = arn;
  }
  const policy = text(output.Attributes?.Policy);
  if (policy !== undefined) {
    read.policy = policy;
  }
  return read;
}

/** The URL of the queue named `name`, or `NOT_FOUND`. */
async function queueUrl(endpoint: string, name: string, signal: AbortSignal): Promise<string | NotFound> {
  const output = await orWhen(
    sendRequest(
      OPERATIONS.getQueueUrl,
      (abortSignal) => sqsClient(endpoint).send(new GetQueueUrlCommand({ QueueName: name }), { abortSignal }),
      signal,
    ),
    NO_SUCH_QUEUE_CODES,
    NOT_FOUND,
  );
  return output === NOT_FOUND ? NOT_FOUND : (text(output.QueueUrl) ?? NOT_FOUND);
}

const QUEUE_ARN = /^arn:[^:]+:sqs:[^:]+:[^:]+:([^:]+)$/;
const FUNCTION_ARN = /^arn:[^:]+:lambda:([^:]+):([^:]+):function:[^:]+(?::[^:]+)?$/;
const TOPIC_ARN = /^arn:[^:]+:sns:([^:]+):([^:]+):/;

/** The queue the endpoint `arn` names, with its URL and its policy; `NOT_FOUND` as the delivery column reads it. */
async function queueOfEndpoint(
  endpoint: string,
  arn: string,
  signal: AbortSignal,
  knownUrl?: string,
): Promise<QueuePolicy | NotFound> {
  const name = QUEUE_ARN.exec(arn)?.[1];
  if (name === undefined) {
    return NOT_FOUND;
  }
  const url = knownUrl ?? (await queueUrl(endpoint, name, signal));
  if (url === NOT_FOUND) {
    return NOT_FOUND;
  }
  const read = await readQueue(endpoint, url, signal);
  // A queue of the same name whose ARN differs (an endpoint of another Region or account) is not the one subscribed.
  if (read === NOT_FOUND || read.arn !== arn) {
    return NOT_FOUND;
  }
  return read;
}

/**
 * Whether the emulator holds the queue `arn` names (issue 546, R1): the queue found by the ARN's name reports that very
 * ARN. A queue of the same name in another Region or account is not it.
 */
export async function isQueueHeld(endpoint: string, arn: string, signal: AbortSignal): Promise<boolean> {
  return (await queueOfEndpoint(endpoint, arn, signal)) !== NOT_FOUND;
}

/** The endpoint names a function of the topic's Region and account; any other the emulator cannot be holding. */
function isFunctionOfTopic(functionArn: string, topicArn: string): boolean {
  const fn = FUNCTION_ARN.exec(functionArn);
  const topic = TOPIC_ARN.exec(topicArn);
  return fn !== null && topic !== null && fn[1] === topic[1] && fn[2] === topic[2];
}

/** The function's policy text; `undefined` for a function without one or not held (`ResourceNotFoundException`). */
async function functionPolicy(endpoint: string, functionArn: string, signal: AbortSignal): Promise<string | undefined> {
  const output = await orWhen(
    sendRequest(
      OPERATIONS.getPolicy,
      (abortSignal) =>
        lambdaClient(endpoint).send(new GetPolicyCommand({ FunctionName: functionArn }), { abortSignal }),
      signal,
    ),
    LAMBDA_NOT_FOUND,
    undefined,
  );
  return output === undefined ? undefined : (text(output.Policy) ?? '');
}

/** Whether the emulator holds the function: `GetFunction`, its `ResourceNotFoundException` "no". */
async function functionExists(endpoint: string, functionArn: string, signal: AbortSignal): Promise<boolean> {
  const output = await orWhen(
    sendRequest(
      OPERATIONS.getFunction,
      (abortSignal) =>
        lambdaClient(endpoint).send(new GetFunctionCommand({ FunctionName: functionArn }), { abortSignal }),
      signal,
    ),
    LAMBDA_NOT_FOUND,
    NOT_FOUND,
  );
  return output !== NOT_FOUND;
}

/** Whether a notification of a topic can reach one subscriber, as the subscriptions table's "Delivery" says. */
export type Delivery = PolicyReading | { kind: 'queue-not-found' } | { kind: 'function-not-found' };

/** Whose delivery is read: the topic, the protocol and the endpoint's ARN. */
export interface DeliveryTarget {
  topicArn: string;
  protocol: DeliveryProtocol;
  endpoint: string;
}

/**
 * The delivery of a queue (`GetQueueUrl`, `GetQueueAttributes`) or a function (`GetPolicy`, and `GetFunction` when
 * that answers "not found") for the topic, as design task 1 step 4 reads it.
 */
export async function readDelivery(endpoint: string, target: DeliveryTarget, signal: AbortSignal): Promise<Delivery> {
  if (target.protocol === 'sqs') {
    const queue = await queueOfEndpoint(endpoint, target.endpoint, signal);
    if (queue === NOT_FOUND) {
      return { kind: 'queue-not-found' };
    }
    return readPolicy(queue.policy, { kind: 'queue', resource: target.endpoint, topicArn: target.topicArn });
  }
  if (!isFunctionOfTopic(target.endpoint, target.topicArn)) {
    return { kind: 'function-not-found' };
  }
  const policy = await functionPolicy(endpoint, target.endpoint, signal);
  if (policy === undefined) {
    return (await functionExists(endpoint, target.endpoint, signal))
      ? { kind: 'none' }
      : { kind: 'function-not-found' };
  }
  return readPolicy(policy, { kind: 'function', resource: target.endpoint, topicArn: target.topicArn });
}

/** What "Allow delivery" did. */
export type AllowOutcome =
  /** The statement or the permission was added. */
  | { outcome: 'added' }
  /** The policy read again already lets the topic deliver: nothing was sent. */
  | { outcome: 'already-allowed' }
  /** The policy was not changed: `reason` says why. */
  | { outcome: 'not-changed'; reason: string };

/** The reason of a "not changed" for a queue or a function the emulator no longer holds. */
export const GONE_REASON = 'the emulator no longer holds it';

/** What "Allow delivery" is asked for; a queue's URL when the caller has it (S4), else it is looked up by name. */
export interface AllowTarget extends DeliveryTarget {
  queueUrl?: string;
}

/**
 * "Allow delivery" (design task 1 step 5, task 2 steps 5 and 6): the policy read again first, then by what it reads,
 * for a queue `SetQueueAttributes` with the policy plus the statement, for a function `AddPermission` with a statement
 * id numbered against the policy's `Sid`s; nothing sent when it already allows or Studio cannot tell.
 */
export async function allowDelivery(endpoint: string, target: AllowTarget, signal: AbortSignal): Promise<AllowOutcome> {
  const name = topicName(target.topicArn);
  if (target.protocol === 'sqs') {
    const queue = await queueOfEndpoint(endpoint, target.endpoint, signal, target.queueUrl);
    if (queue === NOT_FOUND) {
      return { outcome: 'not-changed', reason: GONE_REASON };
    }
    const reading = readPolicy(queue.policy, { kind: 'queue', resource: target.endpoint, topicArn: target.topicArn });
    if (reading.kind !== 'none') {
      return reading.kind === 'allowed'
        ? { outcome: 'already-allowed' }
        : { outcome: 'not-changed', reason: reading.reason };
    }
    const url = target.queueUrl ?? (await queueUrl(endpoint, endpointName(target.endpoint), signal));
    if (url === NOT_FOUND) {
      return { outcome: 'not-changed', reason: GONE_REASON };
    }
    const policy = queuePolicyWithStatement(queue.policy, {
      queueArn: target.endpoint,
      topicArn: target.topicArn,
      topicName: name,
    });
    await sendRequest(
      OPERATIONS.setQueueAttributes,
      (abortSignal) =>
        sqsClient(endpoint).send(new SetQueueAttributesCommand({ QueueUrl: url, Attributes: { Policy: policy } }), {
          abortSignal,
        }),
      signal,
    );
    return { outcome: 'added' };
  }
  const policy = await functionPolicy(endpoint, target.endpoint, signal);
  const reading = readPolicy(policy, { kind: 'function', resource: target.endpoint, topicArn: target.topicArn });
  if (reading.kind !== 'none') {
    return reading.kind === 'allowed'
      ? { outcome: 'already-allowed' }
      : { outcome: 'not-changed', reason: reading.reason };
  }
  await sendRequest(
    OPERATIONS.addPermission,
    (abortSignal) =>
      lambdaClient(endpoint).send(
        new AddPermissionCommand({
          FunctionName: target.endpoint,
          StatementId: permissionStatementId(name, policySids(policy)),
          Action: 'lambda:InvokeFunction',
          Principal: 'sns.amazonaws.com',
          SourceArn: target.topicArn,
        }),
        { abortSignal },
      ),
    signal,
  );
  return { outcome: 'added' };
}

// ---------------------------------------------------------------------------------------------------------------
// Publish

/** One message attribute; a `Binary` one carries its bytes, any other its text. */
export interface OutgoingAttribute {
  name: string;
  type: string;
  value: string | Uint8Array;
}

/** One message, alone or as an entry of a batch; an empty subject, group ID or deduplication ID is not sent. */
export interface OutgoingContent {
  message: string;
  /** `MessageStructure`: `message` holds a body per protocol as JSON, sent as entered. */
  structure?: 'json';
  subject?: string;
  attributes?: readonly OutgoingAttribute[];
  groupId?: string;
  deduplicationId?: string;
}

/** What "Publish" sends. */
export interface OutgoingMessage extends OutgoingContent {
  topicArn: string;
}

/** What `Publish` answered. */
export interface Published {
  messageId: string;
  /** For a FIFO topic. */
  sequenceNumber?: string;
}

/** The members `Publish` and an entry of `PublishBatch` share. */
function messageInput(content: OutgoingContent) {
  // `fromEntries` makes every name an own key; assigning `__proto__` would set the object's prototype instead.
  const attributes = Object.fromEntries(
    (content.attributes ?? []).map(({ name, type, value }): [string, MessageAttributeValue] => [
      name,
      { DataType: type, ...(typeof value === 'string' ? { StringValue: value } : { BinaryValue: value }) },
    ]),
  );
  return {
    Message: content.message,
    ...(content.structure === undefined ? {} : { MessageStructure: content.structure }),
    ...(content.subject === undefined || content.subject === '' ? {} : { Subject: content.subject }),
    ...(Object.keys(attributes).length === 0 ? {} : { MessageAttributes: attributes }),
    ...(content.groupId === undefined || content.groupId === '' ? {} : { MessageGroupId: content.groupId }),
    ...(content.deduplicationId === undefined || content.deduplicationId === ''
      ? {}
      : { MessageDeduplicationId: content.deduplicationId }),
  };
}

function publishedOf(messageId: string | undefined, sequenceNumber: string | undefined): Published {
  const published: Published = { messageId: messageId ?? '' };
  const sequence = text(sequenceNumber);
  if (sequence !== undefined) {
    published.sequenceNumber = sequence;
  }
  return published;
}

export async function publish(endpoint: string, message: OutgoingMessage, signal: AbortSignal): Promise<Published> {
  const output = await sendRequest(
    OPERATIONS.publish,
    (abortSignal) =>
      publishClient(endpoint).send(new PublishCommand({ TopicArn: message.topicArn, ...messageInput(message) }), {
        abortSignal,
      }),
    signal,
  );
  return publishedOf(output.MessageId, output.SequenceNumber);
}

/** One entry of a batch: a message and the ID its result is found by. */
export interface OutgoingEntry extends OutgoingContent {
  id: string;
}

/** What "Publish batch" sends, in one request. */
export interface OutgoingBatch {
  topicArn: string;
  entries: readonly OutgoingEntry[];
}

/** An entry the emulator accepted. */
export interface BatchSuccess extends Published {
  id: string;
}

/** An entry the emulator refused; a value the answer lacks is absent. */
export interface BatchFailure {
  id: string;
  code: string;
  message?: string;
  senderFault?: boolean;
}

/** What `PublishBatch` answered: its successes and its failures apart, each in the answer's order. */
export interface BatchAnswer {
  successful: BatchSuccess[];
  failed: BatchFailure[];
}

export async function publishBatch(endpoint: string, batch: OutgoingBatch, signal: AbortSignal): Promise<BatchAnswer> {
  const output = await sendRequest(
    OPERATIONS.publishBatch,
    (abortSignal) =>
      publishClient(endpoint).send(
        new PublishBatchCommand({
          TopicArn: batch.topicArn,
          PublishBatchRequestEntries: batch.entries.map((entry) => ({ Id: entry.id, ...messageInput(entry) })),
        }),
        { abortSignal },
      ),
    signal,
  );
  return {
    successful: (output.Successful ?? []).map((each) => ({
      id: each.Id ?? '',
      ...publishedOf(each.MessageId, each.SequenceNumber),
    })),
    failed: (output.Failed ?? []).map((each) => {
      const failure: BatchFailure = { id: each.Id ?? '', code: each.Code ?? '' };
      const message = text(each.Message);
      if (message !== undefined) {
        failure.message = message;
      }
      if (each.SenderFault !== undefined) {
        failure.senderFault = each.SenderFault;
      }
      return failure;
    }),
  };
}

/** What became of one entry of a batch. */
export type EntryOutcome =
  | ({ kind: 'published' } & BatchSuccess)
  | ({ kind: 'failed' } & BatchFailure)
  /** The answer names no result for the entry. */
  | { kind: 'unreported'; id: string };

/** The results of `answer` by the submitted `ids`, in their order; one of an ID that was not submitted comes last. */
export function entryOutcomes(ids: readonly string[], answer: BatchAnswer): EntryOutcome[] {
  const reported: EntryOutcome[] = [
    ...answer.successful.map((each) => ({ kind: 'published' as const, ...each })),
    ...answer.failed.map((each) => ({ kind: 'failed' as const, ...each })),
  ];
  const submitted = new Set(ids);
  return [
    ...ids.flatMap((id): EntryOutcome[] => {
      const own = reported.filter((each) => each.id === id);
      return own.length === 0 ? [{ kind: 'unreported', id }] : own;
    }),
    ...reported.filter((each) => !submitted.has(each.id)),
  ];
}
