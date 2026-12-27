import { expect, startStack, test } from './support';
import { ACTION } from './support/frame';
import { checkPrefix } from './support/service-screens';
import {
  button,
  dialogOf,
  Ec2Seeded,
  expectFlash,
  expectRows,
  field,
  groupPath,
  open,
  rowsOf,
  selectRow,
  tableOf,
  world,
} from './services/ec2/ec2';
import { authorize, beforeEdit, controlPeer, inbound, snapshot } from './services/ec2/rule-edits';

test('studio.ec2-edit-security-group-rule', async ({ ctx, page }) => {
  const { emulatorPort: port } = await startStack(ctx);
  const prefix = checkPrefix(ctx, 'edit-browser');
  const seed = new Ec2Seeded(ctx, port, prefix, await world(ctx, port));
  const name = prefix + '-group';
  const group = await seed.group(name, 'Browser rule edit');
  const id = await authorize(ctx, port, group, inbound);
  const { rules, target } = await beforeEdit(ctx, port, group, id);
  const cidr = '10.8.9.10/16';
  const peer = await controlPeer(ctx, seed, {
    ...inbound,
    fromPort: 9100,
    toPort: 9120,
    peer: { kind: 'ipv4', value: cidr },
  });
  await open(page, groupPath(group), name);
  const table = tableOf(page.getByRole('main'), 'Rules');
  await expectRows(
    table,
    'Rule ID',
    rules.map((r) => r.id),
    'the seeded rules',
  );
  await selectRow(table, 'Rule ID', id);
  await button(table, 'Edit rule').click(ACTION);
  const dialog = dialogOf(page);
  await expect(dialog).toBeVisible();
  for (const value of [group, id, 'Inbound', 'TCP']) await expect(dialog).toContainText(value);
  const input = (label: string) => field(dialog, label).getByRole('textbox');
  await expect(input('First port')).toHaveValue(String(target.fromPort));
  await expect(input('Last port')).toHaveValue(String(target.toPort));
  await expect(input('IPv4 CIDR')).toHaveValue(target.peer.value);
  await expect(input('Description - optional')).toHaveValue(target.description!);
  await input('First port').fill('9100', ACTION);
  await input('Last port').fill('9120', ACTION);
  await input('IPv4 CIDR').fill(cidr, ACTION);
  await button(dialog, 'Save changes').click(ACTION);
  await expectFlash(page, 'success', `Rule ${id} updated.`);
  await expect(dialog).toBeHidden();
  const direct = await snapshot(ctx, port, group);
  expect(direct).toEqual(rules.map((r) => (r.id === id ? { ...target, fromPort: 9100, toPort: 9120, peer } : r)));
  const updated = direct.find((r) => r.id === id)!;
  await expect
    .poll(async () => (await rowsOf(table)).find((row) => row['Rule ID'] === id), { timeout: 30000 })
    .toMatchObject({
      Direction: 'Inbound',
      Protocol: 'TCP',
      'Port range': `${updated.fromPort} - ${updated.toPort}`,
      'Source or destination': updated.peer.value,
      Description: updated.description,
    });
});
