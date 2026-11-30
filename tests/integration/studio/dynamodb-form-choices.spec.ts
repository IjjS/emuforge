// DynamoDB's "Create table" choosing from what the emulator holds (test-criteria.md, issue 681, "Integration —
// studio.dynamodb-create-table-with-what-was-chosen"): the table class, deletion protection, the KMS key, the stream
// and a tag.
//
// The check makes a KMS key, which the API cannot delete at once, so it runs on an emulator of its own. Options are
// found by value (`support/form-choices.ts`). What the emulator holds afterwards is read directly. Words, direct calls
// and readers: `services/dynamodb/dynamodb.ts`.

import { expect, startStack, test } from './support';
import { addTag, formField, makeKey, openSelect } from './support/form-choices';
import { ACTION, addressOf } from './support/frame';
import { Lines } from './support/lines';
import { checkPrefix } from './support/service-screens';
import {
  answered,
  CREATE_TABLE,
  CREATE_TABLE_PATH,
  ddbOk,
  DynamoDbSeeded,
  h1,
  open,
  TAB_DETAILS,
  tableDirect,
  tablePath,
  tableScreen,
  valueOf,
  waitActive,
} from './services/dynamodb/dynamodb';

test('studio.dynamodb-create-table-with-what-was-chosen', async ({ ctx, page }) => {
  const stack = await startStack(ctx, { ownEmulator: true });
  const port = stack.emulatorPort;
  const lines = new Lines(ctx);
  const p = checkPrefix(ctx, 'chosen');
  // The table the form makes is under the check's prefix: it is removed when the check ends, its deletion protection
  // turned off first.
  new DynamoDbSeeded(ctx, port, p);
  const key = await makeKey(ctx, port, { alias: `alias/${p}-key` });
  const name = `${p}-orders`;
  const main = page.getByRole('main');
  const s = tableScreen(page);
  /** An item of the radio group of the field `label`. */
  const radio = (label: string, item: string) =>
    formField(main, label).getByRole('radio', { name: new RegExp(`^${item}( |$)`) });

  await lines.line(
    'On Create table: a name, a partition key, Table class Standard-IA, deletion protection on, Encryption "KMS key" and the key chosen by its ARN, Stream "New and old images", the tag `team` = `core`, create → the table\'s page opens and its details show the class and the key; the emulator reports the table with class `STANDARD_INFREQUENT_ACCESS`, deletion protection on, an `SSEDescription` naming the key\'s ARN, a stream of view type `NEW_AND_OLD_IMAGES`, and the tag',
    async () => {
      await open(page, CREATE_TABLE_PATH, CREATE_TABLE);
      await main.getByRole('textbox', { name: 'Table name', exact: true }).fill(name, ACTION);
      await main.getByRole('textbox', { name: 'Partition key', exact: true }).fill('pk', ACTION);
      await radio('Table class', 'Standard-IA').check(ACTION);
      await main.getByLabel('Deletion protection', { exact: true }).check(ACTION);
      await radio('Encryption', 'KMS key').check(ACTION);
      await (await openSelect(formField(main, 'KMS key'))).choose(key.arn);
      await radio('Stream', 'New and old images').check(ACTION);
      await addTag(main, 'team', 'core');
      await answered(page, 'CreateTable', () => main.getByRole('button', { name: CREATE_TABLE, exact: true }).click(ACTION));
      await expect(page).toHaveURL(addressOf(tablePath(name)), { timeout: 15_000 });
      await expect(h1(page, name), `the h1 "${name}"`).toBeVisible();
      await s.tab(TAB_DETAILS).click(ACTION);
      await expect
        .poll(() => valueOf(s.panel, 'Table class'), { message: '"Table class" in the details', timeout: 15_000 })
        .toBe('Standard-IA');
      await expect
        .poll(() => valueOf(s.panel, 'Encryption'), { message: '"Encryption" shows the key\'s ARN', timeout: 15_000 })
        .toContain(key.arn);

      expect(await waitActive(ctx, port, name), 'the table is ACTIVE, directly').toBe(true);
      const table = await tableDirect(ctx, port, name);
      expect(table, 'the table, directly').not.toBeNull();
      const described = table as Record<string, Record<string, unknown> | undefined> & { DeletionProtectionEnabled?: boolean };
      expect(
        [
          described.TableClassSummary?.TableClass,
          described.DeletionProtectionEnabled,
          described.SSEDescription?.KMSMasterKeyArn,
          described.StreamSpecification?.StreamViewType,
        ],
        'the class, deletion protection, the key of SSEDescription and the stream view type, directly',
      ).toEqual(['STANDARD_INFREQUENT_ACCESS', true, key.arn, 'NEW_AND_OLD_IMAGES']);
      const tags = await ddbOk(ctx, port, 'ListTagsOfResource', { ResourceArn: table?.TableArn });
      expect(tags.json.Tags, "the table's tags, directly").toEqual([{ Key: 'team', Value: 'core' }]);
    },
  );

  lines.end();
});
