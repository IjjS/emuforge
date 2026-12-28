import type { StreamDescriptionSummary } from '@aws-sdk/client-kinesis';
import { paginateListAliases, paginateListKeys } from '@aws-sdk/client-kms';
import { ownEmulatorStudio, expect, test } from './support/request-check';
import { given, reported } from './services/kinesis/kinesis';
import { keys, settingsStream } from './services/kinesis/settings';
import { choicesApi, refused, settingsApi } from './services/kinesis/settings-requests';

const metrics = (stream: StreamDescriptionSummary) =>
  reported(stream.EnhancedMonitoring, 'monitoring')
    .flatMap((entry) => entry.ShardLevelMetrics ?? [])
    .sort();

test('studio.kinesis-request-encryption-choices', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  const { kms, aliased, make } = keys(ctx, emulatorPort, given(ctx, emulatorPort, 'choices').prefix);
  const first = await aliased('first');
  const other = await make('signing', true);
  const disabled = await make('disabled');
  await kms.disableKey({ KeyId: disabled.id });
  expect((await kms.describeKey({ KeyId: disabled.id })).KeyMetadata?.Enabled).toBe(false);

  // Listing aliases initializes managed keys, so finish that read before enumerating keys.
  const aliases = new Map<string, string[]>();
  for await (const page of paginateListAliases({ client: kms }, {})) {
    for (const { TargetKeyId, AliasName } of page.Aliases ?? []) {
      if (!TargetKeyId || !AliasName) continue;
      aliases.set(TargetKeyId, [...(aliases.get(TargetKeyId) ?? []), AliasName]);
    }
  }
  const expected = [];
  for await (const page of paginateListKeys({ client: kms }, {})) {
    for (const entry of page.Keys ?? []) {
      const id = reported(entry.KeyId, 'key ID');
      const key = reported((await kms.describeKey({ KeyId: id })).KeyMetadata, 'key metadata');
      if (!key.Enabled) continue;
      const arn = reported(key.Arn, 'key ARN');
      expected.push({
        id, arn, value: arn, aliases: (aliases.get(id) ?? []).sort(),
        usage: key.KeyUsage, spec: key.KeySpec, description: key.Description || undefined,
      });
    }
  }

  const { kmsKeyChoices, matchesKmsKeyReference } = await choicesApi(studio);
  const { endpoint, signal } = studio;
  const source = kmsKeyChoices(endpoint);
  let page = await source.read(endpoint, '', undefined, signal);
  const choices = [...page.items];
  while (page.next !== undefined) {
    page = await (page.readNext?.(signal) ?? source.read(endpoint, '', page.next, signal));
    choices.push(...page.items);
  }
  const ids = choices.map((key) => key.id);
  expect(new Set(ids).size).toBe(ids.length);
  expect(ids).toContain(first.id);
  expect(ids).toContain(other.id);
  expect(ids).not.toContain(disabled.id);
  const actual = choices.map((key) => ({
    ...key, value: source.optionOf(key).value, aliases: [...key.aliases].sort(),
  }));
  expect(actual.sort((a, b) => a.id.localeCompare(b.id))).toEqual(expected.sort((a, b) => a.id.localeCompare(b.id)));
  for (const reference of [first.id, first.arn, first.alias, first.aliasArn]) {
    expect(choices.filter((k) => matchesKmsKeyReference(k, reference)).map((k) => k.id)).toEqual([first.id]);
  }
});

test('studio.kinesis-request-read-stream-settings', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  const g = await settingsStream(ctx, emulatorPort, 'configured');
  const key = await keys(ctx, emulatorPort, g.prefix).aliased('external');
  await g.encrypt(key.alias);
  await g.kinesis.enableEnhancedMonitoring({
    StreamARN: g.arn,
    ShardLevelMetrics: ['IncomingBytes', 'OutgoingRecords'],
  });
  await g.kinesis.updateMaxRecordSize({ StreamARN: g.arn, MaxRecordSizeInKiB: 2048 });
  const direct = await g.settled();
  const api = await settingsApi(studio);
  const result = await api.read(g.name);
  expect(result).toMatchObject({
    arn: g.arn,
    status: direct.StreamStatus,
    encryptionType: direct.EncryptionType,
    keyId: direct.KeyId,
    maxRecordSizeInKiB: direct.MaxRecordSizeInKiB,
    shardLevelMetrics: metrics(direct),
  });
  expect(api.settingsUnavailableReason(result)).toBeUndefined();
  expect(api.settingUnavailableReason('metrics', result)).toBeUndefined();
  expect(api.settingUnavailableReason('recordSize', result)).toBeUndefined();
});

test('studio.kinesis-request-start-encryption', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  const g = await settingsStream(ctx, emulatorPort, 'start');
  const key = await keys(ctx, emulatorPort, g.prefix).make('start');
  expect(g.initial.EncryptionType).toBe('NONE');
  const api = await settingsApi(studio);
  await api.startStreamEncryption(studio.endpoint, g.arn, key.arn, studio.signal);
  expect(await g.settled()).toMatchObject({ EncryptionType: 'KMS', KeyId: key.arn });
});

test('studio.kinesis-request-replace-encryption-key', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  const g = await settingsStream(ctx, emulatorPort, 'replace');
  const k = keys(ctx, emulatorPort, g.prefix);
  await g.encrypt((await k.make('old')).arn);
  const next = await k.make('new');
  const api = await settingsApi(studio);
  await api.startStreamEncryption(studio.endpoint, g.arn, next.arn, studio.signal);
  expect(await g.settled()).toMatchObject({ EncryptionType: 'KMS', KeyId: next.arn });
});

test('studio.kinesis-request-stop-encryption', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  const api = await settingsApi(studio);
  const key = await keys(ctx, emulatorPort, given(ctx, emulatorPort, 'stop').prefix).aliased('stop');
  for (const [tag, reference] of Object.entries(key)) {
    const g = await settingsStream(ctx, emulatorPort, 'stop-' + tag);
    const before = await g.encrypt(reference);
    await api.stopStreamEncryption(studio.endpoint, g.arn, reported(before.KeyId, 'encrypted key'), studio.signal);
    const after = await g.settled();
    expect(after.EncryptionType).toBe(g.initial.EncryptionType);
    expect(after.KeyId).toBe(g.initial.KeyId);
  }
});

test('studio.kinesis-request-update-record-size', async ({ ctx, studio }) => {
  const g = await settingsStream(ctx, ctx.emulatorPort, 'size');
  const api = await settingsApi(studio);
  const size = g.initial.MaxRecordSizeInKiB === 2048 ? 4096 : 2048;
  await api.updateMaxRecordSize(studio.endpoint, g.arn, size, studio.signal);
  expect((await g.settled()).MaxRecordSizeInKiB).toBe(size);
});

test('studio.kinesis-request-enable-shard-metrics', async ({ ctx, studio }) => {
  const g = await settingsStream(ctx, ctx.emulatorPort, 'enable');
  expect(metrics(g.initial)).toEqual([]);
  const api = await settingsApi(studio);
  const all = [
    'IncomingBytes',
    'IncomingRecords',
    'IteratorAgeMilliseconds',
    'OutgoingBytes',
    'OutgoingRecords',
    'ReadProvisionedThroughputExceeded',
    'WriteProvisionedThroughputExceeded',
  ] as const;
  await api.enableShardMetrics(studio.endpoint, g.arn, [...all], studio.signal);
  expect(metrics(await g.settled())).toEqual(all);
});

test('studio.kinesis-request-disable-shard-metrics', async ({ ctx, studio }) => {
  const g = await settingsStream(ctx, ctx.emulatorPort, 'disable');
  await g.kinesis.enableEnhancedMonitoring({
    StreamARN: g.arn,
    ShardLevelMetrics: ['IncomingBytes', 'IncomingRecords', 'OutgoingRecords'],
  });
  expect(metrics(await g.settled())).toEqual(['IncomingBytes', 'IncomingRecords', 'OutgoingRecords']);
  const api = await settingsApi(studio);
  await api.disableShardMetrics(studio.endpoint, g.arn, ['IncomingBytes', 'OutgoingRecords'], studio.signal);
  expect(metrics(await g.settled())).toEqual(['IncomingRecords']);
});

test('studio.kinesis-request-read-cleared-metrics', async ({ ctx, studio }) => {
  const g = await settingsStream(ctx, ctx.emulatorPort, 'clear');
  const input = { StreamARN: g.arn, ShardLevelMetrics: ['IncomingBytes' as const] };
  await g.kinesis.enableEnhancedMonitoring(input);
  expect(metrics(await g.settled())).toEqual(input.ShardLevelMetrics);
  await g.kinesis.disableEnhancedMonitoring(input);
  const direct = metrics(await g.settled());
  expect(direct).toEqual([]);
  const api = await settingsApi(studio);
  const stream = await api.read(g.name);
  expect(stream.shardLevelMetrics).toEqual(direct);
  expect(api.settingUnavailableReason('metrics', stream)).toBeUndefined();
});

function document(arn: string, Effect = 'Allow') {
  return (
    JSON.stringify(
      {
        Version: '2012-10-17',
        Statement: [{ Effect, Principal: '*', Action: 'kinesis:DescribeStreamSummary', Resource: arn }],
      },
      null,
      2,
    ) + '\n'
  );
}

test('studio.kinesis-request-read-resource-policy', async ({ ctx, studio }) => {
  const api = await settingsApi(studio);
  const empty = await settingsStream(ctx, ctx.emulatorPort, 'empty');
  expect(api.isEmptyResourcePolicy(await empty.policy())).toBe(true);
  expect(await api.readResourcePolicy(studio.endpoint, empty.arn, studio.signal)).toEqual({ kind: 'none' });
  const g = await settingsStream(ctx, ctx.emulatorPort, 'readpolicy');
  await g.put(document(g.arn));
  const text = await g.policy();
  expect(text).toBe(document(g.arn));
  expect(await api.readResourcePolicy(studio.endpoint, g.arn, studio.signal)).toEqual({ kind: 'set', text });
});

test('studio.kinesis-request-put-resource-policy', async ({ ctx, studio }) => {
  const api = await settingsApi(studio);
  for (const tag of ['add', 'edit']) {
    const g = await settingsStream(ctx, ctx.emulatorPort, tag + 'policy');
    if (tag === 'edit') await g.put(document(g.arn, 'Deny'));
    expect(api.isEmptyResourcePolicy(await g.policy())).toBe(tag === 'add');
    const text = document(g.arn);
    await api.putResourcePolicy(studio.endpoint, g.arn, text, studio.signal);
    expect(await g.policy()).toBe(text);
  }
});

test('studio.kinesis-request-delete-resource-policy', async ({ ctx, studio }) => {
  const g = await settingsStream(ctx, ctx.emulatorPort, 'deletepolicy');
  const empty = await g.policy();
  await g.put(document(g.arn));
  expect(await g.policy()).toBe(document(g.arn));
  const api = await settingsApi(studio);
  await api.deleteResourcePolicy(studio.endpoint, g.arn, studio.signal);
  expect(await g.policy()).toBe(empty);
  expect(api.isEmptyResourcePolicy(empty)).toBe(true);
  expect(await api.readResourcePolicy(studio.endpoint, g.arn, studio.signal)).toEqual({ kind: 'none' });
});

test('studio.kinesis-request-policy-already-removed', async ({ ctx, studio }) => {
  const g = await settingsStream(ctx, ctx.emulatorPort, 'removed');
  const empty = await g.policy();
  await g.put(document(g.arn));
  const api = await settingsApi(studio);
  expect(await api.readResourcePolicy(studio.endpoint, g.arn, studio.signal)).toEqual({
    kind: 'set',
    text: document(g.arn),
  });
  await g.kinesis.deleteResourcePolicy({ ResourceARN: g.arn });
  const failure = await refused(api.deleteResourcePolicy(studio.endpoint, g.arn, studio.signal));
  expect(api.isMissingKinesisResource(failure)).toBe(true);
  expect((await g.summary(g.name)).StreamARN).toBe(g.arn);
  expect(await g.policy()).toBe(empty);
});

test('studio.kinesis-request-setting-stream-gone', async ({ ctx, studio }) => {
  const g = await settingsStream(ctx, ctx.emulatorPort, 'gone');
  const api = await settingsApi(studio);
  await g.kinesis.deleteStream({ StreamARN: g.arn });
  expect(await g.gone(g.name)).toBe(true);
  const failure = await refused(api.updateMaxRecordSize(studio.endpoint, g.arn, 2048, studio.signal));
  expect(api.isMissingKinesisResource(failure)).toBe(true);
  expect(await g.held(g.name)).toEqual([]);
});

test('studio.kinesis-request-policy-refused', async ({ ctx, studio }) => {
  const g = await settingsStream(ctx, ctx.emulatorPort, 'refused');
  await g.put(document(g.arn));
  const invalid = document(g.arn, 'Invalid');
  const message = await g.refusalOf('PutResourcePolicy', () => g.put(invalid));
  expect(await g.policy()).toBe(document(g.arn));
  const api = await settingsApi(studio);
  const failure = await refused(api.putResourcePolicy(studio.endpoint, g.arn, invalid, studio.signal));
  expect(failure).toMatchObject({ kind: 'other', message });
  expect(api.isMissingKinesisResource(failure)).toBe(false);
  expect(await g.policy()).toBe(document(g.arn));
});

test('studio.kinesis-request-account-commitment', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  const { kinesis } = given(ctx, emulatorPort, 'commitment');
  const api = await settingsApi(studio);
  async function check(allowed: boolean) {
    const direct = await kinesis.describeAccountSettings({});
    const status = reported(direct.MinimumThroughputBillingCommitment?.Status, 'commitment status');
    const result = await api.readAccountSettings(studio.endpoint, studio.signal);
    expect(result.commitmentStatus).toBe(status);
    expect(api.allowsWarmThroughput(result.commitmentStatus)).toBe(allowed);
    return status;
  }
  await check(false);
  await kinesis.updateAccountSettings({ MinimumThroughputBillingCommitment: { Status: 'ENABLED' } });
  const enabled = await check(true);
  await kinesis.updateAccountSettings({ MinimumThroughputBillingCommitment: { Status: 'DISABLED' } });
  expect(await check(true)).not.toBe(enabled);
});

test('studio.kinesis-request-warm-throughput', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  const g = await settingsStream(ctx, emulatorPort, 'warm', true);
  await g.kinesis.updateAccountSettings({ MinimumThroughputBillingCommitment: { Status: 'ENABLED' } });
  const api = await settingsApi(studio);
  for (const target of [g.initial.WarmThroughput?.TargetMiBps === 8 ? 10 : 8, 0]) {
    await api.updateWarmThroughput(studio.endpoint, g.arn, target, studio.signal);
    expect((await g.settled()).WarmThroughput?.TargetMiBps).toBe(target);
  }
});

test('studio.kinesis-request-read-warm-throughput', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  const g = await settingsStream(ctx, emulatorPort, 'warmed', true);
  await g.kinesis.updateAccountSettings({ MinimumThroughputBillingCommitment: { Status: 'ENABLED' } });
  await g.kinesis.updateStreamWarmThroughput({ StreamARN: g.arn, WarmThroughputMiBps: 8 });
  const warm = reported((await g.settled()).WarmThroughput, 'warm throughput');
  const api = await settingsApi(studio);
  const demand = await api.read(g.name);
  expect(demand.warmThroughput).toEqual({
    current: reported(warm.CurrentMiBps, 'current throughput'),
    target: reported(warm.TargetMiBps, 'target throughput'),
  });
  expect(api.settingUnavailableReason('warm', demand)).toBeUndefined();
  const fixed = await settingsStream(ctx, emulatorPort, 'fixed');
  expect(api.settingUnavailableReason('warm', await api.read(fixed.name))).toBe(
    'Warm throughput requires on-demand mode.',
  );
});
