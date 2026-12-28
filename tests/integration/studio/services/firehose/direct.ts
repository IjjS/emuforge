import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { Agent } from 'node:https';
import { NodeHttpHandler } from '@smithy/node-http-handler';
import { Firehose, ResourceNotFoundException, DeliveryStreamStatus } from '@aws-sdk/client-firehose';
import { S3 } from '@aws-sdk/client-s3';
import { IAM } from '@aws-sdk/client-iam';
import { KMS } from '@aws-sdk/client-kms';
import { CloudWatchLogs } from '@aws-sdk/client-cloudwatch-logs';
import { Kinesis } from '@aws-sdk/client-kinesis';
import { Lambda } from '@aws-sdk/client-lambda';
import { SecretsManager } from '@aws-sdk/client-secrets-manager';
import { EC2 } from '@aws-sdk/client-ec2';
import { Glue } from '@aws-sdk/client-glue';
import { Kafka } from '@aws-sdk/client-kafka';
import { Redshift } from '@aws-sdk/client-redshift';
import { ElasticsearchService } from '@aws-sdk/client-elasticsearch-service';
import { OpenSearch } from '@aws-sdk/client-opensearch';
import { OpenSearchServerless } from '@aws-sdk/client-opensearchserverless';
import { zipSync, strToU8 } from 'fflate';
import { type Ctx, EnvError, expect } from '../../support/check';
import { emulatorDir, readEmulatorFiles } from '../../support/emulator';
import { waitFor } from '../../support/wait';

export type Data = Record<string, any>;
export type World = ReturnType<typeof world>;
export async function until<T>(read: () => Promise<T | undefined>) {
  const value = await waitFor(60000, read);
  if (value === undefined) throw new Error('Expected emulator state not observed');
  return value;
}
export function world(ctx: Ctx, port = ctx.emulatorPort) {
  const dir = emulatorDir(ctx.home, port),
    files = readEmulatorFiles(dir);
  if (!files) throw new EnvError('Missing emulator files');
  const ca = readFileSync(dir + '/ca.pem');
  const options = () => ({
    region: 'us-east-1',
    endpoint: 'https://127.0.0.1:' + port,
    maxAttempts: 1,
    credentials: { accessKeyId: files.accessKeyId, secretAccessKey: files.secretAccessKey },
    requestHandler: new NodeHttpHandler({ httpsAgent: new Agent({ ca }) }),
  });
  const fh = new Firehose(options()),
    s3 = new S3({ ...options(), forcePathStyle: true }),
    iam = new IAM(options()),
    kms = new KMS(options()),
    logs = new CloudWatchLogs(options()),
    kin = new Kinesis(options()),
    lambda = new Lambda(options()),
    sm = new SecretsManager(options()),
    ec2 = new EC2(options()),
    glue = new Glue(options()),
    kafka = new Kafka(options()),
    rs = new Redshift(options()),
    es = new ElasticsearchService(options()),
    os = new OpenSearch(options()),
    aoss = new OpenSearchServerless(options());
  function own(remove: () => Promise<unknown>) {
    ctx.own({
      dispose: async () => {
        await remove();
      },
    });
  }
  own(async () => {
    for (const client of [fh, s3, iam, kms, logs, kin, lambda, sm, ec2, glue, kafka, rs, es, os, aoss])
      client.destroy();
  });
  const name = 'fh' + randomUUID().slice(0, 8);
  async function role(id = '', service = 'firehose') {
    const RoleName = name + id,
      PolicyName = name;
    own(() => iam.deleteRole({ RoleName }));
    const { Role } = await iam.createRole({
      RoleName,
      AssumeRolePolicyDocument: JSON.stringify({
        Version: '2012-10-17',
        Statement: [{ Effect: 'Allow', Action: 'sts:AssumeRole', Principal: { Service: service + '.amazonaws.com' } }],
      }),
    });
    if (service === 'firehose') {
      own(() => iam.deleteRolePolicy({ RoleName, PolicyName }));
      await iam.putRolePolicy({
        RoleName,
        PolicyName,
        PolicyDocument: JSON.stringify({
          Version: '2012-10-17',
          Statement: [
            {
              Effect: 'Allow',
              Action: ['s3:*', 'logs:*', 'kms:*', 'kinesis:*', 'glue:*', 'secretsmanager:GetSecretValue'],
              Resource: '*',
            },
          ],
        }),
      });
    }
    return Role!.Arn!;
  }
  async function bucket(id = '') {
    const Bucket = name + id;
    let removed = false;
    async function remove() {
      if (removed) return;
      for (const { Key } of (await s3.listObjectsV2({ Bucket })).Contents ?? []) await s3.deleteObject({ Bucket, Key });
      await s3.deleteBucket({ Bucket });
      removed = true;
    }
    own(remove);
    await s3.createBucket({ Bucket });
    return { Bucket, BucketARN: 'arn:aws:s3:::' + Bucket, remove };
  }
  async function base() {
    return { RoleARN: await role(), BucketARN: (await bucket()).BucketARN };
  }
  async function key(id = '') {
    let KeyId: string | undefined;
    own(async () => {
      if (KeyId) await kms.scheduleKeyDeletion({ KeyId, PendingWindowInDays: 7 });
    });
    const k = (await kms.createKey({ Description: name + id })).KeyMetadata!;
    KeyId = k.KeyId;
    const AliasName = 'alias/' + name + id;
    own(() => kms.deleteAlias({ AliasName }));
    await kms.createAlias({ AliasName, TargetKeyId: KeyId });
    const alias = (await kms.listAliases({ KeyId })).Aliases!.find((a) => a.AliasName === AliasName)!;
    return { arn: k.Arn!, alias: alias.AliasArn! };
  }
  async function group(id = '') {
    const logGroupName = name + id;
    own(() => logs.deleteLogGroup({ logGroupName }));
    await logs.createLogGroup({ logGroupName });
    return logGroupName;
  }
  async function logging(id = '') {
    const logGroupName = await group(id),
      logStreamName = name + id;
    await logs.createLogStream({ logGroupName, logStreamName });
    return { Enabled: true, LogGroupName: logGroupName, LogStreamName: logStreamName };
  }
  async function secret(id = '') {
    const Name = name + id;
    own(() => sm.deleteSecret({ SecretId: Name, ForceDeleteWithoutRecovery: true }));
    return (await sm.createSecret({ Name, SecretString: randomUUID() })).ARN!;
  }
  async function fn(id = '') {
    const FunctionName = name + id,
      Role = await role('lambda' + id, 'lambda');
    own(() => lambda.deleteFunction({ FunctionName }));
    return (
      await lambda.createFunction({
        FunctionName,
        Role,
        Runtime: 'nodejs22.x',
        Handler: 'index.handler',
        Code: { ZipFile: zipSync({ 'index.js': strToU8('exports.handler = async () => ({});') }) },
      })
    ).FunctionArn!;
  }
  async function kinesis(id = '') {
    const StreamName = name + id;
    own(() => kin.deleteStream({ StreamName }));
    await kin.createStream({ StreamName, ShardCount: 1 });
    return until(async () => {
      const d = (await kin.describeStreamSummary({ StreamName })).StreamDescriptionSummary!;
      return d.StreamStatus === 'ACTIVE' ? d.StreamARN : undefined;
    });
  }
  async function describe(DeliveryStreamName = name): Promise<Data> {
    return (await fh.describeDeliveryStream({ DeliveryStreamName })).DeliveryStreamDescription!;
  }
  async function missing(n = name) {
    try {
      await describe(n);
    } catch (e) {
      if (e instanceof ResourceNotFoundException) return e;
      throw e;
    }
  }
  const gone = (n = name) => until(() => missing(n));
  const active = (n = name, previous?: string) =>
    until(async () => {
      const d = await describe(n);
      return d.DeliveryStreamStatus === DeliveryStreamStatus.ACTIVE && d.VersionId !== previous ? d : undefined;
    });
  function track(DeliveryStreamName = name) {
    own(async () => {
      const state = await until(async () => {
        try {
          const { DeliveryStreamStatus: status } = await describe(DeliveryStreamName);
          if (
            status === DeliveryStreamStatus.ACTIVE ||
            status === DeliveryStreamStatus.CREATING_FAILED ||
            status === DeliveryStreamStatus.DELETING_FAILED
          )
            return 'deletable';
          // Creation must settle first. An existing deletion needs no second request.
          return undefined;
        } catch (error) {
          if (error instanceof ResourceNotFoundException) return 'absent';
          throw error;
        }
      });
      if (state === 'absent') return;
      await fh.deleteDeliveryStream({ DeliveryStreamName });
      await gone(DeliveryStreamName);
    });
  }
  async function seed(input: Data) {
    track(input.DeliveryStreamName);
    await fh.createDeliveryStream(input as any);
    return active(input.DeliveryStreamName);
  }
  async function delivered(text: string, Bucket = name) {
    const result = await until(async () => {
      const objects = (await s3.listObjectsV2({ Bucket })).Contents ?? [];
      const parts = [];
      for (const { Key } of objects)
        parts.push(Buffer.from(await (await s3.getObject({ Bucket, Key })).Body!.transformToByteArray()));
      const bytes = Buffer.concat(parts);
      if (bytes.length >= Buffer.byteLength(text)) return bytes;
    });
    expect(result).toEqual(Buffer.from(text));
  }
  return {
    ctx,
    name,
    ca,
    own,
    options,
    fh,
    s3,
    iam,
    kms,
    logs,
    kin,
    lambda,
    sm,
    ec2,
    glue,
    kafka,
    rs,
    es,
    os,
    aoss,
    role,
    bucket,
    base,
    key,
    group,
    logging,
    secret,
    fn,
    kinesis,
    describe,
    missing,
    gone,
    active,
    track,
    seed,
    delivered,
  };
}
export function direct(name: string, base: Data, delimiter = false) {
  return {
    DeliveryStreamName: name,
    DeliveryStreamType: 'DirectPut',
    ExtendedS3DestinationConfiguration: {
      ...base,
      CompressionFormat: 'UNCOMPRESSED',
      BufferingHints: { SizeInMBs: 1, IntervalInSeconds: delimiter ? 10 : 0 },
      ...(delimiter && { ProcessingConfiguration: append }),
    },
  };
}
export const append = {
  Enabled: true,
  Processors: [
    { Type: 'AppendDelimiterToRecord', Parameters: [{ ParameterName: 'Delimiter', ParameterValue: '\\n' }] },
  ],
};
export function target(d: Data) {
  return {
    DeliveryStreamName: d.DeliveryStreamName,
    CurrentDeliveryStreamVersionId: d.VersionId,
    DestinationId: d.Destinations[0].DestinationId,
  };
}
