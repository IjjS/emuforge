// Request checks of ECR's images (issue 74, test-criteria/ecr.md, "Request checks"): `images-api.ts`, the list of a
// repository's images under each choice and over its pages, and the delete of one with its two readings of
// `BatchDeleteImage`'s answer (deleted, or refused with the failure entry's code and reason).
//
// An image is pushed outside with a direct `PutImage`; a digest, a push time, a size, a media type, a status, a
// failure's code and reason are read from the emulator in the run (`services/ecr/ecr-direct.ts`).

import { EnvError } from './support/check';
import { expect, test } from './support/request-check';
import { given, imagesApi, pagesOf, time } from './services/ecr/ecr-requests';

test('studio.ecr-request-list-images', async ({ ctx, studio }) => {
  const g = given(ctx);
  const api = await imagesApi(studio);
  const name = `${g.prefix}-im`;
  await g.make(name);
  const layered = await g.layeredImage(name, 'v1', 'latest');
  const untagged = await g.image(name);
  const archived = await g.image(name, 'old');
  await g.archive(name, archived);
  const direct = await g.images(name);
  const directOf = (digest: string) => direct.find((image) => image.imageDigest === digest);
  if (directOf(archived)?.imageStatus === directOf(layered)?.imageStatus) {
    throw new EnvError('the emulator reports the archived image with the status of the one left as pushed');
  }

  const page = await api.listImages(studio.endpoint, name, 'all', undefined, studio.signal);
  expect(page.next, 'the three are one page').toBeUndefined();
  expect(
    page.items.map((image) => image.imageDigest),
    'the three images in the order the emulator reports them',
  ).toEqual(direct.map((image) => image.imageDigest));
  expect([...page.items.map((image) => image.imageDigest)].sort(), 'the three pushed').toEqual(
    [layered, untagged, archived].sort(),
  );

  const first = page.items[0]!;
  const firstDirect = direct[0]!;
  expect(first.imageDigest, 'the first is the image with a configuration and a layer').toBe(layered);
  expect([...first.imageTags].sort(), 'it has both tags').toEqual(['latest', 'v1']);
  expect(first.imageTags, 'as the emulator reports them').toEqual(firstDirect.imageTags);
  expect({
    pushed: time(first.imagePushedAt),
    size: first.imageSizeInBytes,
    media: first.imageManifestMediaType,
  }).toEqual({
    pushed: time(firstDirect.imagePushedAt),
    size: firstDirect.imageSizeInBytes,
    media: firstDirect.imageManifestMediaType,
  });
  expect(first.imagePushedAt, 'the push time is a date').toBeInstanceOf(Date);
  expect(typeof first.imageSizeInBytes, 'the emulator reports a size for it').toBe('number');
  expect(first.imageManifestMediaType, 'and a manifest media type').toBeTruthy();

  expect(page.items.find((image) => image.imageDigest === untagged)?.imageTags, 'the untagged one has no tags').toEqual(
    [],
  );
  expect(
    page.items.find((image) => image.imageDigest === archived)?.imageStatus,
    'the archived one has the status the emulator reports for it',
  ).toBe(directOf(archived)?.imageStatus);
});

test('studio.ecr-request-list-images-by-tag-status', async ({ ctx, studio }) => {
  const g = given(ctx);
  const api = await imagesApi(studio);
  const name = `${g.prefix}-ts`;
  await g.make(name);
  const tagged = await g.image(name, 't');
  const untagged = await g.image(name);

  const digests = async (choice: 'tagged' | 'untagged') =>
    (await api.listImages(studio.endpoint, name, choice, undefined, studio.signal)).items.map((image) => [
      image.imageDigest,
      image.imageTags,
    ]);
  expect(await digests('tagged'), 'the image tagged t alone').toEqual([[tagged, ['t']]]);
  expect(await digests('untagged'), 'the untagged image alone').toEqual([[untagged, []]]);
});

test('studio.ecr-request-list-images-next-page', async ({ ctx, studio }) => {
  const g = given(ctx);
  const api = await imagesApi(studio);
  const name = `${g.prefix}-ip`;
  await g.make(name);
  for (let n = 0; n < 26; n++) await g.image(name, `t${String(n).padStart(2, '0')}`);

  const pages = await pagesOf((token) => api.listImages(studio.endpoint, name, 'all', token, studio.signal));
  expect(
    pages.map((page) => [page.items.length, page.next !== undefined]),
    'the first page has 25 images and a token, the second the one left and no token',
  ).toEqual([
    [25, true],
    [1, false],
  ]);
  const direct = await g.images(name);
  expect(
    pages.flatMap((page) => page.items.map((image) => [image.imageDigest, image.imageTags])),
    'together the 26 in the order the emulator reports',
  ).toEqual(direct.map((image) => [image.imageDigest, image.imageTags ?? []]));
  expect(direct.length, 'the emulator reports the 26').toBe(26);
});

test('studio.ecr-request-delete-image', async ({ ctx, studio }) => {
  const g = given(ctx);
  const api = await imagesApi(studio);
  const name = `${g.prefix}-di`;
  await g.make(name);
  const both = await g.image(name, 'a', 'b');
  const kept = await g.image(name, 'c');

  expect(await api.deleteImage(studio.endpoint, name, both, studio.signal), '"deleted"').toEqual({ kind: 'deleted' });
  expect(
    (await g.images(name)).map((image) => [image.imageDigest, image.imageTags]),
    'the emulator reports the image tagged c alone',
  ).toEqual([[kept, ['c']]]);
});

test('studio.ecr-request-delete-image-not-held', async ({ ctx, studio }) => {
  const g = given(ctx);
  const api = await imagesApi(studio);
  const name = `${g.prefix}-dn`;
  await g.make(name);
  const gone = await g.image(name, 'v1');
  const first = await g.deleteImage(name, gone);
  if (!first.deleted.includes(gone)) throw new EnvError('a direct BatchDeleteImage did not delete the image');
  const again = (await g.deleteImage(name, gone)).failures[0];
  if (again?.failureCode === undefined) {
    throw new EnvError('a direct BatchDeleteImage of an image gone gave no failure entry with a code');
  }
  ctx.log(`the emulator answers BatchDeleteImage of an image gone with the failure ${again.failureCode}`);

  expect(
    await api.deleteImage(studio.endpoint, name, gone, studio.signal),
    '"refused", with the code and the reason the emulator gives when asked directly the same way',
  ).toEqual({ kind: 'refused', code: again.failureCode, reason: again.failureReason });
});
