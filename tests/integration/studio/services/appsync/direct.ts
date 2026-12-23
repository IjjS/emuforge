import { AppSync, type GraphqlApi, type CreateGraphqlApiRequest } from '@aws-sdk/client-appsync';
import { IAM } from '@aws-sdk/client-iam';
import { Lambda } from '@aws-sdk/client-lambda';
import { CognitoIdentityProvider } from '@aws-sdk/client-cognito-identity-provider';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { zipSync, strToU8 } from 'fflate';
import { EnvError, expect, type Ctx } from '../../support/check';
import { emulatorDir, readEmulatorFiles } from '../../support/emulator';

export type Input = CreateGraphqlApiRequest;
export const oidc = { issuer: 'https://issuer.example.test', clientId: 'client', iatTTL: 0, authTTL: 600 };
export const metrics = {
  resolverLevelMetricsBehavior: 'FULL_REQUEST_RESOLVER_METRICS',
  dataSourceLevelMetricsBehavior: 'FULL_REQUEST_DATA_SOURCE_METRICS',
  operationLevelMetricsConfig: 'ENABLED',
} as const;
export const logging = (cloudWatchLogsRoleArn: string) =>
  ({ fieldLogLevel: 'ALL', cloudWatchLogsRoleArn, excludeVerboseContent: true }) as const;
export const authorizer = (authorizerUri: string, authorizerResultTtlInSeconds = 0) => ({
  authorizerUri,
  authorizerResultTtlInSeconds,
  identityValidationExpression: '^Bearer .*',
});

export function given(ctx: Ctx, port = ctx.emulatorPort) {
  const dir = emulatorDir(ctx.home, port);
  const keys = readEmulatorFiles(dir);
  if (!keys) throw new EnvError('Missing emulator credentials');
  const config = {
    endpoint: 'https://127.0.0.1:' + port,
    region: 'us-east-1',
    credentials: { accessKeyId: keys.accessKeyId, secretAccessKey: keys.secretAccessKey },
    disableHostPrefix: true,
    maxAttempts: 1,
    requestHandler: { httpsAgent: { ca: readFileSync(path.join(dir, 'ca.pem')) } },
  };
  const client = new AppSync(config),
    iam = new IAM(config),
    lambda = new Lambda(config),
    pools = new CognitoIdentityProvider(config);
  ctx.own({
    dispose: async () => {
      for (const sdk of [client, iam, lambda, pools]) sdk.destroy();
    },
  });
  const name = 'ef' + randomBytes(8).toString('hex');
  const minimal: Input = { name, authenticationType: 'API_KEY' };
  const get = async (apiId: string) => (await client.getGraphqlApi({ apiId })).graphqlApi!;
  const tags = async (resourceArn: string) => (await client.listTagsForResource({ resourceArn })).tags!;
  async function list() {
    const rows: GraphqlApi[] = [];
    let nextToken: string | undefined;
    do {
      const page = await client.listGraphqlApis({ nextToken, maxResults: 10 });
      rows.push(...(page.graphqlApis ?? []));
      nextToken = page.nextToken;
    } while (nextToken);
    return rows;
  }
  // Include writes whose reply never reached Studio. A restart discards the old account.
  const ids = new Set<string>();
  let restarted = false;
  let writes = false;
  ctx.own({
    dispose: async () => {
      if (restarted || !writes) return;
      for (const api of await list())
        if (ids.has(api.apiId!) || api.name?.startsWith(name)) await client.deleteGraphqlApi({ apiId: api.apiId });
    },
  });
  async function seed(input: Input = minimal) {
    writes = true;
    const id = (await client.createGraphqlApi(input)).graphqlApi!.apiId!;
    ids.add(id);
    return get(id);
  }
  async function deleted() {
    const api = await seed({ ...minimal, tags: { team: 'a' } });
    await client.deleteGraphqlApi({ apiId: api.apiId });
    return api;
  }
  async function role(suffix = 'main', Path = '/') {
    const RoleName = name + suffix;
    const { Role } = await iam.createRole({
      RoleName,
      Path,
      Description: 'Local role',
      AssumeRolePolicyDocument: JSON.stringify({
        Version: '2012-10-17',
        Statement: [{ Effect: 'Allow', Principal: { Service: 'lambda.amazonaws.com' }, Action: 'sts:AssumeRole' }],
      }),
    });
    ctx.own({
      dispose: async () => {
        await iam.deleteRole({ RoleName });
      },
    });
    return Role!.Arn!;
  }
  async function pool(suffix = 'main') {
    const userPoolId = (await pools.createUserPool({ PoolName: name + suffix })).UserPool!.Id!;
    ctx.own({
      dispose: async () => {
        await pools.deleteUserPool({ UserPoolId: userPoolId });
      },
    });
    const arn = (await pools.describeUserPool({ UserPoolId: userPoolId })).UserPool!.Arn!;
    return { userPoolId, awsRegion: arn.split(':')[3]! };
  }
  async function fn(Role: string, suffix = 'main') {
    const FunctionName = name + suffix;
    const { FunctionArn } = await lambda.createFunction({
      FunctionName,
      Role,
      Runtime: 'nodejs20.x',
      Handler: 'index.handler',
      Description: 'Local authorizer',
      Code: { ZipFile: zipSync({ 'index.js': strToU8('exports.handler = async () => ({});') }) },
    });
    ctx.own({
      dispose: async () => {
        await lambda.deleteFunction({ FunctionName });
      },
    });
    return FunctionArn!;
  }
  async function populated(): Promise<Input> {
    const arn = await role();
    return {
      name,
      apiType: 'MERGED',
      visibility: 'PRIVATE',
      authenticationType: 'AMAZON_COGNITO_USER_POOLS',
      userPoolConfig: { ...(await pool()), defaultAction: 'ALLOW', appIdClientRegex: 'client.*' },
      mergedApiExecutionRoleArn: arn,
      ownerContact: 'team',
      logConfig: logging(arn),
      xrayEnabled: true,
      introspectionConfig: 'DISABLED',
      queryDepthLimit: 7,
      resolverCountLimit: 88,
      enhancedMetricsConfig: metrics,
      tags: { team: 'dev', stage: 'test' },
      additionalAuthenticationProviders: [
        { authenticationType: 'AWS_IAM' },
        { authenticationType: 'AWS_LAMBDA', lambdaAuthorizerConfig: authorizer(await fn(arn), 30) },
      ],
    };
  }
  return {
    trackCreation: () => {
      writes = true;
    },
    client,
    iam,
    lambda,
    pools,
    name,
    minimal,
    get,
    tags,
    list,
    seed,
    deleted,
    role,
    pool,
    fn,
    populated,
    restart: () => {
      restarted = true;
    },
  };
}
export type Given = ReturnType<typeof given>;

export async function outcome(call: Promise<unknown>) {
  try {
    await call;
    return undefined;
  } catch (e) {
    if (!(e instanceof Error && '$metadata' in e && (e.$metadata as { httpStatusCode: number }).httpStatusCode >= 400))
      throw e;
    return { code: e.name, message: e.message };
  }
}
export async function absent(g: Given, apiId: string) {
  expect((await g.list()).map((a) => a.apiId)).not.toContain(apiId);
  expect(await outcome(g.get(apiId))).toBeDefined();
}
export async function remaining(g: Given, target: GraphqlApi, sibling: GraphqlApi) {
  await absent(g, target.apiId!);
  expect((await g.list()).map((a) => a.apiId)).toContain(sibling.apiId);
  expect(await g.get(sibling.apiId!)).toEqual(sibling);
}
