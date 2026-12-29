import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { Agent } from 'node:https';
import { NodeHttpHandler } from '@smithy/node-http-handler';
import { Athena, QueryExecutionState } from '@aws-sdk/client-athena';
import { S3 } from '@aws-sdk/client-s3';
import { STS } from '@aws-sdk/client-sts';
import { SSOAdmin } from '@aws-sdk/client-sso-admin';
import { IAM } from '@aws-sdk/client-iam';
import { CloudWatchLogs } from '@aws-sdk/client-cloudwatch-logs';
import { KMS } from '@aws-sdk/client-kms';
import { Glue } from '@aws-sdk/client-glue';
import { type Ctx, EnvError, expect } from '../../support/check';
import { emulatorDir, readEmulatorFiles } from '../../support/emulator';
import { waitFor } from '../../support/wait';

export type Data = Record<string, any>;
export type World = ReturnType<typeof world>;
export async function rejected(call: Promise<unknown>) {
  try {
    await call;
  } catch (error: any) {
    return error;
  }
  throw new Error('Expected a refusal');
}
export async function absent(call: Promise<unknown>) {
  const error = await rejected(call);
  expect(error.$metadata.httpStatusCode).toBeGreaterThanOrEqual(400);
  expect(error.$metadata.httpStatusCode).toBeLessThan(500);
}
export function world(ctx: Ctx, port: number) {
  const dir = emulatorDir(ctx.home, port),
    files = readEmulatorFiles(dir);
  if (!files) throw new EnvError('Missing emulator files');
  const ca = readFileSync(dir + '/ca.pem'),
    region = 'us-east-1';
  const options = () => ({
    region,
    endpoint: 'https://127.0.0.1:' + port,
    maxAttempts: 1,
    credentials: { accessKeyId: files.accessKeyId, secretAccessKey: files.secretAccessKey },
    requestHandler: new NodeHttpHandler({ httpsAgent: new Agent({ ca }) }),
  });
  const a = new Athena(options()),
    s3 = new S3({ ...options(), forcePathStyle: true }),
    sts = new STS(options()),
    iam = new IAM(options()),
    kms = new KMS(options()),
    logs = new CloudWatchLogs(options()),
    sso = new SSOAdmin(options()),
    glue = new Glue(options());
  function own(remove: () => Promise<unknown>) {
    ctx.own({
      dispose: async () => {
        await remove();
      },
    });
  }
  own(async () => {
    for (const client of [a, s3, sts, iam, kms, logs, sso, glue]) client.destroy();
  });
  const name = 'ath' + randomUUID().slice(0, 10).replace('-', ''),
    location = 's3://' + name + '/',
    output = { ResultConfiguration: { OutputLocation: location } };
  // Isolated cases dispose their entire emulator, including query history, result objects and KMS keys.
  const shared = port === ctx.emulatorPort;
  async function bucket(Bucket = name) {
    await s3.createBucket({ Bucket });
    if (shared) own(() => s3.deleteBucket({ Bucket }));
    return Bucket;
  }
  function track(WorkGroup: string) {
    if (shared) own(() => a.deleteWorkGroup({ WorkGroup, RecursiveDeleteOption: true }));
  }
  async function group(Name = name, fields: Data = {}) {
    await a.createWorkGroup({ Name, ...fields });
    track(Name);
    return Name;
  }
  async function detail(WorkGroup = name) {
    return (await a.getWorkGroup({ WorkGroup })).WorkGroup!;
  }
  async function account() {
    return (await sts.getCallerIdentity({})).Account!;
  }
  async function arn(id = name) {
    return 'arn:aws:athena:' + region + ':' + (await account()) + ':workgroup/' + id;
  }
  async function tags(id = name) {
    return (await a.listTagsForResource({ ResourceARN: await arn(id) })).Tags ?? [];
  }
  async function history(WorkGroup = name) {
    return (await a.listQueryExecutions({ WorkGroup })).QueryExecutionIds ?? [];
  }
  async function finish(QueryExecutionId: string, failed = false) {
    const result = await waitFor(30000, async () => {
      const q = (await a.getQueryExecution({ QueryExecutionId })).QueryExecution!;
      if (q.Status?.State === QueryExecutionState.QUEUED || q.Status?.State === QueryExecutionState.RUNNING) return;
      return q;
    });
    expect(result?.Status?.State).toBe(failed ? QueryExecutionState.FAILED : QueryExecutionState.SUCCEEDED);
    return result!;
  }
  async function seed(QueryString: string, extra: Data = {}, failed = false) {
    const id = (await a.startQueryExecution({ WorkGroup: name, QueryString, ...extra })).QueryExecutionId!;
    await finish(id, failed);
    return id;
  }
  async function database(Name = name) {
    await glue.createDatabase({ DatabaseInput: { Name, Description: 'database ' + Name } });
    if (shared) own(() => glue.deleteDatabase({ Name }));
    return Name;
  }
  return {
    a,
    s3,
    sts,
    iam,
    kms,
    logs,
    sso,
    glue,
    name,
    location,
    output,
    bucket,
    group,
    track,
    detail,
    account,
    arn,
    tags,
    history,
    finish,
    seed,
    database,
    own,
  };
}
