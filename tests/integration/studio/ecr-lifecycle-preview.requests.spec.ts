// Request checks of the lifecycle policy preview (issue 757, test-criteria/ecr.md, "Request checks"): the start of a
// preview of the stored policy and of a text (`lifecycle-api.ts`), and `preview-api.ts`'s read of none, of a preview
// running, of its rows and summary with each known action, over its pages and under each choice.
//
// "A preview started outside" is a direct `StartLifecyclePolicyPreview` read directly until its status is no longer
// the one the start answered (`services/ecr/ecr-direct.ts`, a bound on the time, never its condition). A digest, a
// push time, a priority, an action, a storage class, a status and a count are read from the emulator in the run.

import { EnvError } from './support/check';
import { expect, test, type StudioCode } from './support/request-check';
import { waitFor } from './support/wait';
import {
  asJson,
  laidOut,
  LIFECYCLE_L,
  LIFECYCLE_T,
  LIFECYCLE_TWO_RULES,
  PREVIEW_BOUND_MS,
  type DirectPreview,
} from './services/ecr/ecr-direct';
import {
  given,
  lifecycleApi,
  pagesOf,
  previewApi,
  previewOf,
  time,
  type ImageChoice,
  type PreviewResult,
  type PreviewRow,
} from './services/ecr/ecr-requests';

/** What a row is compared by: its digest, its tags (none for an untagged image), its push time and its priority. */
const studioRow = (row: PreviewRow) => ({
  digest: row.imageDigest,
  tags: row.imageTags,
  pushed: time(row.imagePushedAt),
  priority: row.appliedRulePriority,
});
const directRows = (read: DirectPreview) =>
  (read.previewResults ?? []).map((row) => ({
    digest: row.imageDigest,
    tags: row.imageTags ?? [],
    pushed: time(row.imagePushedAt),
    priority: row.appliedRulePriority,
  }));

/** Studio's read of the preview of `name` under `choice`, from the page of `token`. */
async function read(studio: StudioCode, name: string, choice: ImageChoice, token?: string): Promise<PreviewResult> {
  const api = await previewApi(studio);
  return previewOf(
    await api.readLifecyclePolicyPreview(studio.endpoint, name, { choice, token }, studio.signal),
    `readLifecyclePolicyPreview of ${name}, ${choice}`,
  );
}

/** A repository `name` made outside with `untagged` images pushed with no tag and one image for each of `tags`. */
async function withImages(g: ReturnType<typeof given>, name: string, untagged: number, ...tags: string[]) {
  await g.make(name);
  for (let n = 0; n < untagged; n++) await g.image(name);
  for (const tag of tags) await g.image(name, tag);
}

test('studio.ecr-request-start-preview-of-stored-policy', async ({ ctx, studio }) => {
  const g = given(ctx);
  const api = await lifecycleApi(studio);
  const name = `${g.prefix}-ps`;
  await withImages(g, name, 2);
  await g.putLifecyclePolicy(name, LIFECYCLE_L);
  const stored = await g.lifecyclePolicy(name);

  const started = await api.startLifecyclePolicyPreview(studio.endpoint, name, undefined, studio.signal);
  const preview = await g.settledPreview(name, started.value);
  expect(asJson(preview.lifecyclePolicyText), 'the preview ran with the stored policy').toEqual(asJson(stored));
  expect(await g.lifecyclePolicy(name), 'the stored policy is unchanged').toEqual(stored);
});

test('studio.ecr-request-start-preview-of-text', async ({ ctx, studio }) => {
  const g = given(ctx);
  const api = await lifecycleApi(studio);
  const name = `${g.prefix}-pt`;
  await withImages(g, name, 2);
  await g.putLifecyclePolicy(name, LIFECYCLE_L);
  const stored = await g.lifecyclePolicy(name);

  const started = await api.startLifecyclePolicyPreview(studio.endpoint, name, laidOut(LIFECYCLE_T), studio.signal);
  const preview = await g.settledPreview(name, started.value);
  expect(asJson(preview.lifecyclePolicyText), 'the preview ran with a text equal as JSON to T').toEqual(
    asJson(LIFECYCLE_T),
  );
  expect(await g.lifecyclePolicy(name), 'the stored policy is unchanged').toEqual(stored);
  expect(asJson(stored), 'and is L').toEqual(asJson(LIFECYCLE_L));
});

test('studio.ecr-request-read-preview-none', async ({ ctx, studio }) => {
  const g = given(ctx);
  const api = await previewApi(studio);
  const name = `${g.prefix}-pn`;
  await g.make(name);

  expect(
    await api.readLifecyclePolicyPreview(studio.endpoint, name, { choice: 'all' }, studio.signal),
    '"none", not a failure',
  ).toEqual({ kind: 'none' });
});

test('studio.ecr-request-read-preview-running', async ({ ctx, studio }) => {
  const g = given(ctx);
  const lifecycle = await lifecycleApi(studio);
  const api = await previewApi(studio);
  const name = `${g.prefix}-pr`;
  await withImages(g, name, 2);
  await g.putLifecyclePolicy(name, LIFECYCLE_L);

  const started = await lifecycle.startLifecyclePolicyPreview(studio.endpoint, name, undefined, studio.signal);
  expect(api.isPreviewRunning(started), `isPreviewRunning of the start's answer ${JSON.stringify(started)}`).toBe(true);

  const whileRunning: PreviewResult[] = [];
  const last = await waitFor(PREVIEW_BOUND_MS, async () => {
    const result = await read(studio, name, 'all');
    if (!api.isPreviewRunning(result.status)) return result;
    whileRunning.push(result);
    return undefined;
  });
  if (last === undefined) throw new EnvError(`the preview of ${name} ran for ${String(PREVIEW_BOUND_MS)} ms`);
  ctx.log(`${String(whileRunning.length)} reads while the preview ran`);
  const direct = await g.previewPage(name);
  expect(last.status, 'the last status is a known value, the one the emulator reports').toEqual({
    kind: 'known',
    value: direct.status,
  });
  expect(api.isPreviewRunning(last.status), 'isPreviewRunning of it').toBe(false);
  expect(
    whileRunning.map((result) => ({ rows: result.rows, summary: result.summary })),
    'each read while running had no rows and no summary',
  ).toEqual(whileRunning.map(() => ({ rows: [], summary: undefined })));
});

test('studio.ecr-request-read-preview-expire', async ({ ctx, studio }) => {
  const g = given(ctx);
  const name = `${g.prefix}-pe`;
  await withImages(g, name, 3, 'v1');
  await g.putLifecyclePolicy(name, LIFECYCLE_L);
  const direct = await g.preview(name);
  const rows = direct.previewResults ?? [];
  if (rows.length === 0) throw new EnvError(`the preview of ${name} has no row`);

  const result = await read(studio, name, 'all');
  expect(result.rows.map(studioRow), "the emulator's rows, in its order").toEqual(directRows(direct));
  expect(
    result.rows.map((row) => ({ action: row.action, storageClass: row.storageClass })),
    'each action the known value expire and each storage class a known value',
  ).toEqual(
    rows.map((row) => ({
      action: { kind: 'known', value: row.action?.type },
      storageClass: { kind: 'known', value: row.storageClass },
    })),
  );
  expect(result.summary?.expiringImageTotalCount, "the count of images that would expire, the emulator's").toBe(
    direct.summary?.expiringImageTotalCount,
  );
});

test('studio.ecr-request-read-preview-transition', async ({ ctx, studio }) => {
  const g = given(ctx);
  const name = `${g.prefix}-pa`;
  await withImages(g, name, 3);
  await g.putLifecyclePolicy(name, LIFECYCLE_T);
  const direct = await g.preview(name);
  const rows = direct.previewResults ?? [];
  if (rows.length === 0) throw new EnvError(`the preview of ${name} has no row`);
  const transitions = direct.summary?.transitioningImageTotalCounts ?? [];

  const result = await read(studio, name, 'all');
  expect(result.rows.map(studioRow), "the emulator's rows, in its order").toEqual(directRows(direct));
  expect(
    result.rows.map((row) => ({ action: row.action, storageClass: row.storageClass })),
    'each action the known value transition to archive and each storage class a known value',
  ).toEqual(
    rows.map((row) => ({
      action: { kind: 'known', value: row.action?.type },
      storageClass: { kind: 'known', value: row.storageClass },
    })),
  );
  expect(transitions.length, 'the emulator reports one transition entry').toBe(1);
  expect(
    result.summary?.transitioningImageTotalCounts,
    "one transition entry, its storage class the known value archive and its count the emulator's",
  ).toEqual(
    transitions.map((entry) => ({
      targetStorageClass: { kind: 'known', value: entry.targetStorageClass },
      imageTotalCount: entry.imageTotalCount,
    })),
  );
});

test('studio.ecr-request-read-preview-next-page', async ({ ctx, studio }) => {
  const g = given(ctx);
  const name = `${g.prefix}-pp`;
  await withImages(g, name, 27);
  await g.putLifecyclePolicy(name, LIFECYCLE_L);
  await g.preview(name);

  for (const choice of ['all', 'untagged'] as const) {
    const pages = await pagesOf(async (token) => {
      const result = await read(studio, name, choice, token);
      return { items: result.rows, next: result.next };
    });
    expect(
      pages.map((page) => [page.items.length, page.next !== undefined]),
      `${choice}: the first page has 25 rows and a token, the second the row left and no token`,
    ).toEqual([
      [25, true],
      [1, false],
    ]);
    const direct = await g.previewPage(name, choice === 'all' ? undefined : { tagStatus: 'UNTAGGED' });
    const digests = pages.flatMap((page) => page.items.map((row) => row.imageDigest));
    expect(new Set(digests).size, `${choice}: each row once`).toBe(digests.length);
    expect(
      pages.flatMap((page) => page.items.map(studioRow)),
      `${choice}: together the emulator's rows in the order it gives them in one page`,
    ).toEqual(directRows(direct));
  }
});

test('studio.ecr-request-read-preview-by-tag-status', async ({ ctx, studio }) => {
  const g = given(ctx);
  const name = `${g.prefix}-pf`;
  await withImages(g, name, 3, 'v1', 'v2', 'v3');
  await g.putLifecyclePolicy(name, LIFECYCLE_TWO_RULES);
  await g.preview(name);
  const all = await read(studio, name, 'all');

  const tagged = await read(studio, name, 'tagged');
  const taggedDirect = await g.previewPage(name, { tagStatus: 'TAGGED' });
  expect(tagged.rows.map(studioRow), "tagged: the emulator's rows under the filter tagged").toEqual(
    directRows(taggedDirect),
  );
  expect(tagged.rows.length, 'tagged: some rows').toBeGreaterThan(0);
  expect(
    tagged.rows.filter((row) => row.imageTags.length === 0).map((row) => row.imageDigest),
    'tagged: each row with tags',
  ).toEqual([]);
  expect(tagged.summary, 'tagged: the summary is the same as under all images').toEqual(all.summary);

  const untagged = await read(studio, name, 'untagged');
  const untaggedDirect = await g.previewPage(name, { tagStatus: 'UNTAGGED' });
  expect(untagged.rows.map(studioRow), "untagged: the emulator's rows under the filter untagged").toEqual(
    directRows(untaggedDirect),
  );
  expect(untagged.rows.length, 'untagged: some rows').toBeGreaterThan(0);
  expect(
    untagged.rows.filter((row) => row.imageTags.length > 0).map((row) => row.imageDigest),
    'untagged: no row with tags',
  ).toEqual([]);
});
