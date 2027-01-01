import { isDeepStrictEqual } from 'node:util';
import { randomUUID } from 'node:crypto';
import { DeliveryStreamEncryptionStatus as Status } from '@aws-sdk/client-firehose';
import { expect, type StudioCode } from '../../support/request-check';
import type { Ctx } from '../../support/check';
import { sentBodies } from '../../support/sent-bodies';
import { direct, target, until, world, type Data, type World } from './direct';
import { settings, variants, kindOf, owned, customer } from './settings';

export const root = 'providers/aws/area/services/firehose/';
// Observe the real service answer without repeating a write. Never log a request body.
function observe(ctx: Ctx) {
  const bodies = sentBodies(ctx),
    before = globalThis.fetch;
  const replies: Data[] = [];
  globalThis.fetch = async (input, init) => {
    const response = await before(input, init);
    if (bodies.at(-1)?.target?.startsWith('Firehose_')) replies.push(await response.clone().json());
    return response;
  };
  ctx.own({
    dispose: async () => {
      globalThis.fetch = before;
    },
  });
  return { last: () => replies.at(-1)!, body: () => JSON.parse(bodies.at(-1)!.text), replies };
}
// A failed assertion must never print endpoint keys or processor credentials.
function exact(actual: unknown, expected: unknown, label: string) {
  expect(isDeepStrictEqual(actual, expected), label).toBe(true);
}
function checkMembers(actual: any, expected: any, path = 'settings') {
  if (expected instanceof Date || expected === null || typeof expected !== 'object') {
    if (/HECToken|AccessKey/.test(path)) expect(actual === expected, path).toBe(true);
    else expect(actual, path).toEqual(expected);
    return;
  }
  if (Array.isArray(expected)) expect(actual?.length, path).toBe(expected.length);
  for (const [key, value] of Object.entries(expected)) checkMembers(actual?.[key], value, path + '.' + key);
}
function described(input: Data) {
  const out: Data = {};
  for (const [k, v] of Object.entries(input)) {
    if (k === 'S3Configuration' || k === 'S3Update') out.S3DestinationDescription = v;
    else if (k === 'S3BackupConfiguration' || k === 'S3BackupUpdate') out.S3BackupDescription = v;
    else if (k === 'EndpointConfiguration') {
      const { AccessKey, ...visible } = v;
      out[k] = visible;
    } else out[k] = v;
  }
  return out;
}
export async function verifyCreate(w: World, input: Data, family: string, arn: string) {
  const d = await w.active();
  expect(arn).toBeTruthy();
  expect(d.DeliveryStreamARN).toBe(arn);
  expect(d.DeliveryStreamName).toBe(input.DeliveryStreamName);
  expect(d.DeliveryStreamType).toBe(input.DeliveryStreamType);
  const src = Object.keys(input).find((k) => k.endsWith('SourceConfiguration'));
  if (src) checkMembers(d.Source[src.replace('Configuration', 'Description')], input[src]);
  else expect(d.Source).toBeUndefined();
  const encryption = input.DeliveryStreamEncryptionConfigurationInput;
  if (encryption) checkMembers(d.DeliveryStreamEncryptionConfiguration, { ...encryption, Status: Status.ENABLED });
  else expect(d.DeliveryStreamEncryptionConfiguration?.Status).not.toBe(Status.ENABLED);
  expect(d.Destinations.length).toBe(1);
  checkMembers(
    d.Destinations[0][family + 'DestinationDescription'],
    described(input[family + 'DestinationConfiguration']),
  );
  const tags = (await w.fh.listTagsForDeliveryStream({ DeliveryStreamName: w.name })).Tags ?? [];
  expect(tags).toHaveLength(input.Tags?.length ?? 0);
  expect(tags).toEqual(expect.arrayContaining(input.Tags ?? []));
}
function updateArgs(d: Data, update: Data) {
  return { name: d.DeliveryStreamName, versionId: d.VersionId, destinationId: d.Destinations[0].DestinationId, update };
}
export async function run(ctx: Ctx, studio: StudioCode, port: number, slug: string) {
  const api = await studio.load<Data>(root + 'api.ts'),
    opening = await studio.load<Data>(root + 'pages/edit/opening.ts');
  const observed = observe(ctx);
  const call = (op: string, ...args: any[]) => api[op](studio.endpoint, ...args, studio.signal);
  const make = () => world(ctx, port);
  async function refused(op: string, args: any[], meaning = 'refused') {
    const start = observed.replies.length;
    const error = await call(op, ...args).then(
      () => undefined,
      (e: any) => e,
    );
    expect(observed.replies.length - start).toBe(1);
    const actual = observed.last();
    const reason = actual.message ?? actual.Message;
    expect(reason).toBeTruthy();
    expect(api.readFirehoseFailure(error.failure)).toEqual({ operation: api.OPERATIONS[op], meaning, reason });
    expect(api.isMissingStream(error.failure)).toBe(false);
    expect(api.isStaleVersion(error.failure)).toBe(meaning === 'stale-version');
  }
  async function compare(d: Data, family: string) {
    const read = await call('describeDeliveryStream', d.DeliveryStreamName);
    expect(read.found).toBe(true);
    exact(read.stream, d, 'Complete delivery stream description');
    const kind = kindOf(family),
      dest = d.Destinations[0];
    const expected = dest[(kind === 'S3' ? 'ExtendedS3' : family) + 'DestinationDescription'];
    if (kind === 'S3') {
      expect(dest.S3DestinationDescription !== undefined).toBe(true);
      expect(dest.ExtendedS3DestinationDescription !== undefined).toBe(true);
    }
    expect(api.streamSummary(read.stream)).toEqual({
      name: d.DeliveryStreamName,
      status: d.DeliveryStreamStatus,
      sourceType: d.DeliveryStreamType,
      destinationKinds: [kind],
      createdAt: d.CreateTimestamp,
    });
    const opened = opening.openDestination(read, dest.DestinationId);
    expect(opened.kind).toBe(kind);
    expect(opened.versionId).toBe(d.VersionId);
    exact(opened.settings, expected, 'Selected destination settings');
    if (kind === 'S3') expect(opened.distinctBasic).toEqual({});
    return read.stream;
  }
  if (slug.startsWith('create-') || slug.startsWith('update-')) {
    const edit = slug.startsWith('update-'),
      key = slug.slice(7);
    for (const variant of variants(key)) {
      const w = make(),
        { input, update, family } = await settings(w, key, variant, edit);
      if (!edit) {
        w.track();
        const result = await call('createDeliveryStream', structuredClone(input));
        expect(result.name).toBe(w.name);
        const wire = structuredClone(input);
        if (wire.MSKSourceConfiguration?.ReadFromTimestamp)
          wire.MSKSourceConfiguration.ReadFromTimestamp =
            wire.MSKSourceConfiguration.ReadFromTimestamp.getTime() / 1000;
        exact(observed.body(), wire, 'CreateDeliveryStream body');
        if (family === 'HttpEndpoint')
          expect(
            Object.hasOwn(observed.body().HttpEndpointDestinationConfiguration.EndpointConfiguration, 'AccessKey'),
          ).toBe(key === 'http-key');
        await verifyCreate(w, input, family, result.arn);
      } else {
        const d = await w.seed(input);
        if (family === 'Iceberg') expect(d.Destinations[0].IcebergDestinationDescription.AppendOnly).toBe(true);
        await call('updateDestination', updateArgs(d, structuredClone(update)));
        const body = observed.body();
        exact(body, { ...target(d), ...update }, 'UpdateDestination body');
        if (family === 'HttpEndpoint') {
          const ep = body.HttpEndpointDestinationUpdate.EndpointConfiguration;
          expect(ep !== undefined).toBe(key.startsWith('http-replace'));
          expect(!!ep && Object.hasOwn(ep, 'AccessKey')).toBe(key === 'http-replace');
        }
        const next = await w.active(w.name, d.VersionId);
        expect(next.VersionId).toBeTruthy();
        expect(next.Destinations[0].DestinationId).toBe(target(d).DestinationId);
        const member = family + 'DestinationDescription',
          old = d.Destinations[0][member],
          delta = described(update[family + 'DestinationUpdate']);
        const expected = { ...old, ...delta };
        for (const k of ['S3DestinationDescription', 'S3BackupDescription', 'DataFormatConversionConfiguration']) {
          if (delta[k] && !(family === 'Iceberg' && k === 'S3DestinationDescription'))
            expected[k] = { ...old[k], ...delta[k] };
        }
        checkMembers(next.Destinations[0][member], expected);
        await compare(next, family);
      }
    }
    return;
  }
  const sourceCases = ['direct', 'kinesis-encrypted', 'msk', 'database'];
  if (slug.startsWith('list-')) {
    const filtered = slug.includes('filtered'),
      types = new Map<string, string>();
    for (const key of filtered ? sourceCases : ['direct']) {
      const w = make(),
        { input } = await settings(w, key, variants(key)[0]);
      for (const id of ['a', 'b', 'c']) {
        const d = await w.seed({ ...input, DeliveryStreamName: w.name + id });
        types.set(d.DeliveryStreamName, d.DeliveryStreamType);
      }
    }
    const w = make();
    for (const type of filtered ? new Set(types.values()) : [undefined]) {
      const first = { Limit: 1, ...(type && { DeliveryStreamType: type }) };
      let after: string | undefined;
      if (slug.endsWith('next')) {
        const page = await w.fh.listDeliveryStreams(first as any);
        expect(page.HasMoreDeliveryStreams).toBe(true);
        after = page.DeliveryStreamNames![0];
      }
      const raw = await w.fh.listDeliveryStreams({ ...first, ExclusiveStartDeliveryStreamName: after } as any);
      const result = await call('listDeliveryStreams', { limit: 1, ...(type && { type }), ...(after && { after }) });
      expect(observed.body()).toStrictEqual({
        ...first,
        ...(after !== undefined && { ExclusiveStartDeliveryStreamName: after }),
      });
      expect(result.items).toEqual(raw.DeliveryStreamNames);
      expect(result.next).toBe(raw.HasMoreDeliveryStreams ? raw.DeliveryStreamNames!.at(-1) : undefined);
      for (const n of result.items) expect((await w.describe(n)).DeliveryStreamType).toBe(type ?? types.get(n));
    }
    return;
  }
  if (slug === 'describe') {
    for (const key of [
      ...sourceCases,
      'basic',
      'delimiter',
      'processors',
      'parquet',
      'partition',
      'redshift',
      'elasticsearch',
      'opensearch',
      'serverless',
      'http',
      'splunk',
      'snowflake',
      'iceberg',
    ]) {
      const w = make(),
        { input, family } = await settings(w, key, variants(key)[0]);
      const stream = await compare(await w.seed(input), family);
      expect(api.recordOperations(stream)).toEqual(
        ['basic', 'direct'].includes(key)
          ? ['PutRecord', 'PutRecordBatch']
          : key === 'delimiter'
            ? ['PutRecordBatch']
            : [],
      );
    }
    return;
  }
  if (slug === 'stop') {
    for (const key of sourceCases) {
      const w = make(),
        { input } = await settings(w, key, variants(key)[0]);
      const d = await w.seed({ ...input, DeliveryStreamEncryptionConfigurationInput: owned });
      expect(api.canStopEncryption(d)).toBe(true);
      await call('stopDeliveryStreamEncryption', w.name);
      expect(observed.body()).toStrictEqual({ DeliveryStreamName: w.name });
      const off = await encryption(w, Status.DISABLED);
      expect(api.canStopEncryption(off)).toBe(false);
      expect(api.canStartEncryption(off)).toBe(key === 'direct');
      expect(api.readStreamEncryption(off.DeliveryStreamEncryptionConfiguration)).toEqual({
        historicalKey: true,
        changing: false,
      });
    }
    return;
  }
  const w = make(),
    { name, fh } = w,
    N = { DeliveryStreamName: name };
  if (slug === 'describe-missing') {
    const error = await w.missing(),
      read = await call('describeDeliveryStream', name);
    expect(read.found).toBe(false);
    expect(api.isMissingStream(read.failure)).toBe(true);
    expect(api.readFirehoseFailure(read.failure)).toEqual({
      meaning: 'missing-stream',
      operation: 'DescribeDeliveryStream',
      reason: error!.message,
    });
    return;
  }
  const base = await w.base(),
    input: Data = direct(name, base, slug === 'delimiter');
  if (slug === 'invalid-create' || slug === 'invalid-edit') {
    const removed = await w.bucket('removed');
    await removed.remove();
    if (slug === 'invalid-create') {
      w.track();
      await refused('createDeliveryStream', [direct(name, { ...base, BucketARN: removed.BucketARN })]);
      expect(await w.missing()).toBeTruthy();
    } else {
      const d = await w.seed(input);
      await refused('updateDestination', [
        updateArgs(d, { ExtendedS3DestinationUpdate: { BucketARN: removed.BucketARN } }),
      ]);
      expect(await w.describe()).toEqual(d);
    }
    return;
  }
  const rows = [
    { Key: 'a', Value: 'old' },
    { Key: 'b', Value: '' },
    { Key: 'c', Value: '' },
    { Key: 'd', Value: 'keep' },
    { Key: 'e', Value: 'last' },
  ];
  if (slug.includes('tag')) input.Tags = slug === 'save-tags' ? rows.slice(0, 1) : rows;
  if (['start-customer', 'stop-refused', 'gone-stop-delivery-stream-encryption'].includes(slug))
    input.DeliveryStreamEncryptionConfigurationInput = owned;
  const d = await w.seed(input);
  const update = { ExtendedS3DestinationUpdate: { Prefix: 'changed/' } },
    args = updateArgs(d, update);
  if (slug.startsWith('gone-')) {
    await fh.deleteDeliveryStream(N);
    await w.gone();
    const op = slug.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
    const params: Data = {
      updateDestination: [args],
      listTagsForDeliveryStream: [name, { limit: 10 }],
      tagDeliveryStream: [name, [{ key: 'a', value: 'new' }]],
      untagDeliveryStream: [name, ['a']],
      startDeliveryStreamEncryption: [name, owned],
      stopDeliveryStreamEncryption: [name],
      deleteDeliveryStream: [name],
      putRecord: [name, 'one'],
      putRecordBatch: [name, ['one', 'two']],
    };
    await refused(op, params[op]);
    expect(await w.missing()).toBeTruthy();
    return;
  }
  if (slug === 'delete') {
    await call('deleteDeliveryStream', name);
    expect(observed.body()).toStrictEqual(N);
    await w.gone();
    return;
  }
  if (slug === 'duplicate' || slug === 'stale' || slug === 'invalid-edit-id') {
    let current = d;
    if (slug === 'duplicate') await refused('createDeliveryStream', [input]);
    else {
      if (slug === 'stale') {
        await fh.updateDestination({ ...target(d), ExtendedS3DestinationUpdate: { Prefix: 'external/' } });
        current = await w.active(name, d.VersionId);
      } else args.destinationId += '9';
      await refused('updateDestination', [args], slug === 'stale' ? 'stale-version' : 'refused');
    }
    expect(await w.describe()).toEqual(current);
    return;
  }
  if (slug === 'tags' || slug === 'tags-next') {
    const first = { ...N, Limit: 2 };
    const after = slug === 'tags-next' ? (await fh.listTagsForDeliveryStream(first)).Tags!.at(-1)!.Key : undefined;
    if (slug === 'tags-next') expect(after).toBeTruthy();
    const page = await fh.listTagsForDeliveryStream({ ...first, ExclusiveStartTagKey: after });
    const result = await call('listTagsForDeliveryStream', name, { limit: 2, ...(after && { after }) });
    expect(result.items).toEqual(page.Tags!.map((t) => ({ key: t.Key, value: t.Value })));
    expect(result.next).toBe(page.HasMoreTags ? page.Tags!.at(-1)!.Key : undefined);
    return;
  }
  if (slug === 'save-tags' || slug === 'remove-tags') {
    if (slug === 'save-tags') {
      await call('tagDeliveryStream', name, [
        { key: 'z', value: '' },
        { key: 'a', value: 'new' },
      ]);
      expect(observed.body().Tags).toEqual([
        { Key: 'z', Value: '' },
        { Key: 'a', Value: 'new' },
      ]);
    } else {
      await fh.untagDeliveryStream({ ...N, TagKeys: ['b'] });
      await call('untagDeliveryStream', name, ['a', 'b']);
      expect(observed.body()).toStrictEqual({ ...N, TagKeys: ['a', 'b'] });
    }
    expect((await fh.listTagsForDeliveryStream(N)).Tags).toEqual(
      slug === 'save-tags'
        ? [
            { Key: 'a', Value: 'new' },
            { Key: 'z', Value: '' },
          ]
        : rows.slice(2),
    );
    expect((await w.describe()).VersionId).toBe(d.VersionId);
    return;
  }
  if (slug === 'stop-refused') {
    await fh.stopDeliveryStreamEncryption(N);
    const before = await encryption(w, Status.DISABLED);
    await refused('stopDeliveryStreamEncryption', [name]);
    expect(await w.describe()).toEqual(before);
    return;
  }
  if (slug.startsWith('start')) {
    const choice = slug === 'start' ? owned : customer((await w.key()).arn);
    if (slug === 'start-refused') {
      await refused('startDeliveryStreamEncryption', [
        name,
        customer((choice as Data).KeyARN.replace(/[^/]+$/, randomUUID())),
      ]);
      expect(await w.describe()).toEqual(d);
    } else {
      await call('startDeliveryStreamEncryption', name, choice);
      const now = await encryption(w, Status.ENABLED);
      checkMembers(now.DeliveryStreamEncryptionConfiguration, choice);
      expect(api.canStopEncryption(now)).toBe(true);
    }
    return;
  }
  async function put(fixture: World, text: string) {
    const result = await call('putRecord', fixture.name, text),
      answer = observed.last();
    expect(observed.body()).toStrictEqual({
      DeliveryStreamName: fixture.name,
      Record: { Data: Buffer.from(text, 'utf8').toString('base64') },
    });
    expect(answer.RecordId).toBeTruthy();
    expect(result).toEqual({ outcome: { kind: 'accepted', recordId: answer.RecordId }, encrypted: answer.Encrypted });
  }
  if (slug === 'put') {
    const text = '  제\n ';
    await put(w, text);
    await w.delivered(text);
    const empty = make();
    await empty.seed(direct(empty.name, await empty.base()));
    await put(empty, '');
    expect((await empty.describe()).DeliveryStreamName).toBe(empty.name);
    return;
  }
  if (!['batch', 'delimiter'].includes(slug)) throw new Error(slug);
  const records = slug === 'delimiter' ? ['one', 'two'] : [' 한글 ', '', '\t', 'last\n'];
  const result = await call('putRecordBatch', name, [...records]),
    answer = observed.last();
  expect(observed.body()).toStrictEqual({
    ...N,
    Records: records.map((text) => ({ Data: Buffer.from(text, 'utf8').toString('base64') })),
  });
  expect(answer.FailedPutCount).toBe(0);
  expect(answer.RequestResponses).toHaveLength(records.length);
  expect(result).toEqual({
    failedCount: answer.FailedPutCount,
    encrypted: answer.Encrypted,
    outcomes: answer.RequestResponses.map((r: Data) => {
      expect(r.RecordId).toBeTruthy();
      return { kind: 'accepted', recordId: r.RecordId };
    }),
  });
  await w.delivered(records.join(slug === 'delimiter' ? '\n' : ''));
}
async function encryption(w: World, status: string) {
  return until(async () => {
    const d = await w.describe();
    return d.DeliveryStreamEncryptionConfiguration?.Status === status ? d : undefined;
  });
}
