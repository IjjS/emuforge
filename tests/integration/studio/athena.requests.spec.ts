import { test, ownEmulatorStudio } from './support/request-check';
import { check } from './services/athena/check';
import { choices } from './services/athena/choices';
import { executions, run } from './services/athena/executions';
import { named, statement } from './services/athena/saved';
import { create, edit } from './services/athena/settings';
import { deletion, tags } from './services/athena/groups';

test('studio.athena-request-groups', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await choices(check(ctx, studio, emulatorPort), 'groups');
});

test('studio.athena-request-group', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await choices(check(ctx, studio, emulatorPort), 'group');
});

test('studio.athena-request-group-missing', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await choices(check(ctx, studio, emulatorPort), 'group-missing');
});

test('studio.athena-request-catalogs', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await choices(check(ctx, studio, emulatorPort), 'catalogs');
});

test('studio.athena-request-databases', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await choices(check(ctx, studio, emulatorPort), 'databases');
});

test('studio.athena-request-engines', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await choices(check(ctx, studio, emulatorPort), 'engines');
});

test('studio.athena-request-sizes', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await choices(check(ctx, studio, emulatorPort), 'sizes');
});

test('studio.athena-request-instances', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await choices(check(ctx, studio, emulatorPort), 'instances');
});

test('studio.athena-request-identity', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await choices(check(ctx, studio, emulatorPort), 'identity');
});

test('studio.athena-request-buckets', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await choices(check(ctx, studio, emulatorPort), 'buckets');
});

test('studio.athena-request-roles', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await choices(check(ctx, studio, emulatorPort), 'roles');
});

test('studio.athena-request-logs', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await choices(check(ctx, studio, emulatorPort), 'logs');
});

test('studio.athena-request-keys', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await choices(check(ctx, studio, emulatorPort), 'keys');
});

test('studio.athena-request-history', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await executions(check(ctx, studio, emulatorPort), 'history');
});

test('studio.athena-request-execution-batch', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await executions(check(ctx, studio, emulatorPort), 'execution-batch');
});

test('studio.athena-request-execution-partial', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await executions(check(ctx, studio, emulatorPort), 'execution-partial');
});

test('studio.athena-request-execution', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await executions(check(ctx, studio, emulatorPort), 'execution');
});

test('studio.athena-request-execution-failed', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await executions(check(ctx, studio, emulatorPort), 'execution-failed');
});

test('studio.athena-request-execution-missing', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await executions(check(ctx, studio, emulatorPort), 'execution-missing');
});

test('studio.athena-request-runtime', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await executions(check(ctx, studio, emulatorPort), 'runtime');
});

test('studio.athena-request-rows', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await executions(check(ctx, studio, emulatorPort), 'rows');
});

test('studio.athena-request-rows-empty', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await executions(check(ctx, studio, emulatorPort), 'rows-empty');
});

test('studio.athena-request-rows-failed', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await executions(check(ctx, studio, emulatorPort), 'rows-failed');
});

test('studio.athena-request-manifest', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await executions(check(ctx, studio, emulatorPort), 'manifest');
});

test('studio.athena-request-manifest-refused', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await executions(check(ctx, studio, emulatorPort), 'manifest-refused');
});

test('studio.athena-request-stop', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await executions(check(ctx, studio, emulatorPort), 'stop');
});

test('studio.athena-request-run', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await run(check(ctx, studio, emulatorPort), 'run');
});

test('studio.athena-request-run-catalog', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await run(check(ctx, studio, emulatorPort), 'run-catalog');
});

test('studio.athena-request-run-full', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await run(check(ctx, studio, emulatorPort), 'run-full');
});

test('studio.athena-request-run-enforced', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await run(check(ctx, studio, emulatorPort), 'run-enforced');
});

test('studio.athena-request-run-reuse', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await run(check(ctx, studio, emulatorPort), 'run-reuse');
});

test('studio.athena-request-run-prepared', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await run(check(ctx, studio, emulatorPort), 'run-prepared');
});

test('studio.athena-request-run-refused', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await run(check(ctx, studio, emulatorPort), 'run-refused');
});

test('studio.athena-request-run-disabled', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await run(check(ctx, studio, emulatorPort), 'run-disabled');
});

test('studio.athena-request-create-group', async ({ ctx, studio }) => {
  await create(check(ctx, studio, ctx.emulatorPort), 'create-group');
});

test('studio.athena-request-create-group-tags', async ({ ctx, studio }) => {
  await create(check(ctx, studio, ctx.emulatorPort), 'create-group-tags');
});

test('studio.athena-request-create-group-full', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await create(check(ctx, studio, emulatorPort), 'create-group-full');
});

test('studio.athena-request-create-group-output', async ({ ctx, studio }) => {
  await create(check(ctx, studio, ctx.emulatorPort), 'create-group-output');
});

test('studio.athena-request-create-group-duplicate', async ({ ctx, studio }) => {
  await create(check(ctx, studio, ctx.emulatorPort), 'create-group-duplicate');
});

test('studio.athena-request-edit-group', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await edit(check(ctx, studio, emulatorPort), 'edit-group');
});

test('studio.athena-request-edit-settings', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await edit(check(ctx, studio, emulatorPort), 'edit-settings');
});

test('studio.athena-request-edit-output', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await edit(check(ctx, studio, emulatorPort), 'edit-output');
});

test('studio.athena-request-edit-managed', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await edit(check(ctx, studio, emulatorPort), 'edit-managed');
});

test('studio.athena-request-edit-blocks', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await edit(check(ctx, studio, emulatorPort), 'edit-blocks');
});

test('studio.athena-request-edit-remove', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await edit(check(ctx, studio, emulatorPort), 'edit-remove');
});

test('studio.athena-request-edit-missing', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await edit(check(ctx, studio, emulatorPort), 'edit-missing');
});

test('studio.athena-request-tags', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await tags(check(ctx, studio, emulatorPort), 'tags');
});

test('studio.athena-request-tag', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await tags(check(ctx, studio, emulatorPort), 'tag');
});

test('studio.athena-request-untag', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await tags(check(ctx, studio, emulatorPort), 'untag');
});

test('studio.athena-request-delete-group', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await deletion(check(ctx, studio, emulatorPort), 'delete-group');
});

test('studio.athena-request-delete-refused', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await deletion(check(ctx, studio, emulatorPort), 'delete-refused');
});

test('studio.athena-request-delete-recursive', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await deletion(check(ctx, studio, emulatorPort), 'delete-recursive');
});

test('studio.athena-request-named-list', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await named(check(ctx, studio, emulatorPort), 'named-list');
});

test('studio.athena-request-named-get', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await named(check(ctx, studio, emulatorPort), 'named-get');
});

test('studio.athena-request-named-missing', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await named(check(ctx, studio, emulatorPort), 'named-missing');
});

test('studio.athena-request-named-create', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await named(check(ctx, studio, emulatorPort), 'named-create');
});

test('studio.athena-request-named-full', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await named(check(ctx, studio, emulatorPort), 'named-full');
});

test('studio.athena-request-named-refused', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await named(check(ctx, studio, emulatorPort), 'named-refused');
});

test('studio.athena-request-named-update', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await named(check(ctx, studio, emulatorPort), 'named-update');
});

test('studio.athena-request-named-description', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await named(check(ctx, studio, emulatorPort), 'named-description');
});

test('studio.athena-request-named-gone', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await named(check(ctx, studio, emulatorPort), 'named-gone');
});

test('studio.athena-request-named-delete', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await named(check(ctx, studio, emulatorPort), 'named-delete');
});

test('studio.athena-request-statement-list', async ({ ctx, studio }) => {
  await statement(check(ctx, studio, ctx.emulatorPort), 'statement-list');
});

test('studio.athena-request-statement-get', async ({ ctx, studio }) => {
  await statement(check(ctx, studio, ctx.emulatorPort), 'statement-get');
});

test('studio.athena-request-statement-missing', async ({ ctx, studio }) => {
  await statement(check(ctx, studio, ctx.emulatorPort), 'statement-missing');
});

test('studio.athena-request-statement-create', async ({ ctx, studio }) => {
  await statement(check(ctx, studio, ctx.emulatorPort), 'statement-create');
});

test('studio.athena-request-statement-full', async ({ ctx, studio }) => {
  await statement(check(ctx, studio, ctx.emulatorPort), 'statement-full');
});

test('studio.athena-request-statement-refused', async ({ ctx, studio }) => {
  await statement(check(ctx, studio, ctx.emulatorPort), 'statement-refused');
});

test('studio.athena-request-statement-update', async ({ ctx, studio }) => {
  await statement(check(ctx, studio, ctx.emulatorPort), 'statement-update');
});

test('studio.athena-request-statement-description', async ({ ctx, studio }) => {
  await statement(check(ctx, studio, ctx.emulatorPort), 'statement-description');
});

test('studio.athena-request-statement-gone', async ({ ctx, studio }) => {
  await statement(check(ctx, studio, ctx.emulatorPort), 'statement-gone');
});

test('studio.athena-request-statement-delete', async ({ ctx, studio }) => {
  await statement(check(ctx, studio, ctx.emulatorPort), 'statement-delete');
});

test('studio.athena-request-named-batch', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await named(check(ctx, studio, emulatorPort), 'named-batch');
});

test('studio.athena-request-named-partial', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await named(check(ctx, studio, emulatorPort), 'named-partial');
});

test('studio.athena-request-run-malformed', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await run(check(ctx, studio, emulatorPort), 'run-malformed');
});

test('studio.athena-request-runtime-removed', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await executions(check(ctx, studio, emulatorPort), 'runtime-removed');
});

test('studio.athena-request-stop-removed', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await executions(check(ctx, studio, emulatorPort), 'stop-removed');
});

test('studio.athena-request-tags-removed', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await tags(check(ctx, studio, emulatorPort), 'tags-removed');
});

test('studio.athena-request-tag-removed', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await tags(check(ctx, studio, emulatorPort), 'tag-removed');
});

test('studio.athena-request-untag-removed', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await tags(check(ctx, studio, emulatorPort), 'untag-removed');
});

test('studio.athena-request-named-delete-removed', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await named(check(ctx, studio, emulatorPort), 'named-delete-removed');
});

test('studio.athena-request-statement-delete-removed', async ({ ctx, studio }) => {
  await statement(check(ctx, studio, ctx.emulatorPort), 'statement-delete-removed');
});

test('studio.athena-request-run-catalog-only', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await run(check(ctx, studio, emulatorPort), 'run-catalog-only');
});

test('studio.athena-request-run-context', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await run(check(ctx, studio, emulatorPort), 'run-context');
});

test('studio.athena-request-run-location', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await run(check(ctx, studio, emulatorPort), 'run-location');
});

test('studio.athena-request-run-reuse-default', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await run(check(ctx, studio, emulatorPort), 'run-reuse-default');
});

test('studio.athena-request-run-reuse-off', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await run(check(ctx, studio, emulatorPort), 'run-reuse-off');
});

test('studio.athena-request-run-reuse-off-age', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await run(check(ctx, studio, emulatorPort), 'run-reuse-off-age');
});

test('studio.athena-request-run-parameters', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await run(check(ctx, studio, emulatorPort), 'run-parameters');
});

test('studio.athena-request-run-owner', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await run(check(ctx, studio, emulatorPort), 'run-owner');
});

test('studio.athena-request-run-acl', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await run(check(ctx, studio, emulatorPort), 'run-acl');
});

test('studio.athena-request-run-mode', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await run(check(ctx, studio, emulatorPort), 'run-mode');
});

test('studio.athena-request-run-key', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await run(check(ctx, studio, emulatorPort), 'run-key');
});

test('studio.athena-request-new-enforcement', async ({ ctx, studio }) => {
  await create(check(ctx, studio, ctx.emulatorPort), 'new-enforcement');
});

test('studio.athena-request-new-metrics', async ({ ctx, studio }) => {
  await create(check(ctx, studio, ctx.emulatorPort), 'new-metrics');
});

test('studio.athena-request-new-payer', async ({ ctx, studio }) => {
  await create(check(ctx, studio, ctx.emulatorPort), 'new-payer');
});

test('studio.athena-request-new-minimum', async ({ ctx, studio }) => {
  await create(check(ctx, studio, ctx.emulatorPort), 'new-minimum');
});

test('studio.athena-request-new-cutoff', async ({ ctx, studio }) => {
  await create(check(ctx, studio, ctx.emulatorPort), 'new-cutoff');
});

test('studio.athena-request-new-engine', async ({ ctx, studio }) => {
  await create(check(ctx, studio, ctx.emulatorPort), 'new-engine');
});

test('studio.athena-request-new-additional', async ({ ctx, studio }) => {
  await create(check(ctx, studio, ctx.emulatorPort), 'new-additional');
});

test('studio.athena-request-new-role', async ({ ctx, studio }) => {
  await create(check(ctx, studio, ctx.emulatorPort), 'new-role');
});

test('studio.athena-request-new-customer', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await create(check(ctx, studio, emulatorPort), 'new-customer');
});

test('studio.athena-request-new-managed-enabled', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await create(check(ctx, studio, emulatorPort), 'new-managed-enabled');
});

test('studio.athena-request-new-managed-keyed', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await create(check(ctx, studio, emulatorPort), 'new-managed-keyed');
});

test('studio.athena-request-new-grants', async ({ ctx, studio }) => {
  await create(check(ctx, studio, ctx.emulatorPort), 'new-grants');
});

test('studio.athena-request-new-grants-prefix', async ({ ctx, studio }) => {
  await create(check(ctx, studio, ctx.emulatorPort), 'new-grants-prefix');
});

test('studio.athena-request-new-watch', async ({ ctx, studio }) => {
  await create(check(ctx, studio, ctx.emulatorPort), 'new-watch');
});

test('studio.athena-request-new-managed-logs', async ({ ctx, studio }) => {
  await create(check(ctx, studio, ctx.emulatorPort), 'new-managed-logs');
});

test('studio.athena-request-new-s3-logs', async ({ ctx, studio }) => {
  await create(check(ctx, studio, ctx.emulatorPort), 'new-s3-logs');
});

test('studio.athena-request-new-monitoring', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await create(check(ctx, studio, emulatorPort), 'new-monitoring');
});

test('studio.athena-request-new-coordinator', async ({ ctx, studio }) => {
  await create(check(ctx, studio, ctx.emulatorPort), 'new-coordinator');
});

test('studio.athena-request-new-executor', async ({ ctx, studio }) => {
  await create(check(ctx, studio, ctx.emulatorPort), 'new-executor');
});

test('studio.athena-request-new-maximum', async ({ ctx, studio }) => {
  await create(check(ctx, studio, ctx.emulatorPort), 'new-maximum');
});

test('studio.athena-request-new-configs', async ({ ctx, studio }) => {
  await create(check(ctx, studio, ctx.emulatorPort), 'new-configs');
});

test('studio.athena-request-new-properties', async ({ ctx, studio }) => {
  await create(check(ctx, studio, ctx.emulatorPort), 'new-properties');
});

test('studio.athena-request-new-classes', async ({ ctx, studio }) => {
  await create(check(ctx, studio, ctx.emulatorPort), 'new-classes');
});

test('studio.athena-request-new-engine-block', async ({ ctx, studio }) => {
  await create(check(ctx, studio, ctx.emulatorPort), 'new-engine-block');
});

test('studio.athena-request-new-description', async ({ ctx, studio }) => {
  await create(check(ctx, studio, ctx.emulatorPort), 'new-description');
});

test('studio.athena-request-new-tags', async ({ ctx, studio }) => {
  await create(check(ctx, studio, ctx.emulatorPort), 'new-tags');
});

test('studio.athena-request-new-identity-enable', async ({ ctx, studio }) => {
  await create(check(ctx, studio, ctx.emulatorPort), 'new-identity-enable');
});

test('studio.athena-request-new-identity-arn', async ({ ctx, studio }) => {
  await create(check(ctx, studio, ctx.emulatorPort), 'new-identity-arn');
});

test('studio.athena-request-new-identity', async ({ ctx, studio }) => {
  await create(check(ctx, studio, ctx.emulatorPort), 'new-identity');
});

test('studio.athena-request-new-result-owner', async ({ ctx, studio }) => {
  await create(check(ctx, studio, ctx.emulatorPort), 'new-result-owner');
});

test('studio.athena-request-new-result-acl', async ({ ctx, studio }) => {
  await create(check(ctx, studio, ctx.emulatorPort), 'new-result-acl');
});

test('studio.athena-request-new-result-mode', async ({ ctx, studio }) => {
  await create(check(ctx, studio, ctx.emulatorPort), 'new-result-mode');
});

test('studio.athena-request-new-result-key', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await create(check(ctx, studio, emulatorPort), 'new-result-key');
});

test('studio.athena-request-patch-enforcement', async ({ ctx, studio }) => {
  await edit(check(ctx, studio, ctx.emulatorPort), 'patch-enforcement');
});

test('studio.athena-request-patch-metrics', async ({ ctx, studio }) => {
  await edit(check(ctx, studio, ctx.emulatorPort), 'patch-metrics');
});

test('studio.athena-request-patch-payer', async ({ ctx, studio }) => {
  await edit(check(ctx, studio, ctx.emulatorPort), 'patch-payer');
});

test('studio.athena-request-patch-minimum', async ({ ctx, studio }) => {
  await edit(check(ctx, studio, ctx.emulatorPort), 'patch-minimum');
});

test('studio.athena-request-patch-cutoff', async ({ ctx, studio }) => {
  await edit(check(ctx, studio, ctx.emulatorPort), 'patch-cutoff');
});

test('studio.athena-request-patch-engine', async ({ ctx, studio }) => {
  await edit(check(ctx, studio, ctx.emulatorPort), 'patch-engine');
});

test('studio.athena-request-patch-additional', async ({ ctx, studio }) => {
  await edit(check(ctx, studio, ctx.emulatorPort), 'patch-additional');
});

test('studio.athena-request-patch-role', async ({ ctx, studio }) => {
  await edit(check(ctx, studio, ctx.emulatorPort), 'patch-role');
});

test('studio.athena-request-patch-customer', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await edit(check(ctx, studio, emulatorPort), 'patch-customer');
});

test('studio.athena-request-patch-managed-enabled', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await edit(check(ctx, studio, emulatorPort), 'patch-managed-enabled');
});

test('studio.athena-request-patch-managed-keyed', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await edit(check(ctx, studio, emulatorPort), 'patch-managed-keyed');
});

test('studio.athena-request-patch-grants', async ({ ctx, studio }) => {
  await edit(check(ctx, studio, ctx.emulatorPort), 'patch-grants');
});

test('studio.athena-request-patch-grants-prefix', async ({ ctx, studio }) => {
  await edit(check(ctx, studio, ctx.emulatorPort), 'patch-grants-prefix');
});

test('studio.athena-request-patch-watch', async ({ ctx, studio }) => {
  await edit(check(ctx, studio, ctx.emulatorPort), 'patch-watch');
});

test('studio.athena-request-patch-managed-logs', async ({ ctx, studio }) => {
  await edit(check(ctx, studio, ctx.emulatorPort), 'patch-managed-logs');
});

test('studio.athena-request-patch-s3-logs', async ({ ctx, studio }) => {
  await edit(check(ctx, studio, ctx.emulatorPort), 'patch-s3-logs');
});

test('studio.athena-request-patch-monitoring', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await edit(check(ctx, studio, emulatorPort), 'patch-monitoring');
});

test('studio.athena-request-patch-coordinator', async ({ ctx, studio }) => {
  await edit(check(ctx, studio, ctx.emulatorPort), 'patch-coordinator');
});

test('studio.athena-request-patch-executor', async ({ ctx, studio }) => {
  await edit(check(ctx, studio, ctx.emulatorPort), 'patch-executor');
});

test('studio.athena-request-patch-maximum', async ({ ctx, studio }) => {
  await edit(check(ctx, studio, ctx.emulatorPort), 'patch-maximum');
});

test('studio.athena-request-patch-configs', async ({ ctx, studio }) => {
  await edit(check(ctx, studio, ctx.emulatorPort), 'patch-configs');
});

test('studio.athena-request-patch-properties', async ({ ctx, studio }) => {
  await edit(check(ctx, studio, ctx.emulatorPort), 'patch-properties');
});

test('studio.athena-request-patch-classes', async ({ ctx, studio }) => {
  await edit(check(ctx, studio, ctx.emulatorPort), 'patch-classes');
});

test('studio.athena-request-patch-engine-block', async ({ ctx, studio }) => {
  await edit(check(ctx, studio, ctx.emulatorPort), 'patch-engine-block');
});

test('studio.athena-request-patch-description', async ({ ctx, studio }) => {
  await edit(check(ctx, studio, ctx.emulatorPort), 'patch-description');
});

test('studio.athena-request-patch-clear-description', async ({ ctx, studio }) => {
  await edit(check(ctx, studio, ctx.emulatorPort), 'patch-clear-description');
});

test('studio.athena-request-patch-managed-key', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await edit(check(ctx, studio, emulatorPort), 'patch-managed-key');
});

test('studio.athena-request-patch-location', async ({ ctx, studio }) => {
  await edit(check(ctx, studio, ctx.emulatorPort), 'patch-location');
});

test('studio.athena-request-patch-remove-cutoff', async ({ ctx, studio }) => {
  await edit(check(ctx, studio, ctx.emulatorPort), 'patch-remove-cutoff');
});

test('studio.athena-request-patch-remove-customer', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await edit(check(ctx, studio, emulatorPort), 'patch-remove-customer');
});

test('studio.athena-request-patch-remove-managed', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await edit(check(ctx, studio, emulatorPort), 'patch-remove-managed');
});

test('studio.athena-request-patch-remove-location', async ({ ctx, studio }) => {
  await edit(check(ctx, studio, ctx.emulatorPort), 'patch-remove-location');
});

test('studio.athena-request-patch-remove-owner', async ({ ctx, studio }) => {
  await edit(check(ctx, studio, ctx.emulatorPort), 'patch-remove-owner');
});

test('studio.athena-request-patch-remove-acl', async ({ ctx, studio }) => {
  await edit(check(ctx, studio, ctx.emulatorPort), 'patch-remove-acl');
});

test('studio.athena-request-patch-remove-encryption', async ({ ctx, studio }) => {
  await edit(check(ctx, studio, ctx.emulatorPort), 'patch-remove-encryption');
});

test('studio.athena-request-patch-result-owner', async ({ ctx, studio }) => {
  await edit(check(ctx, studio, ctx.emulatorPort), 'patch-result-owner');
});

test('studio.athena-request-patch-result-acl', async ({ ctx, studio }) => {
  await edit(check(ctx, studio, ctx.emulatorPort), 'patch-result-acl');
});

test('studio.athena-request-patch-result-mode', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await edit(check(ctx, studio, emulatorPort), 'patch-result-mode');
});

test('studio.athena-request-patch-result-key', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await edit(check(ctx, studio, emulatorPort), 'patch-result-key');
});

test('studio.athena-request-patch-empty-configs', async ({ ctx, studio }) => {
  await edit(check(ctx, studio, ctx.emulatorPort), 'patch-empty-configs');
});

test('studio.athena-request-patch-empty-properties', async ({ ctx, studio }) => {
  await edit(check(ctx, studio, ctx.emulatorPort), 'patch-empty-properties');
});

test('studio.athena-request-patch-empty-classes', async ({ ctx, studio }) => {
  await edit(check(ctx, studio, ctx.emulatorPort), 'patch-empty-classes');
});

test('studio.athena-request-patch-empty-class-properties', async ({ ctx, studio }) => {
  await edit(check(ctx, studio, ctx.emulatorPort), 'patch-empty-class-properties');
});
