// Route 53's core scenarios in the built app, in front of a real engine and the run's emulator (issue 77,
// test-criteria/route53.md, "Browser checks"): zones made outside are listed and read, a zone is created, its
// records are created, edited and deleted, its comment and tags are changed, and a zone is deleted. Each check names
// its zones `<p>-<word>.test` with its own prefix and deletes them, records first, when it ends
// (`services/route53/route53.ts`); a zone's ID, its name as stored, its name servers and its own NS and SOA records
// are read from the emulator in the run. The requests behind the screens, each with every shape of input, are held
// by the `route53-*.requests.spec.ts` files.

import type { ResourceRecordSet } from '@aws-sdk/client-route-53';

import { expect, startStack, test } from './support';
import { ACTION } from './support/frame';
import { headerHeading, modalContent } from './support/service-screens';
import { create, given, isOwn, reported, sameName, simple, valuesOf, zoneIdOf } from './services/route53/route53';
import {
  button,
  chooseRecordOption,
  confirm,
  expectDetails,
  expectFlash,
  expectRows,
  FOLLOW_BOUND_MS,
  headerOf,
  modal,
  modalFooter,
  modalHeader,
  selectTrigger,
  tableTitled,
  tagAdd,
  tagInput,
  tagRemove,
  tagRows,
  textbox,
  ZONE_PATH_START,
  zonePath,
  zoneRow,
  ZONES_PATH,
} from './services/route53/screen';

/** Whether the address is the page of the zone `id`. */
const onZonePage = (id: string) => (url: URL) => url.pathname === zonePath(id);

/**
 * The cells of the row of Records for a record set the emulator reports, simple or weighted: its name, type,
 * routing, TTL and values.
 */
function recordRow(set: ResourceRecordSet): string[] {
  return [
    set.Name ?? '',
    set.Type ?? '',
    set.SetIdentifier === undefined ? 'Simple' : `Weighted ${String(set.Weight)}\n${set.SetIdentifier}`,
    set.TTL === undefined ? '-' : String(set.TTL),
    valuesOf(set).join('\n'),
  ];
}

const tagCells = (tags: readonly { Key?: string; Value?: string }[]) => tags.map((tag) => [tag.Key ?? '', tag.Value ?? '']);
const byKey = (rows: string[][]) => [...rows].sort(([a = ''], [b = '']) => (a < b ? -1 : a > b ? 1 : 0));

test('studio.route53-zones-made-outside-are-listed-and-read', async ({ ctx, page }) => {
  const stack = await startStack(ctx);
  const g = given(ctx, stack.emulatorPort, 'bl');
  const vpc = await g.defaultVpc();
  const made = await g.zone('ls', { comment: 'made outside ✓' });
  await g.tagged(made.id, [['team', 'core']]);
  await g.change(made.id, [
    create(simple(`www.${made.name}`, 'A', 120, ['192.0.2.1', '192.0.2.2'])),
    create(simple(`note.${made.name}`, 'TXT', 300, ['"made outside"'])),
    create({ ...simple(`w.${made.name}`, 'A', 60, ['192.0.2.11']), SetIdentifier: 'one', Weight: 10 }),
    create({ ...simple(`w.${made.name}`, 'A', 60, ['192.0.2.12']), SetIdentifier: 'two', Weight: 20 }),
  ]);
  const madePrivate = await g.zone('lp', { vpcId: vpc.VpcId });
  const direct = await g.read(made.id);
  const zone = reported(direct.HostedZone, 'hosted zone');
  const count = String(reported(zone.ResourceRecordSetCount, 'record count'));
  const comment = reported(zone.Config?.Comment, 'comment');
  const directPrivate = await g.read(madePrivate.id);
  const privateCount = String(reported(directPrivate.HostedZone?.ResourceRecordSetCount, 'record count'));

  await page.goto(ZONES_PATH);
  expect(await zoneRow(page, madePrivate.id), 'the row of the private zone').toEqual([
    reported(directPrivate.HostedZone?.Name, 'name'),
    'Private',
    privateCount,
    '-',
    madePrivate.id,
  ]);
  expect(await zoneRow(page, made.id), 'the row of the public zone, with its comment').toEqual([
    reported(zone.Name, 'name'),
    'Public',
    count,
    comment,
    made.id,
  ]);
  expect(comment, 'the comment is the one the Given made').toBe('made outside ✓');

  await tableTitled(page, 'Hosted zones').getByRole('link', { name: made.name, exact: true }).click(ACTION);
  await expect(page).toHaveURL(onZonePage(made.id));
  await expect(headerHeading(page)).toHaveText(made.name);
  const servers = reported(direct.DelegationSet?.NameServers, 'name servers');
  expect(servers.length, 'the emulator reports name servers for the zone').toBeGreaterThan(0);
  await expectDetails(
    page,
    { 'Hosted zone ID': made.id, Type: 'Public', Records: count, Comment: comment, 'Name servers': servers.join('\n') },
    'under Details: the ID, Public, the record count, the comment and each name server the emulator reports',
  );

  const sets = await g.sets(made.id);
  const rows = sets.map(recordRow);
  expect(
    sets.slice(0, 2).map((set) => [set.Type, isOwn(set, made.name)]),
    "the emulator reports the zone's own NS and SOA first",
  ).toEqual([
    ['NS', true],
    ['SOA', true],
  ]);
  for (const expected of [
    [`www.${made.name}`, 'A', 'Simple', '120', '192.0.2.1\n192.0.2.2'],
    [`note.${made.name}`, 'TXT', 'Simple', '300', '"made outside"'],
    [`w.${made.name}`, 'A', 'Weighted 10\none', '60', '192.0.2.11'],
    [`w.${made.name}`, 'A', 'Weighted 20\ntwo', '60', '192.0.2.12'],
  ]) {
    expect(rows, `the emulator reports the record set ${expected.slice(0, 3).join(' ')}`).toContainEqual(expected);
  }
  await expectRows(
    tableTitled(page, 'Records'),
    rows,
    'under Records: a row for each record set the emulator reports, in its order, with its type, routing, TTL and values',
    true,
  );
  await expectRows(tableTitled(page, 'Tags'), [['team', 'core']], 'under Tags: the tag team = core');

  await page.goto(zonePath(madePrivate.id));
  await expect(headerHeading(page)).toHaveText(madePrivate.name);
  const reportedVpc = directPrivate.VPCs?.[0];
  expect(reportedVpc?.VPCId, "the emulator reports the zone with the emulator's VPC").toBe(vpc.VpcId);
  await expectDetails(
    page,
    {
      Type: 'Private',
      VPCs: `${vpc.VpcId} ${reported(reportedVpc?.VPCRegion, 'Region of the VPC')}`,
    },
    "the private zone's page shows Private and, under VPCs, the VPC's ID with the Region the emulator reports",
  );
});

test('studio.route53-create-hosted-zone', async ({ ctx, page }) => {
  const stack = await startStack(ctx);
  const g = given(ctx, stack.emulatorPort, 'bm');
  const typed = g.zoneName('make');
  expect(await g.named(typed), 'the Given: no zone of that name').toEqual([]);

  await page.goto(ZONES_PATH);
  await headerOf(tableTitled(page, 'Hosted zones')).getByRole('link', { name: 'Create hosted zone', exact: true }).click(ACTION);
  await expect(headerHeading(page)).toHaveText('Create hosted zone');
  await expect(page.getByRole('radio', { name: 'Public', exact: true }), '"Public" is chosen').toBeChecked();
  await expect(selectTrigger(page), '"VPC" cannot be opened').toBeDisabled();

  await textbox(page, 'Name').fill(typed);
  await textbox(page, 'Comment - optional').fill('from studio ✓');
  await button(page, 'Create hosted zone').click();

  await expect(page).toHaveURL((url) => url.pathname.startsWith(ZONE_PATH_START));
  const id = decodeURIComponent(new URL(page.url()).pathname.slice(ZONE_PATH_START.length));
  g.ownZone(id);
  const zones = await g.named(typed);
  expect(
    zones.map((zone) => ({
      id: zoneIdOf(zone.Id ?? ''),
      private: zone.Config?.PrivateZone === true,
      comment: zone.Config?.Comment,
    })),
    "the emulator reports exactly one zone of that name, public, with that comment, its ID the one in the page's address",
  ).toEqual([{ id, private: false, comment: 'from studio ✓' }]);
  const name = reported(zones[0]?.Name, 'name');

  await expectFlash(page, `Hosted zone ${name} created.`);
  await expect(headerHeading(page)).toHaveText(name);
  const direct = await g.read(id);
  await expectDetails(
    page,
    {
      Type: 'Public',
      Comment: 'from studio ✓',
      'Name servers': reported(direct.DelegationSet?.NameServers, 'name servers').join('\n'),
    },
    'the page shows Public, the comment and the name servers the emulator reports',
  );
  const sets = await g.sets(id);
  expect(
    sets.map((set) => [set.Type, isOwn(set, name)]),
    "the emulator reports the zone's own NS and SOA and no other",
  ).toEqual([
    ['NS', true],
    ['SOA', true],
  ]);
  await expectRows(tableTitled(page, 'Records'), sets.map(recordRow), "under Records: the zone's own NS and SOA rows", true);
});

test('studio.route53-change-records', async ({ ctx, page }) => {
  const stack = await startStack(ctx);
  const g = given(ctx, stack.emulatorPort, 'br');
  const made = await g.zone('rec');
  const own = await g.sets(made.id);
  expect(own.map((set) => isOwn(set, made.name)), 'the Given: no record but its own').toEqual([true, true]);
  const records = tableTitled(page, 'Records');
  const name = `api.${made.name}`;
  const select = page.getByRole('radio', { name: `Select ${name} A`, exact: true });
  /** The record set of `api` the emulator reports: its TTL and values, or `undefined`. */
  const held = async () => {
    const found = (await g.sets(made.id)).filter((set) => sameName(set.Name, name));
    return found.map((set) => ({ name: set.Name, type: set.Type, ttl: set.TTL, values: valuesOf(set) }));
  };

  await page.goto(zonePath(made.id));
  await expect(headerHeading(page)).toHaveText(made.name);
  await expectRows(records, own.map(recordRow), "the zone's page shows its own two records", true);

  await button(headerOf(records), 'Create record').click();
  await expect(modalHeader(page)).toHaveText('Create record');
  await textbox(modal(page), 'Record name').fill('api');
  await modal(page).getByRole('spinbutton', { name: 'TTL (seconds)', exact: true }).fill('60');
  await textbox(modal(page), 'Value').fill('192.0.2.10\n192.0.2.11');
  await confirm(page, 'Create record');
  await expectFlash(page, `Record ${name} A created.`);
  expect(await held(), 'the emulator reports that record set with the TTL 60 and exactly those two values').toEqual([
    { name, type: 'A', ttl: 60, values: ['192.0.2.10', '192.0.2.11'] },
  ]);
  await expectRows(
    records,
    (await g.sets(made.id)).map(recordRow),
    'Records has a row for it with A, Simple, 60 and both values',
    true,
  );
  expect((await g.sets(made.id)).map(recordRow)).toContainEqual([name, 'A', 'Simple', '60', '192.0.2.10\n192.0.2.11']);

  await select.check(ACTION);
  await button(headerOf(records), 'Edit').click();
  await expect(modalHeader(page)).toHaveText('Edit record');
  await modal(page).getByRole('spinbutton', { name: 'TTL (seconds)', exact: true }).fill('300');
  await textbox(modal(page), 'Value').fill('192.0.2.20');
  await confirm(page, 'Save');
  await expectFlash(page, `Record ${name} A saved.`);
  expect(await held(), 'the emulator reports the TTL 300 and the one value').toEqual([
    { name, type: 'A', ttl: 300, values: ['192.0.2.20'] },
  ]);
  await expectRows(records, (await g.sets(made.id)).map(recordRow), 'the row shows 300 and the one value', true);
  expect((await g.sets(made.id)).map(recordRow)).toContainEqual([name, 'A', 'Simple', '300', '192.0.2.20']);

  await select.check(ACTION);
  await button(headerOf(records), 'Delete').click();
  await expect(modalHeader(page)).toHaveText('Delete record?');
  await expect(modalContent(page), 'the dialog names the record and its type').toContainText(`${name} A`);
  await expect(button(modalFooter(page), 'Delete'), 'its "Delete" is unavailable').toBeDisabled();
  await textbox(modal(page), 'To confirm, type “delete” in the field.').fill('delete');
  await expect(button(modalFooter(page), 'Delete'), 'with delete typed it is available').toBeEnabled();
  await confirm(page, 'Delete');
  await expectFlash(page, `Record ${name} A deleted.`);
  const left = await g.sets(made.id);
  expect(
    left.map((set) => [set.Type, isOwn(set, made.name)]),
    "the emulator reports the zone's own NS and SOA record sets and no other",
  ).toEqual([
    ['NS', true],
    ['SOA', true],
  ]);
  await expectRows(records, left.map(recordRow), 'Records has no row for it', true);
});

test('studio.route53-change-a-zone', async ({ ctx, page }) => {
  const stack = await startStack(ctx);
  const g = given(ctx, stack.emulatorPort, 'bc');
  const made = await g.zone('chg', { comment: 'old' });
  await g.tagged(made.id, [
    ['keep', '1'],
    ['change', 'old'],
    ['drop', 'x'],
  ]);
  const tags = tableTitled(page, 'Tags');

  await page.goto(zonePath(made.id));
  await expect(headerHeading(page)).toHaveText(made.name);
  await expectDetails(page, { Comment: 'old' }, "the zone's page shows the comment old");
  await expectRows(tags, tagCells(await g.tags(made.id)), 'and its three tags');

  await button(page, 'Edit comment').click();
  await expect(modalHeader(page)).toHaveText('Edit comment');
  await expect(textbox(modal(page), 'Comment'), 'the field holds old').toHaveValue('old');
  await textbox(modal(page), 'Comment').fill('new ✓');
  await confirm(page, 'Save');
  await expectFlash(page, 'Comment saved.');
  await expectDetails(page, { Comment: 'new ✓' }, 'Details shows the new comment');
  expect((await g.zoneOf(made.id)).Config?.Comment, 'the emulator reports the comment').toBe('new ✓');

  await button(page, 'Edit comment').click();
  await expect(modalHeader(page)).toHaveText('Edit comment');
  await expect(textbox(modal(page), 'Comment'), 'the field holds the new comment').toHaveValue('new ✓');
  await textbox(modal(page), 'Comment').fill('');
  await confirm(page, 'Save');
  await expectDetails(page, { Comment: '-' }, 'Details shows - for the comment');
  expect((await g.zoneOf(made.id)).Config?.Comment, 'the emulator reports the zone with no comment').toBeUndefined();

  await button(headerOf(tags), 'Manage tags').click();
  await expect(modalHeader(page)).toHaveText('Manage tags');
  await expect(tagRows(page), 'the dialog holds the three tags').toHaveCount(3);
  const keys: string[] = [];
  for (let row = 1; row <= 3; row++) keys.push(await tagInput(page, row, 1).inputValue());
  expect([...keys].sort(), 'by their keys').toEqual(['change', 'drop', 'keep']);
  await tagInput(page, keys.indexOf('change') + 1, 2).fill('new');
  await tagRemove(page, keys.indexOf('drop') + 1).click();
  await expect(tagRows(page)).toHaveCount(2);
  await tagAdd(page).click();
  await expect(tagRows(page)).toHaveCount(3);
  await tagInput(page, 3, 1).fill('added');
  await tagInput(page, 3, 2).fill('y');
  await confirm(page, 'Save');
  await expectFlash(page, 'Tags saved.');
  const saved = tagCells(await g.tags(made.id));
  expect(byKey(saved), 'the emulator reports exactly those three tags').toEqual([
    ['added', 'y'],
    ['change', 'new'],
    ['keep', '1'],
  ]);
  await expectRows(tags, saved, 'Tags shows keep = 1, change = new and added = y, without drop');
});

test('studio.route53-delete-hosted-zone', async ({ ctx, page }) => {
  const stack = await startStack(ctx);
  const g = given(ctx, stack.emulatorPort, 'bd');
  const empty = await g.zone('del');
  const full = await g.zone('full');
  await g.change(full.id, [create(simple(`www.${full.name}`, 'A', 300, ['192.0.2.1']))]);
  const zones = tableTitled(page, 'Hosted zones');
  const confirmName = textbox(modal(page), "To confirm, type the hosted zone's name.");
  const loading = modalContent(page).getByText('Loading hosted zone', { exact: true });

  await page.goto(ZONES_PATH);
  const fullRow = await zoneRow(page, full.id);
  expect(fullRow, 'the list has the row of the zone that holds a record').toBeDefined();
  await page.getByRole('radio', { name: `Select ${full.name} (${full.id})`, exact: true }).check(ACTION);
  await button(headerOf(zones), 'Delete').click();
  await expect(modalHeader(page)).toHaveText('Delete hosted zone?');
  await expect(modalContent(page), 'the dialog names the zone and its ID').toContainText(`${full.name} (${full.id})`);
  await expect(modalContent(page), 'and says the zone holds 1 record besides its own').toContainText(
    'This hosted zone holds 1 record besides its NS and SOA records.',
  );
  await confirmName.fill(fullRow?.[0] ?? '');
  await expect(button(modalFooter(page), 'Delete'), "with the zone's name typed its Delete stays unavailable").toBeDisabled();
  await confirm(page, 'Cancel');

  const row = await zoneRow(page, empty.id);
  expect(row, 'the list has the row of the zone with no record but its own').toBeDefined();
  const shown = row?.[0] ?? '';
  await page.getByRole('radio', { name: `Select ${empty.name} (${empty.id})`, exact: true }).check(ACTION);
  await button(headerOf(zones), 'Delete').click();
  await expect(modalHeader(page)).toHaveText('Delete hosted zone?');
  await expect(modalContent(page), 'the dialog names the zone and its ID').toContainText(`${empty.name} (${empty.id})`);
  await expect(loading, 'the dialog has read the zone').toBeHidden();
  await expect(button(modalFooter(page), 'Delete'), 'its Delete is unavailable').toBeDisabled();
  await confirmName.fill(shown);
  await expect(button(modalFooter(page), 'Delete'), "with the zone's name, as the row shows it, typed it is available").toBeEnabled();
  await confirm(page, 'Delete');
  await expectFlash(page, `Hosted zone ${shown} deleted.`);
  await expect
    .poll(() => zoneRow(page, empty.id), {
      message: "the list has no row with that zone's ID on any of its pages",
      timeout: FOLLOW_BOUND_MS,
    })
    .toBeUndefined();

  const left = await g.zones();
  expect(
    left.filter((zone) => zoneIdOf(zone.Id ?? '') === empty.id),
    'the emulator reports no zone with the ID the deleted zone had',
  ).toEqual([]);
  expect(
    left.filter((zone) => zoneIdOf(zone.Id ?? '') === full.id).map((zone) => zone.Name),
    'and still reports the other zone',
  ).toEqual([full.name]);
  expect(
    (await g.sets(full.id)).filter((set) => !isOwn(set, full.name)).map((set) => [set.Name, set.Type, valuesOf(set)]),
    'with its record',
  ).toEqual([[`www.${full.name}`, 'A', ['192.0.2.1']]]);
});

test('studio.route53-change-routed-alias', async ({ ctx, page }) => {
  const stack = await startStack(ctx);
  const g = given(ctx, stack.emulatorPort, 'bra');
  const source = await g.zone('source');
  const target = await g.zone('targets');
  const name = 'www.' + source.name;
  const dns = (id: string) => id + '.' + target.name;
  await g.change(target.id, [
    create(simple(dns('outside'), 'A', 60, ['192.0.2.1'])),
    create(simple(dns('inside'), 'A', 60, ['192.0.2.2'])),
  ]);
  const alias = (id: string, Weight: number, EvaluateTargetHealth: boolean): ResourceRecordSet => ({
    Name: name,
    Type: 'A',
    SetIdentifier: id,
    Weight,
    AliasTarget: { DNSName: dns(id), HostedZoneId: target.id, EvaluateTargetHealth },
  });
  const outside = alias('outside', 7, false);
  await g.change(source.id, [create(outside)]);
  const records = tableTitled(page, 'Records');
  const actions = headerOf(records);
  const dialog = modal(page);
  const select = page.getByRole('radio', { name: `Select ${name} A inside`, exact: true });
  const weight = dialog.getByRole('spinbutton', { name: 'Weight' });
  const own = (await g.sets(source.id)).filter(set => isOwn(set, source.name));
  async function verify(inside?: ResourceRecordSet) {
    const sets = await g.sets(source.id);
    const expected = [...own, outside, ...(inside ? [inside] : [])];
    expect(sets).toHaveLength(expected.length);
    expect(sets).toEqual(expect.arrayContaining(expected));
    await expectRows(records, sets.map(set => {
      const row = recordRow(set);
      const a = set.AliasTarget;
      if (a) row[4] = [`Alias to ${a.DNSName}`, `Hosted zone ${a.HostedZoneId}`,
        `Evaluate target health ${a.EvaluateTargetHealth ? 'Yes' : 'No'}`].join('\n');
      return row;
    }), 'Records shows exactly the held sets with routed identities and target details', true);
  }
  await page.goto(zonePath(source.id));
  await verify();
  await button(actions, 'Create record').click();
  await textbox(dialog, 'Record name').fill('www');
  await dialog.getByRole('checkbox', { name: 'Alias' }).check(ACTION);
  await chooseRecordOption(page, 'Target hosted zone', target.id);
  await chooseRecordOption(page, 'Target record', dns('inside'));
  await chooseRecordOption(page, 'Routing policy', 'weighted');
  await textbox(dialog, 'Record ID').fill('inside');
  await weight.fill('15');
  await confirm(page, 'Create record');
  await expectFlash(page, `Record ${name} A created.`);
  await verify(alias('inside', 15, false));

  await select.check(ACTION);
  await button(actions, 'Edit').click();
  await weight.fill('0');
  await dialog.getByRole('checkbox', { name: 'Evaluate target health' }).check(ACTION);
  await confirm(page, 'Save');
  await expectFlash(page, `Record ${name} A saved.`);
  await verify(alias('inside', 0, true));

  await select.check(ACTION);
  await button(actions, 'Delete').click();
  await textbox(dialog, 'To confirm, type “delete” in the field.').fill('delete');
  await confirm(page, 'Delete');
  await expectFlash(page, `Record ${name} A deleted.`);
  await verify();
});
