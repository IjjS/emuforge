// Request checks of S3's buckets (issue 731, test-criteria.md, "Request scenarios of S3", the file of `api.ts`,
// `bucket-form.ts`, `empty-bucket.ts` and `format.ts`; readings B1 to B5, B12, F2, V1, V2). The run's emulator is
// shared: a check asserts of the buckets under its own prefix and of the direct answer, never of a number of buckets
// in the emulator. A status, an algorithm or a code a line compares is read from the emulator in the run.

import { expect, test } from './support/request-check';
import {
  asStudio,
  bucketForm,
  codeOf,
  emptying,
  emptyingOf,
  format,
  fromStudio,
  refused,
  s3Api,
  seeded,
} from './services/s3/s3-requests';

const byKey = (tags: readonly { key: string; value: string }[]) =>
  [...tags].sort((a, b) => a.key.localeCompare(b.key));

test('studio.s3-request-list-buckets-pages', async ({ ctx, studio }) => {
  const given = seeded(ctx, 'rq-lb');
  const api = await s3Api(studio);
  const start = `${given.prefix}-in-`;
  const made: string[] = [];
  for (let n = 0; n < 11; n++) made.push(await given.bucket(`${start}${String(n).padStart(2, '0')}`));
  await given.bucket(`${given.prefix}-out`);

  const first = await api.listBuckets(studio.endpoint, { pageSize: 10, prefix: start }, studio.signal);
  expect(first.nextToken, 'the first page gives a token').toBeTruthy();
  const second = await api.listBuckets(
    studio.endpoint,
    { pageSize: 10, prefix: start, token: first.nextToken as string },
    studio.signal,
  );
  const directFirst = await given.s3.listBuckets({ MaxBuckets: 10, Prefix: start });
  const directSecond = await given.s3.listBuckets({ MaxBuckets: 10, Prefix: start, ContinuationToken: first.nextToken });
  expect(first.buckets.map((bucket) => bucket.name), 'the first page, in the order of the direct page').toEqual(
    (directFirst.Buckets ?? []).map((bucket) => bucket.Name),
  );
  expect(second.buckets.map((bucket) => bucket.name), 'the second page, in the order of the direct page').toEqual(
    (directSecond.Buckets ?? []).map((bucket) => bucket.Name),
  );
  const listed = [...first.buckets, ...second.buckets];
  expect(listed.map((bucket) => bucket.name).sort(), 'the eleven, each once').toEqual([...made].sort());
  expect(second.nextToken, 'no further token').toBeUndefined();

  const direct = [...(directFirst.Buckets ?? []), ...(directSecond.Buckets ?? [])];
  for (const bucket of listed) {
    const reported = direct.find((item) => item.Name === bucket.name);
    expect(fromStudio(bucket), `${bucket.name} as the direct list reports it`).toEqual(asStudio(reported));
    expect(bucket.arn, `${bucket.name} has an ARN`).toBeTruthy();
    expect(bucket.region, `${bucket.name} has a Region`).toBeTruthy();
    expect(bucket.creationDate, `${bucket.name} has a creation date`).toBeInstanceOf(Date);
  }

  const none = await api.listBuckets(studio.endpoint, { pageSize: 10, prefix: `${given.prefix}-none-` }, studio.signal);
  expect(none.buckets, 'a prefix no bucket starts with').toEqual([]);
  expect(none.nextToken, 'and no token').toBeUndefined();
});

test('studio.s3-request-find-bucket', async ({ ctx, studio }) => {
  const given = seeded(ctx, 'rq-fb');
  const api = await s3Api(studio);
  const a = await given.bucket(`${given.prefix}-a`);
  await given.bucket(`${given.prefix}-a-b`);

  const found = await api.findBucket(studio.endpoint, a, studio.signal);
  expect(found, 'the bucket is found').not.toBe(api.NO_SUCH_BUCKET);
  const direct = (await given.s3.listBuckets({ MaxBuckets: 10, Prefix: a })).Buckets?.find((item) => item.Name === a);
  expect(fromStudio(found === api.NO_SUCH_BUCKET ? undefined : found), 'as the direct list reports it').toEqual(
    asStudio(direct),
  );
  expect(direct?.Name, 'the direct list names it').toBe(a);

  expect(await api.findBucket(studio.endpoint, `${given.prefix}-`, studio.signal), 'the start of a name').toBe(
    api.NO_SUCH_BUCKET,
  );
  expect(await api.findBucket(studio.endpoint, `${given.prefix}-zz`, studio.signal), 'a name not held').toBe(
    api.NO_SUCH_BUCKET,
  );
});

test('studio.s3-request-bucket-properties-set', async ({ ctx, studio }) => {
  const given = seeded(ctx, 'rq-ps');
  const api = await s3Api(studio);
  const labels = await format(studio);
  const bucket = await given.bucket(`${given.prefix}-set`);
  const key = await given.key();
  const queue = await given.queue(`${given.prefix}-queue`);
  const tags = [
    { key: 'stage', value: 'dev' },
    { key: 'team', value: 'x' },
  ];
  const algorithm = 'aws:kms';
  await given.versioning(bucket, 'Enabled');
  await given.s3.putBucketTagging({
    Bucket: bucket,
    Tagging: { TagSet: tags.map((tag) => ({ Key: tag.key, Value: tag.value })) },
  });
  await given.s3.putBucketEncryption({
    Bucket: bucket,
    ServerSideEncryptionConfiguration: {
      Rules: [
        {
          ApplyServerSideEncryptionByDefault: { SSEAlgorithm: algorithm, KMSMasterKeyID: key.Arn },
          BucketKeyEnabled: true,
        },
      ],
    },
  });
  await given.s3.putBucketWebsite({ Bucket: bucket, WebsiteConfiguration: { IndexDocument: { Suffix: 'index.html' } } });
  await given.s3.putBucketNotificationConfiguration({
    Bucket: bucket,
    NotificationConfiguration: {
      QueueConfigurations: [{ Id: 'to-queue', QueueArn: queue.arn, Events: ['s3:ObjectCreated:*'] }],
    },
  });

  const status = await given.versioningStatus(bucket);
  expect(status, 'the emulator reports a status').toBeTruthy();
  expect(await api.getBucketVersioning(studio.endpoint, bucket, studio.signal), 'versioning').toEqual({ status });

  const tagging = await api.getBucketTagging(studio.endpoint, bucket, studio.signal);
  expect(tagging === api.NO_SUCH_BUCKET ? tagging : byKey(tagging), 'the two tags').toEqual(tags);

  const rule = (await given.s3.getBucketEncryption({ Bucket: bucket })).ServerSideEncryptionConfiguration?.Rules?.[0];
  const encryption = await api.getBucketEncryption(studio.endpoint, bucket, studio.signal);
  expect(rule?.ApplyServerSideEncryptionByDefault?.SSEAlgorithm, 'the emulator reports an algorithm').toBeTruthy();
  expect(encryption, 'encryption as the emulator reports it, the bucket key enabled').toEqual({
    algorithm: rule?.ApplyServerSideEncryptionByDefault?.SSEAlgorithm,
    kmsKey: rule?.ApplyServerSideEncryptionByDefault?.KMSMasterKeyID,
    bucketKey: 'Enabled',
  });
  expect(encryption === api.NO_SUCH_BUCKET ? undefined : encryption.kmsKey, 'the key set').toBe(key.Arn);
  expect(
    labels.encryptionTypeLabel((encryption as { algorithm?: string }).algorithm ?? ''),
    'the label of the algorithm read is that of the algorithm set',
  ).toBe(labels.encryptionTypeLabel(algorithm));

  expect(await api.getBucketWebsite(studio.endpoint, bucket, studio.signal), 'the website').toEqual({
    status: 'Enabled',
    indexDocument: 'index.html',
  });

  const read = await api.getBucketNotificationConfiguration(studio.endpoint, bucket, studio.signal);
  expect(
    read === api.NO_SUCH_BUCKET ? read : (read.QueueConfigurations ?? []).map((item) => [item.Id, item.QueueArn]),
    "the rule, with the queue's ARN",
  ).toEqual([['to-queue', queue.arn]]);
});

test('studio.s3-request-bucket-properties-of-a-plain-bucket', async ({ ctx, studio }) => {
  const given = seeded(ctx, 'rq-pp');
  const api = await s3Api(studio);
  const bucket = await given.bucket(`${given.prefix}-plain`);

  expect(await api.getBucketTagging(studio.endpoint, bucket, studio.signal), 'no tag').toEqual([]);
  expect(await api.getBucketWebsite(studio.endpoint, bucket, studio.signal), 'no website').toEqual({
    status: 'Disabled',
  });
  const read = await api.getBucketNotificationConfiguration(studio.endpoint, bucket, studio.signal);
  expect(
    read === api.NO_SUCH_BUCKET
      ? read
      : [
          ...(read.QueueConfigurations ?? []),
          ...(read.TopicConfigurations ?? []),
          ...(read.LambdaFunctionConfigurations ?? []),
        ],
    'no rule',
  ).toEqual([]);

  const status = await given.versioningStatus(bucket);
  expect(await api.getBucketVersioning(studio.endpoint, bucket, studio.signal), 'versioning with nothing set').toEqual({
    status: status ?? 'Disabled',
  });
  const rule = (await given.s3.getBucketEncryption({ Bucket: bucket })).ServerSideEncryptionConfiguration?.Rules?.[0];
  const encryption = await api.getBucketEncryption(studio.endpoint, bucket, studio.signal);
  expect(rule?.BucketKeyEnabled === true, 'the emulator reports no bucket key').toBe(false);
  expect(encryption, 'encryption with nothing set, as the emulator reports it').toEqual({
    ...(rule?.ApplyServerSideEncryptionByDefault?.SSEAlgorithm === undefined
      ? {}
      : { algorithm: rule.ApplyServerSideEncryptionByDefault.SSEAlgorithm }),
    bucketKey: 'Disabled',
  });

  expect(await api.readObjectLockEnabled(studio.endpoint, bucket, studio.signal), 'no Object Lock').toBe(false);
});

test('studio.s3-request-reads-of-a-bucket-not-held', async ({ ctx, studio }) => {
  const given = seeded(ctx, 'rq-nh');
  const api = await s3Api(studio);
  const empty = await emptying(studio);
  const none = `${given.prefix}-not-held`;
  const at = studio.endpoint;
  const signal = studio.signal;
  expect(await given.buckets(none), 'the emulator holds no bucket of the name').toEqual([]);

  const returning: [string, Promise<unknown>][] = [
    ['getBucketVersioning', api.getBucketVersioning(at, none, signal)],
    ['getBucketTagging', api.getBucketTagging(at, none, signal)],
    ['getBucketEncryption', api.getBucketEncryption(at, none, signal)],
    ['getBucketNotificationConfiguration', api.getBucketNotificationConfiguration(at, none, signal)],
    ['getBucketWebsite', api.getBucketWebsite(at, none, signal)],
    ['isBucketEmpty', api.isBucketEmpty(at, none, signal)],
    ['listObjects', api.listObjects(at, none, { prefix: '', pageSize: 50 }, signal)],
    ['getObjectTagging', api.getObjectTagging(at, none, 'key.txt', signal)],
    ['deleteBucket', api.deleteBucket(at, none, signal)],
    ['putBucketNotificationConfiguration', api.putBucketNotificationConfiguration(at, none, {}, signal)],
  ];
  for (const [name, call] of returning) expect(await call, name).toBe(api.NO_SUCH_BUCKET);

  expect((await empty.emptyBucket(emptyingOf(api, studio, none), signal)).outcome, 'emptyBucket').toBe(
    api.NO_SUCH_BUCKET,
  );
  expect(await api.headObject(at, none, 'key.txt', signal), 'headObject').toBe(api.NOT_FOUND);

  const rejecting: [string, () => Promise<unknown>, () => Promise<unknown>][] = [
    ['readBucketVersioning', () => api.readBucketVersioning(at, none, signal), () => given.s3.getBucketVersioning({ Bucket: none })],
    [
      'readObjectLockEnabled',
      () => api.readObjectLockEnabled(at, none, signal),
      () => given.s3.getObjectLockConfiguration({ Bucket: none }),
    ],
    ['readVersioningEditor', () => api.readVersioningEditor(at, none, signal), () => given.s3.getBucketVersioning({ Bucket: none })],
    ['listKeys', () => api.listKeys(at, none, '', undefined, signal), () => given.s3.listObjectsV2({ Bucket: none })],
    [
      'deleteKeys',
      () => api.deleteKeys(at, none, ['key.txt'], signal),
      () => given.s3.deleteObjects({ Bucket: none, Delete: { Objects: [{ Key: 'key.txt' }] } }),
    ],
    [
      'putBucketVersioning',
      () => api.putBucketVersioning(at, none, 'Enabled', signal),
      () => given.s3.putBucketVersioning({ Bucket: none, VersioningConfiguration: { Status: 'Enabled' } }),
    ],
  ];
  for (const [name, call, direct] of rejecting) {
    const code = await codeOf(`a direct call of ${name}'s operation`, direct());
    expect((await refused(name, call())).code, `${name} rejects with the code read directly`).toBe(code);
  }
});

test('studio.s3-request-submit-bucket-form-as-it-starts', async ({ ctx, studio }) => {
  const given = seeded(ctx, 'rq-fs');
  const forms = await bucketForm(studio);
  const name = `${given.prefix}-new`;
  expect(await given.buckets(name), 'no bucket of the name').toEqual([]);
  const form = { ...forms.initialBucketForm(), name };
  const asked = forms.bucketRequests(form);

  expect(
    await forms.submitBucketForm(form, forms.createOperations(studio.endpoint), studio.signal),
    'the bucket was created',
  ).toEqual({ outcome: 'created', settingFailures: [] });

  expect((await given.buckets(name)).map((bucket) => bucket.Name), 'the emulator holds it').toEqual([name]);
  const ownership = (await given.s3.getBucketOwnershipControls({ Bucket: name })).OwnershipControls?.Rules?.[0];
  expect(ownership?.ObjectOwnership, 'the ownership asked').toBe(asked.create.ownership);
  expect(asked.settings, 'the form as it starts asks no setting').toEqual([]);
  const block = (await given.s3.getPublicAccessBlock({ Bucket: name })).PublicAccessBlockConfiguration;
  expect(
    {
      blockPublicAcls: block?.BlockPublicAcls,
      ignorePublicAcls: block?.IgnorePublicAcls,
      blockPublicPolicy: block?.BlockPublicPolicy,
      restrictPublicBuckets: block?.RestrictPublicBuckets,
    },
    "the public access block is the form's",
  ).toEqual(form.publicAccess);
  const plain = await given.bucket(`${given.prefix}-direct`);
  expect(await given.versioningStatus(name), 'versioning as of a bucket made with nothing set').toBe(
    await given.versioningStatus(plain),
  );
});

test('studio.s3-request-submit-bucket-form-with-every-setting', async ({ ctx, studio }) => {
  const given = seeded(ctx, 'rq-fe');
  const api = await s3Api(studio);
  const forms = await bucketForm(studio);
  const key = await given.key();
  const kmsKey = { id: key.KeyId, arn: key.Arn, aliases: [] };
  const operations = forms.createOperations(studio.endpoint);
  const base = forms.initialBucketForm();

  const full = `${given.prefix}-full`;
  const tags = [
    { key: 'stage', value: 'dev' },
    { key: 'team', value: 'x' },
  ];
  const form = {
    ...base,
    name: full,
    ownership: 'BucketOwnerPreferred',
    publicAccess: { blockPublicAcls: false, ignorePublicAcls: true, blockPublicPolicy: false, restrictPublicBuckets: true },
    versioning: true,
    tags,
    encryption: 'SSE-KMS' as const,
    kmsKey,
    bucketKey: true,
  };
  expect(form.ownership, 'the other ownership choice').not.toBe(base.ownership);
  expect(await forms.submitBucketForm(form, operations, studio.signal), 'created with every setting').toEqual({
    outcome: 'created',
    settingFailures: [],
  });
  const ownership = (await given.s3.getBucketOwnershipControls({ Bucket: full })).OwnershipControls?.Rules?.[0];
  expect(ownership?.ObjectOwnership, 'the ownership').toBe(form.ownership);
  const block = (await given.s3.getPublicAccessBlock({ Bucket: full })).PublicAccessBlockConfiguration;
  expect(
    {
      blockPublicAcls: block?.BlockPublicAcls,
      ignorePublicAcls: block?.IgnorePublicAcls,
      blockPublicPolicy: block?.BlockPublicPolicy,
      restrictPublicBuckets: block?.RestrictPublicBuckets,
    },
    'the public access block',
  ).toEqual(form.publicAccess);
  const enabled = await given.bucket(`${given.prefix}-direct`);
  await given.versioning(enabled, 'Enabled');
  expect(await given.versioningStatus(full), 'versioning as of a bucket enabled directly').toBe(
    await given.versioningStatus(enabled),
  );
  const asked = forms.bucketRequests(form).settings.flatMap((setting) =>
    setting.setting === 'encryption' ? [setting.encryption] : [],
  )[0];
  const rule = (await given.s3.getBucketEncryption({ Bucket: full })).ServerSideEncryptionConfiguration?.Rules?.[0];
  expect(
    {
      algorithm: rule?.ApplyServerSideEncryptionByDefault?.SSEAlgorithm,
      kmsKeyId: rule?.ApplyServerSideEncryptionByDefault?.KMSMasterKeyID,
      bucketKey: rule?.BucketKeyEnabled,
    },
    'the encryption asked',
  ).toEqual({ algorithm: asked?.algorithm, kmsKeyId: key.Arn, bucketKey: true });
  const tagSet = (await given.s3.getBucketTagging({ Bucket: full })).TagSet ?? [];
  expect(byKey(tagSet.map((tag) => ({ key: tag.Key ?? '', value: tag.Value ?? '' }))), 'the two tags').toEqual(tags);

  const lock = `${given.prefix}-lock`;
  const locked = forms.withObjectLock({ ...base, name: lock, encryption: 'DSSE-KMS', kmsKey }, true);
  expect(await forms.submitBucketForm(locked, operations, studio.signal), 'created with Object Lock').toEqual({
    outcome: 'created',
    settingFailures: [],
  });
  expect(await api.readObjectLockEnabled(studio.endpoint, lock, studio.signal), 'Object Lock is on').toBe(true);
  const status = await given.versioningStatus(lock);
  expect(status, 'the emulator reports a status for it').toBeTruthy();
  expect(await api.readVersioningEditor(studio.endpoint, lock, studio.signal), 'the editor').toEqual({
    status,
    objectLock: true,
  });
  const lockRule = (await given.s3.getBucketEncryption({ Bucket: lock })).ServerSideEncryptionConfiguration?.Rules?.[0];
  const encryption = await api.getBucketEncryption(studio.endpoint, lock, studio.signal);
  expect(lockRule?.ApplyServerSideEncryptionByDefault?.SSEAlgorithm, 'the emulator reports an algorithm').toBeTruthy();
  expect((encryption as { algorithm?: string }).algorithm, 'the algorithm the emulator reports').toBe(
    lockRule?.ApplyServerSideEncryptionByDefault?.SSEAlgorithm,
  );
});

test('studio.s3-request-submit-bucket-form-name-held', async ({ ctx, studio }) => {
  const given = seeded(ctx, 'rq-fh');
  const forms = await bucketForm(studio);
  const name = await given.bucket(`${given.prefix}-held`);
  await given.s3.putBucketTagging({ Bucket: name, Tagging: { TagSet: [{ Key: 'kept', Value: 'yes' }] } });
  const before = (await given.s3.getBucketTagging({ Bucket: name })).TagSet;

  const sent = studio.requests.length;
  expect(
    await forms.submitBucketForm(
      { ...forms.initialBucketForm(), name, versioning: true, tags: [{ key: 'other', value: 'no' }] },
      forms.createOperations(studio.endpoint),
      studio.signal,
    ),
    'the name is taken',
  ).toEqual({ outcome: 'name-taken' });
  const after = studio.requests.slice(sent);
  expect(after.length, 'the check of the name was sent').toBeGreaterThan(0);
  expect(
    after.filter((request) => request.method !== 'GET').map((request) => `${request.method} ${request.path}`),
    'no request that creates or changes a bucket was sent',
  ).toEqual([]);

  expect((await given.s3.getBucketTagging({ Bucket: name })).TagSet, 'the bucket as it was').toEqual(before);
  expect(before, 'with its tag').toEqual([{ Key: 'kept', Value: 'yes' }]);
});

test('studio.s3-request-bucket-versioning', async ({ ctx, studio }) => {
  const given = seeded(ctx, 'rq-bv');
  const api = await s3Api(studio);
  const bucket = await given.bucket(`${given.prefix}-v`);
  const at = studio.endpoint;

  expect(await api.readVersioningEditor(at, bucket, studio.signal), 'the editor of a bucket with nothing set').toEqual({
    status: (await given.versioningStatus(bucket)) ?? 'Disabled',
    objectLock: false,
  });

  await api.putBucketVersioning(at, bucket, 'Enabled', studio.signal);
  const enabled = await given.versioningStatus(bucket);
  expect(enabled, 'the emulator reports the status put').toBe('Enabled');
  expect(await api.getBucketVersioning(at, bucket, studio.signal), 'enabled').toEqual({ status: enabled });
  expect(await api.readBucketVersioning(at, bucket, studio.signal), 'enabled, by the editor').toEqual({
    status: enabled,
  });

  await api.putBucketVersioning(at, bucket, 'Suspended', studio.signal);
  const suspended = await given.versioningStatus(bucket);
  expect(suspended, 'the emulator reports the status put').toBe('Suspended');
  expect(await api.getBucketVersioning(at, bucket, studio.signal), 'suspended').toEqual({ status: suspended });

  await api.enableBucketVersioning(at, bucket, studio.signal);
  expect(await given.versioningStatus(bucket), 'enabled again, as the emulator reported it before').toBe(enabled);
  expect(await api.getBucketVersioning(at, bucket, studio.signal), 'enabled again').toEqual({ status: enabled });
});

test('studio.s3-request-delete-bucket', async ({ ctx, studio }) => {
  const given = seeded(ctx, 'rq-db');
  const api = await s3Api(studio);
  const empty = await given.bucket(`${given.prefix}-empty`);
  const holding = await given.bucket(`${given.prefix}-holding`);
  await given.put(holding, 'kept.txt', 'kept');

  expect(await api.isBucketEmpty(studio.endpoint, empty, studio.signal), 'the empty bucket').toBe(true);
  expect(await api.isBucketEmpty(studio.endpoint, holding, studio.signal), 'the bucket with an object').toBe(false);

  expect(await api.deleteBucket(studio.endpoint, holding, studio.signal), 'a bucket that is not empty').toBe('not-empty');
  expect((await given.buckets(holding)).map((bucket) => bucket.Name), 'the emulator still holds it').toEqual([holding]);
  expect((await given.objects(holding)).map((object) => object.Key), 'with its object').toEqual(['kept.txt']);

  expect(await api.deleteBucket(studio.endpoint, empty, studio.signal), 'the empty bucket').toBe('deleted');
  expect(await given.buckets(empty), 'the emulator no longer lists it').toEqual([]);
});

test('studio.s3-request-empty-bucket', async ({ ctx, studio }) => {
  const given = seeded(ctx, 'rq-eb');
  const api = await s3Api(studio);
  const empty = await emptying(studio);
  const bucket = await given.bucket(`${given.prefix}-e`);
  await given.versioning(bucket, 'Enabled');
  await given.put(bucket, 'twice.txt', 'one');
  await given.put(bucket, 'twice.txt', 'two');
  await given.put(bucket, 'deleted.txt', 'gone');
  await given.s3.deleteObject({ Bucket: bucket, Key: 'deleted.txt' });
  await given.put(bucket, 'once.txt', 'once');
  const before = await given.versions(bucket);
  expect(before.versions.length, 'four versions before').toBe(4);
  expect(before.markers.length, 'one delete marker before').toBe(1);

  const result = await empty.emptyBucket(emptyingOf(api, studio, bucket), studio.signal);
  expect(
    { outcome: result.outcome, deleted: result.deleted, failures: [...result.failures] },
    'finished, every version and delete marker deleted',
  ).toEqual({ outcome: 'finished', deleted: before.versions.length + before.markers.length, failures: [] });

  expect(await given.versions(bucket), "the emulator's list is empty").toEqual({ versions: [], markers: [] });
  expect(await api.isBucketEmpty(studio.endpoint, bucket, studio.signal), 'isBucketEmpty').toBe(true);
});

test('studio.s3-request-empty-bucket-reports-what-was-refused', async ({ ctx, studio }) => {
  const given = seeded(ctx, 'rq-er');
  const api = await s3Api(studio);
  const empty = await emptying(studio);
  const bucket = await given.bucket(`${given.prefix}-l`, { ObjectLockEnabledForBucket: true });
  await given.put(bucket, 'free.txt', 'free');
  const held = await given.put(bucket, 'held.txt', 'held');
  expect(held.VersionId, 'the put names a version').toBeTruthy();
  await given.s3.putObjectLegalHold({
    Bucket: bucket,
    Key: 'held.txt',
    VersionId: held.VersionId,
    LegalHold: { Status: 'ON' },
  });

  const result = await empty.emptyBucket(emptyingOf(api, studio, bucket), studio.signal);
  expect(result.outcome, 'it ends finished').toBe('finished');
  expect(
    result.failures.map((failure) => ({ key: failure.key, versionId: failure.versionId })),
    'the held version among its failures, by key and version id',
  ).toEqual([{ key: 'held.txt', versionId: held.VersionId }]);
  expect(result.deleted, 'the other object deleted').toBe(1);

  const after = await given.versions(bucket);
  expect(
    after.versions.map((version) => [version.Key, version.VersionId]),
    'the emulator holds that version and nothing else',
  ).toEqual([['held.txt', held.VersionId]]);
  expect(after.markers, 'and no delete marker').toEqual([]);
});
