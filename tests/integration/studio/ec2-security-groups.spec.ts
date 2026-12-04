// EC2's security groups: the list S4, the create form S5, a group's page S6 with its rules and the add-rule form S7,
// in the built app in front of a real engine and emulator (test-criteria.md, issue 553: task 4).
//
// `studio.ec2-security-group-from-create-to-delete`, `studio.ec2-security-groups-made-elsewhere-and-in-use`.
//
// Each check names its groups and instances with its own prefix `<p>` and removes them when it ends (`Ec2Seeded`).
// The emulator's lists hold other checks' resources, so a check finds its own by the list's name filter, or opens a
// page by its address. Words, direct calls and readers: `services/ec2/ec2.ts`.

import type { Locator } from '@playwright/test';

import { expect, startStack, test } from './support';
import { ACTION, addressOf, heading } from './support/frame';
import { Lines } from './support/lines';
import { checkPrefix } from './support/service-screens';
import {
  button,
  cancelDialog,
  confirmWith,
  DEFAULT_GROUP_STAYS,
  DELETE,
  dialogOf,
  type DirectRule,
  ec2,
  studioGroupFormat,
  Ec2Seeded,
  expectRows,
  expectUnavailable,
  expectValueIs,
  findBy,
  GROUP_NOT_FOUND,
  groupDirect,
  groupPath,
  refusalOf,
  GROUPS_H1,
  GROUPS_PATH,
  groupsDirect,
  open,
  rowsOf,
  rulesDirect,
  selectRow,
  TABLE,
  tableOf,
  VIEW_GROUPS,
  world,
} from './services/ec2/ec2';

const NONE = '-';
const RULE_COLUMNS = ['Direction', 'Protocol', 'Port range', 'Source or destination', 'Description', 'Rule ID'] as const;

/** A rule's row as one line of its six values. */
function ruleLine(row: Record<string, string>): string {
  return RULE_COLUMNS.map((column) => row[column] ?? '').join(' | ');
}

/** Waits until the rules table shows exactly the rows `want` (each six values, in the columns' order). */
async function expectRules(rules: Locator, want: string[][], what: string): Promise<void> {
  await expect
    .poll(async () => (await rowsOf(rules)).map(ruleLine).sort(), { message: what, timeout: 30_000 })
    .toEqual(want.map((each) => each.join(' | ')).sort());
}

/** What a rule is found by among the rules the emulator reports. */
interface RuleLike {
  egress: boolean;
  protocol: string;
  from?: string;
  to?: string;
  cidr4?: string;
  cidr6?: string;
  group?: string;
}

function matching(rules: DirectRule[], like: RuleLike): DirectRule[] {
  return rules.filter(
    (rule) =>
      rule.egress === like.egress &&
      rule.protocol === like.protocol &&
      (like.from === undefined || rule.from === like.from) &&
      (like.to === undefined || rule.to === like.to) &&
      (like.cidr4 === undefined || rule.cidr4 === like.cidr4) &&
      (like.cidr6 === undefined || rule.cidr6 === like.cidr6) &&
      (like.group === undefined || rule.group === like.group),
  );
}

// ---------------------------------------------------------------------------------------------------------------

// ---------------------------------------------------------------------------------------------------------------

test('studio.ec2-security-groups-made-elsewhere-and-in-use', async ({ ctx, page }) => {
  test.setTimeout(300_000);
  const stack = await startStack(ctx);
  const port = stack.emulatorPort;
  const lines = new Lines(ctx);
  const p = checkPrefix(ctx, 'ec2sgseen');
  const w = await world(ctx, port);
  const seeded = new Ec2Seeded(ctx, port, p, w);
  const bName = `${p}-src`;
  const b = await seeded.group(bName, `Source ${p}`);
  const aName = `${p}-api`;
  const aDescription = `Api ${p}`;
  const a = await seeded.group(aName, aDescription);
  await seeded.ingress(a, { protocol: 'tcp', from: 8000, to: 8100, cidr4: '10.1.0.0/16', description: 'api' });
  await seeded.ingress(a, { protocol: 'udp', from: 53, to: 53, cidr4: '10.1.0.0/16' });
  await seeded.ingress(a, { protocol: 'icmp', from: 8, to: 0, cidr4: '0.0.0.0/0' });
  await seeded.ingress(a, { protocol: '-1', group: b });
  await seeded.ingress(a, { protocol: 'tcp', from: 443, to: 443, cidr6: '::/0' });
  await seeded.instance({ name: `${p}-user`, groupIds: [a] });
  const main = page.getByRole('main');
  const table = main.locator(TABLE).first();
  const rules = () => tableOf(main, 'Rules');

  await lines.line(
    'S4, "Find by name" A\'s name → A\'s row alone with its name, group ID, VPC ID and description as the emulator reports them',
    async () => {
      const reported = await groupDirect(ctx, port, a);
      expect(reported, 'the emulator reports A').not.toBeNull();
      await open(page, GROUPS_PATH, GROUPS_H1);
      await findBy(table, aName);
      const rows = await expectRows(table, 'Group ID', [a], "A's row alone");
      expect(
        [rows[0]?.Name, rows[0]?.['Group ID'], rows[0]?.['VPC ID'], rows[0]?.Description],
        "A's row",
      ).toEqual([reported!.name, reported!.id, reported!.vpcId, reported!.description]);
      expect([rows[0]?.Name, rows[0]?.Description], "A's name and description").toEqual([aName, aDescription]);
    },
  );

  await lines.line(
    'Choose A\'s name → S6: "Security group details" shows the group ID, the name, the description, the VPC ID and the ARN; "Rules" reads, each "Inbound": "TCP" "8000 - 8100" `10.1.0.0/16` `api`; "UDP" "53"; "ICMP" "Type 8, code 0"; "All" "All" with B\'s ID; "TCP" "443" `::/0`; and the outbound rule "All" "All" `0.0.0.0/0`; each with its rule ID as the emulator reports it',
    async () => {
      await open(page, GROUPS_PATH, GROUPS_H1);
      await findBy(table, aName);
      await expectRows(table, 'Group ID', [a], "A's row");
      await table.getByRole('link', { name: aName, exact: true }).click(ACTION);
      await expect(page).toHaveURL(addressOf(groupPath(a)));
      await expect(heading(page, aName)).toBeVisible({ timeout: 15_000 });
      const reported = (await groupDirect(ctx, port, a))!;
      expect(reported.arn, 'the ARN the emulator reports').toBeDefined();
      await expectValueIs(page, 'Group ID', a);
      await expectValueIs(page, 'Name', aName);
      await expectValueIs(page, 'Description', aDescription);
      await expectValueIs(page, 'VPC ID', reported.vpcId);
      await expectValueIs(page, 'ARN', reported.arn!);
      const direct = await rulesDirect(ctx, port, a);
      // The outbound rules are the emulator's own (the check sent none): their rows are built from the direct read.
      const outbound = direct.filter((each) => each.egress);
      expect(direct.length - outbound.length, 'the five inbound rules the check sent').toBe(5);
      const format = await studioGroupFormat(ctx);
      const idOf = (like: RuleLike): string => {
        const found = matching(direct, like);
        expect(found.length, `the emulator's rule ${JSON.stringify(like)}`).toBe(1);
        return found[0]!.id;
      };
      await expectRules(
        rules(),
        [
          [
            'Inbound',
            'TCP',
            '8000 - 8100',
            '10.1.0.0/16',
            'api',
            idOf({ egress: false, protocol: 'tcp', from: '8000', to: '8100', cidr4: '10.1.0.0/16' }),
          ],
          ['Inbound', 'UDP', '53', '10.1.0.0/16', NONE, idOf({ egress: false, protocol: 'udp', from: '53' })],
          ['Inbound', 'ICMP', 'Type 8, code 0', '0.0.0.0/0', NONE, idOf({ egress: false, protocol: 'icmp' })],
          ['Inbound', 'All', 'All', b, NONE, idOf({ egress: false, protocol: '-1', group: b })],
          ['Inbound', 'TCP', '443', '::/0', NONE, idOf({ egress: false, protocol: 'tcp', from: '443', cidr6: '::/0' })],
          ...outbound.map((each) => [
            'Outbound',
            format.protocolText(each.protocol),
            format.portRangeText({
              protocol: each.protocol,
              ...(each.from === undefined ? {} : { fromPort: Number(each.from) }),
              ...(each.to === undefined ? {} : { toPort: Number(each.to) }),
            }),
            each.cidr4 ?? each.cidr6 ?? each.group ?? '',
            each.description ?? NONE,
            each.id,
          ]),
        ],
        "A's rules",
      );
    },
  );

  await lines.line("Choose B's ID in the rule → S6 of B", async () => {
    await open(page, groupPath(a), aName);
    await rules().getByRole('link', { name: b, exact: true }).click(ACTION);
    await expect(page).toHaveURL(addressOf(groupPath(b)));
    await expect(heading(page, bName)).toBeVisible({ timeout: 15_000 });
    await expectValueIs(page, 'Group ID', b);
  });

  await lines.line(
    'S6 of A, "Delete group", type `delete`, "Delete" → the dialog stays and shows the code and the message the emulator gives a direct `DeleteSecurityGroup` of A; "Cancel"; the emulator still reports A',
    async () => {
      // The same deletion asked directly: refused, it removes nothing, and its code and message are what is shown.
      const refusal = await refusalOf(ctx, port, 'DeleteSecurityGroup', { GroupId: a });
      await open(page, groupPath(a), aName);
      await expectValueIs(page, 'Group ID', a);
      await button(main, 'Delete group').click(ACTION);
      const dialog = dialogOf(page);
      await expect(dialog, 'the dialog').toContainText('Delete security group?');
      await confirmWith(page, 'delete', DELETE);
      await expect(dialog, 'the refusal in the dialog').toContainText(refusal.code, { timeout: 20_000 });
      await expect(dialog, "the emulator's message").toContainText(refusal.message);
      await expect(page).toHaveURL(addressOf(groupPath(a)));
      await cancelDialog(page);
      expect((await groupDirect(ctx, port, a))?.name, 'A, directly').toBe(aName);
    },
  );

  await lines.line(
    'S4, "Find by name" `default`, select the group `default` → "Delete" is unavailable ("The default security group cannot be deleted.")',
    async () => {
      const defaults = await groupsDirect(ctx, port, { 'group-name': 'default', 'vpc-id': w.defaultVpc });
      expect(defaults.length, 'the default VPC\'s group default, directly').toBe(1);
      const id = defaults[0]!.id;
      await open(page, GROUPS_PATH, GROUPS_H1);
      // First the list of the check's own prefix: exactly its two groups, and never the group default. The name then
      // goes from the prefix to `default` in one change, so the next list that holds the default group's ID is the
      // list for `default`, and the row is selected in the list that stays.
      await findBy(table, p);
      await expectRows(table, 'Group ID', [a, b], "the check's two groups");
      await findBy(table, 'default');
      await expect
        .poll(async () => (await rowsOf(table)).map((row) => row['Group ID']), {
          message: 'the row of the group default',
          timeout: 30_000,
        })
        .toContain(id);
      await selectRow(table, 'Group ID', id);
      await expectUnavailable(button(main, DELETE), DEFAULT_GROUP_STAYS, '"Delete" of the group default');
    },
  );

  await lines.line(
    'Open S6 at an ID the emulator does not hold → "Security group not found" with "View security groups", which leads to S4',
    async () => {
      const missing = await seeded.group(`${p}-deleted`, 'Deleted group for the missing detail page');
      const deletion = await ec2(ctx, port, 'DeleteSecurityGroup', { GroupId: missing });
      expect(deletion.status, 'the emulator deleted the group').toBe(200);
      expect(await groupDirect(ctx, port, missing), 'the emulator holds no group of the ID').toBeNull();
      await page.goto(groupPath(missing));
      await expect(main.getByText(GROUP_NOT_FOUND, { exact: true })).toBeVisible({ timeout: 15_000 });
      await expect(main.locator(TABLE), 'the rules of a group').toHaveCount(0);
      await main.getByRole('link', { name: VIEW_GROUPS, exact: true }).click(ACTION);
      await expect(page).toHaveURL(addressOf(GROUPS_PATH));
      await expect(heading(page, GROUPS_H1)).toBeVisible();
    },
  );

  lines.end();
});
