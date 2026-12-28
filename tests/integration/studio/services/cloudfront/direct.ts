import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { Agent } from 'node:https';
import { CloudFront, type DistributionConfig } from '@aws-sdk/client-cloudfront';
import { S3 } from '@aws-sdk/client-s3';
import { IAM } from '@aws-sdk/client-iam';
import { ACM } from '@aws-sdk/client-acm';
import { Lambda } from '@aws-sdk/client-lambda';
import { NodeHttpHandler } from '@smithy/node-http-handler';
import { expect, type Ctx, EnvError } from '../../support/check';
import { readEmulatorFiles, emulatorDir } from '../../support/emulator';
import { zipSync } from 'fflate';

export const rows = <T>(...Items: T[]) => ({ Quantity: Items.length, Items });
export const tags = [
  { Key: 'owner', Value: 'local' },
  { Key: 'blank', Value: '' },
];
export type Given = ReturnType<typeof given>;
export function given(ctx: Ctx) {
  const dir = emulatorDir(ctx.home, ctx.emulatorPort);
  const credentials = readEmulatorFiles(dir);
  if (!credentials) throw new EnvError('No emulator credentials');
  const ca = readFileSync(dir + '/ca.pem');
  const options = () => ({
    region: 'us-east-1',
    endpoint: 'https://127.0.0.1:' + ctx.emulatorPort,
    credentials: { accessKeyId: credentials.accessKeyId, secretAccessKey: credentials.secretAccessKey },
    requestHandler: new NodeHttpHandler({ httpsAgent: new Agent({ ca }) }),
    maxAttempts: 1,
  });
  const cf = new CloudFront(options()),
    s3 = new S3({ ...options(), forcePathStyle: true }),
    iam = new IAM(options()),
    acm = new ACM(options()),
    lambda = new Lambda(options());
  const prefix = 'efit-' + randomUUID().slice(0, 13);
  let n = 0;
  const name = () => prefix + '-' + ++n;
  const cleanup: Array<() => Promise<unknown>> = [];
  function own(fn: () => Promise<unknown>) {
    cleanup.push(fn);
  }
  ctx.own({
    dispose: async () => {
      for (const remove of cleanup.reverse())
        try {
          await remove();
        } catch (error) {
          ctx.log('cleanup: ' + (error as Error).name + ' ' + (error as Error).message);
        }
      for (const client of [cf, s3, iam, acm, lambda]) client.destroy();
    },
  });
  async function managed() {
    return (await cf.listCachePolicies({ Type: 'managed' })).CachePolicyList!.Items![0].CachePolicy!;
  }
  async function config(Enabled = false): Promise<DistributionConfig> {
    const Id = name();
    return {
      CallerReference: name(),
      Comment: name(),
      Enabled,
      Origins: rows({
        Id,
        DomainName: name() + '.example.invalid',
        CustomOriginConfig: { HTTPPort: 80, HTTPSPort: 443, OriginProtocolPolicy: 'https-only' },
      }),
      DefaultCacheBehavior: {
        TargetOriginId: Id,
        ViewerProtocolPolicy: 'redirect-to-https',
        CachePolicyId: (await managed()).Id!,
      },
    };
  }
  async function read(Id: string) {
    const { Distribution, ETag } = await cf.getDistribution({ Id });
    return { distribution: Distribution!, etag: ETag!, config: Distribution!.DistributionConfig! };
  }
  async function deployed(Id: string) {
    await expect.poll(async () => (await read(Id)).distribution.Status, { timeout: 60000 }).toBe('Deployed');
    return read(Id);
  }
  async function update(Id: string, DistributionConfig: DistributionConfig, IfMatch: string) {
    await cf.updateDistribution({ Id, DistributionConfig, IfMatch });
  }
  const tracked = new Set<string>();
  function track(Id: string) {
    if (tracked.has(Id)) return Id;
    tracked.add(Id);
    own(async () => {
      if (tracked.has(Id)) await removeAfterCreate(Id);
    });
    return Id;
  }
  async function removeAfterCreate(Id: string) {
    const current = await read(Id);
    if (current.config.Enabled) await update(Id, { ...current.config, Enabled: false }, current.etag);
    await remove(Id);
  }
  async function remove(Id: string) {
    const d = await deployed(Id);
    expect(d.config.Enabled).toBe(false);
    await cf.deleteDistribution({ Id, IfMatch: d.etag });
    tracked.delete(Id);
  }
  async function seed(input?: DistributionConfig, tagged = false) {
    const DistributionConfig = input ?? (await config());
    const { Distribution } = tagged
      ? await cf.createDistributionWithTags({
          DistributionConfigWithTags: { DistributionConfig, Tags: { Items: tags } },
        })
      : await cf.createDistribution({ DistributionConfig });
    return track(Distribution!.Id!);
  }
  async function all() {
    const list = [];
    let Marker: string | undefined;
    do {
      const page = (await cf.listDistributions({ Marker })).DistributionList!;
      list.push(...(page.Items ?? []));
      Marker = page.NextMarker;
    } while (Marker);
    return list;
  }
  async function absent(Id: string) {
    expect((await all()).map((x) => x.Id)).not.toContain(Id);
    const failure = await read(Id).then(
      () => undefined,
      (error) => error,
    );
    expect(failure?.$metadata?.httpStatusCode).toBeGreaterThanOrEqual(400);
    tracked.delete(Id);
  }
  async function pairs(Resource: string) {
    return ((await cf.listTagsForResource({ Resource })).Tags?.Items ?? []).sort((a, b) =>
      a.Key!.localeCompare(b.Key!),
    );
  }
  async function batch(DistributionId: string) {
    return (
      await cf.createInvalidation({
        DistributionId,
        InvalidationBatch: { CallerReference: name(), Paths: rows('/' + name()) },
      })
    ).Invalidation!;
  }
  async function bucket() {
    const Bucket = name();
    await s3.createBucket({ Bucket });
    own(() => s3.deleteBucket({ Bucket }));
    return Bucket;
  }
  async function identity() {
    const response = await cf.createCloudFrontOriginAccessIdentity({
      CloudFrontOriginAccessIdentityConfig: { CallerReference: name(), Comment: name() },
    });
    const Id = response.CloudFrontOriginAccessIdentity!.Id!;
    own(() => cf.deleteCloudFrontOriginAccessIdentity({ Id, IfMatch: response.ETag }));
    return Id;
  }
  async function edge(publish = true) {
    const Name = name();
    const made = await cf.createFunction({
      Name,
      FunctionConfig: { Comment: Name, Runtime: 'cloudfront-js-2.0' },
      FunctionCode: Buffer.from('function handler(event) {return event.request;}'),
    });
    own(async () => cf.deleteFunction({ Name, IfMatch: (await cf.describeFunction({ Name })).ETag }));
    if (publish) await cf.publishFunction({ Name, IfMatch: made.ETag });
    return made.FunctionSummary!.FunctionMetadata!.FunctionARN!;
  }
  async function functions(count: number, versions = 0) {
    const RoleName = name();
    const role = await iam.createRole({
      RoleName,
      AssumeRolePolicyDocument: JSON.stringify({
        Version: '2012-10-17',
        Statement: [
          {
            Effect: 'Allow',
            Principal: { Service: ['lambda.amazonaws.com', 'edgelambda.amazonaws.com'] },
            Action: 'sts:AssumeRole',
          },
        ],
      }),
    });
    own(() => iam.deleteRole({ RoleName }));
    const made = [];
    for (let i = 0; i < count; i++) {
      const FunctionName = name();
      const fn = await lambda.createFunction({
        FunctionName,
        Role: role.Role!.Arn!,
        Description: FunctionName,
        Handler: 'index.handler',
        Runtime: 'python3.12',
        Code: { ZipFile: zipSync({ 'index.py': Buffer.from('def handler(event, context): return {}') }) },
      });
      own(() => lambda.deleteFunction({ FunctionName }));
      const published: string[] = [];
      for (let v = 0; v < versions; v++) {
        await expect
          .poll(
            async () => {
              const state = await lambda.getFunctionConfiguration({ FunctionName });
              return state.State === 'Active' && state.LastUpdateStatus !== 'InProgress';
            },
            { timeout: 30000 },
          )
          .toBe(true);
        const version = await lambda.publishVersion({ FunctionName, Description: name() });
        published.push(version.FunctionArn!);
      }
      made.push({ arn: fn.FunctionArn!, published });
    }
    return made;
  }
  async function cache() {
    const response = await cf.createCachePolicy({
      CachePolicyConfig: {
        Name: name(),
        MinTTL: 0,
        DefaultTTL: 60,
        MaxTTL: 120,
        ParametersInCacheKeyAndForwardedToOrigin: {
          EnableAcceptEncodingGzip: true,
          HeadersConfig: { HeaderBehavior: 'none' },
          CookiesConfig: { CookieBehavior: 'none' },
          QueryStringsConfig: { QueryStringBehavior: 'none' },
        },
      },
    });
    const Id = response.CachePolicy!.Id!;
    let removed = false;
    async function drop() {
      if (!removed) {
        await cf.deleteCachePolicy({ Id, IfMatch: response.ETag });
        removed = true;
      }
    }
    own(drop);
    return { Id, drop };
  }
  return {
    removeAfterCreate,
    prefix,
    name,
    own,
    cf,
    lambda,
    iam,
    acm,
    s3,
    managed,
    config,
    read,
    deployed,
    update,
    seed,
    track,
    remove,
    absent,
    all,
    pairs,
    batch,
    bucket,
    identity,
    edge,
    functions,
    cache,
  };
}

export async function rich(g: Given) {
  const config = await g.config(true);
  const origin = config.Origins!.Items![0];
  origin.CustomHeaders = rows({ HeaderName: 'X-Check', HeaderValue: g.name() });
  const second = { ...origin, Id: g.name(), DomainName: g.name() + '.example.invalid' };
  config.Origins = rows(origin, second);
  config.DefaultRootObject = 'index.html';
  config.PriceClass = 'PriceClass_100';
  config.HttpVersion = 'http2';
  config.IsIPV6Enabled = false;
  config.Restrictions = { GeoRestriction: { RestrictionType: 'whitelist', ...rows('US', 'CA') } };
  config.CustomErrorResponses = rows({ ErrorCode: 404, ErrorCachingMinTTL: 30 });
  config.CacheBehaviors = rows({
    ...config.DefaultCacheBehavior!,
    PathPattern: '/static/*',
    TargetOriginId: second.Id,
    Compress: true,
  });
  return config;
}
export function associations(config: DistributionConfig, arns: string[]) {
  for (const [i, behavior] of [config.DefaultCacheBehavior!, config.CacheBehaviors!.Items![0]].entries()) {
    behavior.LambdaFunctionAssociations = rows(
      { LambdaFunctionARN: arns[i], EventType: 'origin-request' as const, IncludeBody: false },
      { LambdaFunctionARN: arns[1 - i], EventType: 'origin-request' as const, IncludeBody: true },
    );
  }
}
export async function complete(g: Given) {
  const config = await rich(g);
  const bucket = await g.bucket();
  const identity = await g.identity();
  const policy = await g.cache();
  const [fn] = await g.functions(1, 2);
  const FunctionARN = await g.edge();
  const [first, second] = config.Origins!.Items!;
  config.Origins = rows(first, {
    Id: second.Id,
    DomainName: bucket + '.s3.amazonaws.com',
    S3OriginConfig: { OriginAccessIdentity: 'origin-access-identity/cloudfront/' + identity },
  });
  const Id = g.name();
  config.OriginGroups = rows({
    Id,
    FailoverCriteria: { StatusCodes: rows(500, 503) },
    Members: rows({ OriginId: first.Id }, { OriginId: second.Id }),
  });
  const behavior = config.DefaultCacheBehavior!;
  behavior.TargetOriginId = Id;
  behavior.AllowedMethods = { ...rows('GET', 'HEAD', 'OPTIONS'), CachedMethods: rows('GET', 'HEAD') };
  behavior.FunctionAssociations = rows({ EventType: 'viewer-response', FunctionARN });
  const path = config.CacheBehaviors!.Items![0];
  path.CachePolicyId = policy.Id;
  config.CacheBehaviors = rows(path, {
    PathPattern: '/legacy/*',
    TargetOriginId: second.Id,
    ViewerProtocolPolicy: 'redirect-to-https',
    ForwardedValues: { QueryString: true, Cookies: { Forward: 'all' } },
    MinTTL: 0,
  });
  associations(config, fn.published);
  for (const b of [behavior, path]) delete b.LambdaFunctionAssociations!.Items![1].IncludeBody;
  return config;
}
