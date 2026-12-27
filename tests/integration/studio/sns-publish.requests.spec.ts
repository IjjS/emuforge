import { test } from './support/request-check';
import { publish } from './services/sns/delivery';
test('studio.sns-request-publish-standard-plain', async ({ ctx, studio }) =>
  publish(ctx, studio, false, 'standard-plain'));
test('studio.sns-request-publish-standard-plain-attributes', async ({ ctx, studio }) =>
  publish(ctx, studio, false, 'standard-plain-attributes'));
test('studio.sns-request-publish-standard-plain-subject', async ({ ctx, studio }) =>
  publish(ctx, studio, false, 'standard-plain-subject'));
test('studio.sns-request-publish-standard-plain-subject-attributes', async ({ ctx, studio }) =>
  publish(ctx, studio, false, 'standard-plain-subject-attributes'));
test('studio.sns-request-publish-standard-json', async ({ ctx, studio }) =>
  publish(ctx, studio, false, 'standard-json'));
test('studio.sns-request-publish-standard-json-attributes', async ({ ctx, studio }) =>
  publish(ctx, studio, false, 'standard-json-attributes'));
test('studio.sns-request-publish-standard-json-subject', async ({ ctx, studio }) =>
  publish(ctx, studio, false, 'standard-json-subject'));
test('studio.sns-request-publish-standard-json-subject-attributes', async ({ ctx, studio }) =>
  publish(ctx, studio, false, 'standard-json-subject-attributes'));
test('studio.sns-request-publish-explicit-plain', async ({ ctx, studio }) =>
  publish(ctx, studio, false, 'explicit-plain'));
test('studio.sns-request-publish-explicit-plain-attributes', async ({ ctx, studio }) =>
  publish(ctx, studio, false, 'explicit-plain-attributes'));
test('studio.sns-request-publish-explicit-plain-subject', async ({ ctx, studio }) =>
  publish(ctx, studio, false, 'explicit-plain-subject'));
test('studio.sns-request-publish-explicit-plain-subject-attributes', async ({ ctx, studio }) =>
  publish(ctx, studio, false, 'explicit-plain-subject-attributes'));
test('studio.sns-request-publish-explicit-json', async ({ ctx, studio }) =>
  publish(ctx, studio, false, 'explicit-json'));
test('studio.sns-request-publish-explicit-json-attributes', async ({ ctx, studio }) =>
  publish(ctx, studio, false, 'explicit-json-attributes'));
test('studio.sns-request-publish-explicit-json-subject', async ({ ctx, studio }) =>
  publish(ctx, studio, false, 'explicit-json-subject'));
test('studio.sns-request-publish-explicit-json-subject-attributes', async ({ ctx, studio }) =>
  publish(ctx, studio, false, 'explicit-json-subject-attributes'));
test('studio.sns-request-publish-content-plain', async ({ ctx, studio }) =>
  publish(ctx, studio, false, 'content-plain'));
test('studio.sns-request-publish-content-plain-attributes', async ({ ctx, studio }) =>
  publish(ctx, studio, false, 'content-plain-attributes'));
test('studio.sns-request-publish-content-plain-subject', async ({ ctx, studio }) =>
  publish(ctx, studio, false, 'content-plain-subject'));
test('studio.sns-request-publish-content-plain-subject-attributes', async ({ ctx, studio }) =>
  publish(ctx, studio, false, 'content-plain-subject-attributes'));
test('studio.sns-request-publish-content-json', async ({ ctx, studio }) => publish(ctx, studio, false, 'content-json'));
test('studio.sns-request-publish-content-json-attributes', async ({ ctx, studio }) =>
  publish(ctx, studio, false, 'content-json-attributes'));
test('studio.sns-request-publish-content-json-subject', async ({ ctx, studio }) =>
  publish(ctx, studio, false, 'content-json-subject'));
test('studio.sns-request-publish-content-json-subject-attributes', async ({ ctx, studio }) =>
  publish(ctx, studio, false, 'content-json-subject-attributes'));
test('studio.sns-request-publish-empty', async ({ ctx, studio }) => publish(ctx, studio, false, 'empty'));
test('studio.sns-request-publish-duplicate', async ({ ctx, studio }) => publish(ctx, studio, false, 'duplicate'));
test('studio.sns-request-publish-number', async ({ ctx, studio }) => publish(ctx, studio, false, 'number'));
test('studio.sns-request-publish-gone', async ({ ctx, studio }) => publish(ctx, studio, false, 'gone'));
test('studio.sns-request-batch-standard-plain', async ({ ctx, studio }) =>
  publish(ctx, studio, true, 'standard-plain'));
test('studio.sns-request-batch-standard-plain-attributes', async ({ ctx, studio }) =>
  publish(ctx, studio, true, 'standard-plain-attributes'));
test('studio.sns-request-batch-standard-plain-subject', async ({ ctx, studio }) =>
  publish(ctx, studio, true, 'standard-plain-subject'));
test('studio.sns-request-batch-standard-plain-subject-attributes', async ({ ctx, studio }) =>
  publish(ctx, studio, true, 'standard-plain-subject-attributes'));
test('studio.sns-request-batch-standard-json', async ({ ctx, studio }) => publish(ctx, studio, true, 'standard-json'));
test('studio.sns-request-batch-standard-json-attributes', async ({ ctx, studio }) =>
  publish(ctx, studio, true, 'standard-json-attributes'));
test('studio.sns-request-batch-standard-json-subject', async ({ ctx, studio }) =>
  publish(ctx, studio, true, 'standard-json-subject'));
test('studio.sns-request-batch-standard-json-subject-attributes', async ({ ctx, studio }) =>
  publish(ctx, studio, true, 'standard-json-subject-attributes'));
test('studio.sns-request-batch-explicit-plain', async ({ ctx, studio }) =>
  publish(ctx, studio, true, 'explicit-plain'));
test('studio.sns-request-batch-explicit-plain-attributes', async ({ ctx, studio }) =>
  publish(ctx, studio, true, 'explicit-plain-attributes'));
test('studio.sns-request-batch-explicit-plain-subject', async ({ ctx, studio }) =>
  publish(ctx, studio, true, 'explicit-plain-subject'));
test('studio.sns-request-batch-explicit-plain-subject-attributes', async ({ ctx, studio }) =>
  publish(ctx, studio, true, 'explicit-plain-subject-attributes'));
test('studio.sns-request-batch-explicit-json', async ({ ctx, studio }) => publish(ctx, studio, true, 'explicit-json'));
test('studio.sns-request-batch-explicit-json-attributes', async ({ ctx, studio }) =>
  publish(ctx, studio, true, 'explicit-json-attributes'));
test('studio.sns-request-batch-explicit-json-subject', async ({ ctx, studio }) =>
  publish(ctx, studio, true, 'explicit-json-subject'));
test('studio.sns-request-batch-explicit-json-subject-attributes', async ({ ctx, studio }) =>
  publish(ctx, studio, true, 'explicit-json-subject-attributes'));
test('studio.sns-request-batch-content-plain', async ({ ctx, studio }) => publish(ctx, studio, true, 'content-plain'));
test('studio.sns-request-batch-content-plain-attributes', async ({ ctx, studio }) =>
  publish(ctx, studio, true, 'content-plain-attributes'));
test('studio.sns-request-batch-content-plain-subject', async ({ ctx, studio }) =>
  publish(ctx, studio, true, 'content-plain-subject'));
test('studio.sns-request-batch-content-plain-subject-attributes', async ({ ctx, studio }) =>
  publish(ctx, studio, true, 'content-plain-subject-attributes'));
test('studio.sns-request-batch-content-json', async ({ ctx, studio }) => publish(ctx, studio, true, 'content-json'));
test('studio.sns-request-batch-content-json-attributes', async ({ ctx, studio }) =>
  publish(ctx, studio, true, 'content-json-attributes'));
test('studio.sns-request-batch-content-json-subject', async ({ ctx, studio }) =>
  publish(ctx, studio, true, 'content-json-subject'));
test('studio.sns-request-batch-content-json-subject-attributes', async ({ ctx, studio }) =>
  publish(ctx, studio, true, 'content-json-subject-attributes'));
test('studio.sns-request-batch-empty', async ({ ctx, studio }) => publish(ctx, studio, true, 'empty'));
test('studio.sns-request-batch-duplicate', async ({ ctx, studio }) => publish(ctx, studio, true, 'duplicate'));
test('studio.sns-request-batch-number', async ({ ctx, studio }) => publish(ctx, studio, true, 'number'));
test('studio.sns-request-batch-gone', async ({ ctx, studio }) => publish(ctx, studio, true, 'gone'));
test('studio.sns-request-publish-json-refusal', async ({ ctx, studio }) => publish(ctx, studio, false, 'json-refusal'));
test('studio.sns-request-batch-invalid-id', async ({ ctx, studio }) => publish(ctx, studio, true, 'invalid-id'));
test('studio.sns-request-batch-mixed', async ({ ctx, studio }) => publish(ctx, studio, true, 'mixed'));
test('studio.sns-request-batch-failed', async ({ ctx, studio }) => publish(ctx, studio, true, 'failed'));
