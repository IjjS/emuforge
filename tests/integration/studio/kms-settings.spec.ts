import { expect, test } from './support';
import { SEOUL } from './support/service-screens';
import { fixture } from './services/kms/fixture';
import { button, dateText, flash, openTab, rotationHistoryView, ui } from './services/kms/screen';

test.use({ timezoneId: SEOUL.timeZone });

test('studio.kms-rotate-key', async ({ ctx, page }) => {
  const f = await fixture(ctx);
  const id = await f.seed('rotation');
  const settings = () => f.kms.getKeyRotationStatus({ KeyId: id });
  // RotateKeyOnDemand answers before the rotation is complete, and until it is the key's status names it. The history
  // is opened and compared only once the emulator reports no rotation under way; the bound only ends the wait.
  const complete = () => expect.poll(async () => (await settings()).OnDemandRotationStartDate === undefined,
    { timeout: 10_000, message: 'The emulator reports no on-demand rotation of the key under way' }).toBe(true);
  async function listed() {
    await complete();
    return (await f.kms.listKeyRotations({ KeyId: id })).Rotations ?? [];
  }
  // Every rotation of the key is asked on demand, here and by "Rotate now": the label is the outcome asked.
  await f.kms.rotateKeyOnDemand({ KeyId: id });
  await complete();
  await openTab(page, id, 'Rotation');
  const panel = page.getByRole('tabpanel', { name: 'Rotation' });
  async function verify(enabled: boolean, rotations?: number) {
    const records = await listed();
    if (rotations !== undefined) expect(records).toHaveLength(rotations);
    const status = await settings();
    expect(status.KeyRotationEnabled).toBe(enabled);
    const pairs = ui.findKeyValuePairs().findItems();
    const values = [
      ['Automatic rotation', enabled ? 'Enabled' : 'Disabled'],
      ['Rotation period', status.RotationPeriodInDays === undefined ? '–' : status.RotationPeriodInDays + ' days'],
      ['Next rotation date', status.NextRotationDate === undefined ? '–' : dateText(status.NextRotationDate)],
    ];
    for (const [i, [label, value]] of values.entries()) {
      const pair = pairs.get(i + 1);
      await expect(panel.locator(pair.findLabel().toSelector().replace(/^body /, ''))).toHaveText(label!);
      await expect(panel.locator(pair.findValue().toSelector().replace(/^body /, ''))).toHaveText(value!);
    }
    const entries = records.map(entry => [dateText(entry.RotationDate!), 'On-demand']);
    await expect.poll(() => rotationHistoryView(page), { timeout: 10_000, message: 'Rotation history shows the rotations the emulator lists' })
      .toEqual({ entries, empty: entries.length ? [] : ['No completed rotations'] });
    return records.length;
  }
  await verify(false);
  await button(page, 'Enable automatic rotation').click();
  await flash(page, 'Automatic rotation enabled.');
  const before = await verify(true);
  await button(page, 'Rotate now').click();
  await flash(page, 'On-demand rotation requested.');
  await verify(true, before + 1);
  await button(page, 'Disable automatic rotation').click();
  await flash(page, 'Automatic rotation disabled.');
  await verify(false);
});
