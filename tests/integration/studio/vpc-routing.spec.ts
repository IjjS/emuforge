// VPC's screens routing a subnet: the internet gateways S12 to S14 and the route tables S7 to S11, in the built app
// in front of a real engine and emulator (test-criteria.md, issue 574: task 3).
//
// `studio.vpc-take-routing-apart-and-what-is-refused`. Routing a subnet through a gateway is held by VPC's request
// checks (`vpc-changes.requests.spec.ts`) and the unit tests of its pages (issue 740).
//
// Each check names its VPCs and gateways with its own prefix `<p>` and removes what it and Studio made when it ends
// (`VpcSeeded`). A refusal's code and message are the emulator's: the check reads them from the same call made
// directly, which the emulator refuses the same way. Words, direct calls and readers: `services/vpc/vpc.ts`.

import type { Locator } from "@playwright/test";

import { expect, startStack, test } from "./support";
import { ACTION, addressOf } from "./support/frame";
import { openSelect } from "./support/form-choices";
import { Lines } from "./support/lines";
import { checkPrefix } from "./support/service-screens";
import {
  ALREADY_ATTACHED,
  associationsOf,
  ATTACH,
  ATTACH_GATEWAY,
  attachGatewayPath,
  button,
  cancelDialog,
  CHOOSE_A_VPC,
  confirmWith,
  countActions,
  DELETE,
  DELETE_ROUTE,
  DELETE_ROUTE_TABLE,
  DETACH,
  DETACH_FIRST,
  dialogOf,
  DISASSOCIATE,
  ec2,
  emptyOf,
  errorOf,
  expectCell,
  expectFlash,
  expectNoRow,
  expectRow,
  expectUnavailable,
  expectValueIs,
  field,
  findOnly,
  gatewayDirect,
  GATEWAYS_H1,
  GATEWAYS_PATH,
  link,
  listOf,
  LOCAL_ROUTE_STAYS,
  MAIN_TABLE_STAYS,
  NO_SUBNET_ASSOCIATIONS,
  open,
  ROUTE_TABLES_H1,
  ROUTE_TABLES_PATH,
  routeTableDirect,
  routeTablePath,
  SELECT_ONE_ASSOCIATION,
  selectRow,
  tableOf,
  VIEW_GATEWAYS,
  VPC_FIELD,
  vpcPath,
  VpcSeeded,
} from "./services/vpc/vpc";

/** The code and the message of a call the emulator must refuse, made directly: what Studio's dialog must show. */
function refusal(
  answer: Awaited<ReturnType<typeof ec2>>,
  what: string,
): { code: string; message: string } {
  expect(
    answer.status,
    `${what}, asked directly: the emulator refuses`,
  ).not.toBe(200);
  expect(
    answer.code ?? "",
    `${what}, asked directly: the emulator's code`,
  ).not.toBe("");
  expect(
    answer.message ?? "",
    `${what}, asked directly: the emulator's message`,
  ).not.toBe("");
  return { code: answer.code ?? "", message: answer.message ?? "" };
}

// ---------------------------------------------------------------------------------------------------------------

test("studio.vpc-take-routing-apart-and-what-is-refused", async ({
  ctx,
  page,
}) => {
  test.setTimeout(360_000);
  const stack = await startStack(ctx);
  const port = stack.emulatorPort;
  const lines = new Lines(ctx);
  const p = checkPrefix(ctx, "vpcapart");
  const seeded = new VpcSeeded(ctx, port, p);
  const block = "10.72.0.0/16";
  const vpc = await seeded.vpc(`${p}-v`, block);
  const subnet = await seeded.subnet(vpc, `${p}-s`, "10.72.1.0/24");
  const gName = `${p}-g`;
  const g = await seeded.gateway(gName);
  await seeded.attach(g, vpc);
  const h = await seeded.gateway(`${p}-h`);
  const tName = `${p}-t`;
  const t = await seeded.routeTable(vpc, tName);
  await seeded.route(t, "0.0.0.0/0", g);
  await seeded.associate(t, subnet);
  const main = page.getByRole("main");
  const routes = () => tableOf(main, "Routes");
  const associations = () => tableOf(main, "Subnet associations");
  /** S12 with G's row found by its name and selected. */
  const selectG = async (): Promise<Locator> => {
    await open(page, GATEWAYS_PATH, GATEWAYS_H1);
    const list = listOf(page);
    await findOnly(list, gName);
    await selectRow(list, "Name", gName);
    return list;
  };

  await lines.line(
    'S3 of the VPC, the ID of the row that reads "Main" "Yes" chosen in "Route tables" → S9 of the VPC\'s main table: "Delete route table" is unavailable ("A VPC\'s main route table cannot be deleted."); asked directly to delete it, the emulator refuses and still reports it',
    async () => {
      await open(page, vpcPath(vpc), `${p}-v`);
      const tables = tableOf(main, "Route tables");
      const row = await expectRow(tables, "Main", "Yes");
      const mainTable = row["Route table ID"] ?? "";
      await link(tables, mainTable).click(ACTION);
      await expect(page).toHaveURL(addressOf(routeTablePath(mainTable)));
      await expectValueIs(page, "Main", "Yes");
      await expectUnavailable(
        button(main, DELETE_ROUTE_TABLE),
        MAIN_TABLE_STAYS,
        '"Delete route table" of a main table',
      );
      refusal(
        await ec2(ctx, port, "DeleteRouteTable", { RouteTableId: mainTable }),
        "deleting a main table",
      );
      expect(
        await routeTableDirect(ctx, port, mainTable),
        "the main table, directly",
      ).not.toBeNull();
    },
  );

  await lines.line(
    'S9 of T, "Delete route table", type `delete`, "Delete" → the dialog stays and shows the code and the message the emulator gives when the same deletion is asked directly; "Cancel"; the emulator still reports T',
    async () => {
      await open(page, routeTablePath(t), tName);
      await button(main, DELETE_ROUTE_TABLE).click(ACTION);
      await confirmWith(page, "delete", DELETE);
      const dialog = dialogOf(page);
      const refused = refusal(
        await ec2(ctx, port, "DeleteRouteTable", { RouteTableId: t }),
        "deleting a table with an association",
      );
      await expect(
        dialog,
        "the dialog stays and shows the emulator's code",
      ).toContainText(refused.code, {
        timeout: 30_000,
      });
      await expect(dialog, "the emulator's message").toContainText(
        refused.message,
      );
      await cancelDialog(page);
      expect(
        await routeTableDirect(ctx, port, t),
        "T, directly",
      ).not.toBeNull();
    },
  );

  await lines.line(
    'S9 of T, the local route selected as the row whose destination is the VPC\'s block → "Delete route" is unavailable ("The local route cannot be deleted."); asked directly to delete it, the emulator refuses and still reports a route of that destination',
    async () => {
      await open(page, routeTablePath(t), tName);
      await expectRow(routes(), "Destination", block);
      await selectRow(routes(), "Destination", block);
      await expectUnavailable(
        button(main, DELETE_ROUTE),
        LOCAL_ROUTE_STAYS,
        '"Delete route" of the local route',
      );
      refusal(
        await ec2(ctx, port, "DeleteRoute", {
          RouteTableId: t,
          DestinationCidrBlock: block,
        }),
        "deleting the local route",
      );
      expect(
        (await routeTableDirect(ctx, port, t))?.routes.filter(
          (each) => each.destination === block,
        ).length,
        "the routes of the VPC's block, directly",
      ).toBe(1);
    },
  );

  await lines.line(
    'The route `0.0.0.0/0` selected, "Delete route" → "Delete route?" naming the destination, the target and T; type `delete`, "Delete" → "Deleted the route 0.0.0.0/0" and the row is gone; the emulator reports no such route in T',
    async () => {
      await open(page, routeTablePath(t), tName);
      await expectRow(routes(), "Destination", "0.0.0.0/0");
      await selectRow(routes(), "Destination", "0.0.0.0/0");
      await button(main, DELETE_ROUTE).click(ACTION);
      const dialog = dialogOf(page);
      await expect(dialog, "the dialog").toContainText("Delete route?");
      await expect(dialog, "the dialog names the destination").toContainText(
        "0.0.0.0/0",
      );
      await expect(dialog, "the dialog names the target").toContainText(g);
      await expect(dialog, "the dialog names T").toContainText(tName);
      await confirmWith(page, "delete", DELETE);
      await expectFlash(page, "success", "Deleted the route 0.0.0.0/0");
      await expectNoRow(routes(), "Destination", "0.0.0.0/0");
      expect(
        (await routeTableDirect(ctx, port, t))?.routes.filter(
          (each) => each.destination === "0.0.0.0/0",
        ),
        "the routes 0.0.0.0/0 of T, directly",
      ).toEqual([]);
    },
  );

  await lines.line(
    'No association selected → "Disassociate" is unavailable ("Select one association."); the association selected, "Disassociate" → "Disassociate subnet?" naming the subnet and T; "Disassociate" → "Disassociated {subnet id}" and "No subnet associations"; the emulator reports no association of the subnet',
    async () => {
      await open(page, routeTablePath(t), tName);
      await expectRow(associations(), "Subnet ID", subnet);
      await expectUnavailable(
        button(main, DISASSOCIATE),
        SELECT_ONE_ASSOCIATION,
        '"Disassociate" with none selected',
      );
      await selectRow(associations(), "Subnet ID", subnet);
      await button(main, DISASSOCIATE).click(ACTION);
      const dialog = dialogOf(page);
      await expect(dialog, "the dialog").toContainText("Disassociate subnet?");
      await expect(dialog, "the dialog names the subnet").toContainText(subnet);
      await expect(dialog, "the dialog names T").toContainText(tName);
      await button(dialog, DISASSOCIATE).click(ACTION);
      await expectFlash(page, "success", `Disassociated ${subnet}`);
      await expect(
        emptyOf(associations()),
        `"${NO_SUBNET_ASSOCIATIONS}"`,
      ).toContainText(NO_SUBNET_ASSOCIATIONS, {
        timeout: 30_000,
      });
      expect(
        await associationsOf(ctx, port, subnet),
        "the associations of the subnet, directly",
      ).toEqual([]);
    },
  );

  await lines.line(
    'S7, "Find by name" `<prefix>-t`, select T, "Delete", type `delete`, "Delete" → "Deleted route table <prefix>-t" and the row is gone; the emulator reports no such table',
    async () => {
      await open(page, ROUTE_TABLES_PATH, ROUTE_TABLES_H1);
      const list = listOf(page);
      await findOnly(list, tName);
      await selectRow(list, "Name", tName);
      await button(main, DELETE).click(ACTION);
      await confirmWith(page, "delete", DELETE);
      await expectFlash(page, "success", `Deleted route table ${tName}`);
      await expectNoRow(list, "Name", tName);
      expect(await routeTableDirect(ctx, port, t), "T, directly").toBeNull();
    },
  );

  await lines.line(
    'S12, G selected → "Attach" is unavailable ("This gateway is already attached.") and "Delete" unavailable ("Detach the gateway before deleting it."); asked directly to delete G, the emulator refuses and still reports it',
    async () => {
      await selectG();
      // With a gateway selected "Attach" is a link to that gateway's S14, here an unavailable one.
      await expectUnavailable(
        link(main, ATTACH),
        ALREADY_ATTACHED,
        '"Attach" of an attached gateway',
      );
      await expectUnavailable(
        button(main, DELETE),
        DETACH_FIRST,
        '"Delete" of an attached gateway',
      );
      refusal(
        await ec2(ctx, port, "DeleteInternetGateway", { InternetGatewayId: g }),
        "deleting G attached",
      );
      expect(await gatewayDirect(ctx, port, g), "G, directly").not.toBeNull();
    },
  );

  await lines.line(
    'S14 of G (by its address) → "{id} is attached to {vpc id}." with "View internet gateways", and no form to send',
    async () => {
      await open(page, attachGatewayPath(g), ATTACH_GATEWAY);
      await expect(
        main.getByText(`${g} is attached to ${vpc}.`, { exact: true }),
        "what S14 says",
      ).toBeVisible({
        timeout: 30_000,
      });
      await expect(
        link(main, VIEW_GATEWAYS),
        `"${VIEW_GATEWAYS}"`,
      ).toBeVisible();
      await expect(button(main, ATTACH), "a form to send").toHaveCount(0);
    },
  );

  await lines.line(
    'S14 of H → the VPC that holds G is listed in "VPC" with "Has {G\'s id}" and cannot be chosen; "Attach" with no VPC → "Choose a VPC." and no request to attach left the page; the emulator reports H without an attachment (changed, issue 651)',
    async () => {
      await open(page, attachGatewayPath(h), ATTACH_GATEWAY);
      const vpcField = field(main, VPC_FIELD);
      const sent = countActions(page, "AttachInternetGateway");
      const vpcs = await openSelect(vpcField);
      await vpcs.type(vpc);
      await vpcs.expectOption(vpc, `Has ${g}`);
      await expect(
        vpcs.unavailable(vpc),
        "the VPC that holds G cannot be chosen",
      ).toHaveCount(1);
      await vpcs.close();
      await button(main, ATTACH).click(ACTION);
      await expect(errorOf(vpcField), 'the message at "VPC"').toHaveText(
        CHOOSE_A_VPC,
      );
      expect(
        sent.count(),
        "AttachInternetGateway requests that left the page",
      ).toBe(0);
      expect(
        (await gatewayDirect(ctx, port, h))?.vpcIds,
        "H's attachments, directly",
      ).toEqual([]);
    },
  );

  await lines.line(
    'S12, G selected, "Detach", "Detach"; then "Delete" → "Delete internet gateway?" naming it; type `delete`, "Delete" → "Deleted internet gateway {name}" and the row is gone; the emulator reports no gateway G',
    async () => {
      const list = await selectG();
      await button(main, DETACH).click(ACTION);
      await button(dialogOf(page), DETACH).click(ACTION);
      await expectCell(list, "Name", gName, "State", "Detached");
      await button(main, DELETE).click(ACTION);
      const dialog = dialogOf(page);
      await expect(dialog, "the dialog").toContainText(
        "Delete internet gateway?",
      );
      await expect(dialog, "the dialog names the gateway").toContainText(gName);
      await confirmWith(page, "delete", DELETE);
      await expectFlash(page, "success", `Deleted internet gateway ${gName}`);
      await expectNoRow(list, "Name", gName);
      expect(await gatewayDirect(ctx, port, g), "G, directly").toBeNull();
    },
  );

  lines.end();
});
