// The core scenarios of an ECR image's own page in the built app, in front of a real engine and the run's emulator
// (issue 758, test-criteria/ecr.md, "Browser checks"): an image pushed outside is read from its row on the
// repository's page, its details and its manifest as the emulator reports them; and its tags are removed, the last
// with the image, each ending with what the emulator reports.
//
// A digest, a size, a media type, a status and a manifest text are read from the emulator in the run. Words, readers
// and addresses: `services/ecr/ecr.ts`; direct calls and cleanup: `services/ecr/ecr-direct.ts`. The scan, the storage
// class, the referrers and the image's signing and replication are held by the `ecr-image*.requests.spec.ts` files.

import { expect, startStack, test } from './support';
import { ACTION, addressOf, heading } from './support/frame';
import { seeded } from './services/ecr/ecr-direct';
import {
  CONFIRM_DELETE,
  confirmField,
  DETAILS,
  dialogOf,
  digestLink,
  expectRows,
  expectSuccess,
  expectValues,
  imagePath,
  imageSizeText,
  MANIFEST,
  manifestShown,
  open,
  READ_BOUND_MS,
  REMOVE_TAG,
  repositoryPath,
  rowButton,
  sectionOf,
  statusText,
  tableOf,
  TAGS,
} from './services/ecr/ecr';

test('studio.ecr-image-made-outside-is-read-from-its-row', async ({ ctx, page }) => {
  const stack = await startStack(ctx);
  const g = seeded(ctx, stack.emulatorPort);
  const name = `${g.prefix}-ir`;
  await g.make(name);
  const pushed = await g.layered(name, { tags: ['one', 'two'] });
  const { digest } = pushed;
  const held = (await g.images(name)).map((image) => [image.imageDigest, [...(image.imageTags ?? [])].sort()]);
  expect(held, 'the emulator reports the one image pushed, with the tags one and two').toEqual([
    [digest, ['one', 'two']],
  ]);
  const main = page.getByRole('main');

  await open(page, repositoryPath(name), name);
  await digestLink(main, digest).click(ACTION);
  await expect(page).toHaveURL(addressOf(imagePath(name, digest)));
  await expect(heading(page, digest), "the image's page, the digest its heading").toBeVisible({
    timeout: READ_BOUND_MS,
  });

  const direct = await g.imageOf(name, digest);
  await expectValues(
    sectionOf(main, DETAILS),
    {
      Digest: digest,
      Tags: (direct?.imageTags ?? []).join(' '),
      Size: imageSizeText(direct?.imageSizeInBytes),
      'Manifest media type': String(direct?.imageManifestMediaType),
      Status: statusText(direct?.imageStatus),
    },
    'the digest, the tags, the size, the manifest media type and the status the emulator reports for the digest',
  );

  const manifest = await g.manifestOf(name, digest);
  expect(manifest.text, 'the emulator gives the manifest pushed when asked directly').toBe(pushed.manifest);
  const section = sectionOf(main, MANIFEST);
  await expect
    .poll(() => manifestShown(section), { message: 'the manifest pushed, character for character', timeout: READ_BOUND_MS })
    .toBe(pushed.manifest);
  await expectValues(section, { 'Media type': String(manifest.mediaType) }, 'with its media type');

  expect(
    (await g.images(name)).map((image) => [image.imageDigest, [...(image.imageTags ?? [])].sort()]),
    'the emulator reports the same one image with the same two tags',
  ).toEqual(held);
});

test('studio.ecr-remove-tags-from-an-image', async ({ ctx, page }) => {
  const stack = await startStack(ctx);
  const g = seeded(ctx, stack.emulatorPort);
  const name = `${g.prefix}-it`;
  await g.make(name);
  const digest = await g.layeredImage(name, 'one', 'two');
  const pushedTags = (await g.imageOf(name, digest))?.imageTags ?? [];
  expect([...pushedTags].sort(), 'the emulator reports the tags one and two').toEqual(['one', 'two']);
  const main = page.getByRole('main');
  const tags = tableOf(main, TAGS);
  const dialog = dialogOf(page);

  await open(page, imagePath(name, digest), digest);
  await expectRows(
    tags,
    pushedTags.map((tag) => ({ Tag: tag })),
    'the two tags, in the order the emulator reports them',
  );
  await (await rowButton(tags, 'Tag', 'two', `${REMOVE_TAG} two`)).click(ACTION);
  await expect(dialog.header, "the dialog's title").toHaveText('Remove tag two?');
  await expect(dialog.content, 'the image keeps its other tags').toContainText('The image keeps its other tags.');
  await expect(dialog.content.getByRole('textbox'), 'no word is asked for').toHaveCount(0);
  await dialog.action(REMOVE_TAG).click(ACTION);
  await expect(dialog.modal, 'the dialog closes').toHaveCount(0, { timeout: READ_BOUND_MS });
  await expectSuccess(page, 'Tag two removed.');
  await expectRows(tags, [{ Tag: 'one' }], 'the tag one alone');
  expect(
    (await g.images(name)).map((image) => [image.imageDigest, image.imageTags]),
    'the emulator reports the image under the same digest with the tag one only',
  ).toEqual([[digest, ['one']]]);

  await (await rowButton(tags, 'Tag', 'one', `${REMOVE_TAG} one`)).click(ACTION);
  await expect(dialog.header, "the dialog's title").toHaveText('Remove tag one?');
  await expect(dialog.content, 'the image is deleted with it').toContainText(
    "It is the image's only tag, so the image is deleted with it.",
  );
  await confirmField(page, CONFIRM_DELETE).fill('delete', ACTION);
  await dialog.action(REMOVE_TAG).click(ACTION);
  await expect(page, "the repository's page opens").toHaveURL(addressOf(repositoryPath(name)), {
    timeout: READ_BOUND_MS,
  });
  await expect(heading(page, name)).toBeVisible({ timeout: READ_BOUND_MS });
  await expectSuccess(page, 'Tag one removed. The image had no other tag and was deleted.');
  expect(await g.imageOf(name, digest), `the emulator reports no image ${digest} in ${name}`).toBeUndefined();
});
