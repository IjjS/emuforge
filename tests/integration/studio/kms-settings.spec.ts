import { expect, test } from './support';
import { SEOUL } from './support/service-screens';
import { fixture } from './services/kms/fixture';
import { button, dateText, flash, openTab, rotationHistoryView, ui } from './services/kms/screen';

test.use({ timezoneId: SEOUL.timeZone });

test('studio.kms-rotate-key', async ({ ctx, page }) => {
  const f = await fixture(ctx);
  const id = await f.seed('rotation');
  // Rotated once directly first: the emulator lists a key's rotations from its second on-demand rotation on, so the
  // history compared after "Rotate now" holds a row. Both rotations are asked on demand: the label is the outcome asked.
  await f.kms.rotateKeyOnDemand({ KeyId: id });
  const settings = () => f.kms.getKeyRotationStatus({ KeyId: id });
  const history = () => f.kms.listKeyRotations({ KeyId: id });
  await openTab(page, id, 'Rotation');
  const panel = page.getByRole('tabpanel', { name: 'Rotation' });
  async function verify(enabled: boolean, atLeast = 0) {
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
    await expect.poll(async () => {
      const records = (await history()).Rotations ?? [];
      if (records.length < atLeast) return { rows: records.length, atLeast };
      const entries = records.map(entry => [dateText(entry.RotationDate!), 'On-demand']);
      const expected = { entries, empty: entries.length ? [] : ['No completed rotations'] };
      const shown = await rotationHistoryView(page);
      return JSON.stringify(shown) === JSON.stringify(expected) ? 'matched' : { shown, expected };
    }, { timeout: 10_000, message: 'Settled Rotation history matches a fresh direct ListKeyRotations read' }).toBe('matched');
  }
  await verify(false);
  await button(page, 'Enable automatic rotation').click();
  await flash(page, 'Automatic rotation enabled.');
  await verify(true);
  const readAfterRotation = async () => {
    const rotation = await page.waitForResponse(response => response.request().headers()['x-amz-target']?.endsWith('.RotateKeyOnDemand') === true);
    expect(rotation.ok()).toBe(true);
    expect(rotation.request().postDataJSON()).toMatchObject({ KeyId: id });
    const read = await page.waitForRequest(request =>
      request.headers()['x-amz-target']?.endsWith('.ListKeyRotations') === true && request.postDataJSON().KeyId === id);
    const response = await read.response();
    expect(response?.ok()).toBe(true);
    await response!.finished();
  };
  await Promise.all([readAfterRotation(), button(page, 'Rotate now').click()]);
  await flash(page, 'On-demand rotation requested.');
  await verify(true, 1);
  await button(page, 'Disable automatic rotation').click();
  await flash(page, 'Automatic rotation disabled.');
  await verify(false);
});
