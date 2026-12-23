import { expect, startStack, test } from './support';
import { headerHeading, modalDialog } from './support/service-screens';
import { expectPairs } from './support/aws-entries';
import { given, rich } from './services/cloudfront/direct';
import {
  expectTags,
  main,
  select,
  button,
  link,
  flash,
  table,
  ui,
  input,
  follow,
  list,
} from './services/cloudfront/screen';

test('studio.cloudfront-inspect', async ({ ctx, page }) => {
  await startStack(ctx);
  const g = given(ctx);
  const id = await g.seed(await g.config(true), true);
  const { distribution, config, etag } = await g.deployed(id);
  await page.goto('/aws/cloudfront');
  await page.getByRole('link', { name: 'Distributions' }).first().click();
  await follow(page, id);
  await expect(main(page)).toContainText(distribution.DomainName!);
  // This fixture has no path behaviors. The target and policy belong to its default behavior.
  await expectPairs(page, {
    Status: distribution.Status!,
    'Enabled state': config.Enabled ? 'Enabled' : 'Disabled',
    'Origin domain': config.Origins!.Items![0].DomainName!,
    'Target origin ID': config.DefaultCacheBehavior!.TargetOriginId!,
    'Cache policy ID': config.DefaultCacheBehavior!.CachePolicyId!,
    Comment: config.Comment!,
  });
  await expectTags(page, await g.pairs(distribution.ARN!));
  await g.update(id, { ...config, Comment: g.name() }, etag);
  const changed = await g.read(id);
  await button(page, 'Refresh').click();
  await expect(main(page)).toContainText(changed.config.Comment!);
  await expect(headerHeading(page)).toHaveText(id);
});
test('studio.cloudfront-create', async ({ ctx, page }) => {
  await startStack(ctx);
  const g = given(ctx),
    policy = await g.managed();
  const Id = g.name(),
    DomainName = g.name() + '.example.invalid',
    Comment = g.name();
  g.own(async () => {
    for (const item of await g.all()) if (item.Comment === Comment) await g.removeAfterCreate(item.Id!);
  });
  await page.goto(list);
  await link(page, 'Create distribution').click();
  await button(page, 'Add origin').click();
  await input(page, 'Origin ID').fill(Id);
  await input(page, 'Origin domain').fill(DomainName);
  await select(page, 'Target origin or origin group', Id);
  await select(page, 'Viewer protocol policy', 'https-only');
  await select(page, 'Cache policy', policy.Id!);
  await select(page, 'Enabled', 'true');
  await input(page, 'Comment').fill(Comment);
  await button(page, 'Create distribution').click();
  await expect(flash(page)).toContainText('Created distribution');
  const id = (await g.all()).find((item) => item.Comment === Comment)!.Id!;
  await expect(flash(page)).toContainText(id);
  await expect(headerHeading(page)).toHaveText(id);
  expect((await g.read(id)).config).toMatchObject({
    Enabled: true,
    Comment,
    Origins: { Quantity: 1, Items: [{ Id, DomainName }] },
    DefaultCacheBehavior: { TargetOriginId: Id, ViewerProtocolPolicy: 'https-only', CachePolicyId: policy.Id },
  });
});
test('studio.cloudfront-edit', async ({ ctx, page }) => {
  await startStack(ctx);
  const g = given(ctx);
  const id = await g.seed(await rich(g), true);
  const { config, distribution } = await g.read(id);
  const pairs = await g.pairs(distribution.ARN!);
  await page.goto(list + '/' + id);
  await expectPairs(page, { 'Enabled state': 'Enabled' });
  await link(page, 'Edit').click();
  const field = input(page, 'Origin domain');
  await expect(field).toHaveValue(config.Origins!.Items![0].DomainName!);
  const domain = g.name() + '.example.invalid';
  await field.fill(domain);
  await select(page, 'Enabled', 'false');
  await button(page, 'Save changes').click();
  await expect(flash(page)).toContainText(id);
  await expect(headerHeading(page)).toHaveText(id);
  await expect(main(page)).toContainText(domain);
  await expectPairs(page, { 'Enabled state': 'Disabled' });
  config.Origins!.Items![0].DomainName = domain;
  config.Enabled = false;
  expect((await g.read(id)).config).toEqual(config);
  expect(await g.pairs(distribution.ARN!)).toEqual(pairs);
});
test('studio.cloudfront-delete', async ({ ctx, page }) => {
  await startStack(ctx);
  const g = given(ctx),
    id = await g.seed();
  const d = await g.deployed(id);
  expect(d.config.Enabled).toBe(false);
  await page.goto(list);
  await follow(page, id);
  await expect(main(page)).toContainText(d.etag);
  await button(page, 'Refresh').click();
  await expect(main(page)).toContainText(d.distribution.Status!);
  await button(page, 'Delete').click();
  const modal = modalDialog(page);
  await modal.getByRole('textbox').fill(id);
  await modal.getByRole('button', { name: 'Delete' }).click();
  await expect(flash(page)).toContainText(id);
  await expect(page).toHaveURL((url) => url.pathname === list);
  await expect
    .poll(async () => {
      const empty = page.locator(ui.findTable().findEmptySlot().toSelector());
      const rows = page.locator(ui.findTable().findRows().toSelector());
      return (await empty.isVisible()) || (await rows.count()) > 0;
    })
    .toBe(true);
  await expect(table(page)).not.toContainText(id);
  await g.absent(id);
});
test('studio.cloudfront-invalidate', async ({ ctx, page }) => {
  await startStack(ctx);
  const g = given(ctx),
    id = await g.seed();
  const batch = await g.batch(id);
  await page.goto(list + '/' + id);
  await page.locator(ui.findHeader().findActions().toSelector()).getByRole('link', { name: 'Invalidations' }).click();
  await follow(page, batch.Id!);
  await expect(main(page)).toContainText(batch.InvalidationBatch!.CallerReference!);
  await expect(main(page)).toContainText(batch.InvalidationBatch!.Paths!.Items![0]);
  await page.locator(ui.findBreadcrumbGroup().toSelector()).getByRole('link', { name: 'Invalidations' }).click();
  await link(page, 'Create invalidation').click();
  const paths = ['/' + g.name(), '/' + g.name() + '/*'];
  await input(page, 'Path 1').fill(paths[0]);
  await button(page, 'Add path').click();
  await input(page, 'Path 2').fill(paths[1]);
  await button(page, 'Create invalidation').click();
  await expect(flash(page)).toContainText('Submitted invalidation');
  const listed = (await g.cf.listInvalidations({ DistributionId: id })).InvalidationList!.Items!;
  const made = listed.find((x) => x.Id !== batch.Id)!;
  await expect(headerHeading(page)).toHaveText(made.Id!);
  await expect(flash(page)).toContainText(made.Id!);
  const held = (await g.cf.getInvalidation({ DistributionId: id, Id: made.Id })).Invalidation!;
  expect(held.Id).toBe(made.Id);
  expect(held.InvalidationBatch!.Paths).toEqual({ Quantity: paths.length, Items: paths });
  for (const path of paths) await expect(main(page)).toContainText(path);
});
