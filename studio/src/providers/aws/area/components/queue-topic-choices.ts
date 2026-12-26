import { GetQueueAttributesCommand, ListQueuesCommand, SQSClient } from '@aws-sdk/client-sqs';
import { GetTopicAttributesCommand, ListTopicsCommand, SNSClient } from '@aws-sdk/client-sns';

import { createAwsClient } from '../../../../lib/aws/client-factory';
import { sendRequest } from '../../../../lib/aws/request';
import type { ChoiceSource } from './use-paged-choices';
import type { TokenPage } from './use-token-listing';

// SQS queues and SNS topics as the choices of a form's field (issue 679, design "What is shared"): S3's event
// notification destinations, the standard ones only, since a FIFO queue or topic is refused as a destination. A page
// of the list is read by the API's own token; each queue or topic of it is then read for the attribute that tells a
// FIFO one apart, and a page whose items are all FIFO is read on, as the paged choices end a list at an empty page. A
// part of the area no service owns hands the clients' classes to the factory itself, one client per engine endpoint.
// Issue 681 adds the queues of any kind for SQS's and SNS's own forms (design 2.1): a queue's kind is its name's
// `.fifo` suffix, so a queue of the other kind costs no read; a dead-letter choice also reads the redrive allow
// policy, leaving out a queue that denies all.

/** The operations, as a failure names them. */
export const LIST_QUEUES = 'ListQueues';
export const GET_QUEUE_ATTRIBUTES = 'GetQueueAttributes';
export const LIST_TOPICS = 'ListTopics';
export const GET_TOPIC_ATTRIBUTES = 'GetTopicAttributes';

/** How many queues one `ListQueues` page asks for. */
export const QUEUES_PAGE_SIZE = 50;

/** A standard queue as a field offers it: its ARN, which a form sends, and its name. */
export interface QueueChoice {
  arn: string;
  name: string;
}

/** A standard topic as a field offers it: its ARN, its name, and its display name when it has one. */
export interface TopicChoice {
  arn: string;
  name: string;
  displayName?: string;
}

const sqsClients = new Map<string, SQSClient>();
const snsClients = new Map<string, SNSClient>();

function sqsClient(endpoint: string): SQSClient {
  let client = sqsClients.get(endpoint);
  if (client === undefined) {
    client = createAwsClient(SQSClient, { endpoint });
    sqsClients.set(endpoint, client);
  }
  return client;
}

function snsClient(endpoint: string): SNSClient {
  let client = snsClients.get(endpoint);
  if (client === undefined) {
    client = createAwsClient(SNSClient, { endpoint });
    snsClients.set(endpoint, client);
  }
  return client;
}

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value !== '' ? value : undefined;
}

/** The last part of an ARN, which is the queue's or topic's name. */
function nameOf(arn: string): string {
  return arn.split(':').at(-1) ?? arn;
}

/** The standard queues among one page of `ListQueues`' URLs; a queue of the page that is FIFO is left out. */
async function standardQueuesOf(
  endpoint: string,
  urls: readonly string[],
  signal: AbortSignal,
): Promise<QueueChoice[]> {
  const queues: QueueChoice[] = [];
  for (const url of urls) {
    const output = await sendRequest(
      GET_QUEUE_ATTRIBUTES,
      (abortSignal) =>
        sqsClient(endpoint).send(
          new GetQueueAttributesCommand({ QueueUrl: url, AttributeNames: ['QueueArn', 'FifoQueue'] }),
          {
            abortSignal,
          },
        ),
      signal,
    );
    const arn = text(output.Attributes?.QueueArn);
    if (arn !== undefined && output.Attributes?.FifoQueue !== 'true') {
      queues.push({ arn, name: nameOf(arn) });
    }
  }
  return queues;
}

/** Standard queues from `ListQueues`, pages read on until one holds a choice or the list ends. */
async function readStandardQueues(
  endpoint: string,
  token: string | undefined,
  signal: AbortSignal,
): Promise<TokenPage<QueueChoice>> {
  const items: QueueChoice[] = [];
  let next = token;
  do {
    const page = await sendRequest(
      LIST_QUEUES,
      (abortSignal) =>
        sqsClient(endpoint).send(
          new ListQueuesCommand({ MaxResults: QUEUES_PAGE_SIZE, ...(next === undefined ? {} : { NextToken: next }) }),
          { abortSignal },
        ),
      signal,
    );
    items.push(...(await standardQueuesOf(endpoint, page.QueueUrls ?? [], signal)));
    next = text(page.NextToken);
  } while (items.length === 0 && next !== undefined);
  return next === undefined ? { items } : { items, next };
}

/** Standard topics from `ListTopics`, pages read on until one holds a choice or the list ends. */
async function readStandardTopics(
  endpoint: string,
  token: string | undefined,
  signal: AbortSignal,
): Promise<TokenPage<TopicChoice>> {
  const items: TopicChoice[] = [];
  let next = token;
  do {
    const page = await sendRequest(
      LIST_TOPICS,
      (abortSignal) =>
        snsClient(endpoint).send(new ListTopicsCommand(next === undefined ? {} : { NextToken: next }), { abortSignal }),
      signal,
    );
    for (const topic of page.Topics ?? []) {
      const arn = text(topic.TopicArn);
      if (arn === undefined) {
        continue;
      }
      const output = await sendRequest(
        GET_TOPIC_ATTRIBUTES,
        (abortSignal) => snsClient(endpoint).send(new GetTopicAttributesCommand({ TopicArn: arn }), { abortSignal }),
        signal,
      );
      if (output.Attributes?.FifoTopic === 'true') {
        continue;
      }
      const displayName = text(output.Attributes?.DisplayName);
      items.push(displayName === undefined ? { arn, name: nameOf(arn) } : { arn, name: nameOf(arn), displayName });
    }
    next = text(page.NextToken);
  } while (items.length === 0 && next !== undefined);
  return next === undefined ? { items } : { items, next };
}

/** The standard SQS queues as a field's source, read again from the emulator on each opening. */
export function standardQueueChoices(endpoint: string | undefined): ChoiceSource<QueueChoice> {
  return {
    key: ['aws', 'area', 'standard-queue-choices'],
    endpoint,
    operation: LIST_QUEUES,
    readAgainOnOpen: true,
    read: (at, _text, token, signal) => readStandardQueues(at, token, signal),
    optionOf: (queue) => ({ value: queue.arn, label: queue.name, description: queue.arn }),
  };
}

/** Which queues a field offers: standard, FIFO, or both. */
export type QueueKind = 'standard' | 'fifo' | 'any';

/** How a field narrows the queues it offers (issue 681, design 2.1). */
export interface QueueNarrowing {
  kind: QueueKind;
  /** ARNs never offered, such as the queue a form is for. */
  without?: readonly string[] | undefined;
  /** A dead-letter choice: a queue whose redrive allow policy denies all is left out, one that names its sources marked. */
  redriveAllow?: boolean | undefined;
}

/** A queue as a field of any kind offers it, with the URL `ListQueues` gave it. */
export interface QueueItem {
  arn: string;
  name: string;
  url: string;
  fifo: boolean;
  /** Its redrive allow policy lets in only the source queues it names (read only for a dead-letter choice). */
  byQueue: boolean;
}

/** A queue is FIFO exactly when its name, the URL's last part, ends in `.fifo`. */
function isFifoUrl(url: string): boolean {
  return (url.split('/').at(-1) ?? url).endsWith('.fifo');
}

function kindKept(kind: QueueKind, fifo: boolean): boolean {
  return kind === 'any' || (kind === 'fifo') === fifo;
}

/** The `redrivePermission` of a redrive allow policy, or `undefined` when there is none or it cannot be read. */
function redrivePermissionOf(policy: string | undefined): string | undefined {
  if (policy === undefined) {
    return undefined;
  }
  try {
    const parsed: unknown = JSON.parse(policy);
    if (typeof parsed === 'object' && parsed !== null && 'redrivePermission' in parsed) {
      return text((parsed as { redrivePermission: unknown }).redrivePermission);
    }
  } catch {
    return undefined;
  }
  return undefined;
}

/** The queues of one page of `ListQueues`' URLs that the narrowing keeps; a queue of another kind is not read. */
async function queuesOf(
  endpoint: string,
  urls: readonly string[],
  narrowing: QueueNarrowing,
  signal: AbortSignal,
): Promise<QueueItem[]> {
  const without = new Set(narrowing.without ?? []);
  const redriveAllow = narrowing.redriveAllow === true;
  const queues: QueueItem[] = [];
  for (const url of urls) {
    const fifo = isFifoUrl(url);
    if (!kindKept(narrowing.kind, fifo)) {
      continue;
    }
    const output = await sendRequest(
      GET_QUEUE_ATTRIBUTES,
      (abortSignal) =>
        sqsClient(endpoint).send(
          new GetQueueAttributesCommand({
            QueueUrl: url,
            AttributeNames: redriveAllow ? ['QueueArn', 'RedriveAllowPolicy'] : ['QueueArn'],
          }),
          { abortSignal },
        ),
      signal,
    );
    const arn = text(output.Attributes?.QueueArn);
    if (arn === undefined || without.has(arn)) {
      continue;
    }
    const permission = redriveAllow ? redrivePermissionOf(text(output.Attributes?.RedriveAllowPolicy)) : undefined;
    if (permission === 'denyAll') {
      continue;
    }
    queues.push({ arn, name: nameOf(arn), url, fifo, byQueue: permission === 'byQueue' });
  }
  return queues;
}

/** Queues from `ListQueues` by name prefix, pages read on until one holds a choice or the list ends. */
async function readQueues(
  endpoint: string,
  prefix: string,
  token: string | undefined,
  narrowing: QueueNarrowing,
  signal: AbortSignal,
): Promise<TokenPage<QueueItem>> {
  const items: QueueItem[] = [];
  let next = token;
  do {
    const page = await sendRequest(
      LIST_QUEUES,
      (abortSignal) =>
        sqsClient(endpoint).send(
          new ListQueuesCommand({
            MaxResults: QUEUES_PAGE_SIZE,
            ...(prefix === '' ? {} : { QueueNamePrefix: prefix }),
            ...(next === undefined ? {} : { NextToken: next }),
          }),
          { abortSignal },
        ),
      signal,
    );
    items.push(...(await queuesOf(endpoint, page.QueueUrls ?? [], narrowing, signal)));
    next = text(page.NextToken);
  } while (items.length === 0 && next !== undefined);
  return next === undefined ? { items } : { items, next };
}

/** What a queue field says when the emulator holds no queue of its kind. */
export function noQueuesText(kind: QueueKind): string {
  if (kind === 'standard') return 'No standard queues in the emulator';
  if (kind === 'fifo') return 'No FIFO queues in the emulator';
  return 'No queues in the emulator';
}

/** The SQS queues of a kind as a field's source, the typed text sent as the name prefix, read again on each opening. */
export function queueChoices(endpoint: string | undefined, narrowing: QueueNarrowing): ChoiceSource<QueueItem> {
  const redriveAllow = narrowing.redriveAllow === true;
  return {
    key: ['aws', 'area', 'queue-choices', narrowing.kind, redriveAllow, ...(narrowing.without ?? [])],
    endpoint,
    operation: LIST_QUEUES,
    filtering: 'sent',
    byPrefix: true,
    readAgainOnOpen: true,
    read: (at, prefix, token, signal) => readQueues(at, prefix, token, { ...narrowing, redriveAllow }, signal),
    optionOf: (queue) => ({
      value: queue.arn,
      label: queue.name,
      description: `${queue.fifo ? 'FIFO' : 'Standard'} · ${queue.arn}${
        queue.byQueue ? ' · Allows only the source queues it names' : ''
      }`,
    }),
  };
}

/** The standard SNS topics as a field's source, read again from the emulator on each opening. */
export function standardTopicChoices(endpoint: string | undefined): ChoiceSource<TopicChoice> {
  return {
    key: ['aws', 'area', 'standard-topic-choices'],
    endpoint,
    operation: LIST_TOPICS,
    readAgainOnOpen: true,
    read: (at, _text, token, signal) => readStandardTopics(at, token, signal),
    optionOf: (topic) => ({
      value: topic.arn,
      label: topic.name,
      description: topic.displayName ?? topic.arn,
    }),
  };
}
