import { SNS, paginateListTopics } from '@aws-sdk/client-sns';
import { SQS, paginateListQueues } from '@aws-sdk/client-sqs';
import { IAM } from '@aws-sdk/client-iam';
import { Lambda, paginateListFunctions } from '@aws-sdk/client-lambda';
import { Firehose } from '@aws-sdk/client-firehose';
import { S3 } from '@aws-sdk/client-s3';
import { CloudWatchLogs } from '@aws-sdk/client-cloudwatch-logs';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { zipSync, strToU8 } from 'fflate';
import { EnvError, type Ctx } from '../../support/check';
import { emulatorDir, readEmulatorFiles } from '../../support/emulator';
import { expect, type StudioCode } from '../../support/request-check';
import { waitFor } from '../../support/wait';

export const area = 'providers/aws/area/';
export const base = area + 'services/sns/';
type Call<A extends unknown[], T = void> = (endpoint: string, ...args: [...A, AbortSignal]) => Promise<T>;
type Page<T> = { items: T[]; next?: string };
export type Source<T> = { read: Call<[string, string | undefined], Page<T>> };
export type Target = { topicArn: string; protocol: string; endpoint: string; queueUrl?: string };
export type Entry = {
  id: string;
  message: string;
  structure?: string;
  subject?: string;
  attributes?: { name: string; type: string; value: string | Uint8Array }[];
  groupId?: string;
  deduplicationId?: string;
};
export type Success = { messageId: string; sequenceNumber?: string };
export type Batch = {
  successful: (Success & { id: string })[];
  failed: { id: string; code: string; message?: string; senderFault?: boolean }[];
};
type SubscriptionRow = { arn: string; protocol: string; endpoint: string; pending: boolean };
export const api = (s: StudioCode) =>
  s.load<{
    getTopic: Call<[string], { found: false } | { found: true; topic: { fifo: boolean } }>;
    deleteTopic: Call<[string]>;
    unsubscribe: Call<[string]>;
    getSubscriptionSettings: Call<[string], { RedrivePolicy?: string }>;
    setSubscriptionSetting: Call<[string, { name: string; value: string }]>;
    isQueueHeld: Call<[string], boolean>;
    listTopics: Call<[string | undefined], unknown>;
    listSubscriptions: Call<[string, string | undefined], { subscriptions: SubscriptionRow[]; nextToken?: string }>;
    usesFifoDeadLetterQueue: (subscription: SubscriptionRow, topicFifo: boolean) => boolean;
    listDeliveryStreams: Call<[string | undefined], unknown>;
    describeDeliveryStream: Call<[string], unknown>;
    subscribe: Call<[Target & { subscriptionRoleArn?: string; deadLetterTargetArn?: string }], string>;
    confirmSubscription: Call<[{ topicArn: string; token: string; authenticateOnUnsubscribe?: boolean }], string>;
    readDelivery: Call<[Target], { kind: string; reason?: string }>;
    allowDelivery: Call<[Target], { outcome: string; reason?: string }>;
    publish: Call<[Omit<Entry, 'id'> & { topicArn: string }], Success>;
    publishBatch: Call<[{ topicArn: string; entries: Entry[] }], Batch>;
  }>(base + 'api.ts');

// Compare the actual Query fields even when no receipt can expose them. Forward through
// the fixture's guarded fetch unchanged. Never retain headers or session requests.
export async function query<T>(
  actions: readonly string[],
  send: () => Promise<T>,
  check: (fields: URLSearchParams) => void,
) {
  const forward = globalThis.fetch;
  const sent: URLSearchParams[] = [];
  globalThis.fetch = async (input, init) => {
    const copy = input instanceof Request ? input.clone() : new Request(input, init);
    if (copy.method === 'POST') {
      const fields = new URLSearchParams(await copy.text());
      if (actions.includes(fields.get('Action') ?? '')) sent.push(fields);
    }
    return forward(input, init);
  };
  try {
    return await send();
  } finally {
    globalThis.fetch = forward;
    expect(sent).toHaveLength(1);
    check(sent[0]!);
  }
}

export async function refusal(call: Promise<unknown>) {
  try {
    await call;
  } catch (e) {
    if (!(e instanceof Error && '$metadata' in e && (e.$metadata as { httpStatusCode: number }).httpStatusCode >= 400))
      throw e;
    // Query errors carry the service's Code separately from the SDK exception class.
    return { code: 'Code' in e && typeof e.Code === 'string' ? e.Code : e.name, message: e.message };
  }
  throw new Error('Expected a direct refusal');
}
export async function refused(call: Promise<unknown>, operation: string, send: () => Promise<unknown>) {
  const reason = await refusal(call);
  await expect(send()).rejects.toMatchObject({ failure: { kind: 'other', operation, ...reason } });
}
export const redrive = (deadLetterTargetArn: string) => JSON.stringify({ deadLetterTargetArn });
export function grant(Resource: string, topic: string) {
  return {
    Effect: 'Allow',
    Principal: { Service: 'sns.amazonaws.com' },
    Action: 'sqs:SendMessage',
    Resource,
    Condition: { ArnEquals: { 'aws:SourceArn': topic } },
  };
}
export function direct(ctx: Ctx, port = ctx.emulatorPort) {
  const dir = emulatorDir(ctx.home, port),
    keys = readEmulatorFiles(dir);
  if (!keys) throw new EnvError('Missing emulator credentials');
  const config = {
    endpoint: 'https://127.0.0.1:' + port,
    region: 'us-east-1',
    credentials: { accessKeyId: keys.accessKeyId, secretAccessKey: keys.secretAccessKey },
    disableHostPrefix: true,
    maxAttempts: 1,
    requestHandler: { httpsAgent: { ca: readFileSync(path.join(dir, 'ca.pem')) } },
  };
  const sns = new SNS(config),
    sqs = new SQS({ ...config, useQueueUrlAsEndpoint: false }),
    iam = new IAM(config),
    lambda = new Lambda(config),
    logs = new CloudWatchLogs(config),
    fire = new Firehose(config),
    s3 = new S3({ ...config, forcePathStyle: true });
  ctx.own({
    dispose: async () => {
      for (const c of [sns, sqs, iam, lambda, logs, fire, s3]) c.destroy();
    },
  });
  const prefix = 'ef' + randomBytes(8).toString('hex');
  let serial = 0;
  const name = () => prefix + '-' + String(++serial).padStart(4, '0');
  function clean(remove: () => Promise<unknown>) {
    let held = true;
    const dispose = async () => {
      if (held) {
        await remove();
        held = false;
      }
    };
    ctx.own({ dispose });
    return dispose;
  }
  async function topic(fifo = false, content = false) {
    const arn = (
      await sns.createTopic({
        Name: name() + (fifo ? '.fifo' : ''),
        Attributes: fifo ? { FifoTopic: 'true', ContentBasedDeduplication: String(content) } : undefined,
      })
    ).TopicArn!;
    clean(() => sns.deleteTopic({ TopicArn: arn }));
    return arn;
  }
  async function topicAbsent(arn: string) {
    for await (const page of paginateListTopics({ client: sns }, {})) {
      expect((page.Topics ?? []).map((topic) => topic.TopicArn)).not.toContain(arn);
    }
  }
  async function queueAbsent(url: string) {
    for await (const page of paginateListQueues({ client: sqs }, { MaxResults: 100 })) {
      expect(page.QueueUrls ?? []).not.toContain(url);
    }
  }
  async function functionAbsent(arn: string) {
    for await (const page of paginateListFunctions({ client: lambda }, {})) {
      expect((page.Functions ?? []).map((fn) => fn.FunctionArn)).not.toContain(arn);
    }
  }
  const counts = async (TopicArn: string) => (await sns.getTopicAttributes({ TopicArn })).Attributes!;
  const rows = async (TopicArn: string) => (await sns.listSubscriptionsByTopic({ TopicArn })).Subscriptions ?? [];
  const attributes = async (SubscriptionArn: string) =>
    (await sns.getSubscriptionAttributes({ SubscriptionArn })).Attributes!;
  const sub = async (TopicArn: string, Endpoint: string, Protocol = 'sqs', Attributes?: Record<string, string>) =>
    (await sns.subscribe({ TopicArn, Endpoint, Protocol, Attributes, ReturnSubscriptionArn: true })).SubscriptionArn!;
  const queueRead = async (QueueUrl: string) =>
    (await sqs.getQueueAttributes({ QueueUrl, AttributeNames: ['QueueArn', 'Policy', 'FifoQueue'] })).Attributes!;
  async function queue(fifo = false, stem = name()) {
    const url = (
      await sqs.createQueue({
        QueueName: stem + (fifo ? '.fifo' : ''),
        Attributes: fifo ? { FifoQueue: 'true' } : undefined,
      })
    ).QueueUrl!;
    const remove = clean(() => sqs.deleteQueue({ QueueUrl: url }));
    const arn = (await queueRead(url)).QueueArn!;
    const policy = async (...Statement: object[]) =>
      sqs.setQueueAttributes({
        QueueUrl: url,
        Attributes: { Policy: JSON.stringify({ Version: '2012-10-17', Statement }) },
      });
    return { url, arn, policy, remove };
  }
  async function role(service = 'firehose') {
    const RoleName = name();
    const made = await iam.createRole({
      RoleName,
      Description: 'Local ' + RoleName,
      AssumeRolePolicyDocument: JSON.stringify({
        Version: '2012-10-17',
        Statement: [{ Effect: 'Allow', Principal: { Service: service + '.amazonaws.com' }, Action: 'sts:AssumeRole' }],
      }),
    });
    clean(() => iam.deleteRole({ RoleName }));
    return { RoleName, arn: made.Role!.Arn! };
  }
  async function functionTarget() {
    const { RoleName, arn: Role } = await role('lambda');
    const policy = { RoleName, PolicyArn: 'arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole' };
    await iam.attachRolePolicy(policy);
    clean(() => iam.detachRolePolicy(policy));
    const FunctionName = name();
    const code = `import json, base64
def handler(event, context):
    body = base64.b64decode(event["body"]) if event.get("isBase64Encoded") else event["body"]
    print("local-token=" + json.loads(body)["Token"])
    return {"statusCode": 200, "body": "received"}
`;
    const result = await lambda.createFunction({
      FunctionName,
      Role,
      Runtime: 'python3.13',
      Handler: 'index.handler',
      Code: { ZipFile: zipSync({ 'index.py': strToU8(code) }) },
    });
    const remove = clean(() => lambda.deleteFunction({ FunctionName }));
    expect(
      await waitFor(30000, async () =>
        (await lambda.getFunctionConfiguration({ FunctionName })).State === 'Active' ? true : undefined,
      ),
    ).toBe(true);
    return { FunctionName, arn: result.FunctionArn!, remove };
  }
  async function pending(TopicArn: string) {
    const { FunctionName } = await functionTarget();
    const logGroupName = '/aws/lambda/' + FunctionName;
    await logs.createLogGroup({ logGroupName });
    clean(() => logs.deleteLogGroup({ logGroupName }));
    const url = (await lambda.createFunctionUrlConfig({ FunctionName, AuthType: 'NONE' })).FunctionUrl!;
    clean(() => lambda.deleteFunctionUrlConfig({ FunctionName }));
    // SNS resolves the function URL inside the emulator. The host mapping has a different port.
    const local = new URL(url);
    expect(local.protocol).toBe('https:');
    expect(local.hostname).toBe('127.0.0.1');
    await lambda.addPermission({
      FunctionName,
      StatementId: name(),
      Principal: '*',
      Action: 'lambda:InvokeFunctionUrl',
      FunctionUrlAuthType: 'NONE',
    });
    await lambda.addPermission({ FunctionName, StatementId: name(), Principal: '*', Action: 'lambda:InvokeFunction' });
    const arn = await sub(TopicArn, url, 'https');
    const token = await waitFor(30000, async () => {
      const records = await logs.filterLogEvents({ logGroupName });
      for (const event of records.events ?? []) {
        const value = /local-token=(\S+)/.exec(event.message ?? '')?.[1];
        if (value) return value;
      }
    });
    expect(token).toBeTruthy();
    return { arn, token: token! };
  }
  async function streams() {
    const Bucket = name(),
      { arn: RoleARN } = await role();
    await s3.createBucket({ Bucket });
    clean(() => s3.deleteBucket({ Bucket }));
    const held = new Set<string>();
    async function removeStream(DeliveryStreamName: string) {
      await fire.deleteDeliveryStream({ DeliveryStreamName });
      expect(
        await waitFor(30000, async () => {
          let start: string | undefined;
          for (;;) {
            const page = await fire.listDeliveryStreams({ ExclusiveStartDeliveryStreamName: start });
            const names = page.DeliveryStreamNames ?? [];
            if (names.includes(DeliveryStreamName)) return;
            if (!page.HasMoreDeliveryStreams) return true;
            const last = names.at(-1);
            if (!last || last === start) throw new Error('Missing stream continuation');
            start = last;
          }
        }),
      ).toBe(true);
      held.delete(DeliveryStreamName);
    }
    clean(async () => {
      const results = await Promise.allSettled([...held].map(removeStream));
      for (const r of results) if (r.status === 'rejected') throw r.reason;
    });
    return async () => {
      const DeliveryStreamName = name();
      const made = await fire.createDeliveryStream({
        DeliveryStreamName,
        DeliveryStreamType: 'DirectPut',
        ExtendedS3DestinationConfiguration: { RoleARN, BucketARN: 'arn:aws:s3:::' + Bucket },
      });
      held.add(DeliveryStreamName);
      const remove = () => removeStream(DeliveryStreamName);
      return { name: DeliveryStreamName, arn: made.DeliveryStreamARN!, remove };
    };
  }
  return {
    prefix,
    name,
    sns,
    sqs,
    iam,
    lambda,
    fire,
    topic,
    counts,
    topicAbsent,
    queueAbsent,
    functionAbsent,
    rows,
    attributes,
    sub,
    queue,
    queueRead,
    role,
    functionTarget,
    pending,
    streams,
  };
}
export type Direct = ReturnType<typeof direct>;
