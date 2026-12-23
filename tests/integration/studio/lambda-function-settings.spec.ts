import createWrapper from '@cloudscape-design/components/test-utils/selectors';
import { expect, startStack, test } from './support';
import { functionTagsDirect, tagFunctionDirect } from './services/lambda/lambda-given';
import { EXECUTION_ROLE, pairValue } from './services/lambda/lambda-page';
import { settings } from './services/lambda/lambda-settings';
import { EDIT_GENERAL, GENERAL, openOnTest, toConfiguration } from './services/lambda/lambda-tasks';

test('studio.lambda-function-settings-reach-the-emulator', async ({ ctx, page }) => {
  test.setTimeout(300_000);
  const { emulatorPort: port } = await startStack(ctx);
  const { name, general, stored, reserved } = settings(ctx, port, 'st-ui');
  const { before, role, changed } = await general();
  await tagFunctionDirect(ctx, port, before.FunctionArn, { Original: 'first' });
  await openOnTest(page, name);
  await toConfiguration(page, name);

  const ui = createWrapper();
  const modal = ui.findModal();
  const dialog = page.locator(modal.toSelector());
  const button = (name: string) => page.getByRole('main').getByRole('button', { name, exact: true });
  async function open(action: string) {
    await button(action).click();
    await expect(dialog).toBeVisible();
  }
  async function submit(action = 'Save') {
    await page.locator(modal.findFooter().toSelector()).getByRole('button', { name: action, exact: true }).click();
    await expect(dialog).toBeHidden();
  }
  async function choose(label: string, value: string) {
    const select = createWrapper(modal.toSelector()).findSelect();
    await page
      .locator(select.findTrigger().toSelector())
      .and(dialog.getByRole('button', { name: label }))
      .click();
    await page.locator(select.findDropdown().findOptionByValue(value).toSelector()).click();
  }
  async function tags(expected: Record<string, string>) {
    const container = page
      .locator(ui.findContainer().toSelector())
      .filter({ has: page.getByRole('button', { name: 'Add tag', exact: true }) });
    const items = createWrapper(':scope').findKeyValuePairs().findItems();
    const direct = await functionTagsDirect(ctx, port, before.FunctionArn);
    expect(direct).toEqual(expected);
    await expect(container.locator(items.toSelector())).toHaveCount(Object.keys(direct).length);
    const keys = Object.keys(direct).sort((a, b) => {
      const first = a.toLowerCase();
      const second = b.toLowerCase();
      if (first !== second) return first < second ? -1 : 1;
      return a === b ? 0 : a < b ? -1 : 1;
    });
    for (const [index, key] of keys.entries()) {
      const item = items.get(index + 1);
      await expect(container.locator(item.findLabel().toSelector())).toHaveText(key);
      await expect(container.locator(item.findValue().toSelector())).toHaveText(direct[key]);
    }
  }
  const value = (section: string, label: string, expected: string) =>
    expect.poll(() => pairValue(page, section, label), { message: label }).toBe(expected);

  await open('Add tag');
  await dialog.getByRole('textbox', { name: 'Key', exact: true }).fill('Added');
  await dialog.getByRole('textbox', { name: 'Value', exact: true }).fill('second');
  await submit();
  await tags({ Added: 'second', Original: 'first' });
  await open('Remove tag Original');
  await submit('Remove tag');
  await tags({ Added: 'second' });

  await open(EDIT_GENERAL);
  await choose(EXECUTION_ROLE, role);
  await submit();
  await value(GENERAL, EXECUTION_ROLE, role);
  await changed();

  const retries = 'Maximum retry attempts';
  const age = 'Maximum event age (seconds)';
  await open('Set asynchronous invocation settings');
  await choose(retries, '0');
  await submit();
  await value('Asynchronous invocation', retries, '0');
  expect(await stored()).toEqual({ maximumRetryAttempts: 0 });
  await open('Edit asynchronous invocation settings');
  await dialog.getByRole('textbox', { name: age, exact: true }).fill('180');
  await submit();
  await value('Asynchronous invocation', age, '180');
  await value('Asynchronous invocation', retries, '0');
  expect(await stored()).toEqual({ maximumRetryAttempts: 0, maximumEventAgeInSeconds: 180 });

  await open('Set reserved concurrency');
  await dialog.getByRole('textbox', { name: 'Reserved concurrency', exact: true }).fill('0');
  await submit();
  await value('Reserved concurrency', 'Reserved concurrent executions', '0');
  expect(await reserved()).toBe(0);
  await open('Remove reservation');
  await submit('Remove reservation');
  await value('Reserved concurrency', 'Reserved concurrent executions', 'Not reserved');
  expect(await reserved()).toBeNull();
});
