// Request checks of no service (issue 765, test-criteria/integration.md): the engine a request check gets
// (`support/request-engine.ts`) and the line a challenged answer leaves in the check's log (`support/studio-source.ts`).
//
// Studio's code keeps one engine session per endpoint for the life of the process. An engine started on a port an
// earlier engine of the process had is sent that engine's session and refuses it; S3's notification write is Studio's
// one single-attempt request, so it fails on that refusal instead of renewing the session. It is the instrument here,
// not the subject: both checks drive it on a bucket made directly, whose one rule to a queue tells, when the emulator
// is asked afterwards, whether the write reached it. Neither takes the `studio` fixture: each sets up its engines
// itself, so it can stop one and start the next within the check.

import fs from 'node:fs';
import path from 'node:path';

import type { NotificationConfiguration } from '@aws-sdk/client-s3';

import { LocalNotifications } from './support/bucket-notifications';
import { Engine } from './support/engine';
import { ensurePortFree, freePort } from './support/net';
import { expect, test } from './support/request-check';
import { requestEngine } from './support/request-engine';
import { asBrowser, loadStudio, type SentRequest } from './support/studio-source';
import type { Ctx } from './support/check';

const S3_API = 'providers/aws/area/services/s3/api.ts';
const NOTIFICATIONS = 'providers/aws/area/services/s3/notifications.ts';
const ENGINE_CLIENT = 'lib/engine/engine-client.ts';

interface S3Api {
  getBucketNotificationConfiguration(
    endpoint: string,
    bucket: string,
    signal: AbortSignal,
  ): Promise<NotificationConfiguration | 'no-such-bucket'>;
  putBucketNotificationConfiguration(
    endpoint: string,
    bucket: string,
    configuration: NotificationConfiguration,
    signal: AbortSignal,
  ): Promise<void>;
  NO_SUCH_BUCKET: 'no-such-bucket';
}

interface NotificationRule {
  type: string;
  data: { Id?: string; Events?: string[] };
  arn: string | undefined;
}

interface Notifications {
  notificationRules(configuration: NotificationConfiguration): NotificationRule[];
  replaceNotification(
    configuration: NotificationConfiguration,
    change: { kind: 'delete'; target: NotificationRule },
  ): { configuration: NotificationConfiguration } | { problem: 'duplicate' | 'changed' };
}

/** What a failed request function rejects with, as the screens read it. */
interface Rejected {
  failure?: { sessionRefused?: boolean };
}

/** A signal aborted when the check ends. */
function checkSignal(ctx: Ctx): AbortSignal {
  const abort = new AbortController();
  ctx.own({ dispose: async () => abort.abort() });
  return abort.signal;
}

/**
 * A bucket of the run's prefix with one notification rule to a queue that lets it send, all made directly in the
 * run's emulator and removed at the check's end.
 */
async function bucketWithOneRule(ctx: Ctx, tag: string): Promise<{ given: LocalNotifications; queueArn: string }> {
  const given = new LocalNotifications(ctx, ctx.emulatorPort, tag);
  await given.createBucket();
  const queueArn = await given.queue(true);
  await given.seed({ QueueConfigurations: [{ Id: 'to-queue', QueueArn: queueArn, Events: ['s3:ObjectCreated:*'] }] });
  return { given, queueArn };
}

/** The bucket's rules as the emulator reports them, asked directly: `[id, queue ARN]` of each queue rule. */
async function directRules(given: LocalNotifications): Promise<[string | undefined, string | undefined][]> {
  const held = await given.read();
  expect(held.TopicConfigurations ?? [], 'no rule to a topic').toEqual([]);
  expect(held.LambdaFunctionConfigurations ?? [], 'no rule to a function').toEqual([]);
  return (held.QueueConfigurations ?? []).map((rule) => [rule.Id, rule.QueueArn]);
}

/**
 * Studio's read of the bucket's notification configuration through `endpoint`, and the configuration the
 * notification screen gives when the one rule of that read is deleted.
 */
async function deletionOfTheRule(
  api: S3Api,
  rules: Notifications,
  endpoint: string,
  bucket: string,
  signal: AbortSignal,
): Promise<NotificationConfiguration> {
  const read = await api.getBucketNotificationConfiguration(endpoint, bucket, signal);
  expect(read, 'the bucket is held').not.toBe(api.NO_SUCH_BUCKET);
  const held = rules.notificationRules(read as NotificationConfiguration);
  expect(held.length, 'the read gives the one rule').toBe(1);
  const removal = rules.replaceNotification(read as NotificationConfiguration, { kind: 'delete', target: held[0] });
  if (!('configuration' in removal)) throw new Error(`the deletion gives no configuration: ${removal.problem}`);
  return removal.configuration;
}

test('studio.request-engine-port-not-reused', async ({ ctx }) => {
  const signal = checkSignal(ctx);
  const { given, queueArn } = await bucketWithOneRule(ctx, 'rq-ep');
  const bucket = given.bucket;
  expect(await directRules(given), 'the one rule, as made').toEqual([['to-queue', queueArn]]);

  const first = await requestEngine(ctx);
  const api = await loadStudio<S3Api>(ctx, S3_API);
  const rules = await loadStudio<Notifications>(ctx, NOTIFICATIONS);
  // Studio's read through the first engine: its code now holds a session for that engine's address.
  const configuration = await deletionOfTheRule(api, rules, first.endpoint, bucket, signal);
  expect(
    first.requests.map((request) => `${request.method} ${request.path.split('?')[0]}`),
    'the first engine was asked for a session, then read',
  ).toContain('GET /__emuforge/session');

  await first.stop();
  await ensurePortFree(first.port);

  let offered = false;
  const second = await requestEngine(ctx, {
    ports: async () => {
      if (offered) return freePort();
      offered = true;
      return first.port;
    },
  });
  expect(offered, "the first engine's port was offered").toBe(true);
  expect(second.port, "the second engine's port").not.toBe(first.port);

  await expect(
    api.putBucketNotificationConfiguration(second.endpoint, bucket, configuration, signal),
    'the write through the second engine passes',
  ).resolves.toBeUndefined();
  const firstSent = second.requests[0] as SentRequest | undefined;
  expect(
    firstSent ? `${firstSent.method} ${firstSent.path}` : 'none',
    'the first request Studio sent to the second engine',
  ).toBe('GET /__emuforge/session');
  expect(await directRules(given), 'the emulator reports no notification rule').toEqual([]);
});

test('studio.request-session-refusal-names-its-challenge', async ({ ctx }) => {
  const signal = checkSignal(ctx);
  const { given, queueArn } = await bucketWithOneRule(ctx, 'rq-ch');
  const bucket = given.bucket;
  expect(await directRules(given), 'the one rule, as made').toEqual([['to-queue', queueArn]]);

  const first = await requestEngine(ctx);
  const api = await loadStudio<S3Api>(ctx, S3_API);
  const rules = await loadStudio<Notifications>(ctx, NOTIFICATIONS);
  const { SESSION_HEADER } = await loadStudio<{ SESSION_HEADER: string }>(ctx, ENGINE_CLIENT);
  const configuration = await deletionOfTheRule(api, rules, first.endpoint, bucket, signal);
  await first.stop();

  // A second engine on the first one's port, started outside the record, as the fixture did before issue 765.
  const ownFetch = globalThis.fetch;
  const second = await Engine.start(ctx, { port: first.port });
  const studioOrigin = `http://127.0.0.1:${String(second.studioPort)}`;
  const requests: SentRequest[] = [];
  const restore = asBrowser(ctx, second.url, studioOrigin, requests);
  ctx.own({ dispose: async () => restore() });

  const rejected = await api.putBucketNotificationConfiguration(second.url, bucket, configuration, signal).then(
    () => null,
    (error: unknown) => error as Rejected,
  );
  expect(rejected, 'the write through the second engine fails').not.toBeNull();
  expect(rejected?.failure?.sessionRefused, "as refused by the engine's session gate").toBe(true);

  // The scheme the second engine challenges with, read from an answer of the check's own: a request a page of the
  // Studio origin would send, with a session the second engine never made.
  const own = await ownFetch(`${second.url}/`, {
    headers: {
      Origin: studioOrigin,
      'Sec-Fetch-Site': 'same-site',
      'Sec-Fetch-Mode': 'cors',
      'Sec-Fetch-Dest': 'empty',
      [SESSION_HEADER]: `not-made-by-this-engine-${ctx.runId}`,
    },
  });
  await own.body?.cancel();
  const scheme = /^\s*([^\s,]+)/.exec(own.headers.get('www-authenticate') ?? '')?.[1] ?? '';
  ctx.log(`own request with a session the engine never made: ${String(own.status)} ${scheme}`);
  expect(scheme, "the scheme of the second engine's challenge").not.toBe('');

  const put = requests.find((request) => request.method === 'PUT');
  expect(put, "the record of Studio's write").toBeDefined();
  expect(put?.challenge, 'the record names the challenge scheme').toBe(scheme);

  const line = `studio request: PUT /${bucket}/ -> ${String(put?.status)} ${scheme}`;
  const logged = fs
    .readFileSync(path.join(ctx.logs, `${ctx.id}.log`), 'utf8')
    .split('\n')
    .map((entry) => entry.replace(/^\[\s*\d+\.\d{3}s\] /, ''));
  expect(logged, "the check's log holds the request line with the status and the scheme, alone").toContain(line);

  expect(await directRules(given), "the emulator still reports the bucket's one rule").toEqual([['to-queue', queueArn]]);
});
