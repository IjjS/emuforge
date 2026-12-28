import { test, expect } from './support/request-check';
import { given, rows, tags, rich, complete, associations } from './services/cloudfront/direct';
import { api, refused, sameFailure } from './services/cloudfront/requests';
test('studio.cloudfront-request-distributions', async ({ ctx, studio }) => {
  const g = given(ctx);
  const { cf } = g;
  const { calls: a } = await api(studio);

  const ids = [];
  for (let i = 0; i < 21; i++) ids.push(await g.seed());
  await Promise.all(ids.map((id) => g.deployed(id)));
  let marker;
  const seen = [];
  do {
    const direct = (await cf.listDistributions({ MaxItems: 20, Marker: marker })).DistributionList!;
    const page = await a.listDistributions(marker);
    expect(page).toEqual({ items: direct.Items, next: direct.NextMarker });
    if (!marker) expect(page.next).toBeTruthy();
    seen.push(...page.items.map((x: { Id: string }) => x.Id));
    marker = page.next;
  } while (marker);
  expect(seen).toEqual(expect.arrayContaining(ids));
});
test('studio.cloudfront-request-distribution', async ({ ctx, studio }) => {
  const g = given(ctx);

  const { calls: a } = await api(studio);

  for (const mode of [{}, { Staging: true }, { ConnectionMode: 'tenant-only' as const }]) {
    const id = await g.seed({ ...(await g.config()), ...mode });
    const { distribution, etag } = await g.deployed(id);
    expect(await a.readDistribution(id)).toEqual({
      found: true,
      distribution,
      etag,
      standard: !mode.Staging && !mode.ConnectionMode,
    });
  }
});
test('studio.cloudfront-request-missing', async ({ ctx, studio }) => {
  const g = given(ctx);

  const { calls: a } = await api(studio);
  const id = await g.seed();
  await g.remove(id);

  expect(await a.readDistribution(id)).toEqual({ found: false });
});
test('studio.cloudfront-request-config', async ({ ctx, studio }) => {
  const g = given(ctx);
  const { cf } = g;
  const { calls: a } = await api(studio);

  const id = await g.seed(await rich(g));
  const direct = await cf.getDistributionConfig({ Id: id });
  expect(await a.readConfig(id)).toEqual({ found: true, config: direct.DistributionConfig, etag: direct.ETag });
});
test('studio.cloudfront-request-config-gone', async ({ ctx, studio }) => {
  const g = given(ctx);

  const { calls: a } = await api(studio);
  const id = await g.seed();
  await g.remove(id);

  expect(await a.readConfig(id)).toEqual({ found: false });
});
test('studio.cloudfront-request-create', async ({ ctx, studio }) => {
  const g = given(ctx);

  const { calls: a } = await api(studio);
  const config = await g.config();
  config.Comment = '';
  const result = await a.createDistribution(config);
  const held = await g.read(g.track(result.id));
  expect(held.distribution.ARN).toBe(result.arn);

  expect(held.config).toMatchObject({ ...config });
});
test('studio.cloudfront-request-legacy', async ({ ctx, studio }) => {
  const g = given(ctx);

  const { calls: a } = await api(studio);
  const config = await g.config();
  delete config.DefaultCacheBehavior!.CachePolicyId;
  Object.assign(config.DefaultCacheBehavior!, {
    MinTTL: 0,
    ForwardedValues: {
      QueryString: true,
      Cookies: { Forward: 'whitelist', WhitelistedNames: rows('session') },
      Headers: rows('Accept'),
      QueryStringCacheKeys: rows('lang'),
    },
  });
  const result = await a.createDistribution(config);
  const held = await g.read(g.track(result.id));
  expect(held.distribution.ARN).toBe(result.arn);

  expect(held.config).toMatchObject({ ...config });
  expect(held.config.DefaultCacheBehavior!.CachePolicyId).toBeUndefined();
});
test('studio.cloudfront-request-rich', async ({ ctx, studio }) => {
  const g = given(ctx);

  const { calls: a } = await api(studio);

  const config = await complete(g);
  const result = await a.createDistribution(config);
  const held = await g.read(g.track(result.id));
  expect(held.distribution.ARN).toBe(result.arn);
  expect(held.distribution.Id).toBe(result.id);
  const [policyPath, legacyPath] = held.config.CacheBehaviors!.Items!;
  for (const behavior of [held.config.DefaultCacheBehavior!, policyPath]) {
    expect(behavior.ForwardedValues).toBeUndefined();
    expect(behavior.MinTTL).toBeUndefined();
    expect(behavior.DefaultTTL).toBeUndefined();
    expect(behavior.MaxTTL).toBeUndefined();
    expect(behavior.LambdaFunctionAssociations!.Items![1].IncludeBody).toBeUndefined();
  }
  expect(legacyPath.CachePolicyId).toBeUndefined();
  const actual = held.config.DefaultCacheBehavior!.AllowedMethods!;
  const wanted = config.DefaultCacheBehavior!.AllowedMethods!;
  expect(actual.Items!.sort()).toEqual(wanted.Items!.sort());
  expect(actual.CachedMethods!.Items!.sort()).toEqual(wanted.CachedMethods!.Items!.sort());
  expect(held.config).toMatchObject({ ...config });
});
test('studio.cloudfront-request-tagged', async ({ ctx, studio }) => {
  const g = given(ctx);

  const { calls: a } = await api(studio);
  const config = await g.config();

  const result = await a.createTaggedDistribution(config, tags);
  const held = await g.read(g.track(result.id));
  expect(held.distribution.ARN).toBe(result.arn);

  expect(held.config).toMatchObject({ ...config });
  expect(await g.pairs(result.arn)).toEqual([tags[1], tags[0]]);
});
test('studio.cloudfront-request-create-refusal', async ({ ctx, studio }) => {
  const g = given(ctx);
  const { cf } = g;
  const { calls: a } = await api(studio);

  const config = await g.config();
  const selected = await g.cache();
  config.DefaultCacheBehavior!.CachePolicyId = selected.Id;
  await selected.drop();
  const direct = () => cf.createDistribution({ DistributionConfig: config });
  try {
    await sameFailure(studio, 'CreateDistribution', direct(), a.createDistribution(config));
  } finally {
    const found = [];
    for (const item of await g.all())
      if ((await g.read(item.Id!)).config.CallerReference === config.CallerReference) found.push(g.track(item.Id!));
    expect(found).toEqual([]);
  }
});
test('studio.cloudfront-request-tagged-refusal', async ({ ctx, studio }) => {
  const g = given(ctx);
  const { cf } = g;
  const { calls: a } = await api(studio);

  const config = await g.config();
  const selected = await g.cache();
  config.DefaultCacheBehavior!.CachePolicyId = selected.Id;
  await selected.drop();
  const direct = () =>
    cf.createDistributionWithTags({
      DistributionConfigWithTags: { DistributionConfig: config, Tags: { Items: tags } },
    });
  try {
    await sameFailure(studio, 'CreateDistributionWithTags', direct(), a.createTaggedDistribution(config, tags));
  } finally {
    const found = [];
    for (const item of await g.all())
      if ((await g.read(item.Id!)).config.CallerReference === config.CallerReference) found.push(g.track(item.Id!));
    expect(found).toEqual([]);
  }
});
test('studio.cloudfront-request-retain', async ({ ctx, studio }) => {
  const g = given(ctx);

  const { calls: a } = await api(studio);

  const input = await rich(g);
  const unlisted = 'arn:aws:lambda:us-east-1:000000000000:function:' + g.name() + ':1';
  associations(input, [unlisted, unlisted]);
  const id = await g.seed(input, true);
  const arn = (await g.read(id)).distribution.ARN!;
  const before = await g.pairs(arn);
  const { config, etag } = await g.read(id);
  config.Comment = g.name();
  await a.updateDistribution(id, etag, config);
  const held = await g.read(id);
  expect(held.config).toEqual(config);
  expect(held.etag).not.toBe(etag);
  expect((await a.readDistribution(id)).etag).toBe(held.etag);
  expect(await g.pairs(arn)).toEqual(before);
});
test('studio.cloudfront-request-replace', async ({ ctx, studio }) => {
  const g = given(ctx);

  const { calls: a } = await api(studio);

  const [fn] = await g.functions(1, 2);
  const id = await g.seed(await rich(g));
  const { config, etag } = await g.read(id);
  config.Enabled = false;
  config.Origins!.Items!.reverse();
  config.DefaultCacheBehavior!.Compress = true;
  config.CacheBehaviors!.Items![0].Compress = false;
  associations(config, fn.published);
  await a.updateDistribution(id, etag, config);
  const held = await g.read(id);
  expect(held.config).toEqual(config);
  expect(held.etag).not.toBe(etag);
  expect((await a.readDistribution(id)).etag).toBe(held.etag);
});
test('studio.cloudfront-request-clear', async ({ ctx, studio }) => {
  const g = given(ctx);

  const { calls: a } = await api(studio);

  const input = await rich(g);
  const [fn] = await g.functions(1, 2);
  associations(input, fn.published);
  const id = await g.seed(input);
  const { config, etag } = await g.read(id);
  delete config.CustomErrorResponses;
  for (const origin of config.Origins!.Items!) delete origin.CustomHeaders;
  delete config.DefaultCacheBehavior!.LambdaFunctionAssociations;
  delete config.CacheBehaviors!.Items![0].LambdaFunctionAssociations;
  await a.updateDistribution(id, etag, config);
  const held = await g.read(id);
  // Compare cleared lists to an independent distribution created without those members.
  const empty = (await g.read(await g.seed())).config;
  const emptyAssociations = empty.DefaultCacheBehavior!.LambdaFunctionAssociations;
  config.CustomErrorResponses = empty.CustomErrorResponses;
  for (const origin of config.Origins!.Items!) origin.CustomHeaders = empty.Origins!.Items![0].CustomHeaders;
  config.DefaultCacheBehavior!.LambdaFunctionAssociations = emptyAssociations;
  config.CacheBehaviors!.Items![0].LambdaFunctionAssociations = emptyAssociations;
  expect(held.config).toEqual(config);
  expect(held.etag).not.toBe(etag);
  expect((await a.readDistribution(id)).etag).toBe(held.etag);
});
test('studio.cloudfront-request-stale', async ({ ctx, studio }) => {
  const g = given(ctx);

  const { calls: a, deleteApi } = await api(studio);
  const id = await g.seed();
  const { config, etag } = await g.read(id);
  await g.update(id, { ...config, Comment: g.name() }, etag);
  const current = await g.deployed(id);
  const failure = await refused(a.updateDistribution(id, etag, { ...config, Comment: g.name() }));
  expect(deleteApi.isDistributionVersionConflict(failure.failure)).toBe(true);
  expect(deleteApi.isDistributionNotDisabled(failure.failure)).toBe(false);
  expect(await g.read(id)).toEqual(current);
});
test('studio.cloudfront-request-delete', async ({ ctx, studio }) => {
  const g = given(ctx);

  const { calls: a } = await api(studio);
  const id = await g.seed();

  const { etag, config } = await g.deployed(id);
  expect(config.Enabled).toBe(false);
  await a.deleteDistribution(id, etag);
  await g.absent(id);
});
test('studio.cloudfront-request-delete-stale', async ({ ctx, studio }) => {
  const g = given(ctx);
  const { cf } = g;
  const { calls: a, deleteApi, errors } = await api(studio);
  const id = await g.seed();
  const { config, etag } = await g.read(id);
  await g.update(id, { ...config, Comment: g.name() }, etag);
  const current = await g.deployed(id);
  const failure = await refused(a.deleteDistribution(id, etag));
  expect(deleteApi.isDistributionVersionConflict(failure.failure)).toBe(true);
  expect(deleteApi.isDistributionNotDisabled(failure.failure)).toBe(false);
  expect(await g.read(id)).toEqual(current);
  const enabled = await g.seed(await g.config(true));
  const d = await g.deployed(enabled);
  const refusal = await refused(cf.deleteDistribution({ Id: enabled, IfMatch: d.etag }));
  const mapped = errors.requestFailure('DeleteDistribution', refusal);
  expect(deleteApi.isDistributionNotDisabled(mapped)).toBe(true);
  expect(deleteApi.isDistributionVersionConflict(mapped)).toBe(false);
  expect(await g.read(enabled)).toEqual(d);
});
test('studio.cloudfront-request-tags', async ({ ctx, studio }) => {
  const g = given(ctx);

  const { calls: a } = await api(studio);
  const id = await g.seed(undefined, true);
  const arn = (await g.read(id)).distribution.ARN!;

  expect(await a.readTags(arn)).toEqual((await g.pairs(arn)).map(({ Key, Value }) => ({ key: Key, value: Value })));
});
test('studio.cloudfront-request-tag', async ({ ctx, studio }) => {
  const g = given(ctx);

  const { calls: a } = await api(studio);
  const id = await g.seed(undefined, true);
  const arn = (await g.read(id)).distribution.ARN!;

  await a.saveTag(arn, { key: 'new', value: g.prefix });
  expect(await g.pairs(arn)).toEqual([tags[1], { Key: 'new', Value: g.prefix }, tags[0]]);
});
test('studio.cloudfront-request-retag', async ({ ctx, studio }) => {
  const g = given(ctx);

  const { calls: a } = await api(studio);
  const id = await g.seed(undefined, true);
  const arn = (await g.read(id)).distribution.ARN!;

  await a.saveTag(arn, { key: 'owner', value: '' });
  expect(await g.pairs(arn)).toEqual([tags[1], { Key: 'owner', Value: '' }]);
});
test('studio.cloudfront-request-untag', async ({ ctx, studio }) => {
  const g = given(ctx);

  const { calls: a } = await api(studio);
  const id = await g.seed(undefined, true);
  const arn = (await g.read(id)).distribution.ARN!;

  await a.removeTag(arn, 'owner');
  expect(await g.pairs(arn)).toEqual([tags[1]]);
});
test('studio.cloudfront-request-monitoring-absent', async ({ ctx, studio }) => {
  const g = given(ctx);
  const { cf } = g;
  const { calls: a } = await api(studio);
  const id = await g.seed();
  const direct = async () =>
    (await cf.getMonitoringSubscription({ DistributionId: id })).MonitoringSubscription!
      .RealtimeMetricsSubscriptionConfig!.RealtimeMetricsSubscriptionStatus;

  expect((await refused(direct())).$metadata.httpStatusCode).toBeGreaterThanOrEqual(400);
  expect(await a.readMonitoring(id)).toEqual({ found: false });
});
test('studio.cloudfront-request-monitoring', async ({ ctx, studio }) => {
  const g = given(ctx);
  const { cf } = g;
  const { calls: a } = await api(studio);
  const id = await g.seed();
  const direct = async () =>
    (await cf.getMonitoringSubscription({ DistributionId: id })).MonitoringSubscription!
      .RealtimeMetricsSubscriptionConfig!.RealtimeMetricsSubscriptionStatus;
  const create = (status: 'Enabled' | 'Disabled') =>
    cf.createMonitoringSubscription({
      DistributionId: id,
      MonitoringSubscription: { RealtimeMetricsSubscriptionConfig: { RealtimeMetricsSubscriptionStatus: status } },
    });
  await create('Disabled');
  g.own(() => cf.deleteMonitoringSubscription({ DistributionId: id }));
  expect(await a.readMonitoring(id)).toEqual({ found: true, status: await direct() });
});
test('studio.cloudfront-request-monitoring-add', async ({ ctx, studio }) => {
  const g = given(ctx);
  const { cf } = g;
  const { calls: a } = await api(studio);
  const id = await g.seed();
  const direct = async () =>
    (await cf.getMonitoringSubscription({ DistributionId: id })).MonitoringSubscription!
      .RealtimeMetricsSubscriptionConfig!.RealtimeMetricsSubscriptionStatus;
  await a.createMonitoring(id, 'Enabled');
  g.own(() => cf.deleteMonitoringSubscription({ DistributionId: id }));
  expect(await direct()).toBe('Enabled');
});
test('studio.cloudfront-request-monitoring-disabled', async ({ ctx, studio }) => {
  const g = given(ctx);
  const { cf } = g;
  const { calls: a } = await api(studio);
  const id = await g.seed();
  const direct = async () =>
    (await cf.getMonitoringSubscription({ DistributionId: id })).MonitoringSubscription!
      .RealtimeMetricsSubscriptionConfig!.RealtimeMetricsSubscriptionStatus;
  await a.createMonitoring(id, 'Disabled');
  g.own(() => cf.deleteMonitoringSubscription({ DistributionId: id }));
  expect(await direct()).toBe('Disabled');
});
test('studio.cloudfront-request-monitoring-conflict', async ({ ctx, studio }) => {
  const g = given(ctx);
  const { cf } = g;
  const { calls: a } = await api(studio);
  const id = await g.seed();
  const direct = async () =>
    (await cf.getMonitoringSubscription({ DistributionId: id })).MonitoringSubscription!
      .RealtimeMetricsSubscriptionConfig!.RealtimeMetricsSubscriptionStatus;
  const create = (status: 'Enabled' | 'Disabled') =>
    cf.createMonitoringSubscription({
      DistributionId: id,
      MonitoringSubscription: { RealtimeMetricsSubscriptionConfig: { RealtimeMetricsSubscriptionStatus: status } },
    });
  await create('Disabled');
  g.own(() => cf.deleteMonitoringSubscription({ DistributionId: id }));
  const original = await direct();
  await sameFailure(studio, 'CreateMonitoringSubscription', create('Enabled'), a.createMonitoring(id, 'Enabled'));
  expect(await direct()).toBe(original);
});
test('studio.cloudfront-request-monitoring-remove', async ({ ctx, studio }) => {
  const g = given(ctx);
  const { cf } = g;
  const { calls: a } = await api(studio);
  const id = await g.seed();
  const direct = async () =>
    (await cf.getMonitoringSubscription({ DistributionId: id })).MonitoringSubscription!
      .RealtimeMetricsSubscriptionConfig!.RealtimeMetricsSubscriptionStatus;
  const create = (status: 'Enabled' | 'Disabled') =>
    cf.createMonitoringSubscription({
      DistributionId: id,
      MonitoringSubscription: { RealtimeMetricsSubscriptionConfig: { RealtimeMetricsSubscriptionStatus: status } },
    });
  await create('Disabled');
  let removed = false;
  g.own(async () => {
    if (!removed) await cf.deleteMonitoringSubscription({ DistributionId: id });
  });
  await a.deleteMonitoring(id);
  removed = true;
  expect((await refused(direct())).$metadata.httpStatusCode).toBeGreaterThanOrEqual(400);
});
test('studio.cloudfront-request-alias', async ({ ctx, studio }) => {
  const g = given(ctx);
  const { cf } = g;
  const { calls: a, errors } = await api(studio);
  const id = await g.seed();

  const before = (await g.read(id)).config;
  const Alias = g.name() + '.example.invalid';
  const [direct, actual] = await Promise.all([
    refused(cf.associateAlias({ TargetDistributionId: id, Alias })),
    refused(a.associateAlias(id, Alias)),
  ]);
  const status = direct.$metadata.httpStatusCode;
  expect(status).toBeGreaterThanOrEqual(400);
  // Judge the refusal independently of the mapper used by the Studio request.
  let kind = 'other';
  if (status === 501) kind = 'not-implemented';
  else if (['AccessDenied', 'AccessDeniedException'].includes(direct.name)) kind = 'access-denied';
  else if (['EmulatorUnavailable', 'EmulatorTimeout'].includes(direct.name)) kind = 'emulator-did-not-answer';
  expect(actual.failure).toMatchObject({ operation: 'AssociateAlias', kind });
  expect(errors.reportedServiceCode(actual.failure)).toBe(direct.name);
  expect((await g.read(id)).config).toEqual(before);
});
test('studio.cloudfront-request-batches', async ({ ctx, studio }) => {
  const g = given(ctx);
  const { cf } = g;
  const { calls: a } = await api(studio);
  const id = await g.seed();

  for (let i = 0; i < 21; i++) await g.batch(id);
  const list = async (Marker?: string) =>
    (await cf.listInvalidations({ DistributionId: id, MaxItems: 20, Marker })).InvalidationList!;
  await expect
    .poll(async () => (await list()).Items!.every((x) => x.Status === 'Completed'), { timeout: 60000 })
    .toBe(true);
  let marker;
  do {
    const direct = await list(marker);
    const page = await a.listInvalidations(id, marker);
    expect(page).toEqual({ items: direct.Items, next: direct.NextMarker });
    if (!marker) expect(page.next).toBeTruthy();
    marker = page.next;
  } while (marker);
});
test('studio.cloudfront-request-batches-gone', async ({ ctx, studio }) => {
  const g = given(ctx);

  const { calls: a } = await api(studio);
  const id = await g.seed();
  await g.remove(id);
  const { isDistributionMissing } = await studio.load<Record<string, (e: unknown) => boolean>>(
    'providers/aws/area/services/cloudfront/api.ts',
  );
  const failure = await refused(a.listInvalidations(id, undefined));
  expect(isDistributionMissing(failure)).toBe(true);
  await g.absent(id);
});
test('studio.cloudfront-request-batch', async ({ ctx, studio }) => {
  const g = given(ctx);
  const { cf } = g;
  const { calls: a } = await api(studio);
  const id = await g.seed();

  const { Id } = await g.batch(id);
  const read = async () => (await cf.getInvalidation({ DistributionId: id, Id })).Invalidation!;
  await expect.poll(async () => (await read()).Status, { timeout: 60000 }).toBe('Completed');
  expect(await a.readInvalidation(id, Id)).toEqual({ found: true, invalidation: await read() });
});
test('studio.cloudfront-request-batch-missing', async ({ ctx, studio }) => {
  const g = given(ctx);
  const { cf } = g;
  const { calls: a } = await api(studio);
  const id = await g.seed();

  const Id = g.name();
  const deleted = await g.seed();
  await g.remove(deleted);
  const missing = await refused(cf.getInvalidation({ DistributionId: id, Id }));
  const parent = await refused(cf.getInvalidation({ DistributionId: deleted, Id }));
  expect(missing.$metadata.httpStatusCode).toBeGreaterThanOrEqual(400);
  expect(parent.$metadata.httpStatusCode).toBeGreaterThanOrEqual(400);
  expect(missing.name).not.toBe(parent.name);
  await sameFailure(
    studio,
    'GetInvalidation',
    cf.getInvalidation({ DistributionId: deleted, Id }),
    a.readInvalidation(deleted, Id),
  );
  expect(await a.readInvalidation(id, Id)).toEqual({ found: false });
  await g.read(id);
});
test('studio.cloudfront-request-invalidate', async ({ ctx, studio }) => {
  const g = given(ctx);
  const { cf } = g;
  const { calls: a } = await api(studio);
  const id = await g.seed();

  const CallerReference = g.name(),
    paths = ['/images/*'];
  const { id: Id } = await a.createInvalidation(id, CallerReference, paths);
  const held = (await cf.getInvalidation({ DistributionId: id, Id })).Invalidation!;
  expect(held.Id).toBe(Id);
  const reference = await cf.createInvalidation({
    DistributionId: id,
    InvalidationBatch: { CallerReference: g.name(), Paths: rows(...paths) },
  });
  const direct = await cf.getInvalidation({ DistributionId: id, Id: reference.Invalidation!.Id });
  expect(held.InvalidationBatch).toEqual({ CallerReference, Paths: direct.Invalidation!.InvalidationBatch!.Paths });
});
test('studio.cloudfront-request-invalidate-many', async ({ ctx, studio }) => {
  const g = given(ctx);
  const { cf } = g;
  const { calls: a } = await api(studio);
  const id = await g.seed();

  const CallerReference = g.name(),
    paths = ['/alpha', '/beta', '/alpha'];
  const { id: Id } = await a.createInvalidation(id, CallerReference, paths);
  const held = (await cf.getInvalidation({ DistributionId: id, Id })).Invalidation!;
  expect(held.Id).toBe(Id);
  const reference = await cf.createInvalidation({
    DistributionId: id,
    InvalidationBatch: { CallerReference: g.name(), Paths: rows(...paths) },
  });
  const direct = await cf.getInvalidation({ DistributionId: id, Id: reference.Invalidation!.Id });
  expect(held.InvalidationBatch).toEqual({ CallerReference, Paths: direct.Invalidation!.InvalidationBatch!.Paths });
});
test('studio.cloudfront-request-invalidate-gone', async ({ ctx, studio }) => {
  const g = given(ctx);
  const { cf } = g;
  const { calls: a } = await api(studio);
  const id = await g.seed();
  await g.remove(id);
  const { isDistributionMissing } = await studio.load<Record<string, (e: unknown) => boolean>>(
    'providers/aws/area/services/cloudfront/api.ts',
  );
  const failure = await refused(a.createInvalidation(id, g.name(), ['/gone']));
  expect(isDistributionMissing(failure)).toBe(true);
  const direct = await refused(cf.listInvalidations({ DistributionId: id }));
  expect(direct.$metadata.httpStatusCode).toBeGreaterThanOrEqual(400);
  await g.absent(id);
});
test('studio.cloudfront-request-tag-gone', async ({ ctx, studio }) => {
  const g = given(ctx);
  const { cf } = g;
  const { calls: a } = await api(studio);
  const id = await g.seed(undefined, true);
  const arn = (await g.read(id)).distribution.ARN!;
  await g.remove(id);

  await sameFailure(
    studio,
    'TagResource',
    cf.tagResource({ Resource: arn, Tags: { Items: [tags[0]] } }),
    a.saveTag(arn, { key: 'owner', value: 'local' }),
  );
  await g.absent(id);
});
test('studio.cloudfront-request-monitoring-gone', async ({ ctx, studio }) => {
  const g = given(ctx);
  const { cf } = g;
  const { calls: a, errors } = await api(studio);
  const id = await g.seed();
  await g.remove(id);
  const direct = async () =>
    (await cf.getMonitoringSubscription({ DistributionId: id })).MonitoringSubscription!
      .RealtimeMetricsSubscriptionConfig!.RealtimeMetricsSubscriptionStatus;

  const reference = await refused(direct());
  const without = await g.seed();
  const absent = await refused(cf.getMonitoringSubscription({ DistributionId: without }));
  if (reference.name === absent.name) expect(await a.readMonitoring(id)).toEqual({ found: false });
  else expect(errors.reportedServiceCode((await refused(a.readMonitoring(id))).failure)).toBe(reference.name);
  await g.absent(id);
});
