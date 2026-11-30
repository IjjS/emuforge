// The entries of Step Functions in the area's navigation, in the built app in front of a real engine and emulator
// (test-criteria.md, issue 86; the entries by issue 650's rule).
//
// `studio.states-entries-lead-to-a-screen-or-no-screen-yet`.
//
// The entries are the requirement's table, held in `services/states/states.ts` (`ENTRIES`); the navigation is read
// with the readers of `support/aws-entries.ts`. The machine and the execution the check makes carry its prefix `<p>`
// and are deleted when it ends (`StatesSeeded`).

import { expect, startStack, test } from './support';
import { expectOneCurrent, navigationLink, navigationTree, shownInStatement, statement } from './support/aws-entries';
import { ACTION, addressOf, heading } from './support/frame';
import { Lines } from './support/lines';
import { action, goTo, nothingChanged } from './support/no-screen-part';
import { checkPrefix } from './support/service-screens';
import {
  CREATE_PATH,
  CREATE_STATE_MACHINE,
  EDIT,
  editPath,
  ENTRIES,
  executionPath,
  EXECUTIONS_ENTRY,
  machinePath,
  NAVIGATION_HEADER,
  nameOf,
  open,
  PASS_DEFINITION,
  START_EXECUTION,
  startPath,
  STATE_MACHINES,
  STATE_MACHINES_PATH,
  STATES_PATH,
  StatesSeeded,
} from './services/states/states';

test('studio.states-entries-lead-to-a-screen-or-no-screen-yet', async ({ ctx, page }) => {
  const stack = await startStack(ctx);
  const port = stack.emulatorPort;
  const lines = new Lines(ctx);
  const p = checkPrefix(ctx, 'sfnentries');
  const seeded = new StatesSeeded(ctx, port, p);
  const role = await seeded.plainRole(`${p}-role`);
  const machine = await seeded.machine(`${p}-nav`, PASS_DEFINITION, role);
  const execution = await seeded.run(machine, 'nav-1', {});
  const wanted = ENTRIES.map((entry) => `${entry.label} → ${entry.path}`);
  /** The navigation's header and its links below it, in order, as pairs of label and path. */
  const navigation = async () => {
    const tree = await navigationTree(page);
    return { header: tree.header, links: tree.links.map((link) => `${link.text} → ${link.href}`) };
  };
  const expectNavigation = (what: string) =>
    expect.poll(navigation, { message: what, ...ACTION }).toEqual({ header: NAVIGATION_HEADER, links: wanted });

  await lines.line(
    "Each entry of that table is in the navigation under its label and leads to its path, in the table's order, and the navigation holds no other link below the service's header \"Step Functions\"",
    async () => {
      await open(page, STATE_MACHINES_PATH, STATE_MACHINES);
      await expectNavigation("the navigation's links are the table's entries, in its order, and no other");
      const tree = await navigationTree(page);
      expect(tree.links.filter((link) => !link.shown).map((link) => link.text), 'the entries whose label is not drawn').toEqual([]);
    },
  );

  await lines.line('"State machines" leads to its screen, named by its title; `/aws/states` opens the same screen', async () => {
    await open(page, ENTRIES[1]!.path, ENTRIES[1]!.label);
    await navigationLink(page, STATE_MACHINES_PATH).click(ACTION);
    await expect(page, 'the address of "State machines"').toHaveURL(addressOf(STATE_MACHINES_PATH));
    await expect(heading(page, STATE_MACHINES), 'the screen titled "State machines"').toBeVisible();
    await expectOneCurrent(page, STATE_MACHINES);
    await expect(nothingChanged(page), 'the sentence of a page without a screen').toHaveCount(0);

    await open(page, STATES_PATH, STATE_MACHINES);
    await expectOneCurrent(page, STATE_MACHINES);
    await expect(nothingChanged(page), 'the sentence of a page without a screen at /aws/states').toHaveCount(0);
  });

  await lines.line(
    'Every other entry of that table leads to the area\'s page for an entry without a screen: it is titled by the entry\'s label, keeps the service\'s navigation with that entry current, and is not the area\'s "Page not found"; the page of "Executions" says they are shown in a state machine\'s page of State machines',
    async () => {
      await open(page, STATE_MACHINES_PATH, STATE_MACHINES);
      for (const entry of ENTRIES.filter((each) => !each.screen)) {
        await navigationLink(page, entry.path).click(ACTION);
        await expect(page, `the address of "${entry.label}"`).toHaveURL(addressOf(entry.path));
        await expect(heading(page, entry.label), `the page titled "${entry.label}"`).toBeVisible();
        await expect(nothingChanged(page), `the sentence of the area's page for an entry without a screen at ${entry.path}`).toBeVisible();
        await expectOneCurrent(page, entry.label);
        await expectNavigation(`the service's navigation on the page of "${entry.label}"`);
        await expect(heading(page, 'Page not found'), `"Page not found" at ${entry.path}`).toHaveCount(0);
        if (entry.path === EXECUTIONS_ENTRY.path) {
          await expect(statement(page, shownInStatement(EXECUTIONS_ENTRY.shownPlace)), 'the page of "Executions" says where they are shown').toBeVisible();
          await expect(action(page, goTo(STATE_MACHINES)), 'its action leads to State machines').toHaveAttribute('href', STATE_MACHINES_PATH);
        }
      }
    },
  );

  await lines.line(
    'Create state machine, a machine\'s page, Edit, Start execution and an execution\'s page keep "State machines" current in the navigation',
    async () => {
      const name = nameOf(machine);
      for (const [path, title] of [
        [CREATE_PATH, CREATE_STATE_MACHINE],
        [machinePath(machine), name],
        [editPath(machine), `${EDIT} ${name}`],
        [startPath(machine), START_EXECUTION],
        [executionPath(execution.executionArn), 'nav-1'],
      ] as const) {
        await open(page, path, title);
        await expectNavigation(`the service's navigation on "${title}"`);
        await expectOneCurrent(page, STATE_MACHINES);
      }
    },
  );

  lines.end();
});
