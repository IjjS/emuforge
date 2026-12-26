// Creating a provisioned table with the form's refusals, and deleting tables from the list and from a table's page, in
// the built app in front of a real engine and emulator (test-criteria.md, issue 496: tasks 4 and 5).
//
// `studio.dynamodb-create-table-provisioned-and-refused`, `studio.dynamodb-delete-a-table`.
//
// Each check names its tables with its own prefix `<p>` and removes them when it ends (`DynamoDbSeeded`), those Studio
// made and a protected one included. What the emulator holds afterwards is read directly. A refusal's message is the
// one the emulator gave the page's own request. Words, direct calls and readers: `services/dynamodb/dynamodb.ts`.

import type { Page, Request, Response } from '@playwright/test';

import { expect, startStack, test } from './support';
import { ACTION, addressOf } from './support/frame';
import { Lines } from './support/lines';
import { checkPrefix } from './support/service-screens';
import {
  beingDeleted,
  confirmWith,
  countRequests,
  CREATE_TABLE,
  CREATE_TABLE_PATH,
  DynamoDbSeeded,
  expectFlash,
  expectRows,
  h1,
  isOperation,
  LIST_H1,
  listScreen,
  open,
  refused,
  rowsOf,
  search,
  TABLE,
  tableDirect,
  tableNamesDirect,
  tablePath,
  TABLES_PATH,
  tableScreen,
  tableSelectors,
  waitGone,
} from './services/dynamodb/dynamodb';

/** The parts of S3, "Create table", a check acts on. */
function createForm(page: Page) {
  const main = page.getByRole('main');
  return {
    main,
    name: main.getByRole('textbox', { name: 'Table name', exact: true }),
    partitionKey: main.getByRole('textbox', { name: 'Partition key', exact: true }),
    mode: (name: string) => main.getByRole('radio', { name, exact: true }),
    read: main.getByRole('textbox', { name: 'Read capacity units', exact: true }),
    write: main.getByRole('textbox', { name: 'Write capacity units', exact: true }),
    submit: main.getByRole('button', { name: CREATE_TABLE, exact: true }),
  };
}

// ---------------------------------------------------------------------------------------------------------------

test('studio.dynamodb-create-table-provisioned-and-refused', async ({ ctx, page }) => {
  const stack = await startStack(ctx);
  const port = stack.emulatorPort;
  const lines = new Lines(ctx);
  const p = checkPrefix(ctx, 'ddb-prov');
  const seeded = new DynamoDbSeeded(ctx, port, p);
  const taken = `${p}-taken`;
  const fresh = `${p}-new`;
  await seeded.table(taken, { partition: 'pk:S' });
  const f = createForm(page);

  await lines.line(
    '"Create table" with a new name, Provisioned 5 and 7 → the emulator reports `PROVISIONED` with 5 and 7',
    async () => {
      await open(page, CREATE_TABLE_PATH, CREATE_TABLE);
      await f.name.fill(fresh, ACTION);
      await f.partitionKey.fill('id', ACTION);
      await f.mode('Provisioned').check(ACTION);
      await f.read.fill('5', ACTION);
      await f.write.fill('7', ACTION);
      await f.submit.click(ACTION);
      await expect(page).toHaveURL(addressOf(tablePath(fresh)), { timeout: 15_000 });
      await expect(h1(page, fresh), `the h1 "${fresh}"`).toBeVisible();
      const table = await tableDirect(ctx, port, fresh);
      expect(table, 'the table, directly').not.toBeNull();
      // DynamoDB names the mode of a table only once it has been on-demand: a provisioned one has no summary.
      expect(table!.BillingModeSummary?.BillingMode ?? 'PROVISIONED', 'the capacity mode, directly').toBe('PROVISIONED');
      expect(
        [table!.ProvisionedThroughput?.ReadCapacityUnits, table!.ProvisionedThroughput?.WriteCapacityUnits],
        'the read and write units, directly',
      ).toEqual([5, 7]);
    },
  );

  await lines.line(
    '"Create table" named T → `ResourceInUseException` "Table already exists: T", the form kept with its values',
    async () => {
      await open(page, CREATE_TABLE_PATH, CREATE_TABLE);
      await f.name.fill(taken, ACTION);
      await f.partitionKey.fill('other', ACTION);
      const refusal = await refused(page, 'CreateTable', () => f.submit.click(ACTION));
      expect(refusal.code, 'the emulator\'s code').toBe('ResourceInUseException');
      expect(refusal.message, 'the emulator\'s message').toBe(`Table already exists: ${taken}`);
      await expect(f.main, 'the code').toContainText('ResourceInUseException');
      await expect(f.main, 'the message').toContainText(`Table already exists: ${taken}`);
      await expect(page).toHaveURL(addressOf(CREATE_TABLE_PATH));
      await expect(f.name, 'the name kept').toHaveValue(taken);
      await expect(f.partitionKey, 'the partition key kept').toHaveValue('other');
      const table = await tableDirect(ctx, port, taken);
      expect(table?.KeySchema, 'T keeps its own key, directly').toEqual([{ AttributeName: 'pk', KeyType: 'HASH' }]);
    },
  );

  await lines.line(
    'A name of 2 characters → "The name must have 3 to 255 characters." under it, and no such table in the emulator',
    async () => {
      // Two characters no check names a table with: too short for a table, so it carries no prefix.
      const short = 'zq';
      await open(page, CREATE_TABLE_PATH, CREATE_TABLE);
      const creates = countRequests(page, 'CreateTable');
      await f.name.fill(short, ACTION);
      await f.partitionKey.fill('pk', ACTION);
      await f.submit.click(ACTION);
      await expect(f.main.getByText('The name must have 3 to 255 characters.', { exact: true })).toBeVisible();
      await expect(page).toHaveURL(addressOf(CREATE_TABLE_PATH));
      expect(creates.count, 'CreateTable requests the page sent').toBe(0);
      expect(await tableNamesDirect(ctx, port), 'the tables the emulator holds').not.toContain(short);
    },
  );

  lines.end();
});

// ---------------------------------------------------------------------------------------------------------------

test('studio.dynamodb-delete-a-table', async ({ ctx, page }) => {
  test.setTimeout(180_000);
  const stack = await startStack(ctx);
  const port = stack.emulatorPort;
  const lines = new Lines(ctx);
  // Sort before the other checks' tables so D2 and P are on the first page on return from D2.
  const p = '--' + checkPrefix(ctx, 'ddb-deltable');
  const seeded = new DynamoDbSeeded(ctx, port, p);
  const d1 = `${p}-d1`;
  const d2 = `${p}-d2`;
  const protectedName = `${p}-p`;
  await seeded.tables([
    [d1, { partition: 'pk:S' }],
    [d2, { partition: 'pk:S' }],
    [protectedName, { partition: 'pk:S', deletionProtection: true }],
  ]);
  const s = listScreen(page);

  // Keep the first description, even if the automatic reread has already removed the row
  // by the time Playwright finishes checking the flash and navigation.
  async function expectDeletion(name: string, act: () => Promise<void>) {
    const observation = await page.evaluateHandle(({ selector, name, parts }) => {
      let deleting = false;
      const observer = new MutationObserver(() => {
        const table = document.querySelector(selector);
        if (!table || deleting) return;
        const headers = [...table.querySelectorAll(parts.columns)].map((th) => th.textContent?.trim());
        const nameColumn = headers.indexOf('Name') + 1;
        const statusColumn = headers.indexOf('Status') + 1;
        if (!nameColumn || !statusColumn) return;
        for (const [index, row] of [...table.querySelectorAll(parts.dataRows)].entries()) {
          const cell = (column: number) => {
            const query = parts.cell.replace('987654', String(index + 1)).replace('123456', String(column));
            return row.querySelector(query)?.textContent?.trim();
          };
          if (cell(nameColumn) === name && cell(statusColumn) === 'Deleting') deleting = true;
        }
      });
      observer.observe(document.body, { childList: true, subtree: true, characterData: true });
      return { observer, sawDeleting: () => deleting };
    }, { selector: TABLE, name, parts: tableSelectors });
    const reads: { list?: Response; description?: Request } = {};
    function onResponse(response: Response) {
      const request = response.request();
      if (!isOperation(request.headers(), 'ListTables')) return;
      const start = request.postDataJSON().ExclusiveStartTableName;
      if (name === d1 ? start < name : start === undefined) reads.list ??= response;
    }
    function onRequest(request: Request) {
      if (reads.list && isOperation(request.headers(), 'DescribeTable') && request.postDataJSON().TableName === name) {
        reads.description ??= request;
      }
    }
    page.on('response', onResponse);
    page.on('request', onRequest);
    try {
      await act();
      // P remains on both pages. Its row distinguishes a settled list from loading or failure.
      await expect.poll(async () => {
        if (!reads.list) return false;
        const rows = await rowsOf(s.table);
        return rows.some((row) => row.Name === protectedName) && !rows.some((row) => row.Name === name);
      }, { timeout: 30_000, message: 'the row disappears without further action' }).toBe(true);
      expect(reads.list?.ok(), 'the list succeeded').toBe(true);
      const result = await reads.list!.json();
      if (!result.TableNames.includes(name)) {
        expect(
          result.LastEvaluatedTableName === undefined || result.LastEvaluatedTableName >= name,
          'the list covered the deleted name',
        ).toBe(true);
        return;
      }
      const response = await reads.description?.response();
      expect(response, 'the description for the listed name').toBeTruthy();
      const body = await response!.json();
      if (!response!.ok()) {
        const code = body.__type ?? response!.headers()['x-amzn-errortype'] ?? '';
        expect(code.split('#').at(-1).split(':')[0]).toBe('ResourceNotFoundException');
        return;
      }
      expect(body.Table.TableStatus).toBe('DELETING');
      expect(await observation.evaluate((o) => o.sawDeleting()), 'the row showed Deleting').toBe(true);
    } finally {
      page.off('response', onResponse);
      page.off('request', onRequest);
      await observation.evaluate((o) => o.observer.disconnect());
      await observation.dispose();
    }
  }

  await lines.line(
    'Select D1 in the list, "Delete", type its name → "Table D1 is being deleted.", "Deleting" if still listed, then gone without "Refresh"; the emulator reports no D1',
    async () => {
      await open(page, TABLES_PATH, LIST_H1);
      await search(page, p);
      await expectRows(s.table, (r) => r.Name, [d1, d2, protectedName], 'the three tables');
      await s.select(d1).check(ACTION);
      await s.del.click(ACTION);
      await expectDeletion(d1, async () => {
        await confirmWith(page, d1, 'Delete');
        await expectFlash(page, 'success', beingDeleted(d1));
      });
      expect(await waitGone(ctx, port, d1), 'the emulator holds no D1').toBe(true);
    },
  );

  await lines.line(
    'D2\'s page, "Delete table", type its name → the table list, "Deleting" if D2 is still listed, then gone; the emulator reports no D2',
    async () => {
      await open(page, tablePath(d2), d2);
      const t = tableScreen(page);
      await expect(t.deleteTable, '"Delete table"').toBeEnabled({ timeout: 15_000 });
      await t.deleteTable.click(ACTION);
      await expectDeletion(d2, async () => {
        await confirmWith(page, d2, 'Delete');
        await expect(page).toHaveURL(addressOf(TABLES_PATH), { timeout: 15_000 });
        await expect(h1(page, LIST_H1), 'the table list').toBeVisible();
        await expectFlash(page, 'success', beingDeleted(d2));
      });
      expect(await waitGone(ctx, port, d2), 'the emulator holds no D2').toBe(true);
    },
  );

  await lines.line(
    'Select P, "Delete" → the dialog warns that deletion protection is on; confirm → `ValidationException` and the emulator\'s message; the emulator reports P',
    async () => {
      await open(page, TABLES_PATH, LIST_H1);
      await search(page, protectedName);
      await expectRows(s.table, (r) => r.Name, [protectedName], 'P is listed');
      await s.select(protectedName).check(ACTION);
      await s.del.click(ACTION);
      await expect(s.dialog, 'the warning').toContainText(`Deletion protection is on for ${protectedName}.`);
      const refusal = await refused(page, 'DeleteTable', () => confirmWith(page, protectedName, 'Delete'));
      expect(refusal.code, 'the emulator\'s code').toBe('ValidationException');
      expect(refusal.message, 'the emulator gave a message').not.toBe('');
      await expectFlash(page, 'error', 'ValidationException', refusal.message);
      const table = await tableDirect(ctx, port, protectedName);
      expect(table?.TableStatus, 'P, directly').toBe('ACTIVE');
    },
  );

  lines.end();
});
