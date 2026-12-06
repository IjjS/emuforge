// Request checks of an ECR image's own page (issue 758, test-criteria/ecr.md, "Request checks"): `image-api.ts` (the
// image read by its digest, with its two readings of a refusal, and a tag removed, moved or the last), `manifest-api.ts`
// (the manifest as pushed, or refused) and `storage-class-api.ts` (archive and restore, with the actions each status
// allows).
//
// An image is pushed outside with a direct `PutImage`; a digest, a date, a size, a media type, a status, a manifest
// text and a failure's code and reason are read from the emulator in the run (`services/ecr/ecr-direct.ts`). A status
// is told by the words Studio shows for it (`WORDS`), never by the emulator's value.

import { EnvError } from './support/check';
import { expect, test } from './support/request-check';
import {
  given,
  imageApi,
  imageFormat,
  manifestApi,
  readUntil,
  reversed,
  storageClassApi,
  time,
  WORDS,
  type ImageRead,
  type ImageRow,
} from './services/ecr/ecr-requests';

/** The image of a read; the check fails when Studio found none. */
function found(read: ImageRead, what: string): ImageRow {
  if (read.kind !== 'found') throw new Error(`${what}: Studio read ${read.kind}`);
  return read.image;
}

test('studio.ecr-request-read-image', async ({ ctx, studio }) => {
  const g = given(ctx);
  const api = await imageApi(studio);
  const name = `${g.prefix}-ri`;
  await g.make(name);
  const digest = await g.layeredImage(name, 'b', 'a');

  const image = found(await api.readImage(studio.endpoint, name, digest, studio.signal), 'the image pushed');
  const direct = await g.imageOf(name, digest);
  if (direct === undefined) throw new EnvError(`a direct DescribeImages of ${name} lists no image ${digest}`);
  expect([...image.imageTags].sort(), 'the two tags pushed').toEqual(['a', 'b']);
  expect(
    {
      digest: image.imageDigest,
      tags: image.imageTags,
      pushed: time(image.imagePushedAt),
      size: image.imageSizeInBytes,
      manifestMediaType: image.imageManifestMediaType,
      artifactMediaType: image.artifactMediaType,
      status: image.imageStatus,
    },
    'the digest, tags, push date, size, media types and status the emulator reports for the digest',
  ).toEqual({
    digest,
    tags: direct.imageTags,
    pushed: time(direct.imagePushedAt),
    size: direct.imageSizeInBytes,
    manifestMediaType: direct.imageManifestMediaType,
    artifactMediaType: direct.artifactMediaType,
    status: { kind: 'known', value: direct.imageStatus },
  });
  expect(image.imagePushedAt, 'the push date is a date').toBeInstanceOf(Date);
  expect(
    (await imageFormat(studio)).imageStatusText(image.imageStatus.value ?? undefined),
    'the status is known as active',
  ).toBe(WORDS.active);
});

test('studio.ecr-request-read-image-not-held', async ({ ctx, studio }) => {
  const g = given(ctx);
  const api = await imageApi(studio);
  const name = `${g.prefix}-rin`;
  await g.make(name);
  const digest = await g.layeredImage(name, 'v1');
  const absent = reversed(digest);
  if ((await g.imageOf(name, absent)) !== undefined) throw new EnvError(`${name} holds an image ${absent}`);

  expect(
    await api.readImage(studio.endpoint, name, absent, studio.signal),
    'image not found, not a failure',
  ).toEqual({ kind: 'image-not-found' });
});

test('studio.ecr-request-read-image-repository-not-held', async ({ ctx, studio }) => {
  const g = given(ctx);
  const api = await imageApi(studio);
  const name = g.own(`${g.prefix}-rir`);
  if ((await g.names()).includes(name)) throw new EnvError(`the emulator holds a repository named ${name}`);
  const digest = `sha256:${'0123456789abcdef'.repeat(4)}`;

  expect(
    await api.readImage(studio.endpoint, name, digest, studio.signal),
    'repository not found, not a failure',
  ).toEqual({ kind: 'repository-not-found' });
});

test('studio.ecr-request-read-manifest', async ({ ctx, studio }) => {
  const g = given(ctx);
  const api = await manifestApi(studio);
  const name = `${g.prefix}-rm`;
  await g.make(name);
  const pushed = await g.layered(name, { tags: ['v1'], indent: 3 });
  expect(pushed.manifest, 'the manifest pushed is laid out with an indent of three spaces').toContain('\n   "');

  const read = await api.readManifest(studio.endpoint, name, pushed.digest, studio.signal);
  const direct = await g.manifestOf(name, pushed.digest);
  expect(direct.text, 'the emulator gives the manifest pushed when asked directly').toBe(pushed.manifest);
  if (direct.mediaType === undefined || direct.size === undefined) {
    throw new EnvError('a direct BatchGetImage gave no media type or no size for the image');
  }
  expect(read, 'the manifest pushed, character for character, with the media type and size the emulator reports').toEqual(
    { kind: 'manifest', text: pushed.manifest, mediaType: direct.mediaType, size: direct.size },
  );
});

test('studio.ecr-request-read-manifest-not-held', async ({ ctx, studio }) => {
  const g = given(ctx);
  const api = await manifestApi(studio);
  const name = `${g.prefix}-rmn`;
  await g.make(name);
  const absent = reversed(await g.layeredImage(name, 'v1'));
  const direct = (await g.manifestOf(name, absent)).failures[0];
  if (direct?.failureCode === undefined) {
    throw new EnvError(`a direct BatchGetImage of ${absent} gave no failure entry with a code`);
  }
  ctx.log(`the emulator answers BatchGetImage of a digest not held with the failure ${direct.failureCode}`);

  expect(
    await api.readManifest(studio.endpoint, name, absent, studio.signal),
    'refused, with the code and the reason the emulator gives for that digest when asked directly',
  ).toEqual({ kind: 'refused', code: direct.failureCode, reason: direct.failureReason });
});

test('studio.ecr-request-remove-tag', async ({ ctx, studio }) => {
  const g = given(ctx);
  const api = await imageApi(studio);
  const name = `${g.prefix}-rt`;
  await g.make(name);
  const digest = await g.layeredImage(name, 'one', 'two');

  expect(await api.removeTag(studio.endpoint, name, digest, 'two', studio.signal), 'removed').toEqual({
    kind: 'removed',
  });
  expect(
    (await g.images(name)).map((image) => [image.imageDigest, image.imageTags]),
    'the emulator reports the image under the same digest with the tag one only',
  ).toEqual([[digest, ['one']]]);
});

test('studio.ecr-request-remove-last-tag', async ({ ctx, studio }) => {
  const g = given(ctx);
  const api = await imageApi(studio);
  const name = `${g.prefix}-rl`;
  await g.make(name);
  const only = await g.layeredImage(name, 'only');
  const other = await g.layeredImage(name, 'other');

  expect(await api.removeTag(studio.endpoint, name, only, 'only', studio.signal), 'removed').toEqual({
    kind: 'removed',
  });
  expect(
    await api.readImage(studio.endpoint, name, only, studio.signal),
    'the read after it gives image not found',
  ).toEqual({ kind: 'image-not-found' });
  expect(
    (await g.images(name)).map((image) => [image.imageDigest, image.imageTags]),
    'the emulator reports no image with that digest, and the other image with its tag',
  ).toEqual([[other, ['other']]]);
});

test('studio.ecr-request-remove-tag-that-moved', async ({ ctx, studio }) => {
  const g = given(ctx);
  const api = await imageApi(studio);
  const name = `${g.prefix}-rv`;
  await g.make(name);
  const a = await g.layeredImage(name, 'moved');
  const b = await g.layeredImage(name, 'moved');
  const before = await g.images(name);
  const tagsOf = (digest: string) => before.find((image) => image.imageDigest === digest)?.imageTags ?? [];
  if (before.length !== 2 || tagsOf(a).length !== 0 || tagsOf(b).join() !== 'moved') {
    throw new EnvError('the tag moved did not move from the first image to the second');
  }

  // The calls to the emulator Studio sends are its POSTs to the engine; its session is read with a GET.
  const calls = () => studio.requests.filter((request) => request.method === 'POST').length;
  const sent = calls();
  expect(await api.removeTag(studio.endpoint, name, a, 'moved', studio.signal), 'moved, nothing removed').toEqual({
    kind: 'moved',
  });
  expect(calls() - sent, 'the read alone was sent, no delete').toBe(1);
  const after = await g.images(name);
  expect(
    after.map((image) => [image.imageDigest, image.imageTags ?? []]).sort(),
    'the emulator reports B with the tag moved and A still held',
  ).toEqual(
    [
      [a, []],
      [b, ['moved']],
    ].sort(),
  );
});

test('studio.ecr-request-archive-image', async ({ ctx, studio }) => {
  const g = given(ctx);
  const api = await imageApi(studio);
  const storage = await storageClassApi(studio);
  const words = await imageFormat(studio);
  const name = `${g.prefix}-sa`;
  await g.make(name);
  const digest = await g.layeredImage(name, 'keep');

  const before = found(await api.readImage(studio.endpoint, name, digest, studio.signal), 'the image pushed');
  expect(before.imageStatus.kind, 'its status is known').toBe('known');
  expect(storage.storageClassActions(before.imageStatus), 'it allows archive and not restore').toEqual({
    archive: true,
    restore: false,
  });
  expect(storage.isActivating(before.imageStatus), 'it is not activating').toBe(false);

  const answered = await storage.updateImageStorageClass(studio.endpoint, name, digest, 'ARCHIVE', studio.signal);
  expect(answered.kind, 'the change answers a known status').toBe('known');
  const after = found(await api.readImage(studio.endpoint, name, digest, studio.signal), 'the image archived');
  const direct = await g.imageOf(name, digest);
  expect(after.imageStatus, 'the status the emulator reports, known').toEqual({
    kind: 'known',
    value: direct?.imageStatus,
  });
  expect(words.imageStatusText(after.imageStatus.value ?? undefined), 'known as archived').toBe(WORDS.archived);
  expect(storage.storageClassActions(after.imageStatus), 'it allows restore and not archive').toEqual({
    archive: false,
    restore: true,
  });
  expect(after.lastArchivedAt, 'it has an archive date').toBeInstanceOf(Date);
  expect(time(after.lastArchivedAt), 'the archive date the emulator reports').toBe(time(direct?.lastArchivedAt));
  expect(direct?.imageTags, 'the emulator reports the image with the tag keep').toEqual(['keep']);
});

test('studio.ecr-request-restore-image', async ({ ctx, studio }) => {
  const g = given(ctx);
  const api = await imageApi(studio);
  const storage = await storageClassApi(studio);
  const words = await imageFormat(studio);
  const name = `${g.prefix}-ss`;
  await g.make(name);
  const digest = await g.layeredImage(name, 'keep');
  await g.archive(name, digest);

  const answered = await storage.updateImageStorageClass(studio.endpoint, name, digest, 'STANDARD', studio.signal);
  expect(answered.kind, 'the change answers a known status').toBe('known');
  expect(words.imageStatusText(answered.value ?? undefined), 'known as activating').toBe(WORDS.activating);
  expect(storage.isActivating(answered), 'activating').toBe(true);
  expect(storage.storageClassActions(answered), 'which allows neither action').toEqual({
    archive: false,
    restore: false,
  });

  const reads = await readUntil(
    'the image restored',
    async () => found(await api.readImage(studio.endpoint, name, digest, studio.signal), 'the image restoring'),
    (image) => !storage.isActivating(image.imageStatus),
  );
  for (const image of reads.slice(0, -1)) {
    expect(words.imageStatusText(image.imageStatus.value ?? undefined), 'each read before: activating').toBe(
      WORDS.activating,
    );
  }
  const last = reads.at(-1)!;
  const direct = await g.imageOf(name, digest);
  expect(last.imageStatus, 'the last: the status the emulator reports, known').toEqual({
    kind: 'known',
    value: direct?.imageStatus,
  });
  expect(words.imageStatusText(last.imageStatus.value ?? undefined), 'known as active').toBe(WORDS.active);
  expect(storage.storageClassActions(last.imageStatus), 'which allows archive').toEqual({
    archive: true,
    restore: false,
  });
  expect(last.lastActivatedAt, 'it has a restore date').toBeInstanceOf(Date);
  expect(time(last.lastActivatedAt), 'the restore date the emulator reports').toBe(time(direct?.lastActivatedAt));
  expect(direct?.imageTags, 'the emulator reports the image with the tag keep').toEqual(['keep']);
});
