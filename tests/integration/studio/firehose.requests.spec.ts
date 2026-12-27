import { test, ownEmulatorStudio } from './support/request-check';
import { world } from './services/firehose/direct';
import { run } from './services/firehose/requests';
import { choices } from './services/firehose/choices';

test('studio.firehose-request-list-all', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await run(ctx, studio, emulatorPort, 'list-all');
});

test('studio.firehose-request-list-all-next', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await run(ctx, studio, emulatorPort, 'list-all-next');
});

test('studio.firehose-request-list-filtered', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await run(ctx, studio, emulatorPort, 'list-filtered');
});

test('studio.firehose-request-list-filtered-next', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await run(ctx, studio, emulatorPort, 'list-filtered-next');
});

test('studio.firehose-request-describe', async ({ ctx, studio }) => {
  await run(ctx, studio, ctx.emulatorPort, 'describe');
});

test('studio.firehose-request-describe-missing', async ({ ctx, studio }) => {
  await run(ctx, studio, ctx.emulatorPort, 'describe-missing');
});

test('studio.firehose-request-create-direct', async ({ ctx, studio }) => {
  await run(ctx, studio, ctx.emulatorPort, 'create-direct');
});

test('studio.firehose-request-create-s3-options', async ({ ctx, studio }) => {
  await run(ctx, studio, ctx.emulatorPort, 'create-s3-options');
});

test('studio.firehose-request-create-partition', async ({ ctx, studio }) => {
  await run(ctx, studio, ctx.emulatorPort, 'create-partition');
});

test('studio.firehose-request-create-parquet', async ({ ctx, studio }) => {
  await run(ctx, studio, ctx.emulatorPort, 'create-parquet');
});

test('studio.firehose-request-create-orc', async ({ ctx, studio }) => {
  await run(ctx, studio, ctx.emulatorPort, 'create-orc');
});

test('studio.firehose-request-create-processors', async ({ ctx, studio }) => {
  await run(ctx, studio, ctx.emulatorPort, 'create-processors');
});

test('studio.firehose-request-create-processors-lambda', async ({ ctx, studio }) => {
  await run(ctx, studio, ctx.emulatorPort, 'create-processors-lambda');
});

test('studio.firehose-request-create-processors-parameters', async ({ ctx, studio }) => {
  await run(ctx, studio, ctx.emulatorPort, 'create-processors-parameters');
});

test('studio.firehose-request-create-kinesis', async ({ ctx, studio }) => {
  await run(ctx, studio, ctx.emulatorPort, 'create-kinesis');
});

test('studio.firehose-request-create-kinesis-encrypted', async ({ ctx, studio }) => {
  await run(ctx, studio, ctx.emulatorPort, 'create-kinesis-encrypted');
});

test('studio.firehose-request-create-msk', async ({ ctx, studio }) => {
  await run(ctx, studio, ctx.emulatorPort, 'create-msk');
});

test('studio.firehose-request-create-msk-timestamp', async ({ ctx, studio }) => {
  await run(ctx, studio, ctx.emulatorPort, 'create-msk-timestamp');
});

test('studio.firehose-request-create-database', async ({ ctx, studio }) => {
  await run(ctx, studio, ctx.emulatorPort, 'create-database');
});

test('studio.firehose-request-create-redshift', async ({ ctx, studio }) => {
  await run(ctx, studio, ctx.emulatorPort, 'create-redshift');
});

test('studio.firehose-request-create-elasticsearch', async ({ ctx, studio }) => {
  await run(ctx, studio, ctx.emulatorPort, 'create-elasticsearch');
});

test('studio.firehose-request-create-elasticsearch-endpoint', async ({ ctx, studio }) => {
  await run(ctx, studio, ctx.emulatorPort, 'create-elasticsearch-endpoint');
});

test('studio.firehose-request-create-elasticsearch-both', async ({ ctx, studio }) => {
  await run(ctx, studio, ctx.emulatorPort, 'create-elasticsearch-both');
});

test('studio.firehose-request-create-opensearch', async ({ ctx, studio }) => {
  await run(ctx, studio, ctx.emulatorPort, 'create-opensearch');
});

test('studio.firehose-request-create-opensearch-endpoint', async ({ ctx, studio }) => {
  await run(ctx, studio, ctx.emulatorPort, 'create-opensearch-endpoint');
});

test('studio.firehose-request-create-opensearch-both', async ({ ctx, studio }) => {
  await run(ctx, studio, ctx.emulatorPort, 'create-opensearch-both');
});

test('studio.firehose-request-create-serverless', async ({ ctx, studio }) => {
  await run(ctx, studio, ctx.emulatorPort, 'create-serverless');
});

test('studio.firehose-request-create-splunk', async ({ ctx, studio }) => {
  await run(ctx, studio, ctx.emulatorPort, 'create-splunk');
});

test('studio.firehose-request-create-splunk-secret', async ({ ctx, studio }) => {
  await run(ctx, studio, ctx.emulatorPort, 'create-splunk-secret');
});

test('studio.firehose-request-create-http', async ({ ctx, studio }) => {
  await run(ctx, studio, ctx.emulatorPort, 'create-http');
});

test('studio.firehose-request-create-http-key', async ({ ctx, studio }) => {
  await run(ctx, studio, ctx.emulatorPort, 'create-http-key');
});

test('studio.firehose-request-create-snowflake', async ({ ctx, studio }) => {
  await run(ctx, studio, ctx.emulatorPort, 'create-snowflake');
});

test('studio.firehose-request-create-iceberg', async ({ ctx, studio }) => {
  await run(ctx, studio, ctx.emulatorPort, 'create-iceberg');
});

test('studio.firehose-request-update-s3', async ({ ctx, studio }) => {
  await run(ctx, studio, ctx.emulatorPort, 'update-s3');
});

test('studio.firehose-request-update-s3-settings', async ({ ctx, studio }) => {
  await run(ctx, studio, ctx.emulatorPort, 'update-s3-settings');
});

test('studio.firehose-request-update-backup', async ({ ctx, studio }) => {
  await run(ctx, studio, ctx.emulatorPort, 'update-backup');
});

test('studio.firehose-request-update-backup-member', async ({ ctx, studio }) => {
  await run(ctx, studio, ctx.emulatorPort, 'update-backup-member');
});

test('studio.firehose-request-update-partition', async ({ ctx, studio }) => {
  await run(ctx, studio, ctx.emulatorPort, 'update-partition');
});

test('studio.firehose-request-update-conversion', async ({ ctx, studio }) => {
  await run(ctx, studio, ctx.emulatorPort, 'update-conversion');
});

test('studio.firehose-request-update-conversion-orc', async ({ ctx, studio }) => {
  await run(ctx, studio, ctx.emulatorPort, 'update-conversion-orc');
});

test('studio.firehose-request-update-conversion-disable', async ({ ctx, studio }) => {
  await run(ctx, studio, ctx.emulatorPort, 'update-conversion-disable');
});

test('studio.firehose-request-update-processing', async ({ ctx, studio }) => {
  await run(ctx, studio, ctx.emulatorPort, 'update-processing');
});

test('studio.firehose-request-update-processing-disable', async ({ ctx, studio }) => {
  await run(ctx, studio, ctx.emulatorPort, 'update-processing-disable');
});

test('studio.firehose-request-update-redshift', async ({ ctx, studio }) => {
  await run(ctx, studio, ctx.emulatorPort, 'update-redshift');
});

test('studio.firehose-request-update-redshift-backup', async ({ ctx, studio }) => {
  await run(ctx, studio, ctx.emulatorPort, 'update-redshift-backup');
});

test('studio.firehose-request-update-redshift-backup-member', async ({ ctx, studio }) => {
  await run(ctx, studio, ctx.emulatorPort, 'update-redshift-backup-member');
});

test('studio.firehose-request-update-redshift-common', async ({ ctx, studio }) => {
  await run(ctx, studio, ctx.emulatorPort, 'update-redshift-common');
});

test('studio.firehose-request-update-elasticsearch', async ({ ctx, studio }) => {
  await run(ctx, studio, ctx.emulatorPort, 'update-elasticsearch');
});

test('studio.firehose-request-update-elasticsearch-common', async ({ ctx, studio }) => {
  await run(ctx, studio, ctx.emulatorPort, 'update-elasticsearch-common');
});

test('studio.firehose-request-update-opensearch', async ({ ctx, studio }) => {
  await run(ctx, studio, ctx.emulatorPort, 'update-opensearch');
});

test('studio.firehose-request-update-opensearch-common', async ({ ctx, studio }) => {
  await run(ctx, studio, ctx.emulatorPort, 'update-opensearch-common');
});

test('studio.firehose-request-update-serverless', async ({ ctx, studio }) => {
  await run(ctx, studio, ctx.emulatorPort, 'update-serverless');
});

test('studio.firehose-request-update-serverless-common', async ({ ctx, studio }) => {
  await run(ctx, studio, ctx.emulatorPort, 'update-serverless-common');
});

test('studio.firehose-request-update-splunk', async ({ ctx, studio }) => {
  await run(ctx, studio, ctx.emulatorPort, 'update-splunk');
});

test('studio.firehose-request-update-splunk-common', async ({ ctx, studio }) => {
  await run(ctx, studio, ctx.emulatorPort, 'update-splunk-common');
});

test('studio.firehose-request-update-http-options', async ({ ctx, studio }) => {
  await run(ctx, studio, ctx.emulatorPort, 'update-http-options');
});

test('studio.firehose-request-update-http-options-attributes', async ({ ctx, studio }) => {
  await run(ctx, studio, ctx.emulatorPort, 'update-http-options-attributes');
});

test('studio.firehose-request-update-http-options-backup', async ({ ctx, studio }) => {
  await run(ctx, studio, ctx.emulatorPort, 'update-http-options-backup');
});

test('studio.firehose-request-update-http-common', async ({ ctx, studio }) => {
  await run(ctx, studio, ctx.emulatorPort, 'update-http-common');
});

test('studio.firehose-request-update-http-replace', async ({ ctx, studio }) => {
  await run(ctx, studio, ctx.emulatorPort, 'update-http-replace');
});

test('studio.firehose-request-update-http-replace-omit', async ({ ctx, studio }) => {
  await run(ctx, studio, ctx.emulatorPort, 'update-http-replace-omit');
});

test('studio.firehose-request-update-snowflake', async ({ ctx, studio }) => {
  await run(ctx, studio, ctx.emulatorPort, 'update-snowflake');
});

test('studio.firehose-request-update-snowflake-common', async ({ ctx, studio }) => {
  await run(ctx, studio, ctx.emulatorPort, 'update-snowflake-common');
});

test('studio.firehose-request-update-iceberg', async ({ ctx, studio }) => {
  await run(ctx, studio, ctx.emulatorPort, 'update-iceberg');
});

test('studio.firehose-request-update-iceberg-common', async ({ ctx, studio }) => {
  await run(ctx, studio, ctx.emulatorPort, 'update-iceberg-common');
});

test('studio.firehose-request-update-iceberg-logs', async ({ ctx, studio }) => {
  await run(ctx, studio, ctx.emulatorPort, 'update-iceberg-logs');
});

test('studio.firehose-request-update-iceberg-logs-disable', async ({ ctx, studio }) => {
  await run(ctx, studio, ctx.emulatorPort, 'update-iceberg-logs-disable');
});

test('studio.firehose-request-duplicate', async ({ ctx, studio }) => {
  await run(ctx, studio, ctx.emulatorPort, 'duplicate');
});

test('studio.firehose-request-invalid-create', async ({ ctx, studio }) => {
  await run(ctx, studio, ctx.emulatorPort, 'invalid-create');
});

test('studio.firehose-request-stale', async ({ ctx, studio }) => {
  await run(ctx, studio, ctx.emulatorPort, 'stale');
});

test('studio.firehose-request-invalid-edit', async ({ ctx, studio }) => {
  await run(ctx, studio, ctx.emulatorPort, 'invalid-edit');
});

test('studio.firehose-request-invalid-edit-id', async ({ ctx, studio }) => {
  await run(ctx, studio, ctx.emulatorPort, 'invalid-edit-id');
});

test('studio.firehose-request-tags', async ({ ctx, studio }) => {
  await run(ctx, studio, ctx.emulatorPort, 'tags');
});

test('studio.firehose-request-tags-next', async ({ ctx, studio }) => {
  await run(ctx, studio, ctx.emulatorPort, 'tags-next');
});

test('studio.firehose-request-save-tags', async ({ ctx, studio }) => {
  await run(ctx, studio, ctx.emulatorPort, 'save-tags');
});

test('studio.firehose-request-remove-tags', async ({ ctx, studio }) => {
  await run(ctx, studio, ctx.emulatorPort, 'remove-tags');
});

test('studio.firehose-request-start', async ({ ctx, studio }) => {
  await run(ctx, studio, ctx.emulatorPort, 'start');
});

test('studio.firehose-request-start-customer', async ({ ctx, studio }) => {
  await run(ctx, studio, ctx.emulatorPort, 'start-customer');
});

test('studio.firehose-request-start-refused', async ({ ctx, studio }) => {
  await run(ctx, studio, ctx.emulatorPort, 'start-refused');
});

test('studio.firehose-request-stop', async ({ ctx, studio }) => {
  await run(ctx, studio, ctx.emulatorPort, 'stop');
});

test('studio.firehose-request-stop-refused', async ({ ctx, studio }) => {
  await run(ctx, studio, ctx.emulatorPort, 'stop-refused');
});

test('studio.firehose-request-delete', async ({ ctx, studio }) => {
  await run(ctx, studio, ctx.emulatorPort, 'delete');
});

test('studio.firehose-request-put', async ({ ctx, studio }) => {
  await run(ctx, studio, ctx.emulatorPort, 'put');
});

test('studio.firehose-request-batch', async ({ ctx, studio }) => {
  await run(ctx, studio, ctx.emulatorPort, 'batch');
});

test('studio.firehose-request-delimiter', async ({ ctx, studio }) => {
  await run(ctx, studio, ctx.emulatorPort, 'delimiter');
});

test('studio.firehose-request-gone-update-destination', async ({ ctx, studio }) => {
  await run(ctx, studio, ctx.emulatorPort, 'gone-update-destination');
});

test('studio.firehose-request-gone-list-tags-for-delivery-stream', async ({ ctx, studio }) => {
  await run(ctx, studio, ctx.emulatorPort, 'gone-list-tags-for-delivery-stream');
});

test('studio.firehose-request-gone-tag-delivery-stream', async ({ ctx, studio }) => {
  await run(ctx, studio, ctx.emulatorPort, 'gone-tag-delivery-stream');
});

test('studio.firehose-request-gone-untag-delivery-stream', async ({ ctx, studio }) => {
  await run(ctx, studio, ctx.emulatorPort, 'gone-untag-delivery-stream');
});

test('studio.firehose-request-gone-start-delivery-stream-encryption', async ({ ctx, studio }) => {
  await run(ctx, studio, ctx.emulatorPort, 'gone-start-delivery-stream-encryption');
});

test('studio.firehose-request-gone-stop-delivery-stream-encryption', async ({ ctx, studio }) => {
  await run(ctx, studio, ctx.emulatorPort, 'gone-stop-delivery-stream-encryption');
});

test('studio.firehose-request-gone-delete-delivery-stream', async ({ ctx, studio }) => {
  await run(ctx, studio, ctx.emulatorPort, 'gone-delete-delivery-stream');
});

test('studio.firehose-request-gone-put-record', async ({ ctx, studio }) => {
  await run(ctx, studio, ctx.emulatorPort, 'gone-put-record');
});

test('studio.firehose-request-gone-put-record-batch', async ({ ctx, studio }) => {
  await run(ctx, studio, ctx.emulatorPort, 'gone-put-record-batch');
});

test('studio.firehose-request-choice-roles', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await choices(world(ctx, emulatorPort), studio, 'roles');
});

test('studio.firehose-request-choice-roles-next', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await choices(world(ctx, emulatorPort), studio, 'roles-next');
});

test('studio.firehose-request-choice-buckets', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await choices(world(ctx, emulatorPort), studio, 'buckets');
});

test('studio.firehose-request-choice-buckets-next', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await choices(world(ctx, emulatorPort), studio, 'buckets-next');
});

test('studio.firehose-request-choice-keys', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await choices(world(ctx, emulatorPort), studio, 'keys');
});

test('studio.firehose-request-choice-keys-s3', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await choices(world(ctx, emulatorPort), studio, 'keys-s3');
});

test('studio.firehose-request-choice-functions', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await choices(world(ctx, emulatorPort), studio, 'functions');
});

test('studio.firehose-request-choice-streams', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await choices(world(ctx, emulatorPort), studio, 'streams');
});

test('studio.firehose-request-choice-groups', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await choices(world(ctx, emulatorPort), studio, 'groups');
});

test('studio.firehose-request-choice-groups-next', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await choices(world(ctx, emulatorPort), studio, 'groups-next');
});

test('studio.firehose-request-choice-groups-filtered', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await choices(world(ctx, emulatorPort), studio, 'groups-filtered');
});

test('studio.firehose-request-choice-groups-filtered-next', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await choices(world(ctx, emulatorPort), studio, 'groups-filtered-next');
});

test('studio.firehose-request-choice-log-streams', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await choices(world(ctx, emulatorPort), studio, 'log-streams');
});

test('studio.firehose-request-choice-log-streams-next', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await choices(world(ctx, emulatorPort), studio, 'log-streams-next');
});

test('studio.firehose-request-choice-log-streams-filtered', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await choices(world(ctx, emulatorPort), studio, 'log-streams-filtered');
});

test('studio.firehose-request-choice-log-streams-filtered-next', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await choices(world(ctx, emulatorPort), studio, 'log-streams-filtered-next');
});

test('studio.firehose-request-choice-secrets', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await choices(world(ctx, emulatorPort), studio, 'secrets');
});

test('studio.firehose-request-choice-secrets-next', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await choices(world(ctx, emulatorPort), studio, 'secrets-next');
});

test('studio.firehose-request-choice-regions', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await choices(world(ctx, emulatorPort), studio, 'regions');
});

test('studio.firehose-request-choice-services', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await choices(world(ctx, emulatorPort), studio, 'services');
});

test('studio.firehose-request-choice-services-next', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await choices(world(ctx, emulatorPort), studio, 'services-next');
});

test('studio.firehose-request-choice-catalogs', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await choices(world(ctx, emulatorPort), studio, 'catalogs');
});

test('studio.firehose-request-choice-databases', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await choices(world(ctx, emulatorPort), studio, 'databases');
});

test('studio.firehose-request-choice-databases-next', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await choices(world(ctx, emulatorPort), studio, 'databases-next');
});

test('studio.firehose-request-choice-databases-catalog', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await choices(world(ctx, emulatorPort), studio, 'databases-catalog');
});

test('studio.firehose-request-choice-databases-catalog-next', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await choices(world(ctx, emulatorPort), studio, 'databases-catalog-next');
});

test('studio.firehose-request-choice-tables', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await choices(world(ctx, emulatorPort), studio, 'tables');
});

test('studio.firehose-request-choice-tables-next', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await choices(world(ctx, emulatorPort), studio, 'tables-next');
});

test('studio.firehose-request-choice-tables-catalog', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await choices(world(ctx, emulatorPort), studio, 'tables-catalog');
});

test('studio.firehose-request-choice-tables-catalog-next', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await choices(world(ctx, emulatorPort), studio, 'tables-catalog-next');
});

test('studio.firehose-request-choice-versions', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await choices(world(ctx, emulatorPort), studio, 'versions');
});

test('studio.firehose-request-choice-versions-next', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await choices(world(ctx, emulatorPort), studio, 'versions-next');
});

test('studio.firehose-request-choice-versions-catalog', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await choices(world(ctx, emulatorPort), studio, 'versions-catalog');
});

test('studio.firehose-request-choice-versions-catalog-next', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await choices(world(ctx, emulatorPort), studio, 'versions-catalog-next');
});

test('studio.firehose-request-choice-table-gone', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await choices(world(ctx, emulatorPort), studio, 'table-gone');
});

test('studio.firehose-request-choice-clusters', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await choices(world(ctx, emulatorPort), studio, 'clusters');
});

test('studio.firehose-request-choice-topics', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await choices(world(ctx, emulatorPort), studio, 'topics');
});

test('studio.firehose-request-choice-topics-next', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await choices(world(ctx, emulatorPort), studio, 'topics-next');
});

test('studio.firehose-request-choice-topics-refused', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await choices(world(ctx, emulatorPort), studio, 'topics-refused');
});

test('studio.firehose-request-choice-redshift', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await choices(world(ctx, emulatorPort), studio, 'redshift');
});

test('studio.firehose-request-choice-es-list', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await choices(world(ctx, emulatorPort), studio, 'es-list');
});

test('studio.firehose-request-choice-es-domain', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await choices(world(ctx, emulatorPort), studio, 'es-domain');
});

test('studio.firehose-request-choice-os-list', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await choices(world(ctx, emulatorPort), studio, 'os-list');
});

test('studio.firehose-request-choice-os-domain', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await choices(world(ctx, emulatorPort), studio, 'os-domain');
});

test('studio.firehose-request-choice-collections', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await choices(world(ctx, emulatorPort), studio, 'collections');
});

test('studio.firehose-request-choice-collection-endpoints', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await choices(world(ctx, emulatorPort), studio, 'collection-endpoints');
});

test('studio.firehose-request-choice-version-gone', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await choices(world(ctx, emulatorPort), studio, 'version-gone');
});

test('studio.firehose-request-choice-es-gone', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await choices(world(ctx, emulatorPort), studio, 'es-gone');
});

test('studio.firehose-request-choice-os-gone', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await choices(world(ctx, emulatorPort), studio, 'os-gone');
});

test('studio.firehose-request-choice-functions-next', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await choices(world(ctx, emulatorPort), studio, 'functions-next');
});

test('studio.firehose-request-choice-keys-next', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await choices(world(ctx, emulatorPort), studio, 'keys-next');
});

test('studio.firehose-request-choice-keys-s3-next', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await choices(world(ctx, emulatorPort), studio, 'keys-s3-next');
});

test('studio.firehose-request-choice-clusters-next', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await choices(world(ctx, emulatorPort), studio, 'clusters-next');
});

test('studio.firehose-request-choice-collections-next', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await choices(world(ctx, emulatorPort), studio, 'collections-next');
});

test('studio.firehose-request-choice-streams-next', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  await choices(world(ctx, emulatorPort), studio, 'streams-next');
});
