import type { DestinationDescription } from '@aws-sdk/client-firehose';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { createElement, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { bindAwsMutationAuthorization, RequestError } from '../../../../../../lib/aws/request';
import type { CheckResult } from '../../../../../../lib/engine/engine-client';
import type { AreaConnection } from '../../../components/emulator-line';
import * as api from '../api';
import * as hooks from '../queries';

// The test plays the engine behind the page's `fetch`, so each case covers what the SDK sends and decodes.

const SESSION_PATH = '/__emuforge/session';
const MISSING = 'ResourceNotFoundException';
const STREAM_ARN = 'arn:aws:firehose:us-east-1:000000000000:deliverystream/orders';
const ROLE = 'arn:aws:iam::000000000000:role/firehose';
const BUCKET = 'arn:aws:s3:::orders';

/** One request the engine was given, left unanswered until the case answers it. */
interface Sent {
  operation: string;
  body: Record<string, unknown>;
  request: Request;
  answer: (json: object, status?: number) => void;
  drop: () => void;
}

let endpoint: string;
let port = 9760;
let sent: Sent[];
let sessions: number;
/** Holds back the sessions asked for until it resolves. */
let sessionHeld: Promise<void> | undefined;

beforeEach(() => {
  sessionHeld = undefined;
  port += 1;
  endpoint = `http://127.0.0.1:${String(port)}`;
  sent = [];
  sessions = 0;
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);
    if (new URL(request.url).pathname === SESSION_PATH) {
      sessions += 1;
      const token = `session-${String(sessions)}`;
      await sessionHeld;
      return Response.json({ token });
    }
    const body = JSON.parse(await request.clone().text()) as Record<string, unknown>;
    return new Promise<Response>((resolve, reject) => {
      sent.push({
        operation: request.headers.get('x-amz-target')?.replace('Firehose_20150804.', '') ?? '',
        body,
        request,
        answer: (json, status = 200) => resolve(Response.json(json, { status })),
        drop: () => reject(new TypeError('Failed to fetch')),
      });
    });
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const signal = () => new AbortController().signal;
const refusal = (code: string, message = `${code} from the emulator`) => ({ __type: code, message });

/** The `count`th request so far, once it is sent. */
async function call(count: number): Promise<Sent> {
  await waitFor(() => expect(sent).toHaveLength(count));
  return sent[count - 1] as Sent;
}

/** What `pending` gives once the engine answers its one request. */
async function answered<T>(pending: Promise<T>, json: object, status?: number): Promise<T> {
  (await call(sent.length + 1)).answer(json, status);
  return pending;
}

async function failureOf(pending: Promise<unknown>) {
  const error: unknown = await pending.then(
    () => undefined,
    (reason: unknown) => reason,
  );
  expect(error).toBeInstanceOf(RequestError);
  return (error as RequestError).failure;
}

const description = (fields: object = {}) => ({
  DeliveryStreamDescription: { DeliveryStreamName: 'orders', DeliveryStreamARN: STREAM_ARN, ...fields },
});

interface ActionCase {
  operation: string;
  send: (at: string, given: AbortSignal) => Promise<unknown>;
  body: object;
  json?: object;
  result?: unknown;
}

const S3 = { RoleARN: ROLE, BucketARN: BUCKET };
const CREATE = {
  DeliveryStreamName: 'orders',
  DeliveryStreamType: 'KinesisStreamAsSource',
  KinesisStreamSourceConfiguration: {
    KinesisStreamARN: 'arn:aws:kinesis:us-east-1:000000000000:stream/in',
    RoleARN: ROLE,
  },
  ExtendedS3DestinationConfiguration: { ...S3, Prefix: '' },
  Tags: [
    { Key: 'b', Value: '' },
    { Key: 'a', Value: '1' },
  ],
} as const;

const ACTIONS: ActionCase[] = [
  {
    operation: 'ListDeliveryStreams',
    send: (at, given) => api.listDeliveryStreams(at, { type: 'MSKAsSource', after: 'm', limit: 2 }, given),
    body: { Limit: 2, DeliveryStreamType: 'MSKAsSource', ExclusiveStartDeliveryStreamName: 'm' },
    json: { DeliveryStreamNames: ['z', 'n'], HasMoreDeliveryStreams: true },
    result: { items: ['z', 'n'], next: 'n' },
  },
  {
    operation: 'DescribeDeliveryStream',
    send: (at, given) => api.describeDeliveryStream(at, 'orders', given),
    body: { DeliveryStreamName: 'orders' },
    json: description({ CreateTimestamp: 1798349195.92, VersionId: '1' }),
    result: {
      found: true,
      stream: {
        DeliveryStreamName: 'orders',
        DeliveryStreamARN: STREAM_ARN,
        CreateTimestamp: new Date(1798349195_920),
        VersionId: '1',
      },
    },
  },
  {
    operation: 'CreateDeliveryStream',
    send: (at, given) => api.createDeliveryStream(at, CREATE as unknown as api.CreateStreamInput, given),
    body: CREATE,
    json: { DeliveryStreamARN: STREAM_ARN },
    result: { name: 'orders', arn: STREAM_ARN },
  },
  {
    operation: 'UpdateDestination',
    send: (at, given) =>
      api.updateDestination(
        at,
        {
          name: 'orders',
          versionId: '7',
          destinationId: 'destinationId-000000000001',
          update: { ExtendedS3DestinationUpdate: { Prefix: '' } },
        },
        given,
      ),
    body: {
      DeliveryStreamName: 'orders',
      CurrentDeliveryStreamVersionId: '7',
      DestinationId: 'destinationId-000000000001',
      ExtendedS3DestinationUpdate: { Prefix: '' },
    },
  },
  {
    operation: 'DeleteDeliveryStream',
    send: (at, given) => api.deleteDeliveryStream(at, 'orders', given),
    body: { DeliveryStreamName: 'orders' },
  },
  {
    operation: 'ListTagsForDeliveryStream',
    send: (at, given) => api.listTagsForDeliveryStream(at, 'orders', { after: 'a', limit: 2 }, given),
    body: { DeliveryStreamName: 'orders', Limit: 2, ExclusiveStartTagKey: 'a' },
    json: {
      Tags: [
        { Key: 'b', Value: '' },
        { Key: 'c', Value: ' 1 ' },
      ],
      HasMoreTags: true,
    },
    result: {
      items: [
        { key: 'b', value: '' },
        { key: 'c', value: ' 1 ' },
      ],
      next: 'c',
    },
  },
  {
    operation: 'TagDeliveryStream',
    send: (at, given) =>
      api.tagDeliveryStream(
        at,
        'orders',
        [
          { key: 'b', value: '' },
          { key: 'a', value: '1' },
        ],
        given,
      ),
    body: { DeliveryStreamName: 'orders', Tags: CREATE.Tags },
  },
  {
    operation: 'UntagDeliveryStream',
    send: (at, given) => api.untagDeliveryStream(at, 'orders', ['b', 'a'], given),
    body: { DeliveryStreamName: 'orders', TagKeys: ['b', 'a'] },
  },
  {
    operation: 'StartDeliveryStreamEncryption',
    send: (at, given) => api.startDeliveryStreamEncryption(at, 'orders', { KeyType: 'AWS_OWNED_CMK' }, given),
    body: { DeliveryStreamName: 'orders', DeliveryStreamEncryptionConfigurationInput: { KeyType: 'AWS_OWNED_CMK' } },
  },
  {
    operation: 'StopDeliveryStreamEncryption',
    send: (at, given) => api.stopDeliveryStreamEncryption(at, 'orders', given),
    body: { DeliveryStreamName: 'orders' },
  },
  {
    operation: 'PutRecord',
    send: (at, given) => api.putRecord(at, 'orders', ' é\n', given),
    // The UTF-8 bytes 20 c3 a9 0a: the space and the line break as entered, and nothing after them.
    body: { DeliveryStreamName: 'orders', Record: { Data: 'IMOpCg==' } },
    json: { RecordId: 'r-1', Encrypted: false },
    result: { outcome: { kind: 'accepted', recordId: 'r-1' }, encrypted: false },
  },
  {
    operation: 'PutRecordBatch',
    send: (at, given) => api.putRecordBatch(at, 'orders', ['two', '', 'one', 'last'], given),
    body: {
      DeliveryStreamName: 'orders',
      Records: [{ Data: 'dHdv' }, { Data: '' }, { Data: 'b25l' }, { Data: 'bGFzdA==' }],
    },
    json: {
      FailedPutCount: 1,
      RequestResponses: [
        { RecordId: 'r-1' },
        { ErrorCode: 'ServiceUnavailableException', ErrorMessage: 'Slow down.' },
        { RecordId: 'r-3' },
      ],
    },
    result: {
      outcomes: [
        { kind: 'accepted', recordId: 'r-1' },
        { kind: 'failed', code: 'ServiceUnavailableException', message: 'Slow down.' },
        { kind: 'accepted', recordId: 'r-3' },
        { kind: 'unreported' },
      ],
      failedCount: 1,
      encrypted: undefined,
    },
  },
];

describe('the twelve requests', () => {
  it.each(ACTIONS)('$operation sends exactly its input and reads the answer', async ({ operation, ...action }) => {
    expect(await answered(action.send(endpoint, signal()), action.json ?? {})).toEqual(action.result);
    expect(sent.map((request) => [request.operation, request.body])).toEqual([[operation, action.body]]);
    expect(new URL(sent[0]?.request.url ?? '').origin).toBe(endpoint);
  });

  it.each(ACTIONS)('$operation ends at once when it is cancelled', async ({ send }) => {
    const controller = new AbortController();
    const pending = send(endpoint, controller.signal);
    const { request } = await call(1);
    const reason = new Error('left the page');
    controller.abort(reason);
    await expect(pending).rejects.toBe(reason);
    expect(request.signal.aborted).toBe(true);
  });

  it('covers every operation once', () => {
    expect(ACTIONS.map(({ operation }) => operation).sort()).toEqual(Object.values(api.OPERATIONS).sort());
  });

  it('asks for a first page without a cursor and gives no next page when the emulator holds no more', async () => {
    const streams = { DeliveryStreamNames: ['a'], HasMoreDeliveryStreams: false };
    expect(await answered(api.listDeliveryStreams(endpoint, {}, signal()), streams)).toEqual({ items: ['a'] });
    const tags = { Tags: [{ Key: 'a' }], HasMoreTags: false };
    expect(await answered(api.listTagsForDeliveryStream(endpoint, 'orders', {}, signal()), tags)).toEqual({
      items: [{ key: 'a', value: '' }],
    });
    expect(sent.map(({ body }) => body)).toEqual([
      { Limit: api.STREAM_PAGE_SIZE },
      { DeliveryStreamName: 'orders', Limit: api.TAG_PAGE_SIZE },
    ]);
  });

  it.each(api.SOURCE_TYPES)('lists the streams of the source type %s', async (type) => {
    await answered(api.listDeliveryStreams(endpoint, { type, limit: 5 }, signal()), {});
    expect(sent[0]?.body).toEqual({ Limit: 5, DeliveryStreamType: type });
  });

  it.each(Object.entries(api.DESTINATION_FAMILIES))(
    'creates and updates a %s destination through its own member alone',
    async (_, { configuration, update }) => {
      const settings = { CloudWatchLoggingOptions: { Enabled: false } };
      const input = { DeliveryStreamName: 'orders', [configuration]: settings } as unknown as api.CreateStreamInput;
      await answered(api.createDeliveryStream(endpoint, input, signal()), {});
      const change = { name: 'orders', versionId: '1', destinationId: 'd-1', update: { [update]: settings } };
      await answered(api.updateDestination(endpoint, change, signal()), {});
      expect(sent.map(({ body }) => body)).toEqual([
        { DeliveryStreamName: 'orders', [configuration]: settings },
        { DeliveryStreamName: 'orders', CurrentDeliveryStreamVersionId: '1', DestinationId: 'd-1', [update]: settings },
      ]);
    },
  );
});

describe('a refused request', () => {
  const readFailure = async (pending: Promise<unknown>) => api.readFirehoseFailure(await failureOf(pending));

  it('takes a stream as missing only from its description, and keeps the reason of each put', async () => {
    const reasons = {
      describe: 'Firehose under account 000000000000 not found.',
      inactive: 'Firehose orders is not active in 000000000000 account.',
      absent: 'Firehose not found under account 000000000000.',
    };
    const read = await answered(
      api.describeDeliveryStream(endpoint, 'orders', signal()),
      refusal(MISSING, reasons.describe),
      400,
    );
    expect(read).toMatchObject({ found: false });
    expect(!read.found && api.readFirehoseFailure(read.failure)).toEqual({
      meaning: 'missing-stream',
      operation: 'DescribeDeliveryStream',
      reason: reasons.describe,
    });

    const puts = [
      ['PutRecord', reasons.inactive, () => api.putRecord(endpoint, 'orders', 'a', signal())],
      ['PutRecord', reasons.absent, () => api.putRecord(endpoint, 'orders', 'a', signal())],
      ['PutRecordBatch', reasons.absent, () => api.putRecordBatch(endpoint, 'orders', ['a'], signal())],
    ] as const;
    for (const [operation, reason, put] of puts) {
      expect(await readFailure(answered<unknown>(put(), refusal(MISSING, reason), 400))).toEqual({
        meaning: 'refused',
        operation,
        reason,
      });
    }
  });

  const update = () =>
    api.updateDestination(endpoint, { name: 'orders', versionId: '1', destinationId: 'd-1', update: {} }, signal());

  it.each([
    [400, 'ConcurrentModificationException', 'stale-version'],
    [400, 'InvalidArgumentException', 'refused'],
    [403, 'AccessDeniedException', 'access-denied'],
    [501, 'NotImplemented', 'not-implemented'],
    [502, 'EmulatorUnavailable', 'emulator-did-not-answer'],
  ])('reads HTTP %i %s as %s', async (status, code, meaning) => {
    const reading = await readFailure(answered(update(), refusal(code), status));
    expect(reading).toEqual({
      meaning,
      operation: 'UpdateDestination',
      reason: meaning === 'not-implemented' ? undefined : `${code} from the emulator`,
    });
  });

  it('tells an engine that did not answer from an emulator that did not', async () => {
    const pending = readFailure(update());
    (await call(1)).drop();
    expect(await pending).toMatchObject({ meaning: 'engine-did-not-answer', operation: 'UpdateDestination' });
  });

  it('hides every secret that a refusal quotes', async () => {
    const splunk = { HECToken: 'token-for-this-test' };
    const http = { EndpointConfiguration: { Url: 'https://127.0.0.1', AccessKey: 'token-for-this-test-and-more' } };
    const quoted = refusal(
      'ValidationException',
      'Bad token-for-this-test-and-more, token-for-this-test at https://127.0.0.1',
    );
    const input = {
      DeliveryStreamName: 'orders',
      SplunkDestinationConfiguration: splunk,
      HttpEndpointDestinationConfiguration: http,
    } as unknown as api.CreateStreamInput;
    const change = {
      name: 'orders',
      versionId: '1',
      destinationId: 'd-1',
      update: { SplunkDestinationUpdate: splunk, HttpEndpointDestinationUpdate: http },
    };
    for (const pending of [
      () => api.createDeliveryStream(endpoint, input, signal()),
      () => api.updateDestination(endpoint, change, signal()),
    ]) {
      expect((await readFailure(answered<unknown>(pending(), quoted, 400))).reason).toBe(
        'Bad [hidden], [hidden] at https://127.0.0.1',
      );
    }
  });

  it('refuses a description of another stream', async () => {
    const pending = answered(api.describeDeliveryStream(endpoint, 'other', signal()), description());
    expect(await failureOf(pending)).toMatchObject({ kind: 'other', operation: 'DescribeDeliveryStream' });
  });
});

const streamOf = (fields: object = {}) =>
  ({ DeliveryStreamName: 'orders', ...fields }) as unknown as api.StreamDescription;

describe('a described destination', () => {
  it('is one S3 destination when both descriptions are returned, with only the basic values that differ', () => {
    const extended = {
      ...S3,
      Prefix: 'new/',
      BufferingHints: { SizeInMBs: 5, IntervalInSeconds: 0 },
      S3BackupMode: 'Disabled',
    };
    const basic = {
      ...S3,
      Prefix: 'old/',
      BufferingHints: { IntervalInSeconds: 0, SizeInMBs: 5 },
      ErrorOutputPrefix: '',
    };
    const both = { DestinationId: 'd-1', S3DestinationDescription: basic, ExtendedS3DestinationDescription: extended };
    expect(api.destinationSettings(both as unknown as DestinationDescription)).toEqual({
      kind: 'S3',
      settings: extended,
      distinctBasic: { Prefix: 'old/', ErrorOutputPrefix: '' },
    });
    const alone = { DestinationId: 'd-1', S3DestinationDescription: basic } as unknown as DestinationDescription;
    expect(api.destinationSettings(alone)).toEqual({ kind: 'S3', settings: basic, distinctBasic: {} });
  });

  it.each(Object.entries(api.DESTINATION_FAMILIES))('is %s by its own member, whatever S3 it nests', (kind, family) => {
    const settings = { S3DestinationDescription: S3, S3BackupDescription: S3 };
    const read = api.destinationSettings({ DestinationId: 'd-1', [family.description]: settings });
    expect(read).toMatchObject({ kind, settings });
  });

  it('has no kind when it describes none or two', () => {
    expect(api.destinationSettings({ DestinationId: 'd-1' })).toBeUndefined();
    const two = { DestinationId: 'd-1', S3DestinationDescription: S3, SplunkDestinationDescription: {} };
    expect(api.destinationSettings(two as unknown as DestinationDescription)).toBeUndefined();
  });

  it('is found by its exact ID, and summarized without adding what was not returned', async () => {
    const splunk = { DestinationId: 'd-1', SplunkDestinationDescription: { HECToken: 'token-for-this-test' } };
    const read = await answered(
      api.describeDeliveryStream(endpoint, 'orders', signal()),
      description({ DeliveryStreamStatus: 'CREATING', Destinations: [splunk] }),
    );
    const stream = read.found ? read.stream : streamOf();
    expect(stream).not.toHaveProperty('Source');
    expect(stream).not.toHaveProperty('DeliveryStreamEncryptionConfiguration');
    expect(api.destinationById(stream, 'd-1')).toEqual(splunk);
    expect(api.destinationById(stream, 'd-2')).toBeUndefined();
    expect(api.streamSummary(stream)).toEqual({
      name: 'orders',
      status: 'CREATING',
      sourceType: undefined,
      destinationKinds: ['Splunk'],
      createdAt: undefined,
    });
  });
});

describe('what a stream may be sent', () => {
  const BOTH = ['PutRecord', 'PutRecordBatch'];
  const processing = (processors: object[] | undefined, Enabled: boolean | undefined = true) => ({
    ProcessingConfiguration: { Enabled, Processors: processors },
  });
  const delimiter = (ParameterValue: string, ...others: object[]) => ({
    Type: 'AppendDelimiterToRecord',
    Parameters: [{ ParameterName: 'Delimiter', ParameterValue }, ...others],
  });
  const LINE = String.raw`\n`;
  const lambda = { Type: 'Lambda', Parameters: [{ ParameterName: 'LambdaArn', ParameterValue: 'arn' }] };

  /** An active stream with direct input to one S3 destination, described as the emulator does. */
  const direct = (settings: object = {}, fields: object = {}) =>
    streamOf({
      DeliveryStreamStatus: 'ACTIVE',
      DeliveryStreamType: 'DirectPut',
      HasMoreDestinations: false,
      Destinations: [
        {
          DestinationId: 'd-1',
          S3DestinationDescription: S3,
          ExtendedS3DestinationDescription: { ...S3, S3BackupMode: 'Disabled', ...settings },
        },
      ],
      ...fields,
    });
  const destinations = (...held: object[]) =>
    direct({}, { Destinations: held.map((one, at) => ({ DestinationId: `d-${String(at)}`, ...one })) });

  it.each<[string, api.StreamDescription, string[]]>([
    ['a plain S3 destination', direct(), BOTH],
    ['a basic S3 description alone', destinations({ S3DestinationDescription: S3 }), BOTH],
    ['processing turned off', direct(processing([], false)), BOTH],
    [
      'conversion and partitioning turned off',
      direct({
        DataFormatConversionConfiguration: { Enabled: false },
        DynamicPartitioningConfiguration: { Enabled: false },
      }),
      BOTH,
    ],
    ['the exact line delimiter', direct(processing([delimiter(LINE)])), ['PutRecordBatch']],
    ['a line break as the delimiter', direct(processing([delimiter('\n')])), []],
    ['another delimiter', direct(processing([delimiter(',')])), []],
    ['a second parameter', direct(processing([delimiter(LINE, { ParameterName: 'X', ParameterValue: '1' })])), []],
    ['a delimiter without its parameter', direct(processing([{ Type: 'AppendDelimiterToRecord' }])), []],
    ['a second processor', direct(processing([delimiter(LINE), { Type: 'RecordDeAggregation' }])), []],
    ['an unknown processor', direct(processing([{ ...delimiter(LINE), Type: 'Later' }])), []],
    ['a Lambda processor', direct(processing([lambda])), []],
    ['a Lambda processor turned off', direct(processing([lambda], false)), []],
    ['processing on with no processor', direct(processing([])), []],
    ['processing that does not say whether it is on', direct({ ProcessingConfiguration: {} }), []],
    ['format conversion', direct({ DataFormatConversionConfiguration: { Enabled: true } }), []],
    ['format conversion that does not say whether it is on', direct({ DataFormatConversionConfiguration: {} }), []],
    ['dynamic partitioning', direct({ DynamicPartitioningConfiguration: { Enabled: true } }), []],
    ['no bucket', direct({ BucketARN: undefined }), []],
    ['no role', direct({ RoleARN: '' }), []],
    ['two descriptions of different buckets', direct({ BucketARN: 'arn:aws:s3:::other' }), []],
    [
      'S3 only as the backup of another kind',
      destinations({ SplunkDestinationDescription: { S3DestinationDescription: S3 } }),
      [],
    ],
    ['no destination', destinations(), []],
    ['an unknown destination', destinations({}), []],
    ['two destinations', destinations({ S3DestinationDescription: S3 }, { S3DestinationDescription: S3 }), []],
    ['more destinations than returned', direct({}, { HasMoreDestinations: true }), []],
    ['no word on further destinations', direct({}, { HasMoreDestinations: undefined }), []],
    ...['KinesisStreamAsSource', 'MSKAsSource', 'DatabaseAsSource', undefined].map(
      (type): [string, api.StreamDescription, string[]] => [
        `the source ${String(type)}`,
        direct({}, { DeliveryStreamType: type }),
        [],
      ],
    ),
    ...['CREATING', 'CREATING_FAILED', 'DELETING', 'DELETING_FAILED', undefined].map(
      (status): [string, api.StreamDescription, string[]] => [
        `the status ${String(status)}`,
        direct({}, { DeliveryStreamStatus: status }),
        [],
      ],
    ),
  ])('with %s', (_, stream, operations) => {
    expect(api.recordOperations(stream)).toEqual(operations);
  });

  it('starts encryption on direct input alone, and stops it by the reported status', () => {
    const encrypted = (type: string, Status: string) =>
      streamOf({
        DeliveryStreamType: type,
        DeliveryStreamEncryptionConfiguration: { KeyType: 'AWS_OWNED_CMK', Status },
      });
    expect(api.SOURCE_TYPES.filter((type) => api.canStartEncryption(encrypted(type, 'DISABLED')))).toEqual([
      'DirectPut',
    ]);
    expect(api.SOURCE_TYPES.filter((type) => api.canStopEncryption(encrypted(type, 'ENABLED')))).toEqual([
      ...api.SOURCE_TYPES,
    ]);
    for (const status of ['DISABLED', 'ENABLING', 'DISABLING']) {
      expect(api.canStopEncryption(encrypted('DirectPut', status)), status).toBe(false);
    }
    expect(api.canStopEncryption(streamOf())).toBe(false);
  });

  const KEY_ARN = 'arn:aws:kms:us-east-1:000000000000:key/k-1';
  it.each<[string, Parameters<typeof api.readStreamEncryption>[0], api.StreamEncryptionReading]>([
    ['nothing', undefined, { historicalKey: false, changing: false }],
    ['no status', { KeyType: 'AWS_OWNED_CMK' }, { historicalKey: false, changing: false }],
    ['DISABLED without a key', { Status: 'DISABLED' }, { historicalKey: false, changing: false }],
    [
      'DISABLED with a failure and no key',
      { Status: 'DISABLED', FailureDescription: { Type: 'UNKNOWN_ERROR', Details: 'x' } },
      { historicalKey: false, changing: false },
    ],
    [
      'DISABLED with the last key type',
      { Status: 'DISABLED', KeyType: 'AWS_OWNED_CMK' },
      { historicalKey: true, changing: false },
    ],
    ['DISABLED with the last key', { Status: 'DISABLED', KeyARN: KEY_ARN }, { historicalKey: true, changing: false }],
    ...(['ENABLING', 'DISABLING'] as const).map(
      (Status): [string, Parameters<typeof api.readStreamEncryption>[0], api.StreamEncryptionReading] => [
        `${Status} with its key`,
        { Status, KeyType: 'CUSTOMER_MANAGED_CMK', KeyARN: KEY_ARN },
        { historicalKey: false, changing: true },
      ],
    ),
    ...(['ENABLED', 'ENABLING_FAILED', 'DISABLING_FAILED'] as const).map(
      (Status): [string, Parameters<typeof api.readStreamEncryption>[0], api.StreamEncryptionReading] => [
        `${Status} with its key`,
        { Status, KeyType: 'CUSTOMER_MANAGED_CMK', KeyARN: KEY_ARN },
        { historicalKey: false, changing: false },
      ],
    ),
  ])('reads encryption described with %s', (_, encryption, reading) => {
    expect(api.readStreamEncryption(encryption)).toEqual(reading);
  });
});

const PUTS = [
  { operation: 'PutRecord', put: (given: AbortSignal) => api.putRecord(endpoint, 'orders', 'a', given) },
  {
    operation: 'PutRecordBatch',
    put: (given: AbortSignal) => api.putRecordBatch(endpoint, 'orders', ['a', 'b'], given),
  },
];
const SIGNALS = ['ordinary', 'authorized'] as const;

describe.each(PUTS.flatMap((each) => SIGNALS.map((kind) => ({ ...each, kind }))))(
  '$operation with an $kind signal leaves Studio once',
  ({ operation, put, kind }) => {
    let release: (() => void) | undefined;
    afterEach(() => release?.());

    function send() {
      const controller = new AbortController();
      if (kind === 'authorized') release = bindAwsMutationAuthorization(controller);
      return failureOf(put(controller.signal));
    }

    it.each([
      [500, 'InternalFailure'],
      [503, 'ServiceUnavailableException'],
      [400, 'ThrottlingException'],
    ])('after HTTP %i %s', async (status, code) => {
      const failure = send();
      (await call(1)).answer(refusal(code), status);
      expect(await failure).toMatchObject({ kind: 'other', operation, code });
      expect(sent).toHaveLength(1);
    });

    it('after its reply is lost', async () => {
      const failure = send();
      (await call(1)).drop();
      expect(await failure).toEqual({ kind: 'engine-did-not-answer', operation });
      expect(sent).toHaveLength(1);
    });

    it('after a session refusal, and only a later action opens another session', async () => {
      const failure = send();
      const first = await call(1);
      first.answer(refusal('SessionInvalid'), 401);
      expect(await failure).toMatchObject({ kind: 'other', operation, sessionRefused: true });
      expect([sent.length, sessions]).toEqual([1, 1]);

      const later = put(signal());
      const second = await call(2);
      second.answer({ RecordId: 'r-1' });
      await later;
      expect(sent.map(({ request }) => request.headers.get('x-emuforge-session'))).toEqual(['session-1', 'session-2']);
    });

    it.each([307, 308])('when HTTP %i redirects it', async (status) => {
      const location = `${endpoint}/elsewhere`;
      const dispatched: string[] = [];
      let policy: string | undefined;
      const engine = fetch;
      vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
        const request = new Request(input, init);
        if (new URL(request.url).pathname === SESSION_PATH) return engine(request);
        dispatched.push(`${request.method} ${request.url}`);
        policy = request.redirect;
        // Fetch's own handling of a redirect under each policy.
        if (policy === 'error') throw new TypeError('Failed to fetch');
        if (policy === 'follow') {
          dispatched.push(`${request.method} ${location}`);
          return Response.json({ RecordId: 'r-1' });
        }
        return new Response(null, { status, headers: { location } });
      });
      expect(await send()).toEqual({ kind: 'engine-did-not-answer', operation });
      expect(policy).toBe('error');
      expect(dispatched).toEqual([`POST ${endpoint}/`]);
    });
  },
);

it('leaves the other Firehose requests on the ordinary session renewal and redirect policy', async () => {
  const pending = api.describeDeliveryStream(endpoint, 'orders', signal());
  (await call(1)).answer(refusal('SessionInvalid'), 401);
  (await call(2)).answer(description());
  await expect(pending).resolves.toMatchObject({ found: true });
  expect(sent.map(({ request }) => request.redirect)).toEqual(['follow', 'follow']);
});

describe('the hooks', () => {
  let client: QueryClient;
  beforeEach(() => {
    client = new QueryClient();
  });
  afterEach(() => client.clear());

  const on = (target: string | undefined, engineOrigin = endpoint): AreaConnection => ({
    result: { kind: 'connected', checkedAt: 1, target } as CheckResult,
    engineOrigin,
  });

  function mount<Props, Result>(hook: (props: Props) => Result, initialProps: NoInfer<Props>) {
    const wrapper = ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client }, children);
    return renderHook(hook, { initialProps, wrapper });
  }

  const reply = (request: Sent, json: object, status?: number) => act(async () => request.answer(json, status));
  const names = (...DeliveryStreamNames: string[]) => ({ DeliveryStreamNames, HasMoreDeliveryStreams: true });
  const described = (name: string, fields: object = {}) => description({ DeliveryStreamName: name, ...fields });
  const operations = () =>
    sent.map(({ operation, body }) => `${operation} ${String(body.DeliveryStreamName ?? '')}`.trim());

  it('shows the stream of the latest name and target when the answers come back reversed', async () => {
    const { result, rerender } = mount(
      ({ target, name }: { target: string; name: string }) => hooks.useStream(on(target), name),
      { target: 'one', name: 'a' },
    );
    const first = await call(1);
    rerender({ target: 'one', name: 'b' });
    const second = await call(2);
    rerender({ target: 'two', name: 'b' });
    const third = await call(3);
    await reply(third, described('b', { VersionId: '3' }));
    await reply(second, described('b', { VersionId: '2' }));
    await reply(first, described('a', { VersionId: '1' }));
    await waitFor(() => expect(result.current.value).toMatchObject({ stream: { VersionId: '3' } }));
    expect([first, second].map(({ request }) => request.signal.aborted)).toEqual([true, true]);
  });

  it('shows the rows of the latest page and type, starting over when the type changes', async () => {
    const { result, rerender } = mount(
      (type: 'DirectPut' | 'MSKAsSource') => hooks.useStreamListing(on('one'), { type, pageSize: 2 }),
      'DirectPut',
    );
    await reply(await call(1), names('a', 'b'));
    const rowB = await call(3);
    const rowA = sent[1] as Sent;
    await reply(rowB, refusal('InvalidArgumentException'), 400);
    await reply(rowA, described('a', { DeliveryStreamStatus: 'ACTIVE' }));
    await waitFor(() => expect(result.current.rows?.map(({ loading }) => loading)).toEqual([false, false]));
    expect(result.current.rows).toMatchObject([
      { name: 'a', value: { stream: { DeliveryStreamStatus: 'ACTIVE' } } },
      { name: 'b', value: undefined, failure: { code: 'InvalidArgumentException' } },
    ]);

    act(() => result.current.goToPage(2));
    const secondPage = await call(4);
    rerender('MSKAsSource');
    const otherType = await call(5);
    await reply(otherType, names('m'));
    await reply(secondPage, names('c'));
    await waitFor(() => expect(result.current.rows?.map(({ name }) => name)).toEqual(['m']));
    expect(result.current.currentPage).toBe(1);
    expect([secondPage.body, otherType.body]).toEqual([
      { Limit: 2, DeliveryStreamType: 'DirectPut', ExclusiveStartDeliveryStreamName: 'b' },
      { Limit: 2, DeliveryStreamType: 'MSKAsSource' },
    ]);

    // Back to the first type: its first page, not the one it was left on.
    rerender('DirectPut');
    await waitFor(() => expect(sent.at(-1)?.body).toEqual({ Limit: 2, DeliveryStreamType: 'DirectPut' }));
  });

  type Submit = (accepted: (result: unknown, here: boolean) => void) => void;
  const WRITES: { write: string; use: (at: AreaConnection) => { submit: Submit; state: object }; reads: string[] }[] = [
    {
      write: 'CreateDeliveryStream',
      use: (at) => bound(hooks.useCreateStream(at), { DeliveryStreamName: 'orders' }),
      reads: ['ListDeliveryStreams', 'DescribeDeliveryStream', 'ListTagsForDeliveryStream'],
    },
    {
      write: 'DeleteDeliveryStream',
      use: (at) => bound(hooks.useDeleteStream(at, 'orders'), undefined),
      reads: ['ListDeliveryStreams', 'DescribeDeliveryStream', 'ListTagsForDeliveryStream'],
    },
    {
      write: 'UpdateDestination',
      use: (at) =>
        bound(hooks.useUpdateDestination(at, 'orders'), { versionId: '1', destinationId: 'd-1', update: {} }),
      reads: ['DescribeDeliveryStream'],
    },
    {
      write: 'TagDeliveryStream',
      use: (at) => bound(hooks.useTagStream(at, 'orders'), [{ key: 'a', value: '' }]),
      reads: ['ListTagsForDeliveryStream'],
    },
    {
      write: 'UntagDeliveryStream',
      use: (at) => bound(hooks.useUntagStream(at, 'orders'), ['a']),
      reads: ['ListTagsForDeliveryStream'],
    },
    {
      write: 'StartDeliveryStreamEncryption',
      use: (at) => bound(hooks.useStartEncryption(at, 'orders'), { KeyType: 'AWS_OWNED_CMK' }),
      reads: ['DescribeDeliveryStream'],
    },
    {
      write: 'StopDeliveryStreamEncryption',
      use: (at) => bound(hooks.useStopEncryption(at, 'orders'), undefined),
      reads: ['DescribeDeliveryStream'],
    },
    { write: 'PutRecord', use: (at) => bound(hooks.usePutRecord(at, 'orders'), 'a'), reads: [] },
    { write: 'PutRecordBatch', use: (at) => bound(hooks.usePutRecordBatch(at, 'orders'), ['a']), reads: [] },
  ];

  function bound<Input, Result>({ submit, pending, failure }: hooks.FirehoseWrite<Input, Result>, input: Input) {
    return {
      submit: (accepted: (result: Result, here: boolean) => void) => submit(input, accepted),
      state: { pending, failure },
    };
  }

  /** A page that shows the list, the stream, its tags and another stream, all of them read once. */
  async function page(use: (at: AreaConnection) => { submit: Submit; state: object }) {
    const view = mount((target: string) => {
      const at = on(target);
      const reads = {
        list: hooks.useStreamListing(at),
        stream: hooks.useStream(at, 'orders'),
        tags: hooks.useStreamTags(at, 'orders'),
        other: hooks.useStream(at, 'other'),
      };
      return { ...reads, write: use(at) };
    }, 'one');
    await call(4);
    for (const request of [...sent]) {
      const name = String(request.body.DeliveryStreamName);
      await reply(request, request.operation === 'DescribeDeliveryStream' ? described(name) : {});
    }
    await waitFor(() => expect(client.isFetching()).toBe(0));
    return view;
  }

  it.each(WRITES)(
    '$write once accepted reads again what it changed, and nothing else',
    async ({ write, use, reads }) => {
      const { result } = await page(use);
      const accepted = vi.fn();
      act(() => {
        result.current.write.submit(accepted);
        result.current.write.submit(accepted);
      });
      const request = await call(5);
      expect(result.current.write.state).toMatchObject({ pending: true });
      await reply(request, {});
      await call(5 + reads.length);
      expect(operations().slice(4)).toEqual(expect.arrayContaining([expect.stringContaining(write)]));
      expect(
        sent
          .slice(5)
          .map(({ operation }) => operation)
          .sort(),
      ).toEqual([...reads].sort());
      expect(operations().slice(5)).not.toContain('DescribeDeliveryStream other');
      expect(accepted.mock.calls.map(([, here]) => here as unknown)).toEqual([true]);
      expect(result.current.write.state).toEqual({ pending: false, failure: undefined });
    },
  );

  it.each(WRITES)('$write once refused keeps what was read and gives no result', async ({ write, use }) => {
    const { result } = await page(use);
    const before = result.current.stream.value;
    const accepted = vi.fn();
    act(() => result.current.write.submit(accepted));
    await reply(await call(5), refusal(MISSING), 400);
    await waitFor(() =>
      expect(result.current.write.state).toMatchObject({
        pending: false,
        failure: { operation: write, code: MISSING },
      }),
    );
    expect(accepted).not.toHaveBeenCalled();
    expect(result.current.stream.value).toBe(before);
    expect(sent).toHaveLength(5);
  });

  it('does not show a write of another target, or read that target again for it', async () => {
    const { result, rerender } = await page((at) => bound(hooks.useDeleteStream(at, 'orders'), undefined));
    const accepted = vi.fn();
    act(() => result.current.write.submit(accepted));
    const write = await call(5);
    rerender('two');
    await call(9);
    expect(result.current.write.state).toEqual({ pending: false, failure: undefined });
    await reply(write, {});
    await waitFor(() => expect(accepted).toHaveBeenCalledExactlyOnceWith(undefined, false));
    await act(async () => Promise.resolve());
    expect(sent.slice(5).map(({ request }) => request.signal.aborted)).toEqual([false, false, false, false]);
    expect(sent).toHaveLength(9);
  });

  /** Sessions asked for from now on wait for the returned release. */
  function holdSessions() {
    let release: () => void = () => undefined;
    sessionHeld = new Promise((resolve) => {
      release = resolve;
    });
    return () => act(async () => release());
  }

  type WriteView = ReturnType<typeof mount<string | undefined, ReturnType<(typeof WRITES)[number]['use']>>>;
  const SWITCHES: { change: string; apply: (view: WriteView) => void }[] = [
    { change: 'the page shows another target', apply: ({ rerender }) => rerender('two') },
    {
      change: 'the page is replaced by one of another target',
      apply: ({ unmount }) => {
        unmount();
        mount(() => hooks.useCreateStream(on('two')), undefined);
      },
    },
    {
      change: 'the target changes and changes back',
      apply: ({ rerender }) => {
        rerender('two');
        rerender('one');
      },
    },
    { change: 'no Firehose page is left to see a change', apply: ({ unmount }) => unmount() },
    {
      // The switch is seen by another page of Studio alone, and Firehose opens before its first health answer.
      change: 'Firehose is left and opened again with no target named yet',
      apply: ({ unmount }) => {
        unmount();
        mount(() => hooks.useCreateStream(on(undefined)), undefined);
      },
    },
    {
      change: 'Firehose is left and opened again, and then names another target',
      apply: ({ unmount }) => {
        unmount();
        mount((target: string | undefined) => hooks.useCreateStream(on(target)), undefined).rerender('two');
      },
    },
  ];
  const UNCHANGED: typeof SWITCHES = [
    { change: 'the page stays', apply: () => undefined },
    { change: 'the engine names no target for a while', apply: ({ rerender }) => rerender(undefined) },
    {
      change: 'another page of the same target replaces it',
      apply: ({ unmount }) => {
        unmount();
        mount(() => hooks.useCreateStream(on('one')), undefined);
      },
    },
    {
      change: 'Firehose is left and opened again, and then names the same target',
      apply: ({ unmount }) => {
        unmount();
        mount((target: string | undefined) => hooks.useCreateStream(on(target)), undefined).rerender('one');
      },
    },
  ];
  const ONCE_ONLY = ['PutRecord', 'PutRecordBatch'];

  /** Submit `use`'s write on a page whose target is `from` and leave it waiting: for its first session, or for one after a refusal. */
  async function waiting(use: (typeof WRITES)[number]['use'], wait: 'first' | 'renewed', from: string | undefined) {
    const view: WriteView = mount((target: string | undefined) => use(on(target)), from);
    const accepted = vi.fn();
    let release = holdSessions();
    act(() => view.result.current.submit(accepted));
    await waitFor(() => expect(sessions).toBe(1));
    if (wait === 'renewed') {
      await release();
      const refused = await call(1);
      release = holdSessions();
      await reply(refused, refusal('SessionInvalid'), 401);
      await waitFor(() => expect(sessions).toBe(2));
    }
    return { view, accepted, release, before: sent.length };
  }

  const WAITS = WRITES.flatMap(({ write, use }) =>
    (ONCE_ONLY.includes(write) ? (['first'] as const) : (['first', 'renewed'] as const)).map((wait) => ({
      write,
      use,
      wait,
    })),
  );

  describe.each(WAITS)('$write waiting for its $wait session', ({ write, use, wait }) => {
    it.each([
      ...SWITCHES.map((each) => ({ ...each, from: 'one' })),
      {
        change: 'the page, which never named its target, is replaced by one that does',
        from: undefined,
        apply: ({ unmount }: WriteView) => {
          unmount();
          mount(() => hooks.useCreateStream(on('two')), undefined);
        },
      },
    ])('is never sent once $change', async ({ apply, from }) => {
      const { view, accepted, release, before } = await waiting(use, wait, from);
      apply(view);
      // Asks for the same session after the write, so the write would have left first.
      const probe = api.describeDeliveryStream(endpoint, 'probe', signal());
      await release();
      const next = await call(before + 1);
      expect([next.operation, next.body]).toEqual(['DescribeDeliveryStream', { DeliveryStreamName: 'probe' }]);
      await reply(next, described('probe'));
      await probe;
      expect(sent).toHaveLength(before + 1);
      expect(accepted).not.toHaveBeenCalled();
    });

    it.each([
      ...UNCHANGED.map((each) => ({ ...each, from: 'one' })),
      { change: 'the page stays and names no target', from: undefined, apply: () => undefined },
      {
        change: 'the page stays and names its target for the first time',
        from: undefined,
        apply: ({ rerender }: WriteView) => rerender('one'),
      },
    ])('is sent once when $change', async ({ apply, from }) => {
      const { view, accepted, release, before } = await waiting(use, wait, from);
      apply(view);
      await release();
      const request = await call(before + 1);
      expect(request.operation).toBe(write);
      await reply(request, {});
      await waitFor(() => expect(accepted).toHaveBeenCalledOnce());
      expect(sent).toHaveLength(before + 1);
    });
  });
});
