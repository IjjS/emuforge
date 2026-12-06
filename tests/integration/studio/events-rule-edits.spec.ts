// Changing a rule and its targets (issue 670, test-criteria/events.md, "Browser checks"): editing a rule on S8,
// editing a target in its dialog on S6, and changing a rule's tags on S6, in the built app in front of a real engine
// and emulator, each reflected in the emulator.
//
// `studio.events-edit-rule`, `studio.events-edit-target`, `studio.events-change-rule-tags`.
//
// Each check names what it makes with its own prefix `<p>` and removes it when it ends (`EventsSeeded`). A pattern,
// an ARN, a state or a tag a line compares is read from the emulator in the run. Words, direct calls and readers:
// `services/events/events.ts`.

import { expect, startStack, test } from './support';
import { expectPairs } from './support/aws-entries';
import { ACTION, addressOf, heading } from './support/frame';
import { Lines } from './support/lines';
import { checkPrefix } from './support/service-screens';
import {
  ADD_TAG,
  answered,
  attributeEditor,
  chooseListed,
  chooseOption,
  chosenLabelOf,
  dialogOf,
  EDIT_RULE,
  editRuleHeading,
  editRulePath,
  editRuleScreen,
  editTarget,
  editTargetDialog,
  EventsSeeded,
  expectFlash,
  expectTags,
  expectTargetIds,
  finish,
  fixedChoiceShown,
  MANAGE_TAGS,
  MATCHED_EVENT,
  NONE,
  open,
  pairsIn,
  roleArnListed,
  RULE_HAS_NO_ROLE,
  ruleDirect,
  rulePath,
  ruleSaved,
  ruleScreen,
  ruleTagsSaved,
  SAVE,
  selectOf,
  shownTargets,
  tagsDirect,
  targetCell,
  targetSaved,
  targetsDirect,
} from './services/events/events';

/** A text as a screen draws it: every run of white space one space, none at its ends. */
const norm = (text: string) => text.replace(/\s+/g, ' ').trim();

test('studio.events-edit-rule', async ({ ctx, page }) => {
  const stack = await startStack(ctx);
  const port = stack.emulatorPort;
  const lines = new Lines(ctx);
  const p = checkPrefix(ctx, 'ek-edit');
  const seeded = new EventsSeeded(ctx, port, p);
  const bus = (await seeded.bus(`${p}-edit`)).Name;
  const role = await seeded.role(`${p}-role`);
  const queue = await seeded.queue(`${p}-q`);
  const rule = await seeded.rule(bus, 'orders', {
    pattern: '{"source":["shop"]}',
    description: 'Reads orders',
    tags: { team: 'core' },
  });
  await seeded.targets(bus, rule, [{ Id: 'to-q', Arn: queue.arn }]);
  const before = await ruleDirect(ctx, port, bus, rule);
  const targetsBefore = await targetsDirect(ctx, port, bus, rule);
  const entered = '{\n  "source": ["shop", "store"]\n}';
  const s = editRuleScreen(page);

  await lines.line(
    'On the rule\'s page choose "Edit rule" → the Edit rule page shows the rule\'s name, its description and its pattern as the emulator stores it, and "Role" on "None"',
    async () => {
      expect(before.EventPattern, 'the pattern the emulator stores').toBeTruthy();
      expect(before.RoleArn, 'the rule has no role, directly').toBeUndefined();
      await open(page, rulePath(bus, rule), rule);
      await ruleScreen(page).link(EDIT_RULE).click(ACTION);
      await expect(page, 'the address of Edit rule').toHaveURL(addressOf(editRulePath(bus, rule)), { timeout: 15_000 });
      await expect(heading(page, editRuleHeading(rule)), `the h1 "${editRuleHeading(rule)}"`).toBeVisible({
        timeout: 15_000,
      });
      await expect(s.name(rule), 'the rule\'s name under "Rule name"').toHaveText(rule);
      await expect(s.description, 'the description').toHaveValue(before.Description ?? '');
      await expect(s.pattern, 'the pattern as the emulator stores it').toHaveValue(before.EventPattern ?? '');
      await expect(selectOf(s.roleField), '"Role" on "None"').toHaveText(fixedChoiceShown(NONE, RULE_HAS_NO_ROLE));
    },
  );

  await lines.line(
    'Enter another pattern of two lines, clear the description, choose the role, choose "Save" → the rule\'s page with the flash "Rule {rule} saved.", its details showing the pattern as entered and the role\'s ARN',
    async () => {
      await open(page, editRulePath(bus, rule), editRuleHeading(rule));
      await expect(s.pattern, 'the pattern read before it is changed').toHaveValue(before.EventPattern ?? '');
      await s.pattern.fill(entered, ACTION);
      await s.description.fill('', ACTION);
      await chooseListed(s.roleField, role.arn);
      await expect(chosenLabelOf(s.roleField), `the role choice shows ${role.name}`).toHaveText(role.name);
      await answered(page, 'PutRule', () => s.save.click(ACTION));
      await expect(page, "the rule's page, at its address").toHaveURL(addressOf(rulePath(bus, rule)), {
        timeout: 15_000,
      });
      await expect(heading(page, rule), `the h1 "${rule}"`).toBeVisible();
      await expectFlash(page, 'success', ruleSaved(rule));
      await expectPairs(page, { 'Event pattern': norm(entered), 'Role ARN': role.arn });
    },
  );

  await lines.line(
    'Afterwards the emulator describes the rule with the pattern as entered, byte for byte, no description, the role\'s ARN as `ListRoles` gives it, and the state it had before; it still lists the target as it was and the tag `team=core` for the rule\'s ARN',
    async () => {
      const after = await ruleDirect(ctx, port, bus, rule);
      expect(
        { pattern: after.EventPattern, description: after.Description, role: after.RoleArn, state: after.State },
        'the rule, directly',
      ).toEqual({
        pattern: entered,
        description: undefined,
        role: await roleArnListed(ctx, port, role.name),
        state: before.State,
      });
      expect(await targetsDirect(ctx, port, bus, rule), 'the target, directly, as it was').toEqual(targetsBefore);
      expect(await tagsDirect(ctx, port, after.Arn ?? ''), "the rule's tags, directly").toEqual({ team: 'core' });
    },
  );

  await finish(lines, seeded);
});

test('studio.events-edit-target', async ({ ctx, page }) => {
  const stack = await startStack(ctx);
  const port = stack.emulatorPort;
  const lines = new Lines(ctx);
  const p = checkPrefix(ctx, 'ek-tgt');
  const seeded = new EventsSeeded(ctx, port, p);
  const bus = (await seeded.bus(`${p}-tgt`)).Name;
  const first = await seeded.queue(`${p}-first`);
  const second = await seeded.queue(`${p}-second`);
  const role = await seeded.role(`${p}-role`);
  const rule = await seeded.rule(bus, 'routes', { pattern: '{"source":["shop"]}' });
  const id = 'to-first';
  await seeded.targets(bus, rule, [{ Id: id, Arn: first.arn }]);
  const template = '{"n": <n>}';
  const d = editTargetDialog(page);

  await lines.line(
    'On the rule\'s page choose the target\'s "Edit" → the dialog "Edit target {id}" shows the target\'s ID and ARN and "Matched event"',
    async () => {
      await open(page, rulePath(bus, rule), rule);
      await expectTargetIds(page, [id]);
      await ruleScreen(page).edit(id).click(ACTION);
      await expect(d.dialog, 'the dialog').toBeVisible();
      await expect(
        d.dialog.getByRole('heading', { name: editTarget(id), exact: true }),
        `the dialog's heading "${editTarget(id)}"`,
      ).toBeVisible();
      await expect
        .poll(() => pairsIn(d.dialog), { message: "the target's ID and ARN", timeout: 15_000 })
        .toEqual({ 'Target ID': id, ARN: first.arn });
      await expect(selectOf(d.receives), `"${MATCHED_EVENT}"`).toHaveText(MATCHED_EVENT);
    },
  );

  await lines.line(
    'Choose "Transformed", add the input path `n` = `$.detail.n`, enter the template `{"n": <n>}`, open the delivery settings, choose the second queue as dead-letter queue, enter 3 retry attempts, choose the role, choose "Save" → the dialog closes, the flash says "Target {id} saved." and the target\'s row shows "Transformed" with that path and template, the dead-letter queue\'s ARN and the retry attempts',
    async () => {
      if ((await d.dialog.count()) === 0) {
        await open(page, rulePath(bus, rule), rule);
        await expectTargetIds(page, [id]);
        await ruleScreen(page).edit(id).click(ACTION);
        await expect(d.dialog, 'the dialog').toBeVisible();
      }
      await chooseOption(d.receives, 'transformed');
      await d.paths.add.click(ACTION);
      await expect(d.paths.rows, 'the input path rows after "Add input path"').toHaveCount(1);
      await d.paths.first(1).fill('n', ACTION);
      await d.paths.second(1).fill('$.detail.n', ACTION);
      await d.template.fill(template, ACTION);
      if ((await d.delivery.getAttribute('aria-expanded')) !== 'true') await d.delivery.click(ACTION);
      await expect(d.delivery, 'the delivery settings, open').toHaveAttribute('aria-expanded', 'true');
      await chooseListed(d.deadLetter, second.arn);
      await d.retryAttempts.fill('3', ACTION);
      await chooseListed(d.role, role.arn);
      await answered(page, 'PutTargets', () => d.save.click(ACTION));
      await expect(dialogOf(page), 'the dialog after the save').toHaveCount(0, { timeout: 15_000 });
      await expectFlash(page, 'success', targetSaved(id));
      await expect
        .poll(
          async () => {
            const row = (await shownTargets(page)).find((each) => each.ID === id);
            if (row === undefined) return null;
            const details = await pairsIn(await targetCell(page, id, 'Details'));
            return {
              transformed: row.Receives?.startsWith('Transformed') ?? false,
              receives: await pairsIn(await targetCell(page, id, 'Receives')),
              deadLetter: details['Dead-letter queue ARN'] ?? null,
              retries: details['Maximum retry attempts'] ?? null,
            };
          },
          { message: "the target's row after the save", timeout: 15_000 },
        )
        .toEqual({
          transformed: true,
          receives: { 'Input paths': norm(JSON.stringify({ n: '$.detail.n' }, null, 2)), 'Input template': template },
          deadLetter: second.arn,
          retries: '3',
        });
    },
  );

  await lines.line(
    'Afterwards the emulator lists for the rule that one target, with its `Id` and `Arn` as before, the input transformer, dead-letter queue (the second queue\'s ARN as `GetQueueAttributes` gives it), retry policy and role as entered, and no constant or path input',
    async () => {
      expect(await targetsDirect(ctx, port, bus, rule), 'the target, directly').toEqual([
        {
          Id: id,
          Arn: first.arn,
          InputTransformer: { InputPathsMap: { n: '$.detail.n' }, InputTemplate: template },
          DeadLetterConfig: { Arn: second.arn },
          RetryPolicy: { MaximumRetryAttempts: 3 },
          RoleArn: await roleArnListed(ctx, port, role.name),
        },
      ]);
    },
  );

  await finish(lines, seeded);
});

test('studio.events-change-rule-tags', async ({ ctx, page }) => {
  const stack = await startStack(ctx);
  const port = stack.emulatorPort;
  const lines = new Lines(ctx);
  const p = checkPrefix(ctx, 'ek-tags');
  const seeded = new EventsSeeded(ctx, port, p);
  const bus = (await seeded.bus(`${p}-tags`)).Name;
  const rule = await seeded.rule(bus, 'tagged', { pattern: '{"source":["shop"]}' });
  const arn = (await ruleDirect(ctx, port, bus, rule)).Arn ?? '';
  await seeded.tag(arn, { keep: '1', change: 'old', drop: '1' });
  const s = ruleScreen(page);
  const after = { keep: '1', change: 'new', added: 'yes' };

  await lines.line(
    "Open the rule's page → its Tags table holds exactly the three tags the emulator lists for the rule's ARN",
    async () => {
      const direct = await tagsDirect(ctx, port, arn);
      expect(direct, 'the three tags, directly').toEqual({ keep: '1', change: 'old', drop: '1' });
      await open(page, rulePath(bus, rule), rule);
      await expectTags(s.tags, direct, 'the tags the page shows');
    },
  );

  await lines.line(
    'Choose "Manage tags", change `change` to `new`, remove `drop`, add `added=yes`, choose "Save" → the flash "Tags of {rule} saved." and the Tags table shows `keep=1`, `change=new`, `added=yes`',
    async () => {
      const dialog = dialogOf(page);
      const editor = attributeEditor(dialog, ADD_TAG);
      await open(page, rulePath(bus, rule), rule);
      await expectTags(s.tags, { keep: '1', change: 'old', drop: '1' }, 'the three tags before the change');
      await s.button(MANAGE_TAGS).click(ACTION);
      await expect(editor.rows, 'the rows of the tag editor').toHaveCount(3);
      await editor.second(await editor.rowOf('change')).fill('new', ACTION);
      await editor.remove(await editor.rowOf('drop')).click(ACTION);
      await expect(editor.rows, 'the rows after removing `drop`').toHaveCount(2);
      await editor.add.click(ACTION);
      await expect(editor.rows, 'the rows after "Add tag"').toHaveCount(3);
      await editor.first(3).fill('added', ACTION);
      await editor.second(3).fill('yes', ACTION);
      await dialog.getByRole('button', { name: SAVE, exact: true }).click(ACTION);
      await expectFlash(page, 'success', ruleTagsSaved(rule));
      await expect(dialog, 'the dialog after the save').toHaveCount(0);
      await expectTags(s.tags, after, 'the tags the page shows after the save');
    },
  );

  await lines.line(
    "Afterwards the emulator lists for the rule's ARN exactly `keep=1`, `change=new`, `added=yes`",
    async () => {
      expect(await tagsDirect(ctx, port, arn), 'the tags, directly').toEqual(after);
    },
  );

  await finish(lines, seeded);
});
