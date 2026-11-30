// Request checks of S3's event notifications (issue 731, test-criteria.md, "Request scenarios of S3", the file of
// `api.ts`, `notifications.ts`, `event-types.ts` and `format.ts`; readings E1, F1, N1, N5, N6). An ARN a line compares
// is the one the destination's own service reports in the run; a refused destination (N4) stays with the kept
// browser check.

import type { NotificationConfiguration } from '@aws-sdk/client-s3';

import { expect, test } from './support/request-check';
import {
  eventTypes,
  format,
  notifications,
  s3Api,
  seeded,
  type NotificationRule,
  type Notifications,
} from './services/s3/s3-requests';

/** A rule as a line compares it: its id, destination, events and filters by name. */
function shape(rules: Notifications, rule: NotificationRule) {
  return {
    id: rule.data.Id,
    type: rule.type,
    arn: rule.arn,
    events: [...(rule.data.Events ?? [])].sort(),
    prefix: rules.filterValue(rule, 'prefix'),
    suffix: rules.filterValue(rule, 'suffix'),
  };
}

const byId = <T extends { id: string | undefined }>(items: readonly T[]) =>
  [...items].sort((a, b) => (a.id ?? '').localeCompare(b.id ?? ''));

test('studio.s3-request-notification-rules', async ({ ctx, studio }) => {
  const given = seeded(ctx, 'rq-nr');
  const api = await s3Api(studio);
  const rules = await notifications(studio);
  const events = await eventTypes(studio);
  const bucket = await given.bucket(`${given.prefix}-n`);
  const queue = await given.queue(`${given.prefix}-queue`);
  const at = studio.endpoint;
  const single = 's3:ObjectCreated:Put';
  const wildcard = 's3:ObjectRemoved:*';

  /** What Studio reads, and the rules of a direct read, by id. */
  const read = async () => {
    const configuration = await api.getBucketNotificationConfiguration(at, bucket, studio.signal);
    expect(configuration, 'the bucket is held').not.toBe(api.NO_SUCH_BUCKET);
    const direct = await given.s3.getBucketNotificationConfiguration({ Bucket: bucket });
    return {
      configuration: configuration as NotificationConfiguration,
      direct: byId(rules.notificationRules(direct).map((rule) => shape(rules, rule))),
    };
  };

  expect(
    await api.putBucketNotificationConfiguration(
      at,
      bucket,
      {
        QueueConfigurations: [
          {
            Id: 'one',
            QueueArn: queue.arn,
            Events: [single],
            Filter: {
              Key: {
                FilterRules: [
                  { Name: 'prefix', Value: 'in/' },
                  { Name: 'suffix', Value: '.txt' },
                ],
              },
            },
          },
          { Id: 'all', QueueArn: queue.arn, Events: [wildcard] },
        ],
      },
      studio.signal,
    ),
    'the two rules are put',
  ).toBeUndefined();

  const put = await read();
  const given2 = rules.notificationRules(put.configuration);
  expect(byId(given2.map((rule) => shape(rules, rule))), 'both rules, as a direct read reports them').toEqual(put.direct);
  expect(put.direct.map((rule) => [rule.id, rule.arn]), "with the ids given and the queue's ARN").toEqual([
    ['all', queue.arn],
    ['one', queue.arn],
  ]);
  const one = given2.find((rule) => rule.data.Id === 'one') as NotificationRule;
  const all = given2.find((rule) => rule.data.Id === 'all') as NotificationRule;
  expect([rules.filterValue(one, 'prefix'), rules.filterValue(one, 'suffix')], 'the prefix and the suffix given').toEqual([
    'in/',
    '.txt',
  ]);
  for (const [rule, name] of [
    [one, single],
    [all, wildcard],
  ] as const)
    expect(
      (rule.data.Events ?? []).map((event) => [events.groupOf(event), events.isWildcard(event)]),
      `the group and the kind of the events of ${String(rule.data.Id)}, as of the events given`,
    ).toEqual([[events.groupOf(name), events.isWildcard(name)]]);
  expect([events.isWildcard(single), events.isWildcard(wildcard)], 'one single event, one wildcard').toEqual([false, true]);

  // An edit: another suffix, the prefix as it is.
  const edit = rules.replaceNotification(put.configuration, {
    kind: 'edit',
    target: one,
    draft: { ...rules.notificationDraft(one), suffix: '.log' },
  });
  expect('configuration' in edit, 'the edit gives a configuration').toBe(true);
  if (!('configuration' in edit)) return;
  await api.putBucketNotificationConfiguration(at, bucket, edit.configuration, studio.signal);
  const edited = await read();
  expect(edited.direct, 'the first rule with the prefix kept and the new suffix, the second as it was').toEqual([
    put.direct.find((rule) => rule.id === 'all'),
    { ...put.direct.find((rule) => rule.id === 'one'), prefix: 'in/', suffix: '.log' },
  ]);

  // A removal of the second rule.
  const target = rules.notificationRules(edited.configuration).find((rule) => rule.data.Id === 'all') as NotificationRule;
  const removal = rules.replaceNotification(edited.configuration, { kind: 'delete', target });
  expect('configuration' in removal, 'the removal gives a configuration').toBe(true);
  if (!('configuration' in removal)) return;
  await api.putBucketNotificationConfiguration(at, bucket, removal.configuration, studio.signal);
  expect((await read()).direct, 'the first rule alone').toEqual([edited.direct.find((rule) => rule.id === 'one')]);
});

test('studio.s3-request-notification-destinations', async ({ ctx, studio }) => {
  const given = seeded(ctx, 'rq-nd');
  const api = await s3Api(studio);
  const rules = await notifications(studio);
  const paths = await format(studio);
  const bucket = await given.bucket(`${given.prefix}-n`);
  const queue = await given.queue(`${given.prefix}-queue`);
  const topic = await given.topic(`${given.prefix}-topic`);
  const fn = await given.lambdaFunction(`${given.prefix}-fn`.slice(0, 64));

  expect(
    await api.putBucketNotificationConfiguration(
      studio.endpoint,
      bucket,
      {
        QueueConfigurations: [{ Id: 'to-queue', QueueArn: queue.arn, Events: ['s3:ObjectCreated:*'] }],
        TopicConfigurations: [{ Id: 'to-topic', TopicArn: topic, Events: ['s3:ObjectRemoved:*'] }],
        LambdaFunctionConfigurations: [{ Id: 'to-function', LambdaFunctionArn: fn.arn, Events: ['s3:ObjectTagging:Put'] }],
      },
      studio.signal,
    ),
    'one rule to each destination is put',
  ).toBeUndefined();

  const read = await api.getBucketNotificationConfiguration(studio.endpoint, bucket, studio.signal);
  expect(read, 'the bucket is held').not.toBe(api.NO_SUCH_BUCKET);
  const held = rules.notificationRules(read as NotificationConfiguration);
  expect(
    held.map((rule) => [rule.data.Id, rule.type, rule.arn]).sort(),
    'the three, each with the ARN its service reports',
  ).toEqual([
    ['to-function', 'Lambda function', fn.arn],
    ['to-queue', 'SQS queue', queue.arn],
    ['to-topic', 'SNS topic', topic],
  ]);

  const arnOf = (type: string) => held.find((rule) => rule.type === type)?.arn;
  expect(paths.notificationDestinationPath('SQS queue', arnOf('SQS queue')), 'a path that names the queue').toContain(
    queue.name,
  );
  expect(
    paths.notificationDestinationPath('Lambda function', arnOf('Lambda function')),
    'a path that names the function',
  ).toContain(fn.name);
});
