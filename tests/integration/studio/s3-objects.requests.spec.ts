// Request checks of S3's objects (issue 731, test-criteria.md, "Request scenarios of S3", the file of `api.ts`,
// `upload.ts`, `preview.ts`, `bucket-choices.ts` and `components/objects-rows.ts`; readings B6 to B11, O1, P1, P2).
// A size, a date, an ETag, a version id or a code a line compares is read from the emulator in the run. A body of
// 2 MiB or more does not leave this layer (the requirement, P4): `putFile` is asked with 1 MiB, and an upload in
// parts is started and abandoned only.

import { expect, test } from './support/request-check';
import {
  asStudio,
  bucketChoices,
  bytes,
  codeOf,
  fromStudio,
  objectsRows,
  preview,
  refused,
  s3Api,
  seeded,
  upload,
  uploadsInto,
  type ObjectEntry,
  type ObjectPage,
  type ObjectVersion,
} from './services/s3/s3-requests';

const text = (value: Uint8Array) => new TextDecoder().decode(value);

const byKey = <T extends { key: string }>(items: readonly T[]) => [...items].sort((a, b) => a.key.localeCompare(b.key));

/** The page of objects a call gave; the check fails when it gave "no such bucket". */
function pageOf(page: ObjectPage | 'no-such-bucket'): ObjectPage {
  expect(page, 'the bucket is held').not.toBe('no-such-bucket');
  return page as ObjectPage;
}

test('studio.s3-request-list-objects-pages', async ({ ctx, studio }) => {
  const given = seeded(ctx, 'rq-lo');
  const api = await s3Api(studio);
  const rows = await objectsRows(studio);
  const bucket = await given.bucket(`${given.prefix}-o`);
  const folder = 'docs/';
  const names = Array.from({ length: 50 }, (_, n) => `file-${String(n).padStart(2, '0')}.txt`);
  await given.put(bucket, folder, new Uint8Array(0));
  await given.putAll(bucket, names.map((name) => `${folder}${name}`), (key) => `body of ${key}`);
  await given.put(bucket, `${folder}sub/deep.txt`, 'deep');

  const first = pageOf(await api.listObjects(studio.endpoint, bucket, { prefix: folder, pageSize: 50 }, studio.signal));
  expect(first.nextToken, 'the first page gives a token').toBeTruthy();
  const second = pageOf(
    await api.listObjects(
      studio.endpoint,
      bucket,
      { prefix: folder, pageSize: 50, token: first.nextToken as string },
      studio.signal,
    ),
  );
  expect(second.nextToken, 'no further token').toBeUndefined();

  const objects: ObjectEntry[] = [...first.objects, ...second.objects].filter((object) => object.key !== folder);
  expect(objects.map((object) => object.name).sort(), 'the 50 objects, each once, by their names under the folder').toEqual(
    names,
  );
  expect([...first.folders, ...second.folders], 'the sub-folder, once').toEqual([{ prefix: `${folder}sub/`, name: 'sub/' }]);
  const direct = await given.objects(bucket, folder);
  for (const object of objects) {
    const reported = direct.find((item) => item.Key === object.key);
    expect(
      { size: object.size, modified: object.lastModified?.getTime() },
      `${object.key} with the size and the date the emulator reports`,
    ).toEqual({ size: reported?.Size, modified: reported?.LastModified?.getTime() });
    expect(object.size, `${object.key} has a size`).toBe(bytes(`body of ${object.key}`).length);
  }

  const shown = [...rows.objectRows(first, folder), ...rows.objectRows(second, folder)];
  expect(shown.filter((row) => row.id === folder), "no row for the folder's marker object").toEqual([]);
  expect(shown.map((row) => row.id).sort(), 'a row for the sub-folder and for each object').toEqual(
    [`${folder}sub/`, ...names.map((name) => `${folder}${name}`)].sort(),
  );
});

test('studio.s3-request-keys-that-differ-by-spaces', async ({ ctx, studio }) => {
  const given = seeded(ctx, 'rq-sp');
  const api = await s3Api(studio);
  const bucket = await given.bucket(`${given.prefix}-s`);
  await given.versioning(bucket, 'Enabled');
  const bodies: Record<string, string> = { ' a b.txt': 'leading', 'a b.txt ': 'trailing space', 'a  b.txt': 'a doubled space here' };
  const ids: Record<string, string | undefined> = {};
  for (const [key, body] of Object.entries(bodies)) ids[key] = (await given.put(bucket, key, body)).VersionId;

  const page = pageOf(await api.listObjects(studio.endpoint, bucket, { prefix: '', pageSize: 50 }, studio.signal));
  expect(page.objects.map((object) => object.key).sort(), 'the three keys, each as it was written').toEqual(
    Object.keys(bodies).sort(),
  );

  for (const [key, body] of Object.entries(bodies)) {
    const head = await api.headObject(studio.endpoint, bucket, key, studio.signal);
    expect(head === api.NOT_FOUND ? head : head.size, `the size of "${key}"'s own content`).toBe(bytes(body).length);
    const history = await api.listObjectHistory(studio.endpoint, bucket, { maxKeys: 100, prefix: key }, studio.signal);
    expect(ids[key], `the put of "${key}" names a version`).toBeTruthy();
    expect(
      history.items.map((item) => [item.key, item.versionId]),
      `the history of "${key}" is its version alone`,
    ).toEqual([[key, ids[key]]]);
  }
});

test('studio.s3-request-head-object', async ({ ctx, studio }) => {
  const given = seeded(ctx, 'rq-ho');
  const api = await s3Api(studio);
  const previews = await preview(studio);
  const bucket = await given.bucket(`${given.prefix}-h`);
  await given.put(bucket, 'notes/readme.txt', 'hello request check', {
    ContentType: 'text/plain; charset=utf-8',
    Metadata: { owner: 'check', stage: 'dev' },
    Tagging: 'team=x&stage=dev',
  });
  await given.put(bucket, 'picture.png', 'png', { ContentType: 'image/png' });

  const head = await api.headObject(studio.endpoint, bucket, 'notes/readme.txt', studio.signal);
  const direct = await given.s3.headObject({ Bucket: bucket, Key: 'notes/readme.txt' });
  expect(head, 'the object is found').not.toBe(api.NOT_FOUND);
  if (head === api.NOT_FOUND) return;
  expect(direct.ETag, 'the emulator reports an ETag').toBeTruthy();
  expect(
    { size: head.size, etag: head.etag, contentType: head.contentType },
    'the size, the ETag and the content type the emulator reports',
  ).toEqual({ size: direct.ContentLength, etag: direct.ETag, contentType: direct.ContentType });
  expect(head.size, 'the size of the bytes put').toBe(bytes('hello request check').length);
  expect(byKey(head.user), 'the two metadata entries').toEqual([
    { key: 'owner', value: 'check' },
    { key: 'stage', value: 'dev' },
  ]);

  const tags = await api.getObjectTagging(studio.endpoint, bucket, 'notes/readme.txt', studio.signal);
  expect(typeof tags === 'string' ? tags : byKey(tags), 'the two tags').toEqual([
    { key: 'stage', value: 'dev' },
    { key: 'team', value: 'x' },
  ]);

  const picture = await api.headObject(studio.endpoint, bucket, 'picture.png', studio.signal);
  expect(previews.isPreviewable(head.contentType), 'the text is previewable').toBe(true);
  expect(
    previews.isPreviewable(picture === api.NOT_FOUND ? undefined : picture.contentType),
    'the image is not previewable',
  ).toBe(false);
  expect(picture === api.NOT_FOUND ? picture : picture.contentType, 'the type of the image, as the emulator reports it').toBe(
    (await given.s3.headObject({ Bucket: bucket, Key: 'picture.png' })).ContentType,
  );

  expect(await api.headObject(studio.endpoint, bucket, 'no/such', studio.signal), 'a key not held').toBe(api.NOT_FOUND);
  expect(await api.getObjectTagging(studio.endpoint, bucket, 'no/such', studio.signal), 'the tags of a key not held').toBe(
    api.NO_SUCH_KEY,
  );
});

test('studio.s3-request-load-preview', async ({ ctx, studio }) => {
  const given = seeded(ctx, 'rq-pv');
  const api = await s3Api(studio);
  const previews = await preview(studio);
  const bucket = await given.bucket(`${given.prefix}-p`);
  const small = 'a short text';
  const large = 'abcdefghij'.repeat(previews.PREVIEW_BYTES / 10 + 500);
  expect(bytes(large).length, 'the larger has more bytes than PREVIEW_BYTES').toBeGreaterThan(previews.PREVIEW_BYTES);
  await given.put(bucket, 'small.txt', small, { ContentType: 'text/plain' });
  await given.put(bucket, 'large.txt', large, { ContentType: 'text/plain' });

  const shown = async (key: string) => {
    const head = await api.headObject(studio.endpoint, bucket, key, studio.signal);
    expect(head, `${key} is found`).not.toBe(api.NOT_FOUND);
    if (head === api.NOT_FOUND) return undefined;
    return previews.loadPreview(
      { ...(head.contentType === undefined ? {} : { contentType: head.contentType }), ...(head.size === undefined ? {} : { size: head.size }) },
      async (range) => (await api.getObject(studio.endpoint, bucket, key, studio.signal, range)).bytes,
    );
  };

  expect(await shown('small.txt'), 'the whole text, not truncated').toEqual({
    kind: 'text',
    text: small,
    truncated: false,
    size: bytes(small).length,
  });
  const cut = await shown('large.txt');
  expect(cut?.kind === 'text' ? cut.truncated : undefined, 'the larger is marked truncated').toBe(true);
  expect(cut?.kind === 'text' ? cut.text === large.slice(0, previews.PREVIEW_BYTES) : false, 'the text of its first PREVIEW_BYTES bytes').toBe(
    true,
  );
});

test('studio.s3-request-put-file', async ({ ctx, studio }) => {
  const given = seeded(ctx, 'rq-pf');
  const api = await s3Api(studio);
  const uploads = await upload(studio);
  const bucket = await given.bucket(`${given.prefix}-u`);
  const operations = uploadsInto(api, studio, bucket);
  const abandoned: unknown[] = [];
  const options = { operations, signal: studio.signal, onAbandoned: (item: unknown) => abandoned.push(item) };
  const body = new Uint8Array(1024 * 1024);
  for (let n = 0; n < body.length; n++) body[n] = (n * 31 + (n >> 8)) % 251;
  expect(body.length, 'the file is put in one request').toBeLessThan(uploads.PART_SIZE);

  expect(
    await uploads.putFile('folder/one.bin', new Blob([body], { type: 'application/x-request-check' }), options),
    'the file was put',
  ).toEqual({ ok: true });
  const held = await given.body(bucket, 'folder/one.bin');
  expect(Buffer.from(held).equals(Buffer.from(body)), 'the emulator holds the key with those bytes').toBe(true);
  expect((await given.s3.headObject({ Bucket: bucket, Key: 'folder/one.bin' })).ContentType, 'and that type').toBe(
    'application/x-request-check',
  );

  expect(await uploads.putFile('folder/untyped', new Blob([bytes('no type')]), options), 'a file with no type').toEqual({
    ok: true,
  });
  expect((await given.s3.headObject({ Bucket: bucket, Key: 'folder/untyped' })).ContentType, "Studio's default type").toBe(
    uploads.DEFAULT_TYPE,
  );

  expect(operations.started, 'no upload in parts was started').toBe(0);
  expect(await given.uploads(bucket), 'and the emulator lists none').toEqual([]);
  expect(abandoned, 'nothing was abandoned').toEqual([]);
});

test('studio.s3-request-upload-in-parts-started-and-abandoned', async ({ ctx, studio }) => {
  const given = seeded(ctx, 'rq-mp');
  const api = await s3Api(studio);
  const bucket = await given.bucket(`${given.prefix}-m`);

  const id = await api.createMultipartUpload(studio.endpoint, bucket, 'parts/large.bin', 'application/zip', studio.signal);
  expect(id, 'an upload id').toBeTruthy();
  expect(await given.uploads(bucket), 'the emulator reports the upload for that key').toEqual([
    { key: 'parts/large.bin', id },
  ]);

  await api.abortMultipartUpload(studio.endpoint, bucket, 'parts/large.bin', id, studio.signal);
  expect(await given.uploads(bucket), 'the emulator lists no upload').toEqual([]);
  expect(await given.objects(bucket), 'and no object of the key').toEqual([]);
});

test('studio.s3-request-create-folder', async ({ ctx, studio }) => {
  const given = seeded(ctx, 'rq-cf');
  const api = await s3Api(studio);
  const bucket = await given.bucket(`${given.prefix}-f`);
  await given.put(bucket, 'a/one.txt', 'one');

  expect(await api.holdsAnyUnder(studio.endpoint, bucket, 'a/', studio.signal), 'a/ holds something').toBe(true);
  expect(await api.holdsAnyUnder(studio.endpoint, bucket, 'b/', studio.signal), 'b/ holds nothing').toBe(false);

  await api.putObject(studio.endpoint, bucket, 'b/', new Uint8Array(0), undefined, studio.signal);
  expect(
    (await given.objects(bucket, 'b/')).map((object) => [object.Key, object.Size]),
    'the emulator holds a key b/ of size 0',
  ).toEqual([['b/', 0]]);
  expect(await api.holdsAnyUnder(studio.endpoint, bucket, 'b/', studio.signal), 'b/ holds something now').toBe(true);
});

test('studio.s3-request-delete-keys', async ({ ctx, studio }) => {
  const given = seeded(ctx, 'rq-dk');
  const api = await s3Api(studio);
  const bucket = await given.bucket(`${given.prefix}-d`);
  const inside = ['logs/a.txt', 'logs/b.txt', 'logs/deep/c.txt'];
  await given.putAll(bucket, [...inside, 'outside.txt'], (key) => key);

  const page = await api.listKeys(studio.endpoint, bucket, 'logs/', undefined, studio.signal);
  expect([...page.keys].sort(), 'the three keys under the folder').toEqual(inside);
  expect(page.nextToken, 'and no token').toBeUndefined();

  expect(await api.deleteKeys(studio.endpoint, bucket, page.keys, studio.signal), 'each as deleted').toEqual({
    deleted: 3,
    refused: [],
  });
  expect((await given.objects(bucket)).map((object) => object.Key), 'the emulator holds the one outside alone').toEqual([
    'outside.txt',
  ]);
});

test('studio.s3-request-delete-keys-in-a-versioned-bucket', async ({ ctx, studio }) => {
  const given = seeded(ctx, 'rq-dv');
  const api = await s3Api(studio);
  const bucket = await given.bucket(`${given.prefix}-d`);
  await given.versioning(bucket, 'Enabled');
  const ids = [(await given.put(bucket, 'one.txt', 'one')).VersionId, (await given.put(bucket, 'two.txt', 'two')).VersionId];

  const status = await given.versioningStatus(bucket);
  expect(status, 'the emulator reports a status').toBeTruthy();
  expect(await api.getBucketVersioning(studio.endpoint, bucket, studio.signal), 'the enabled status').toEqual({ status });

  expect(await api.deleteKeys(studio.endpoint, bucket, ['one.txt', 'two.txt'], studio.signal), 'the two deleted').toEqual({
    deleted: 2,
    refused: [],
  });
  const after = await given.versions(bucket);
  expect(
    after.markers.map((marker) => [marker.Key, marker.IsLatest]).sort(),
    'a delete marker on top of each',
  ).toEqual([
    ['one.txt', true],
    ['two.txt', true],
  ]);
  expect(
    after.versions.map((version) => [version.Key, version.VersionId, version.IsLatest]).sort(),
    'the two versions still held',
  ).toEqual([
    ['one.txt', ids[0], false],
    ['two.txt', ids[1], false],
  ]);
});

test('studio.s3-request-list-keys-pages', async ({ ctx, studio }) => {
  const given = seeded(ctx, 'rq-lk');
  const api = await s3Api(studio);
  const bucket = await given.bucket(`${given.prefix}-k`);
  const keys = Array.from({ length: api.KEYS_PER_CALL + 1 }, (_, n) => `many/key-${String(n).padStart(5, '0')}`);
  await given.putAll(bucket, keys, () => 'k');
  await given.put(bucket, 'outside.txt', 'outside');

  const first = await api.listKeys(studio.endpoint, bucket, 'many/', undefined, studio.signal);
  expect(first.nextToken, 'the first page gives a token').toBeTruthy();
  const second = await api.listKeys(studio.endpoint, bucket, 'many/', first.nextToken, studio.signal);
  expect(second.nextToken, 'no further token').toBeUndefined();
  expect([...first.keys, ...second.keys].sort(), 'every key once').toEqual(keys);
});

test('studio.s3-request-copy-object', async ({ ctx, studio }) => {
  const given = seeded(ctx, 'rq-co');
  const api = await s3Api(studio);
  const choices = await bucketChoices(studio);
  const first = await given.bucket(`${given.prefix}-one`);
  const second = await given.bucket(`${given.prefix}-two`);
  const at = studio.endpoint;
  await given.put(first, 'source.txt', 'the source body', {
    ContentType: 'text/plain',
    Metadata: { owner: 'check' },
    Tagging: 'team=x',
  });

  // The destination's field: a typed text is sent as the list's prefix.
  const offered = await choices.bucketChoices(at).read(at, `${given.prefix}-`, undefined, studio.signal);
  const direct = await given.buckets(`${given.prefix}-`);
  for (const name of [first, second])
    expect(fromStudio(offered.items.find((bucket) => bucket.name === name)), `${name} among the choices`).toEqual(
      asStudio(direct.find((bucket) => bucket.Name === name)),
    );
  expect(direct.map((bucket) => bucket.Name).sort(), 'the direct list names both').toEqual([first, second]);

  await api.copyObject(at, { bucket: first, key: 'source.txt' }, { bucket: second, key: 'source.txt' }, studio.signal, {
    onlyIfMissing: true,
  });
  const copied = await given.s3.headObject({ Bucket: second, Key: 'source.txt' });
  expect(text(await given.body(second, 'source.txt')), 'the copy has the same bytes').toBe('the source body');
  expect({ type: copied.ContentType, metadata: copied.Metadata }, 'the same type and metadata').toEqual({
    type: 'text/plain',
    metadata: { owner: 'check' },
  });
  expect(await given.objectTags(second, 'source.txt'), 'and the same tag').toEqual([{ key: 'team', value: 'x' }]);

  // A rename: the copy, then the delete of the source.
  await api.copyObject(at, { bucket: first, key: 'source.txt' }, { bucket: first, key: 'renamed.txt' }, studio.signal, {
    onlyIfMissing: true,
  });
  await api.deleteObject(at, { bucket: first, key: 'source.txt' }, studio.signal);
  expect((await given.objects(first)).map((object) => object.Key), 'the new key and not the old').toEqual(['renamed.txt']);

  // An edit of the properties: a copy onto itself.
  const head = await api.headObject(at, first, 'renamed.txt', studio.signal);
  expect(head, 'the renamed object is found').not.toBe(api.NOT_FOUND);
  await api.copyObject(at, { bucket: first, key: 'renamed.txt' }, { bucket: first, key: 'renamed.txt' }, studio.signal, {
    edit: {
      contentType: 'application/json',
      metadata: { owner: 'changed', added: 'yes' },
      headers: head === api.NOT_FOUND ? undefined : head.copyHeaders,
    },
  });
  const edited = await given.s3.headObject({ Bucket: first, Key: 'renamed.txt' });
  expect({ type: edited.ContentType, metadata: edited.Metadata }, 'the type and the metadata of the edit').toEqual({
    type: 'application/json',
    metadata: { owner: 'changed', added: 'yes' },
  });
  expect(await given.objectTags(first, 'renamed.txt'), 'its tag is reported still').toEqual([{ key: 'team', value: 'x' }]);
  expect(text(await given.body(first, 'renamed.txt')), 'the bytes unchanged').toBe('the source body');

  // Onto a held key, only if missing.
  const before = await given.s3.headObject({ Bucket: second, Key: 'source.txt' });
  const failure = await refused(
    'copyObject onto a held key, only if missing',
    api.copyObject(at, { bucket: first, key: 'renamed.txt' }, { bucket: second, key: 'source.txt' }, studio.signal, {
      onlyIfMissing: true,
    }),
  );
  const code = await codeOf(
    'a direct CopyObject onto a held key, only if missing',
    given.s3.copyObject({ Bucket: second, Key: 'source.txt', CopySource: `${first}/renamed.txt`, IfNoneMatch: '*' }),
  );
  expect(failure.code, 'the code read directly').toBe(code);
  const after = await given.s3.headObject({ Bucket: second, Key: 'source.txt' });
  expect(
    { etag: after.ETag, type: after.ContentType, modified: after.LastModified?.getTime() },
    'the held object is as it was',
  ).toEqual({ etag: before.ETag, type: before.ContentType, modified: before.LastModified?.getTime() });
  expect(text(await given.body(second, 'source.txt')), 'with its bytes').toBe('the source body');
});

test('studio.s3-request-object-versions', async ({ ctx, studio }) => {
  const given = seeded(ctx, 'rq-ov');
  const api = await s3Api(studio);
  const bucket = await given.bucket(`${given.prefix}-v`);
  const at = studio.endpoint;
  const key = 'doc.txt';
  await given.versioning(bucket, 'Enabled');
  const older = (await given.put(bucket, key, 'one', { ContentType: 'text/plain' })).VersionId as string;
  const newer = (await given.put(bucket, key, 'two', { ContentType: 'text/plain' })).VersionId as string;
  await given.s3.deleteObject({ Bucket: bucket, Key: key });
  const direct = await given.versions(bucket);
  expect(direct.markers.length, 'the emulator holds a delete marker').toBe(1);
  const marker = direct.markers[0]?.VersionId as string;

  const history = await api.listObjectHistory(at, bucket, { maxKeys: 100, prefix: key }, studio.signal);
  const shape = (item: ObjectVersion) => [item.kind, item.versionId, item.latest];
  expect(history.items.map(shape).sort(), "the delete marker and the two versions, as the emulator's own list reports them").toEqual(
    [
      ...direct.markers.map((item) => ['delete-marker', item.VersionId, item.IsLatest === true]),
      ...direct.versions.map((item) => ['version', item.VersionId, item.IsLatest === true]),
    ].sort(),
  );
  expect(history.items.filter((item) => item.latest).map((item) => item.versionId), 'only the delete marker is the latest').toEqual([
    marker,
  ]);
  expect(history.items.map((item) => item.versionId).sort(), 'the ids of the puts and of the marker').toEqual(
    [older, newer, marker].sort(),
  );

  const olderItem = history.items.find((item) => item.versionId === older);
  const read = await api.getObject(at, bucket, key, studio.signal, undefined, older, olderItem?.etag);
  expect(text(read.bytes), "the older version's bytes").toBe('one');

  await api.deleteObject(at, { bucket, key }, studio.signal, marker);
  const restored = await given.versions(bucket);
  expect(restored.markers, 'no delete marker').toEqual([]);
  expect(
    restored.versions.filter((item) => item.IsLatest === true).map((item) => item.VersionId),
    'the newer version is the latest',
  ).toEqual([newer]);

  await api.copyObject(at, { bucket, key }, { bucket, key }, studio.signal, {
    sourceVersionId: older,
    ...(olderItem?.etag === undefined ? {} : { sourceETag: olderItem.etag }),
  });
  const latest = (await given.versions(bucket)).versions.filter((item) => item.IsLatest === true);
  expect(latest.length, 'one latest version').toBe(1);
  expect([older, newer].includes(latest[0]?.VersionId ?? ''), 'a new one').toBe(false);
  expect(text(await given.body(bucket, key)), 'with the older bytes').toBe('one');
});

test('studio.s3-request-object-history-pages', async ({ ctx, studio }) => {
  const given = seeded(ctx, 'rq-hp');
  const api = await s3Api(studio);
  const bucket = await given.bucket(`${given.prefix}-h`);
  const key = 'often.txt';
  await given.versioning(bucket, 'Enabled');
  for (let from = 0; from < 101; from += 20)
    await Promise.all(
      Array.from({ length: Math.min(20, 101 - from) }, (_, n) => given.put(bucket, key, `body ${String(from + n)}`)),
    );
  const direct = (await given.versions(bucket)).versions.map((item) => item.VersionId);
  expect(direct.length, 'the emulator holds 101 versions').toBe(101);

  const first = await api.listObjectHistory(studio.endpoint, bucket, { maxKeys: 100, prefix: key }, studio.signal);
  expect(first.truncated, 'the first page is truncated').toBe(true);
  expect(first.nextKeyMarker, 'and gives a key marker').toBeTruthy();
  const second = await api.listObjectHistory(
    studio.endpoint,
    bucket,
    {
      maxKeys: 100,
      prefix: key,
      ...(first.nextKeyMarker === undefined ? {} : { keyMarker: first.nextKeyMarker }),
      ...(first.nextVersionIdMarker === undefined ? {} : { versionIdMarker: first.nextVersionIdMarker }),
    },
    studio.signal,
  );
  expect(
    { truncated: second.truncated, key: second.nextKeyMarker, version: second.nextVersionIdMarker },
    'no further markers',
  ).toEqual({ truncated: false, key: undefined, version: undefined });
  expect([...first.items, ...second.items].map((item) => item.versionId).sort(), 'the 101 versions, each once').toEqual(
    [...direct].sort(),
  );
});

test('studio.s3-request-version-of-a-suspended-bucket', async ({ ctx, studio }) => {
  const given = seeded(ctx, 'rq-sv');
  const api = await s3Api(studio);
  const bucket = await given.bucket(`${given.prefix}-s`);
  const at = studio.endpoint;
  const key = 'note.txt';
  await given.versioning(bucket, 'Enabled');
  await given.put(bucket, key, 'while enabled', { ContentType: 'text/plain' });
  await given.versioning(bucket, 'Suspended');
  await given.put(bucket, key, 'while suspended', { ContentType: 'text/plain' });
  const reported = (await given.versions(bucket)).versions.find((item) => item.IsLatest === true);
  expect(reported?.VersionId, 'the emulator reports a version id for the version written after').toBeTruthy();
  expect(reported?.ETag, 'and an ETag').toBeTruthy();

  const history = await api.listObjectHistory(at, bucket, { maxKeys: 100, prefix: key }, studio.signal);
  const after = history.items.find((item) => item.latest);
  expect({ versionId: after?.versionId, etag: after?.etag }, "the id and the ETag of the emulator's own list").toEqual({
    versionId: reported?.VersionId,
    etag: reported?.ETag,
  });
  const options = { sourceVersionId: after?.versionId as string, sourceETag: after?.etag as string };

  await api.copyObject(at, { bucket, key }, { bucket, key }, studio.signal, options);
  expect(text(await given.body(bucket, key)), "the emulator's latest version has those bytes").toBe('while suspended');

  // Its body is written again directly: the version no longer has the ETag the history gave.
  await given.put(bucket, key, 'a third body', { ContentType: 'text/plain' });
  const failure = await refused(
    'copyObject from the version with an ETag it no longer has',
    api.copyObject(at, { bucket, key }, { bucket, key }, studio.signal, options),
  );
  const code = await codeOf(
    'the same CopyObject asked directly',
    given.s3.copyObject({
      Bucket: bucket,
      Key: key,
      CopySource: `${bucket}/${key}?versionId=${encodeURIComponent(options.sourceVersionId)}`,
      CopySourceIfMatch: options.sourceETag,
    }),
  );
  expect(failure.code, 'the code read directly').toBe(code);
  expect(text(await given.body(bucket, key)), 'the body written directly is held').toBe('a third body');
});
