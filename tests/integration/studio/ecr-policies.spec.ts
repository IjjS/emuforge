// ECR's policies in the built app, in front of a real engine and the run's emulator (issue 757, test-criteria/ecr.md,
// "Browser checks"): a repository policy made outside is read, changed and deleted; a lifecycle policy made outside
// is read and previewed; a lifecycle policy is written, previewed as a text, saved and deleted. Each ends with what
// the emulator reports.
//
// The repository's page (S3) is opened by its address, the two forms (S5, S6) by S3's actions. A policy text, a
// digest and a count are read from the emulator in the run; "a preview no longer running" is what the preview part
// shows, never a time. Words, readers and addresses: `services/ecr/ecr.ts`; direct calls, the texts `P`, `L`, `T`
// and cleanup: `services/ecr/ecr-direct.ts`. Every other request of the policies is held by the
// `ecr-repository-policy`, `ecr-lifecycle-policy` and `ecr-lifecycle-preview` request checks.

import { isDeepStrictEqual } from 'node:util';

import { expect, startStack, test } from './support';
import { ACTION, addressOf, heading } from './support/frame';
import {
  asJson,
  laidOut,
  LIFECYCLE_L,
  LIFECYCLE_T,
  POLICY_P,
  POLICY_P_CHANGED,
  seeded,
} from './services/ecr/ecr-direct';
import {
  action,
  button,
  CONFIRM_DELETE,
  confirmField,
  DELETE,
  dialogOf,
  EDIT_LIFECYCLE_POLICY_H1,
  EDIT_REPOSITORY_POLICY_H1,
  expectPolicyShown,
  expectRows,
  expectSuccess,
  FORCE,
  LAST_PREVIEW_RUN,
  LIFECYCLE_POLICY,
  LIFECYCLE_POLICY_DOCUMENT,
  lifecyclePolicyPath,
  open,
  POLICY_DOCUMENT,
  PREVIEW,
  PREVIEW_PART,
  previewTable,
  READ_BOUND_MS,
  REPOSITORY_POLICY,
  repositoryPath,
  repositoryPolicyPath,
  SAVE,
  sectionOf,
} from './services/ecr/ecr';

/** Whether two texts are equal as JSON; a text that does not parse is equal to none. */
function sameJson(shown: string, text: string): boolean {
  try {
    return isDeepStrictEqual(JSON.parse(shown), JSON.parse(text));
  } catch {
    return false;
  }
}

test('studio.ecr-repository-policy-made-outside-is-read-changed-and-deleted', async ({ ctx, page }) => {
  const stack = await startStack(ctx);
  const g = seeded(ctx, stack.emulatorPort);
  const name = `${g.prefix}-rp`;
  await g.make(name);
  await g.setRepositoryPolicy(name, POLICY_P);
  const stored = await g.repositoryPolicy(name);
  if (stored === undefined) throw new Error(`the emulator reports no repository policy for ${name}`);
  const main = page.getByRole('main');
  const section = sectionOf(main, REPOSITORY_POLICY);
  const lines = (text: string) => text.split('\n');

  await open(page, repositoryPath(name), name);
  await expectPolicyShown(
    section,
    (text) => isDeepStrictEqual(lines(text), lines(stored)),
    '"Repository policy" shows, line for line, the text the emulator reports',
  );

  await action(section, 'Edit repository policy').click(ACTION);
  await expect(page).toHaveURL(addressOf(repositoryPolicyPath(name)));
  await expect(heading(page, EDIT_REPOSITORY_POLICY_H1)).toBeVisible();
  const field = main.getByRole('textbox', { name: POLICY_DOCUMENT, exact: true });
  await expect(field, '"Policy document" holds the text the emulator reports').toHaveValue(stored, {
    timeout: READ_BOUND_MS,
  });
  await expect(main.getByRole('checkbox', { name: FORCE, exact: true }), `"${FORCE}" is off`).not.toBeChecked();

  const entered = laidOut(POLICY_P_CHANGED);
  await field.fill(entered, ACTION);
  await button(main, SAVE).click(ACTION);
  await expect(page).toHaveURL(addressOf(repositoryPath(name)), { timeout: READ_BOUND_MS });
  await expect(heading(page, name)).toBeVisible();
  await expectSuccess(page, `Repository policy of ${name} saved.`);
  const changed = await g.repositoryPolicy(name);
  expect(asJson(changed), 'the emulator reports a policy equal as JSON to the one entered').toEqual(asJson(entered));
  await expectPolicyShown(
    section,
    (text) => text === changed,
    '"Repository policy" shows the text the emulator now reports',
  );

  await button(section, 'Delete repository policy').click(ACTION);
  const dialog = dialogOf(page);
  await confirmField(page, CONFIRM_DELETE).fill('delete', ACTION);
  await dialog.action(DELETE).click(ACTION);
  await expect(dialog.modal, 'the dialog closes').toHaveCount(0, { timeout: READ_BOUND_MS });
  await expectSuccess(page, `Repository policy of ${name} deleted.`);
  await expect(section.getByText('No repository policy', { exact: true }), '"No repository policy"').toBeVisible({
    timeout: READ_BOUND_MS,
  });
  expect(await g.repositoryPolicy(name), `the emulator reports no repository policy for ${name}`).toBeUndefined();
});

test('studio.ecr-lifecycle-policy-made-outside-is-read-and-previewed', async ({ ctx, page }) => {
  const stack = await startStack(ctx);
  const g = seeded(ctx, stack.emulatorPort);
  const name = `${g.prefix}-lp`;
  await g.make(name);
  for (let n = 0; n < 3; n++) await g.image(name);
  await g.image(name, 'keep');
  await g.putLifecyclePolicy(name, LIFECYCLE_L);
  const stored = await g.lifecyclePolicy(name);
  if (stored === undefined) throw new Error(`the emulator reports no lifecycle policy for ${name}`);
  const images = (await g.images(name)).map((image) => [image.imageDigest, image.imageTags ?? []]);
  expect(images.length, 'the emulator reports the four images pushed').toBe(4);
  const main = page.getByRole('main');
  const section = sectionOf(main, LIFECYCLE_POLICY);
  const part = sectionOf(main, PREVIEW_PART);

  await open(page, repositoryPath(name), name);
  await expectPolicyShown(
    section,
    (text) => text.split('\n').length > 1 && sameJson(text, stored),
    '"Lifecycle policy" shows a text on more than one line, equal as JSON to the one the emulator reports',
  );
  await expect(part.getByText('No preview', { exact: true }), '"Lifecycle policy preview" shows "No preview"').toBeVisible(
    { timeout: READ_BOUND_MS },
  );

  await button(section, 'Preview lifecycle policy').click(ACTION);
  await expectSuccess(page, `Preview of ${name} started.`);
  await expect(part.getByText(LAST_PREVIEW_RUN, { exact: true }), 'the status of a preview no longer running').toBeVisible(
    { timeout: READ_BOUND_MS },
  );
  const direct = await g.previewPage(name);
  const rows = direct.previewResults ?? [];
  expect(rows.length, 'the emulator reports rows of the preview').toBeGreaterThan(0);
  await expectRows(
    previewTable(part),
    rows.map((row) => ({ Digest: String(row.imageDigest), Tags: 'Untagged', Action: 'Expire' })),
    'the digests the emulator reports for the preview, in its order, each "Untagged" and "Expire"',
  );
  await expect(
    part.getByText(`Images that would expire: ${String(direct.summary?.expiringImageTotalCount)}`, { exact: true }),
    'the count of images that would expire, the emulator reports',
  ).toBeVisible();

  expect(
    (await g.images(name)).map((image) => [image.imageDigest, image.imageTags ?? []]),
    'the emulator reports the same four images',
  ).toEqual(images);
  expect(await g.lifecyclePolicy(name), 'and the lifecycle policy L, unchanged').toEqual(stored);
});

test('studio.ecr-edit-and-preview-lifecycle-policy', async ({ ctx, page }) => {
  const stack = await startStack(ctx);
  const g = seeded(ctx, stack.emulatorPort);
  const name = `${g.prefix}-le`;
  await g.make(name);
  for (let n = 0; n < 3; n++) await g.image(name);
  const main = page.getByRole('main');
  const section = sectionOf(main, LIFECYCLE_POLICY);
  const part = sectionOf(main, PREVIEW_PART);

  await open(page, repositoryPath(name), name);
  await expect(section.getByText('No lifecycle policy', { exact: true }), '"No lifecycle policy"').toBeVisible({
    timeout: READ_BOUND_MS,
  });
  await expect(button(section, 'Delete lifecycle policy'), '"Delete lifecycle policy" is unavailable').toBeDisabled();
  await expect(button(section, 'Preview lifecycle policy'), '"Preview lifecycle policy" is unavailable').toBeDisabled();

  await action(section, 'Edit lifecycle policy').click(ACTION);
  await expect(page).toHaveURL(addressOf(lifecyclePolicyPath(name)));
  await expect(heading(page, EDIT_LIFECYCLE_POLICY_H1)).toBeVisible();
  const field = main.getByRole('textbox', { name: LIFECYCLE_POLICY_DOCUMENT, exact: true });
  await expect(field, '"Lifecycle policy document" is empty').toHaveValue('', { timeout: READ_BOUND_MS });
  await field.fill(laidOut(LIFECYCLE_T), ACTION);
  await button(main, PREVIEW).click(ACTION);
  await expectSuccess(page, `Preview of ${name} started.`);
  await expect(
    part.getByText('The preview runs this text. The stored lifecycle policy is not changed.', { exact: true }),
    'the preview part says it runs the text',
  ).toBeVisible();
  await expect(part.getByText(LAST_PREVIEW_RUN, { exact: true }), 'the status of a preview no longer running').toBeVisible(
    { timeout: READ_BOUND_MS },
  );
  const direct = await g.previewPage(name);
  const rows = direct.previewResults ?? [];
  expect(rows.length, 'the emulator reports rows of the preview').toBeGreaterThan(0);
  const transitions = direct.summary?.transitioningImageTotalCounts ?? [];
  expect(transitions.length, 'the emulator reports one transition entry').toBe(1);
  await expectRows(
    previewTable(part),
    rows.map((row) => ({ Digest: String(row.imageDigest), Action: 'Transition to archive' })),
    'the digests the emulator reports for the preview, in its order, each "Transition to archive"',
  );
  await expect(
    part.getByText(`Images that would move to Archive: ${String(transitions[0]?.imageTotalCount)}`, { exact: true }),
    'the count of images that would move, the emulator reports',
  ).toBeVisible();
  expect(await g.lifecyclePolicy(name), `the emulator reports no lifecycle policy for ${name}`).toBeUndefined();

  await button(main, SAVE).click(ACTION);
  await expect(page).toHaveURL(addressOf(repositoryPath(name)), { timeout: READ_BOUND_MS });
  await expect(heading(page, name)).toBeVisible();
  await expectSuccess(page, `Lifecycle policy of ${name} saved.`);
  await expectPolicyShown(
    section,
    (text) => sameJson(text, LIFECYCLE_T),
    '"Lifecycle policy" shows a text equal as JSON to T',
  );
  expect(asJson(await g.lifecyclePolicy(name)), 'the emulator reports a lifecycle policy equal as JSON to T').toEqual(
    asJson(LIFECYCLE_T),
  );

  await button(section, 'Delete lifecycle policy').click(ACTION);
  const dialog = dialogOf(page);
  await confirmField(page, CONFIRM_DELETE).fill('delete', ACTION);
  await dialog.action(DELETE).click(ACTION);
  await expect(dialog.modal, 'the dialog closes').toHaveCount(0, { timeout: READ_BOUND_MS });
  await expectSuccess(page, `Lifecycle policy of ${name} deleted.`);
  await expect(section.getByText('No lifecycle policy', { exact: true }), '"No lifecycle policy"').toBeVisible({
    timeout: READ_BOUND_MS,
  });
  expect(await g.lifecyclePolicy(name), `the emulator reports no lifecycle policy for ${name}`).toBeUndefined();
});
