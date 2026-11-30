// The Upload page and "Create folder" (issue 480, task 3) in the built app served by `bun run serve`, in front of a
// real engine and the run's emulator (test-criteria.md, Integration): files are put in a folder, one `PutObject` up
// to 8 MiB and in parts above; the emulator's refusal is shown; "Create folder" puts the empty object of a new folder
// and refuses one that already exists.
//
// `studio.s3-upload-puts-files-in-a-folder`.
// (Issue 731 removed the file's other checks: request checks and unit tests hold what they held.)
// (`studio.s3-upload-in-parts-aborts-on-refusal` was removed by issue 721, requirement R4: the emulator refuses no
// part for a bucket's size any more.)
//
// "The test's client" is the check's own signed requests to the emulator. Every bucket carries the check's prefix
// `<p>`. The files are given to the page's picker from memory. Words, parts and the direct calls of a refusal:
// `services/s3/s3-upload.ts`; the object calls: `services/s3/s3-object-page.ts`; the Objects tab:
// `services/s3/s3-objects.ts`; `Seeded`: `services/s3/s3.ts`.

import { expect, startStack, test } from './support';
import { ACTION, addressOf } from './support/frame';
import { Lines } from './support/lines';
import { checkPrefix } from './support/service-screens';
import { Seeded } from './services/s3/s3';
import { flashTexts, openObjectsTab } from './services/s3/s3-bucket-page';
import { getObjectDirect, headObjectDirect } from './services/s3/s3-object-page';
import { expectKeys, objectsAddress, objectsTab } from './services/s3/s3-objects';
import {
  addFiles,
  createFolder,
  fileRows,
  MIB,
  randomFile,
  uploadAddress,
  uploadedText,
  uploadLink,
  uploadPage,
} from './services/s3/s3-upload';

test('studio.s3-upload-puts-files-in-a-folder', async ({ ctx, page }) => {
  test.setTimeout(180_000);
  const stack = await startStack(ctx);
  const port = stack.emulatorPort;
  const lines = new Lines(ctx);
  const p = checkPrefix(ctx, 'upload-put');
  const name = `${p}-up`;
  const seeded = new Seeded(ctx, port, { listed: true });
  await seeded.bucket(name);
  const note = { name: 'note.txt', mimeType: 'text/plain', buffer: Buffer.from('twenty bytes of text') };
  const blob = randomFile('blob.bin', 20 * MIB);
  expect(note.buffer.length, 'note.txt holds 20 bytes').toBe(20);

  await lines.line(
    'From the Objects tab at `logs/` (made by "Create folder"), "Upload", add both, "Upload" → each row reads "Uploaded" and the page says "Uploaded 2 of 2 files."; the emulator holds `logs/note.txt` (`text/plain`, 20 bytes) and `logs/blob.bin` (20971520 bytes, an ETag ending in `-3`), and `GetObject` of each returns the file\'s bytes; "Go to `<p>-up`" → the tab at `logs/` lists both',
    async () => {
      await openObjectsTab(page, name);
      const folder = createFolder(page);
      await folder.open.click(ACTION);
      await folder.name.fill('logs');
      await folder.create.click(ACTION);
      await expectKeys(page, ['logs/'], 'the folder made');
      await objectsTab(page).keyLink('logs/').click(ACTION);
      await expect(page).toHaveURL(addressOf(objectsAddress(name, 'logs/')));
      await uploadLink(page).click(ACTION);
      await expect(page).toHaveURL(addressOf(uploadAddress(name, 'logs/')));
      await addFiles(page, [note, blob]);
      await uploadPage(page).upload.click(ACTION);
      await expect
        .poll(() => fileRows(page), { message: 'the rows', timeout: 60_000 })
        .toEqual([
          { name: 'note.txt', status: 'Uploaded' },
          { name: 'blob.bin', status: 'Uploaded' },
        ]);
      await expect.poll(() => flashTexts(page), { message: 'the flash', ...ACTION }).toContain(uploadedText(2, 2));

      const noteHead = await headObjectDirect(ctx, port, name, 'logs/note.txt');
      const blobHead = await headObjectDirect(ctx, port, name, 'logs/blob.bin');
      ctx.log(`direct HeadObject: ${JSON.stringify({ noteHead, blobHead })}`);
      expect(noteHead['content-type'], 'logs/note.txt: its type').toBe('text/plain');
      expect(noteHead['content-length'], 'logs/note.txt: its size').toBe('20');
      expect(blobHead['content-length'], 'logs/blob.bin: its size').toBe('20971520');
      expect(blobHead.etag, 'logs/blob.bin: an ETag of three parts').toMatch(/-3"?$/);
      expect((await getObjectDirect(ctx, port, name, 'logs/note.txt')).equals(note.buffer), 'note.txt bytes').toBe(
        true,
      );
      expect((await getObjectDirect(ctx, port, name, 'logs/blob.bin')).equals(blob.buffer), 'blob.bin bytes').toBe(
        true,
      );

      await uploadPage(page).goTo(name).click(ACTION);
      await expect(page).toHaveURL(addressOf(objectsAddress(name, 'logs/')));
      await expectKeys(page, ['blob.bin', 'note.txt'], 'the tab at logs/');
    },
  );

  lines.end();
});
