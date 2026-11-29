// The parameter forms of Systems Manager choosing from what the emulator holds (test-criteria.md, issue 679,
// "Integration — studio.ssm-forms-choose-tier-key-and-image"): the KMS key of a SecureString, the tier, the image of a
// parameter of data type `aws:ec2:image`, and what an edit sends.
//
// The check makes a KMS key, which the API cannot delete at once, so it runs on an emulator of its own. Options are
// found by value (`support/form-choices.ts`); a described option's text is asserted on the option found.

import { expect, test, EnvError } from './support';
import { directEc2 } from './support/aws-clients-general';
import { addTag, fieldError, formField, makeKey, openSelect, triggerOf } from './support/form-choices';
import { ACTION } from './support/frame';
import { Lines } from './support/lines';
import { fixture } from './services/ssm/fixture';
import { button, detail, list, success } from './services/ssm/screen';

const IMAGE = 'ami-00000000000000017';
const ADVANCED_STAYS = 'An Advanced parameter cannot go back to Standard.';
const NAME_CONSTRAINT = 'No spaces. Cannot begin with aws or ssm.';

/** The name the emulator's `DescribeImages` gives `id`. */
async function imageName(ctx: Parameters<typeof directEc2>[0], port: number, id: string): Promise<string> {
  const answer = await directEc2(ctx, port, 'DescribeImages', { 'ImageId.1': id });
  if ('error' in answer) throw new EnvError(`direct DescribeImages: ${answer.error}`);
  if (answer.status !== 200) throw new EnvError(`direct DescribeImages answered ${String(answer.status)}`);
  const name = /<name>([^<]+)<\/name>/.exec(answer.body)?.[1];
  if (name === undefined) throw new EnvError(`the emulator lists no image ${id} with a name`);
  return name;
}

test('studio.ssm-forms-choose-tier-key-and-image', async ({ ctx, page }) => {
  test.setTimeout(300_000);
  const f = await fixture(ctx, true);
  const port = f.emulatorPort;
  const lines = new Lines(ctx);
  const main = page.getByRole('main');
  const key = await makeKey(ctx, port, { description: `${f.prefix} K` });
  const secure = `${f.prefix}/secure`;
  const image = `${f.prefix}/image`;
  const standard = `${f.prefix}/standard`;
  const text = (label: string) => formField(main, label).getByRole('textbox');
  const tags = async (name: string) =>
    Object.fromEntries(
      ((await f.client.listTagsForResource({ ResourceType: 'Parameter', ResourceId: name })).TagList ?? []).map(
        (tag) => [tag.Key, tag.Value],
      ),
    );
  const saved = async (name: string, created: boolean) => {
    await expect(page).toHaveURL(detail(name), { timeout: 30_000 });
    await expect(success(page)).toHaveText(`Parameter ${name}${created ? ' created.' : ' updated.'}`);
  };
  const edit = async (name: string) => {
    await page.goto(detail(name));
    await page.getByRole('link', { name: 'Edit parameter', exact: true }).click(ACTION);
    await expect(button(page, 'Save changes'), 'the edit form').toBeVisible({ timeout: 30_000 });
  };

  await lines.line(
    'Create a SecureString parameter: the key field offers K, "Default key" first; choose K, tier Intelligent-Tiering, tag `team`=`a`, create → the emulator reports K, tier `Standard` and the tag',
    async () => {
      await page.goto(`${list}/parameters/create`);
      await text('Name').fill(secure, ACTION);
      await (await openSelect(formField(main, 'Type'))).choose('SecureString');
      const keys = await openSelect(formField(main, 'KMS key'));
      await keys.expectOption(key.arn, key.id);
      await keys.expectOption('', 'Default key');
      await expect(keys.options().first(), 'the first key option').toContainText('Default key');
      await keys.choose(key.arn);
      await expect(triggerOf(formField(main, 'KMS key')), 'K chosen').toContainText(key.id);
      await text('Value').fill('secure-one', ACTION);
      await text('Description').fill('kept description', ACTION);
      await (await openSelect(formField(main, 'Tier'))).choose('Intelligent-Tiering');
      await addTag(main, 'team', 'a');
      await button(page, 'Create parameter').click(ACTION);
      await saved(secure, true);
      const metadata = await f.metadata(secure);
      expect([metadata.Type, metadata.KeyId, metadata.Tier], 'the parameter, directly').toEqual([
        'SecureString',
        key.arn,
        'Standard',
      ]);
      expect(await tags(secure), "the parameter's tags, directly").toEqual({ team: 'a' });
    },
  );

  await lines.line(
    'Create a String parameter with data type `aws:ec2:image` → the value is a choice that offers the image with its name; choose it, create → the emulator reports data type `aws:ec2:image` and the image\'s id as the value',
    async () => {
      const name = await imageName(ctx, port, IMAGE);
      await page.goto(`${list}/parameters/create`);
      await text('Name').fill(image, ACTION);
      await (await openSelect(formField(main, 'Data type'))).choose('aws:ec2:image');
      const images = await openSelect(formField(main, 'Value'));
      await images.expectOption(IMAGE, name);
      await images.choose(IMAGE);
      await expect(triggerOf(formField(main, 'Value')), 'the image chosen').toContainText(IMAGE);
      await button(page, 'Create parameter').click(ACTION);
      await saved(image, true);
      expect((await f.metadata(image)).DataType, 'the data type, directly').toBe('aws:ec2:image');
      expect((await f.read(image)).Value, 'the value, directly').toBe(IMAGE);
    },
  );

  await lines.line(
    'Edit the SecureString parameter: the key starts on K; choose "Default key", a new value, save → the emulator reports `alias/aws/ssm`, the new value, and the description it had',
    async () => {
      await edit(secure);
      await expect(triggerOf(formField(main, 'KMS key')), 'the key the edit starts on').toContainText(key.id, {
        timeout: 30_000,
      });
      await (await openSelect(formField(main, 'KMS key'))).choose('');
      await text('New value').fill('secure-two', ACTION);
      await button(page, 'Save changes').click(ACTION);
      await saved(secure, false);
      const metadata = await f.metadata(secure);
      expect([metadata.KeyId, metadata.Description], 'the key and description, directly').toEqual([
        'alias/aws/ssm',
        'kept description',
      ]);
      expect((await f.read(secure)).Value, 'the value, directly').toBe('secure-two');
    },
  );

  await lines.line(
    '(amended, PM 2026-11-29) Edit the SecureString parameter again, change only its description, leave "New value" empty, save → the emulator reports the new description and the value it had',
    async () => {
      await edit(secure);
      await expect(text('New value'), '"New value" as the edit opens').toHaveValue('');
      await text('Description').fill('new description', ACTION);
      await button(page, 'Save changes').click(ACTION);
      await saved(secure, false);
      expect((await f.metadata(secure)).Description, 'the description, directly').toBe('new description');
      expect((await f.read(secure)).Value, 'the value, directly').toBe('secure-two');
    },
  );

  await lines.line(
    'Edit a Standard String parameter, choose tier Advanced, save → the emulator reports `Advanced`; edit it again → the tier is read-only with "An Advanced parameter cannot go back to Standard."',
    async () => {
      await f.seed({ Name: standard, Type: 'String', Value: 'plain', Tier: 'Standard' });
      await edit(standard);
      await (await openSelect(formField(main, 'Tier'))).choose('Advanced');
      await button(page, 'Save changes').click(ACTION);
      await saved(standard, false);
      expect((await f.metadata(standard)).Tier, 'the tier, directly').toBe('Advanced');
      await edit(standard);
      const tier = formField(main, 'Tier');
      await expect(tier, 'the tier field').toContainText(ADVANCED_STAYS);
      await expect(tier, 'the tier field').toContainText('Advanced');
      await expect(triggerOf(tier), 'no tier choice').toHaveCount(0);
    },
  );

  await lines.line(
    'A name `ssm-<p>` → "No spaces. Cannot begin with aws or ssm." and no parameter of that name exists',
    async () => {
      const refused = `ssm-${f.prefix.slice(1)}`;
      await page.goto(`${list}/parameters/create`);
      await text('Name').fill(refused, ACTION);
      await text('Value').fill('refused', ACTION);
      await button(page, 'Create parameter').click(ACTION);
      await expect(fieldError(formField(main, 'Name')), "the name's error").toHaveText(NAME_CONSTRAINT);
      const found = await f.client.getParameter({ Name: refused }).then(
        () => true,
        (error: unknown) => {
          if (error instanceof Error && error.name === 'ParameterNotFound') return false;
          throw error;
        },
      );
      expect(found, 'a parameter of that name, directly').toBe(false);
    },
  );

  lines.end();
});
