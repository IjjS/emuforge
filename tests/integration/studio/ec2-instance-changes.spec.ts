// Each case starts with an instance created directly in the local emulator.
import { expect, test } from './support';
import { chooseOption, field, valuePartsOf } from './services/ec2/ec2';
import { edit, instanceFixture, save } from './services/ec2/instance-changes';

test('studio.ec2-change-instance-type', async ({ ctx, page }) => {
  const f = await instanceFixture(ctx, 'edittype');
  await f.seeded.stop(f.id);
  const stopped = (await f.direct())?.state;
  await f.open(page);
  const dialog = await edit(page, 'Change instance type');
  await chooseOption(field(dialog, 'Instance type'), 't3.small', 't3.small');
  await save(page);
  await expect.poll(() => valuePartsOf(page.getByRole('main'), 'Type')).toContain('t3.small');
  expect(await f.direct()).toMatchObject({ type: 't3.small', state: stopped });
});

