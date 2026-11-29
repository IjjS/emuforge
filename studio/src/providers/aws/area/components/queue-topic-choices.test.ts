import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { engineEndpoint } from '../../../../lib/aws/client-factory';
import { standardQueueChoices, standardTopicChoices } from './queue-topic-choices';

// The test plays the engine behind the page's `fetch`: SQS answers in its JSON protocol (`x-amz-target`), SNS in the
// query protocol's XML, as the emulator and the engine answer them.

const sqsArn = (name: string) => `arn:aws:sqs:us-east-1:000000000000:${name}`;
const url = (name: string) => `http://127.0.0.1:9940/000000000000/${name}`;
const topicArn = (name: string) => `arn:aws:sns:us-east-1:000000000000:${name}`;

interface Sent {
  operation: string;
  body: Record<string, unknown>;
}

type Answer = (sent: Sent) => object | Response;
let sent: Sent[];
let handlers: Record<string, Answer>;
let endpoint: string;
let port = 9940;

const xml = (body: string) => new Response(body, { headers: { 'content-type': 'text/xml' } });
const SNS_NS = 'http://sns.amazonaws.com/doc/2010-03-31/';
const listTopicsXml = (arns: string[], nextToken?: string) =>
  xml(
    `<ListTopicsResponse xmlns="${SNS_NS}"><ListTopicsResult><Topics>${arns
      .map((arn) => `<member><TopicArn>${arn}</TopicArn></member>`)
      .join(
        '',
      )}</Topics>${nextToken === undefined ? '' : `<NextToken>${nextToken}</NextToken>`}</ListTopicsResult><ResponseMetadata><RequestId>r</RequestId></ResponseMetadata></ListTopicsResponse>`,
  );
const topicAttributesXml = (entries: Record<string, string>) =>
  xml(
    `<GetTopicAttributesResponse xmlns="${SNS_NS}"><GetTopicAttributesResult><Attributes>${Object.entries(entries)
      .map(([key, value]) => `<entry><key>${key}</key><value>${value}</value></entry>`)
      .join(
        '',
      )}</Attributes></GetTopicAttributesResult><ResponseMetadata><RequestId>r</RequestId></ResponseMetadata></GetTopicAttributesResponse>`,
  );

beforeEach(() => {
  sent = [];
  endpoint = engineEndpoint(++port);
  handlers = {
    ListQueues: () => ({ QueueUrls: [] }),
    GetQueueAttributes: ({ body }) => ({
      Attributes: { QueueArn: sqsArn(String(body.QueueUrl).split('/').at(-1) ?? '') },
    }),
    ListTopics: () => listTopicsXml([]),
    GetTopicAttributes: () => topicAttributesXml({}),
  };
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = input instanceof Request ? input : new Request(String(input), init);
    if (new URL(request.url).pathname === '/__emuforge/session') {
      return Response.json({ token: 'emuforge-test-token-679-queues' });
    }

    const target = request.headers.get('x-amz-target');
    const raw = await request.text();
    const record: Sent =
      target === null
        ? {
            operation: new URLSearchParams(raw).get('Action') ?? '',
            body: Object.fromEntries(new URLSearchParams(raw)),
          }
        : {
            operation: target.split('.').at(-1) ?? '',
            body: raw === '' ? {} : (JSON.parse(raw) as Record<string, unknown>),
          };
    sent.push(record);
    const answer = handlers[record.operation]?.(record);
    return answer instanceof Response ? answer : Response.json(answer ?? {});
  });
});

afterEach(() => vi.unstubAllGlobals());

const queues = (signal = new AbortController().signal) =>
  standardQueueChoices(endpoint).read(endpoint, '', undefined, signal);
const topics = (token?: string) =>
  standardTopicChoices(endpoint).read(endpoint, '', token, new AbortController().signal);

it('offers a standard queue by its ARN and name, and leaves a FIFO queue out', async () => {
  handlers.ListQueues = () => ({ QueueUrls: [url('orders'), url('events.fifo')] });
  handlers.GetQueueAttributes = ({ body }) =>
    body.QueueUrl === url('events.fifo')
      ? { Attributes: { QueueArn: sqsArn('events.fifo'), FifoQueue: 'true' } }
      : { Attributes: { QueueArn: sqsArn('orders') } };

  const page = await queues();
  expect(page.items).toEqual([{ arn: sqsArn('orders'), name: 'orders' }]);
  expect(standardQueueChoices(endpoint).optionOf(page.items[0] as { arn: string; name: string })).toStrictEqual({
    value: sqsArn('orders'),
    label: 'orders',
    description: sqsArn('orders'),
  });
});

it('reads the next queue page with the NextToken it was given', async () => {
  handlers.ListQueues = ({ body }) =>
    body.NextToken === 'page-2' ? { QueueUrls: [url('second')] } : { QueueUrls: [url('first')], NextToken: 'page-2' };

  const first = await queues();
  expect(first.items.map(({ name }) => name)).toEqual(['first']);
  expect(first.next).toBe('page-2');

  const second = await standardQueueChoices(endpoint).read(endpoint, '', first.next, new AbortController().signal);
  expect(second.items.map(({ name }) => name)).toEqual(['second']);
  expect(sent.filter(({ operation }) => operation === 'ListQueues').map(({ body }) => body.NextToken)).toEqual([
    undefined,
    'page-2',
  ]);
});

it('reads on past a page of only FIFO queues until a standard one or the list end', async () => {
  handlers.ListQueues = ({ body }) =>
    body.NextToken === 'page-2'
      ? { QueueUrls: [url('standard')] }
      : { QueueUrls: [url('ordered.fifo')], NextToken: 'page-2' };
  handlers.GetQueueAttributes = ({ body }) =>
    String(body.QueueUrl).endsWith('.fifo')
      ? { Attributes: { QueueArn: sqsArn('ordered.fifo'), FifoQueue: 'true' } }
      : { Attributes: { QueueArn: sqsArn('standard') } };

  expect((await queues()).items.map(({ name }) => name)).toEqual(['standard']);
});

it('marks the queue source to read again on each opening', () => {
  expect(standardQueueChoices(endpoint).readAgainOnOpen).toBe(true);
});

it('offers a standard topic by its ARN, described by its display name or its ARN', async () => {
  handlers.ListTopics = () => listTopicsXml([topicArn('alerts'), topicArn('plain'), topicArn('ledger.fifo')]);
  handlers.GetTopicAttributes = ({ body }) => {
    if (body.TopicArn === topicArn('alerts')) return topicAttributesXml({ DisplayName: 'Alerts' });
    if (body.TopicArn === topicArn('ledger.fifo')) return topicAttributesXml({ FifoTopic: 'true' });
    return topicAttributesXml({});
  };

  const page = await topics();
  const source = standardTopicChoices(endpoint);
  expect(page.items.map(source.optionOf)).toStrictEqual([
    { value: topicArn('alerts'), label: 'alerts', description: 'Alerts' },
    { value: topicArn('plain'), label: 'plain', description: topicArn('plain') },
  ]);
});

it('reads the next topic page with the NextToken it was given', async () => {
  handlers.ListTopics = ({ body }) =>
    body.NextToken === 'topics-2'
      ? listTopicsXml([topicArn('second')])
      : listTopicsXml([topicArn('first')], 'topics-2');

  const first = await topics();
  expect(first.next).toBe('topics-2');
  expect((await topics(first.next)).items.map(({ name }) => name)).toEqual(['second']);
});

it('marks the topic source to read again on each opening', () => {
  expect(standardTopicChoices(endpoint).readAgainOnOpen).toBe(true);
});

it.each([
  ['ListQueues', () => queues()],
  ['GetQueueAttributes', () => queues()],
  ['ListTopics', () => topics()],
  ['GetTopicAttributes', () => topics()],
])('names %s when its read answers 501', async (operation, read) => {
  handlers.ListQueues = () => ({ QueueUrls: [url('orders')] });
  handlers.ListTopics = () => listTopicsXml([topicArn('alerts')]);
  handlers[operation] = () => new Response(null, { status: 501 });
  await expect(read()).rejects.toMatchObject({ failure: { kind: 'not-implemented', operation } });
});
