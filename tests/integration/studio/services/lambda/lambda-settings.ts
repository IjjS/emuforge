import { expect, type Ctx } from '../../support/check';
import { iamDirect, lambdaDirect, LambdaSeeded, settledFunction, shownDirect, type Direct } from './lambda';
import { eventSources } from './lambda-requests';
import { checkPrefix } from '../../support/service-screens';

export function success(answer: Direct) {
  if ('error' in answer || answer.status < 200 || answer.status >= 300) {
    throw Error('error' in answer ? answer.error : `${shownDirect(answer)}: ${answer.message}`);
  }
  return answer.body;
}

export function settings(ctx: Ctx, port: number, tag: string) {
  const prefix = checkPrefix(ctx, tag);
  const seed = new LambdaSeeded(ctx, port, prefix);
  const name = prefix + '-fn';
  const base = ['2015-03-31', 'functions', name];
  const reservation = (method: string, count?: number) =>
    lambdaDirect(
      ctx,
      port,
      method,
      [method === 'GET' ? '2019-09-30' : '2017-10-31', 'functions', name, 'concurrency'],
      {},
      count === undefined ? null : { ReservedConcurrentExecutions: count },
    );
  const config = (method: string, input: object | null = null) =>
    lambdaDirect(ctx, port, method, ['2019-09-25', 'functions', name, 'event-invoke-config'], {}, input);

  return {
    seed,
    prefix,
    name,
    base,
    reservation,
    config,
    async reserved(): Promise<number | null> {
      return JSON.parse(success(await reservation('GET'))).ReservedConcurrentExecutions ?? null;
    },
    async stored() {
      const { MaximumRetryAttempts, MaximumEventAgeInSeconds, DestinationConfig } = JSON.parse(
        success(await config('GET')),
      );
      return {
        maximumRetryAttempts: MaximumRetryAttempts,
        maximumEventAgeInSeconds: MaximumEventAgeInSeconds,
        success: DestinationConfig?.OnSuccess?.Destination,
        failure: DestinationConfig?.OnFailure?.Destination,
      };
    },
    async destinations() {
      const OnSuccess = { Destination: (await seed.function(prefix + '-ok')).FunctionArn };
      const OnFailure = { Destination: await eventSources(ctx, port, seed).queue(prefix + '-fail') };
      const role = await seed.functionRole();
      const policy = { RoleName: role.slice(role.lastIndexOf('/') + 1), PolicyName: 'send-results' };
      const document = {
        Version: '2012-10-17',
        Statement: [
          { Effect: 'Allow', Action: 'lambda:InvokeFunction', Resource: OnSuccess.Destination },
          { Effect: 'Allow', Action: 'sqs:SendMessage', Resource: OnFailure.Destination },
        ],
      };
      success(await iamDirect(ctx, port, 'PutRolePolicy', { ...policy, PolicyDocument: JSON.stringify(document) }));
      ctx.own({
        async dispose() {
          success(await iamDirect(ctx, port, 'DeleteRolePolicy', policy));
        },
      });
      return { OnSuccess, OnFailure };
    },
    async general() {
      const before = await seed.function(name, { description: 'original', memorySize: 256, timeout: 8 });
      const role = await seed.role(prefix + '-next', '/settings/');
      const fields = { Description: before.Description, MemorySize: before.MemorySize, Timeout: before.Timeout };
      async function changed(expected = fields) {
        const after = await settledFunction(ctx, port, name, 'changed');
        expect(after).toMatchObject({ ...expected, Role: role, EphemeralStorage: before.EphemeralStorage });
        return after;
      }
      return { before, role, fields, changed };
    },
  };
}
