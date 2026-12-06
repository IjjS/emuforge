// ECR's core scenarios in the built app, in front of a real engine and the run's emulator (issue 74,
// test-criteria/ecr.md, "Browser checks"): repositories and images made outside are listed and read, a repository
// is created, changed and deleted, and an image is deleted, each ending with what the emulator reports.
//
// The emulator is shared: S1 has no filter and lists every repository in the order they were made, so a check finds
// its row by going through the pages, and opens S3 and S4 by their addresses where the line is not about the list.
// A URI, an ARN, a digest and a date are read from the emulator in the run. Words, readers and addresses:
// `services/ecr/ecr.ts`; direct calls and cleanup: `services/ecr/ecr-direct.ts`. Every other request of the
// service is held by the `ecr-*.requests.spec.ts` files.

import { expect, startStack, test } from './support';
import { addTag, formField, openSelect, tagsShown } from './support/form-choices';
import { ACTION, addressOf, heading } from './support/frame';
import { filtersOf, seeded, tagLines } from './services/ecr/ecr-direct';
import {
  action,
  button,
  columnsOf,
  CONFIRM_DELETE,
  CONFIRM_REPOSITORY_NAME,
  confirmField,
  CREATE,
  CREATE_PATH,
  dateText,
  DELETE,
  dialogOf,
  EDIT,
  EDIT_H1,
  editPath,
  expectNoRepositoryRow,
  expectRows,
  expectSuccess,
  expectValues,
  findRepositoryRow,
  open,
  radio,
  radioNamed,
  removeTag,
  REPOSITORIES_H1,
  REPOSITORIES_PATH,
  repositoriesTable,
  repositoryPath,
  rowsOf,
  SAVE,
  scanToggle,
  selectRow,
  setTagValue,
  tableOf,
  ZONE,
} from './services/ecr/ecr';

test.use({ timezoneId: ZONE.timeZone });

/** The columns of S1 a row is asserted by. */
const LIST_COLUMNS = ['Name', 'URI', 'Created', 'Tag mutability', 'Scan on push', 'Encryption'];

test('studio.ecr-repositories-made-outside-are-listed-and-read', async ({ ctx, page }) => {
  const stack = await startStack(ctx);
  const g = seeded(ctx, stack.emulatorPort);
  const plain = `${g.prefix}-ls-plain`;
  const app = `${g.prefix}-ls/app`;
  // The plain one first: the list is in the order they were made, so the row followed last is on the page shown.
  await g.make(plain);
  await g.make(app, {
    imageTagMutability: 'IMMUTABLE',
    imageScanningConfiguration: { scanOnPush: true },
    tags: [{ Key: 'team', Value: 'core' }],
  });
  const tagged = await g.image(app, 'v1', 'latest');
  const untagged = await g.image(app);
  const main = page.getByRole('main');

  await open(page, REPOSITORIES_PATH, REPOSITORIES_H1);
  const plainDirect = await g.repository(plain);
  expect(columnsOf(await findRepositoryRow(page, plain), ...LIST_COLUMNS), `the row of ${plain}`).toEqual({
    Name: plain,
    URI: plainDirect.repositoryUri,
    Created: dateText(plainDirect.createdAt),
    'Tag mutability': 'Mutable',
    'Scan on push': 'Off',
    Encryption: 'AES-256',
  });
  const appDirect = await g.repository(app);
  expect(columnsOf(await findRepositoryRow(page, app), ...LIST_COLUMNS), `the row of ${app}`).toEqual({
    Name: app,
    URI: appDirect.repositoryUri,
    Created: dateText(appDirect.createdAt),
    'Tag mutability': 'Immutable',
    'Scan on push': 'On',
    Encryption: 'AES-256',
  });

  await repositoriesTable(page).getByRole('link', { name: app, exact: true }).click(ACTION);
  await expect(page).toHaveURL(addressOf(repositoryPath(app)));
  await expect(heading(page, app)).toBeVisible();
  await expectValues(
    main,
    {
      URI: appDirect.repositoryUri,
      ARN: appDirect.repositoryArn,
      'Tag mutability': 'Immutable',
      'Scan on push': 'On',
    },
    `the details of ${app}`,
  );
  await expectRows(tableOf(main, 'Resource tags'), [{ Key: 'team', Value: 'core' }], 'the resource tag team = core');

  const direct = await g.images(app);
  const tagsOf = (digest: string) => (direct.find((image) => image.imageDigest === digest)?.imageTags ?? []).join(' ');
  expect([...tagsOf(tagged).split(' ')].sort(), 'the emulator reports the two tags of the first image').toEqual([
    'latest',
    'v1',
  ]);
  await expectRows(
    tableOf(main, 'Images'),
    direct.map((image) => ({
      Tags: image.imageDigest === untagged ? 'Untagged' : tagsOf(String(image.imageDigest)),
      Digest: String(image.imageDigest),
    })),
    'the two images, each with the digest the emulator reports',
  );
  expect(direct.map((image) => image.imageDigest).sort(), 'the emulator reports the two images pushed').toEqual(
    [tagged, untagged].sort(),
  );
});

test('studio.ecr-create-repository', async ({ ctx, page }) => {
  const stack = await startStack(ctx);
  const g = seeded(ctx, stack.emulatorPort);
  const name = g.own(`${g.prefix}-make/api`);
  const key = await g.key(`alias/${g.prefix}-make`);
  expect(await g.names(), `the emulator holds no repository named ${name}`).not.toContain(name);
  const main = page.getByRole('main');

  await open(page, REPOSITORIES_PATH, REPOSITORIES_H1);
  await action(main, CREATE).click(ACTION);
  await expect(page).toHaveURL(addressOf(CREATE_PATH));
  await expect(heading(page, CREATE)).toBeVisible();
  await expect(radioNamed(main, 'Mutable'), '"Mutable" is chosen').toBeChecked();
  await expect(scanToggle(main), 'scan on push is off').not.toBeChecked();
  await expect(radioNamed(main, 'AES-256'), '"AES-256" is chosen').toBeChecked();

  await formField(main, 'Repository name').getByRole('textbox').fill(name, ACTION);
  await radioNamed(main, 'Immutable, with exclusions').check(ACTION);
  await button(main, 'Add exclusion filter').click(ACTION);
  await formField(main, 'Exclusion filter').getByRole('textbox').fill('dev-*', ACTION);
  await scanToggle(main).check(ACTION);
  await radioNamed(main, 'KMS').check(ACTION);
  const keys = await openSelect(formField(main, 'KMS key'));
  await keys.type(key.id);
  await keys.choose(key.arn);
  await addTag(main, 'team', 'core');
  await button(main, CREATE).click(ACTION);

  await expect(page).toHaveURL(addressOf(repositoryPath(name)), { timeout: 30_000 });
  await expect(heading(page, name)).toBeVisible();
  await expectSuccess(page, `Repository ${name} created.`);
  await expectValues(
    main,
    {
      'Tag mutability': 'Immutable, with exclusions',
      'Exclusion filters': 'dev-*',
      'Scan on push': 'On',
      Encryption: 'KMS',
      'KMS key': key.arn,
    },
    `the details of ${name}`,
  );
  await expectRows(tableOf(main, 'Resource tags'), [{ Key: 'team', Value: 'core' }], 'the resource tag team = core');

  expect((await g.names()).filter((each) => each === name).length, `one repository named ${name}`).toBe(1);
  const direct = await g.repository(name);
  expect({
    mutability: direct.imageTagMutability,
    filters: filtersOf(direct),
    scanOnPush: direct.imageScanningConfiguration?.scanOnPush,
    encryption: direct.encryptionConfiguration?.encryptionType,
    key: direct.encryptionConfiguration?.kmsKey,
    tags: tagLines(await g.tags(direct.repositoryArn)),
  }).toEqual({
    mutability: 'IMMUTABLE_WITH_EXCLUSION',
    filters: ['dev-*'],
    scanOnPush: true,
    encryption: 'KMS',
    key: key.arn,
    tags: ['team=core'],
  });
});

test('studio.ecr-edit-repository', async ({ ctx, page }) => {
  const stack = await startStack(ctx);
  const g = seeded(ctx, stack.emulatorPort);
  const name = `${g.prefix}-edit`;
  const made = await g.make(name, {
    imageTagMutability: 'MUTABLE',
    imageScanningConfiguration: { scanOnPush: false },
    tags: [
      { Key: 'keep', Value: '1' },
      { Key: 'change', Value: 'old' },
      { Key: 'drop', Value: 'x' },
    ],
  });
  const main = page.getByRole('main');

  await open(page, repositoryPath(name), name);
  await action(main, EDIT).click(ACTION);
  await expect(page).toHaveURL(addressOf(editPath(name)));
  await expect(heading(page, EDIT_H1)).toBeVisible();
  await expect(radioNamed(main, 'Mutable'), '"Mutable" is chosen').toBeChecked({ timeout: 30_000 });
  await expect(scanToggle(main), 'scan on push is off').not.toBeChecked();
  expect(
    (await tagsShown(main)).map(([key, value]) => `${key}=${value}`).sort(),
    'the form shows the three resource tags',
  ).toEqual(['change=old', 'drop=x', 'keep=1']);

  await radioNamed(main, 'Immutable').check(ACTION);
  await expect(radio(main, 'IMMUTABLE'), 'the tag mutability chosen is IMMUTABLE').toBeChecked();
  await scanToggle(main).check(ACTION);
  await setTagValue(main, 'change', 'new');
  await removeTag(main, 'drop');
  await addTag(main, 'added', 'y');
  await button(main, SAVE).click(ACTION);

  await expect(page).toHaveURL(addressOf(repositoryPath(name)), { timeout: 30_000 });
  await expect(heading(page, name)).toBeVisible();
  await expectSuccess(page, `Repository ${name} saved.`);
  await expectValues(main, { 'Tag mutability': 'Immutable', 'Scan on push': 'On' }, `the details of ${name}`);
  const tags = tableOf(main, 'Resource tags');
  await expect
    .poll(async () => (await rowsOf(tags)).map((row) => `${String(row.Key)}=${String(row.Value)}`).sort(), {
      message: 'the resource tags shown, without drop',
      timeout: 30_000,
    })
    .toEqual(['added=y', 'change=new', 'keep=1']);

  const direct = await g.repository(name);
  expect([direct.imageTagMutability, direct.imageScanningConfiguration?.scanOnPush], 'IMMUTABLE, scanOnPush true').toEqual([
    'IMMUTABLE',
    true,
  ]);
  expect(tagLines(await g.tags(made.repositoryArn)), 'exactly the three tags').toEqual([
    'added=y',
    'change=new',
    'keep=1',
  ]);
});

test('studio.ecr-delete-repository', async ({ ctx, page }) => {
  const stack = await startStack(ctx);
  const g = seeded(ctx, stack.emulatorPort);
  const name = `${g.prefix}-del`;
  await g.make(name);
  await g.image(name, 'v1');
  const main = page.getByRole('main');
  const table = repositoriesTable(page);

  await open(page, REPOSITORIES_PATH, REPOSITORIES_H1);
  await findRepositoryRow(page, name);
  await selectRow(table, 'Name', name);
  await button(main, DELETE).click(ACTION);
  const dialog = dialogOf(page);
  await expect(dialog.header, 'the dialog\'s title').toHaveText(`Delete repository ${name}?`);
  await expect(dialog.content, 'what the dialog says is removed').toContainText(
    'The repository and every image it holds are removed',
  );
  await expect(dialog.action(DELETE), '"Delete" is unavailable before the name is typed').toBeDisabled();

  await confirmField(page, CONFIRM_REPOSITORY_NAME).fill(name, ACTION);
  await dialog.action(DELETE).click(ACTION);
  await expect(dialog.modal, 'the dialog closes').toHaveCount(0, { timeout: 30_000 });
  await expectSuccess(page, `Repository ${name} deleted.`);
  await expectNoRepositoryRow(page, name);

  expect(await g.names(), `the emulator holds no repository named ${name}`).not.toContain(name);
});

test('studio.ecr-delete-image', async ({ ctx, page }) => {
  const stack = await startStack(ctx);
  const g = seeded(ctx, stack.emulatorPort);
  const name = `${g.prefix}-img`;
  await g.make(name);
  const both = await g.image(name, 'a', 'b');
  const kept = await g.image(name, 'c');
  const bothTags = ((await g.imageOf(name, both))?.imageTags ?? []).join(' ');
  expect(bothTags.split(' ').sort(), 'the emulator reports the tags a and b of the first image').toEqual(['a', 'b']);
  const main = page.getByRole('main');
  const images = tableOf(main, 'Images');

  await open(page, repositoryPath(name), name);
  const pushed = await g.images(name);
  expect(pushed.map((image) => image.imageDigest).sort(), 'the emulator reports the two images pushed').toEqual(
    [both, kept].sort(),
  );
  await expectRows(
    images,
    pushed.map((image) => ({
      Tags: image.imageDigest === both ? bothTags : 'c',
      Digest: String(image.imageDigest),
    })),
    'a row with the tags a and b and a row with the tag c, in the order the emulator reports them',
  );

  await selectRow(images, 'Digest', both);
  await button(images, DELETE).click(ACTION);
  const dialog = dialogOf(page);
  await expect(dialog.header, 'the dialog\'s title').toHaveText('Delete image?');
  await expectValues(dialog.content, { Digest: both, Tags: bothTags }, "the image's digest and its two tags");
  await confirmField(page, CONFIRM_DELETE).fill('delete', ACTION);
  await dialog.action(DELETE).click(ACTION);
  await expect(dialog.modal, 'the dialog closes').toHaveCount(0, { timeout: 30_000 });
  await expectSuccess(page, `Image ${both} deleted.`);
  await expectRows(images, [{ Tags: 'c', Digest: kept }], 'only the row with c');

  expect(
    (await g.images(name)).map((image) => [image.imageDigest, image.imageTags]),
    'the emulator reports the image tagged c alone',
  ).toEqual([[kept, ['c']]]);
});
