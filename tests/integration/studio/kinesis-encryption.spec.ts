import createWrapper from '@cloudscape-design/components/test-utils/selectors';
import { expect, startStack, test } from './support';
import { keys, settingsStream } from './services/kinesis/settings';
import {
  button,
  confirm,
  detailsNow,
  expectFlash,
  FOLLOW_BOUND_MS,
  modal,
  modalHeader,
  streamRow,
  STREAMS_PATH,
  tableTitled,
} from './services/kinesis/screen';

test('studio.kinesis-change-stream-encryption', async ({ ctx, page }) => {
  const { emulatorPort } = await startStack(ctx, { ownEmulator: true });
  const g = await settingsStream(ctx, emulatorPort, 'encrypt');
  const k = keys(ctx, emulatorPort, g.prefix);
  const first = await k.aliased('first');
  const second = await k.aliased('second');
  expect(g.initial.EncryptionType).toBe('NONE');

  await page.goto(STREAMS_PATH);
  expect(await streamRow(page, g.name)).toBeDefined();
  await tableTitled(page, 'Streams').getByRole('link', { name: g.name, exact: true }).click();

  async function visibleEncryption(arn?: string) {
    await expect
      .poll(
        async () => {
          const details = await detailsNow(page);
          return { status: details.Status, values: details.Encryption?.split(/\s+/).slice(0, arn ? 2 : 1) };
        },
        { timeout: FOLLOW_BOUND_MS },
      )
      .toEqual({ status: 'Active', values: arn ? ['KMS', arn] : ['None'] });
    if (arn) await expect(button(page, 'Copy key ID')).toBeVisible();
    else await expect(button(page, 'Copy key ID')).toHaveCount(0);
  }

  await visibleEncryption();
  const select = createWrapper().findSelect();
  for (const [action, key, result] of [
    ['Start encryption', first, 'Encryption requested'],
    ['Change key', second, 'Key change requested'],
  ] as const) {
    await button(page, action).click();
    await expect(modalHeader(page)).toHaveText(action);
    await modal(page)
      .locator(
        select
          .findTrigger()
          .toSelector()
          .replace(/^body /, ''),
      )
      .click();
    await page.locator(select.findDropdown().findOptionByValue(key.arn).toSelector()).click();
    await confirm(page, 'Save');
    await expectFlash(page, result + ' for ' + g.name + '.');
    await visibleEncryption(key.arn);
    expect(await g.settled()).toMatchObject({ EncryptionType: 'KMS', KeyId: key.arn });
  }

  await button(page, 'Stop encryption').click();
  await expect(modalHeader(page)).toHaveText('Stop encryption for ' + g.name + '?');
  await confirm(page, 'Stop encryption');
  await expectFlash(page, 'Requested that encryption stop for ' + g.name + '.');
  await visibleEncryption();
  const after = await g.settled();
  expect(after.EncryptionType).toBe(g.initial.EncryptionType);
  expect(after.KeyId).toBe(g.initial.KeyId);
});
