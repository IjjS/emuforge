import { expect, type StudioCode } from '../../support/request-check';
import type { DistributionConfig } from '@aws-sdk/client-cloudfront';
import { rows, type Given } from './direct';

export async function api(studio: StudioCode) {
  // Bind the engine and abort signal just as the pages do.
  const load = (file: string) =>
    studio.load<Record<string, (...args: any[]) => any>>('providers/aws/area/services/cloudfront/' + file + '.ts');
  const modules = await Promise.all(
    ['api', 'detail/delete-api', 'editor/distribution/api', 'actions/api', 'invalidations/api'].map(load),
  );
  const calls: Record<string, (...args: any[]) => Promise<any>> = {};
  for (const module of modules)
    for (const [key, fn] of Object.entries(module))
      if (typeof fn === 'function') calls[key] = (...args) => fn(studio.endpoint, ...args, studio.signal);
  const errors = await studio.load<Record<string, (...args: any[]) => any>>('lib/aws/request.ts');
  return { calls, errors, deleteApi: modules[1] };
}
export async function refused(result: Promise<unknown>) {
  try {
    await result;
  } catch (error) {
    return error as Error & { failure: { operation: string; kind: string }; $metadata: { httpStatusCode: number } };
  }
  throw Error('Expected a refusal');
}
export async function sameFailure(
  studio: StudioCode,
  operation: string,
  direct: Promise<unknown>,
  request: Promise<unknown>,
) {
  const [reference, actual] = await Promise.all([refused(direct), refused(request)]);
  const { errors } = await api(studio);
  expect(reference.$metadata.httpStatusCode).toBeGreaterThanOrEqual(400);
  expect(actual.failure.operation).toBe(operation);
  expect(errors.reportedServiceCode(actual.failure)).toBe(reference.name);
  return actual.failure;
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
  path.ForwardedValues = { QueryString: true, Cookies: { Forward: 'all' } };
  associations(config, fn.published);
  for (const b of [behavior, path]) delete b.LambdaFunctionAssociations!.Items![1].IncludeBody;
  return config;
}
