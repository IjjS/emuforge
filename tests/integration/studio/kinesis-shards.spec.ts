import createWrapper from '@cloudscape-design/components/test-utils/selectors';
import type { Locator, Page } from '@playwright/test';

import { expect, startStack, test } from './support';
import { given, utf8 } from './services/kinesis/kinesis';
import {
  button,
  confirm,
  expectDetails,
  expectFlash,
  expectRows,
  modal,
  recordSelects,
  recordsTable,
  rowsNow,
  streamPath,
  tableTitled,
  textbox,
} from './services/kinesis/screen';
import {
  checkMerge,
  checkSplit,
  provisioned,
  readBack,
  settled,
  splitKey,
  type RangeShard,
} from './services/kinesis/shards';

const select = createWrapper().findSelect();

async function choose(page: Page, trigger: Locator, value: string) {
  await trigger.click();
  await page.locator(select.findDropdown().findOptionByValue(value).toSelector()).filter({ visible: true }).click();
}

async function checkTable(page: Page, all: RangeShard[]) {
  await expectDetails(
    page,
    { Status: 'Active', 'Open shards': String(all.filter((s) => !s.closed).length) },
    'settled stream',
  );
  await expectRows(
    tableTitled(page, 'Shards'),
    all.map((s) => [
      s.id,
      s.closed ? 'Closed' : 'Open',
      `${s.startHashKey} to ${s.endHashKey}`,
      [s.parentId, s.adjacentParentId].filter(Boolean).join(', ') || '-',
    ]),
    'settled ranges, status and parents match ListShards',
  );
}

test('studio.kinesis-split-and-merge-shards', async ({ ctx, page }) => {
  const stack = await startStack(ctx);
  const g = given(ctx, stack.emulatorPort, 'reshape');
  const parent = (await provisioned(g, g.prefix, 1))[0]!;
  const key = splitKey(parent);
  await page.goto(streamPath(g.prefix));
  await checkTable(page, [parent]);
  const triggers = modal(page).locator(
    select
      .findTrigger()
      .toSelector()
      .replace(/^body /, ''),
  );
  await button(page, 'Split shard').click();
  await choose(page, triggers.first(), parent.id);
  await textbox(modal(page), 'New starting hash key').fill(key);
  await confirm(page, 'Split shard');
  const split = await settled(g, g.prefix);
  const [low, high] = checkSplit(split, parent, key);
  await checkTable(page, split);

  await button(page, 'Merge shards').click();
  await choose(page, triggers.first(), low!.id);
  await choose(page, triggers.nth(1), high!.id);
  await confirm(page, 'Merge shards');
  const merged = await settled(g, g.prefix);
  expect(merged).toHaveLength(4);
  expect(merged).toContainEqual({ ...parent, closed: true });
  checkMerge(merged, low!, high!);
  await checkTable(page, merged);
});

test('studio.kinesis-route-and-read-a-batch', async ({ ctx, page }) => {
  const stack = await startStack(ctx);
  const g = given(ctx, stack.emulatorPort, 'route');
  const shards = await provisioned(g, g.prefix, 2);
  const rows = [
    { partitionKey: 'a', data: 'first ✓', shard: shards[0]! },
    { partitionKey: 'b', data: 'second', shard: shards[0]! },
    { partitionKey: 'c', data: 'neighbor', shard: shards[1]! },
  ];
  await page.goto(streamPath(g.prefix));
  await expectDetails(page, { Status: 'Active' }, 'active stream');
  await button(page, 'Put records').click();
  const dialog = modal(page);
  for (const [index, row] of rows.entries()) {
    if (index > 0) await button(dialog, 'Add record').click();
    const group = dialog.getByRole('group', { name: `Record ${index + 1}` });
    await textbox(group, 'Partition key').fill(row.partitionKey);
    await textbox(group, 'Data').fill(row.data);
    await textbox(group, 'Explicit hash key – optional').fill(row.shard.startHashKey);
  }
  const [response] = await Promise.all([
    page.waitForResponse((r) => r.request().headers()['x-amz-target']?.endsWith('.PutRecords') === true),
    confirm(page, 'Put records'),
  ]);
  const answer = await response.json();
  const submitted = response.request().postDataJSON().Records.length;
  expect(submitted).toBe(rows.length);
  await expectFlash(page, `${submitted} records submitted. Failed records: ${answer.FailedRecordCount}.`);
  const held = await readBack(g, shards);
  expect(held).toHaveLength(submitted);
  expect(answer.FailedRecordCount).toBe(submitted - held.length);
  expect(held.map(({ shardId, partitionKey, bytes }) => [shardId, partitionKey, bytes])).toEqual(
    rows.map(({ shard, partitionKey, data }) => [shard.id, partitionKey, [...utf8(data)]]),
  );
  expect(answer.Records).toMatchObject(held.map((r) => ({ ShardId: r.shardId, SequenceNumber: r.sequenceNumber })));
  await expectRows(
    tableTitled(page, 'Put results'),
    held.map((r, index) => [String(index + 1), r.shardId, r.sequenceNumber]),
    'results in input order',
  );

  const first = held[0]!;
  await choose(page, recordSelects(page).first(), first.shardId);
  const onShard = held.filter((r) => r.shardId === first.shardId);
  for (const [index, kind] of ['at-sequence', 'after-sequence'].entries()) {
    await choose(page, recordSelects(page).nth(1), kind);
    await textbox(page, 'Sequence number').fill(first.sequenceNumber);
    await button(page, 'Read records').click();
    await expect
      .poll(async () => (await rowsNow(recordsTable(page))).map((row) => [row[0], row[1], row[4]]))
      .toEqual(
        onShard
          .slice(index)
          .map((r) => [r.sequenceNumber, r.partitionKey, new TextDecoder().decode(Uint8Array.from(r.bytes))]),
      );
  }
});
