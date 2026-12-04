import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { engineEndpoint } from '../../../../../lib/aws/client-factory';
import { functionQueueChoices, kinesisStreamChoices, tableStreamChoices } from './event-source-choices';

const signal = new AbortController().signal;
const streamArn = 'arn:aws:dynamodb:us-east-1:000000000000:table/orders/stream/2026-12-01T00:00:00.000';
const queueArn = (name: string) => `arn:aws:sqs:us-east-1:000000000000:${name}`;
const queueUrl = (name: string) => `https://127.0.0.1:9335/000000000000/${name}`;
let port = 9880;
let endpoint: string;
interface Sent {
  operation: string | undefined;
  body: Record<string, unknown>;
}
const sent: Sent[] = [];
let answer: (input: Sent) => Response;

beforeEach(() => {
  endpoint = engineEndpoint(++port);
  sent.length = 0;
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = input instanceof Request ? input : new Request(String(input), init);
    if (new URL(request.url).pathname === '/__emuforge/session') return Response.json({ token: 'source-test-session' });
    const call = {
      operation: request.headers.get('x-amz-target')?.split('.').at(-1),
      body: (await request.json()) as Record<string, unknown>,
    };
    sent.push(call);
    return answer(call);
  });
});
afterEach(() => vi.unstubAllGlobals());

function table(enabled: boolean, arn?: string) {
  return Response.json({ Table: { StreamSpecification: { StreamEnabled: enabled }, LatestStreamArn: arn } });
}

it('offers only tables whose streams are enabled and have an ARN', async () => {
  answer = ({ operation, body }) => {
    if (operation === 'ListTables') return Response.json({ TableNames: ['orders', 'disabled', 'unreported'] });
    return body.TableName === 'orders'
      ? table(true, streamArn)
      : body.TableName === 'disabled'
        ? table(false, streamArn)
        : table(true);
  };
  const source = tableStreamChoices(endpoint);
  expect(await source.read(endpoint, '', undefined, signal)).toEqual({
    items: [{ value: streamArn, label: 'orders', description: streamArn }],
  });
  expect(sent.map(({ operation, body }) => [operation, body.TableName])).toEqual([
    ['ListTables', undefined],
    ['DescribeTable', 'orders'],
    ['DescribeTable', 'disabled'],
    ['DescribeTable', 'unreported'],
  ]);
});

it.each([true, false])(
  'follows a token after a page without enabled streams when one is present (%s)',
  async (more) => {
    answer = ({ operation, body }) => {
      if (operation === 'DescribeTable') return body.TableName === 'orders' ? table(true, streamArn) : table(false);
      return body.ExclusiveStartTableName === 'disabled'
        ? Response.json({ TableNames: ['orders'] })
        : Response.json({ TableNames: ['disabled'], ...(more ? { LastEvaluatedTableName: 'disabled' } : {}) });
    };
    const page = await tableStreamChoices(endpoint).read(endpoint, '', undefined, signal);
    expect(page.items.map(({ label }) => label)).toEqual(more ? ['orders'] : []);
    expect(
      sent.filter(({ operation }) => operation === 'ListTables').map(({ body }) => body.ExclusiveStartTableName),
    ).toEqual(more ? [undefined, 'disabled'] : [undefined]);
  },
);

it('names DescribeTable when a table read is refused', async () => {
  answer = ({ operation }) =>
    operation === 'ListTables'
      ? Response.json({ TableNames: ['orders'] })
      : Response.json({ message: 'The table is unavailable' }, { status: 400 });
  await expect(tableStreamChoices(endpoint).read(endpoint, '', undefined, signal)).rejects.toMatchObject({
    failure: { operation: 'DescribeTable' },
  });
});

it('describes Kinesis streams by status and mode and uses the next token', async () => {
  const first = 'arn:aws:kinesis:us-east-1:000000000000:stream/events';
  const second = 'arn:aws:kinesis:us-east-1:000000000000:stream/updates';
  answer = ({ body }) =>
    body.NextToken === 'more'
      ? Response.json({ StreamSummaries: [{ StreamName: 'updates', StreamARN: second, StreamStatus: 'CREATING' }] })
      : Response.json({
          StreamSummaries: [
            {
              StreamName: 'events',
              StreamARN: first,
              StreamStatus: 'ACTIVE',
              StreamModeDetails: { StreamMode: 'ON_DEMAND' },
            },
          ],
          NextToken: 'more',
        });
  const source = kinesisStreamChoices(endpoint);
  const page = await source.read(endpoint, '', undefined, signal);
  expect(page).toEqual({ items: [{ value: first, label: 'events', description: 'ACTIVE · ON_DEMAND' }], next: 'more' });
  expect(await source.read(endpoint, '', page.next, signal)).toEqual({
    items: [{ value: second, label: 'updates', description: 'CREATING' }],
  });
});

it('offers both queue types and excludes queues already mapped to the function', async () => {
  answer = ({ operation, body }) => {
    if (operation === 'ListQueues')
      return Response.json({ QueueUrls: ['mapped', 'events', 'updates.fifo'].map(queueUrl) });
    const name = String(body.QueueUrl).split('/').at(-1) ?? '';
    return Response.json({ Attributes: { QueueArn: queueArn(name) } });
  };
  const source = functionQueueChoices(endpoint, [
    { uuid: 'mapped-id', sourceArn: queueArn('mapped'), state: 'Enabled', lastProcessingResult: undefined },
  ]);
  expect((await source.read(endpoint, '', undefined, signal)).items).toEqual([
    { value: queueArn('events'), label: 'events', description: `Standard · ${queueArn('events')}` },
    { value: queueArn('updates.fifo'), label: 'updates.fifo', description: `FIFO · ${queueArn('updates.fifo')}` },
  ]);
});

it.each([
  ['ListTables', tableStreamChoices],
  ['ListStreams', kinesisStreamChoices],
] as const)('retains %s and the 501 failure kind', async (operation, createSource) => {
  answer = () => Response.json({}, { status: 501 });
  await expect(createSource(endpoint).read(endpoint, '', undefined, signal)).rejects.toMatchObject({
    failure: { kind: 'not-implemented', operation },
  });
});
