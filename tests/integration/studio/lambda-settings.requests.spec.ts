import { expect, test } from './support/request-check';
import {
  deleteFunctionDirect,
  iamDirect,
  lambdaDirect,
  lambdaTagsDirect,
  settledFunction,
  type Direct,
} from './services/lambda/lambda';
import { functionTagsDirect, tagFunctionDirect } from './services/lambda/lambda-given';
import { echoNode, logs, NODE_HANDLER, refusalCode, refused, type Failure } from './services/lambda/lambda-requests';
import { settings, success } from './services/lambda/lambda-settings';

const modulePath = 'providers/aws/area/services/lambda/api.ts';
type Api = typeof import('../../../studio/src/providers/aws/area/services/lambda/api');

async function compareFailure(call: Promise<unknown>, direct: Direct, operation: string) {
  const error = await refused<{ failure: Failure; explanations?: string[] }>(operation, call);
  const code = refusalCode(direct, operation);
  if ('error' in direct) throw Error(direct.error);
  expect(error.failure).toMatchObject({ operation, code, message: direct.message });
  return error;
}

const key = 'Build +/ ID';

test('studio.lambda-request-tag-function', async ({ ctx, studio }) => {
  const { endpoint, signal } = studio;
  const api = await studio.load<Api>(modulePath);
  const port = ctx.emulatorPort;
  const { seed, name } = settings(ctx, port, 'st-tag');
  const arn = (await seed.function(name)).FunctionArn;
  const tags: Record<string, string> = { Keep: 'yes' };
  await tagFunctionDirect(ctx, port, arn, tags);
  for (const tag of [
    { key, value: '' },
    { key: key.toLowerCase(), value: 'second' },
  ]) {
    await api.tagFunction(endpoint, arn, tag, signal);
    tags[tag.key] = tag.value;
    expect(await functionTagsDirect(ctx, port, arn)).toEqual(tags);
  }
  success(await deleteFunctionDirect(ctx, port, name));
  const direct = await lambdaTagsDirect(ctx, port, 'POST', arn, { Tags: { [key]: '' } });
  await compareFailure(api.tagFunction(endpoint, arn, { key, value: '' }, signal), direct, 'TagResource');
});

test('studio.lambda-request-untag-function', async ({ ctx, studio }) => {
  const api = await studio.load<Api>(modulePath);
  const port = ctx.emulatorPort;
  const { seed, name } = settings(ctx, port, 'st-untag');
  const arn = (await seed.function(name)).FunctionArn;
  const other = { [key.toLowerCase()]: 'keep' };
  await tagFunctionDirect(ctx, port, arn, { ...other, [key]: 'remove' });
  for (const state of ['present', 'absent']) {
    await api.untagFunction(studio.endpoint, arn, key, studio.signal);
    expect(await functionTagsDirect(ctx, port, arn), state).toEqual(other);
  }
});

type GeneralEdit = Parameters<Api['updateFunctionConfiguration']>[2];
const generalEdits: [string, GeneralEdit[]][] = [
  ['description', [{ description: 'draft' }, { description: '' }]],
  ['memory', [{ memorySize: 512 }]],
  ['timeout', [{ timeout: 20 }]],
  ['description-memory', [{ description: 'draft', memorySize: 512 }]],
  ['description-timeout', [{ description: 'draft', timeout: 20 }]],
  ['memory-timeout', [{ memorySize: 512, timeout: 20 }]],
  ['unchanged', [{}]],
  ['storage', [{ ephemeralStorage: 2048 }]],
];

for (const [index, [scenario, edits]] of generalEdits.entries()) {
  test(`studio.lambda-request-general-${scenario}`, async ({ ctx, studio }) => {
    const { endpoint, signal } = studio;
    const api = await studio.load<Api>(modulePath);
    const port = ctx.emulatorPort;
    const { seed, name, base } = settings(ctx, port, `st-gen-${index}`);
    const role = await seed.functionRole();
    const opening = await seed.function(name, { role, description: 'original', memorySize: 128, timeout: 3 });
    expect(opening).toMatchObject({ Role: role, Description: 'original', MemorySize: 128, Timeout: 3 });
    expect(opening.EphemeralStorage).toMatchObject({ Size: expect.any(Number) });

    const external = { MemorySize: 256, Timeout: 15 };
    success(await lambdaDirect(ctx, port, 'PUT', [...base, 'configuration'], {}, external));
    const stored = await settledFunction(ctx, port, name, 'changed');
    expect(stored).toMatchObject({
      ...external,
      Description: opening.Description,
      Role: opening.Role,
      EphemeralStorage: opening.EphemeralStorage,
    });

    for (const edit of edits) {
      const start = studio.requests.length;
      await api.updateFunctionConfiguration(endpoint, name, edit, signal);
      if (scenario === 'unchanged') {
        const path = `/${base.join('/')}/configuration`;
        const update = studio.requests
          .slice(start)
          .find((request) => request.method === 'PUT' && new URL(request.path, request.to).pathname.endsWith(path));
        expect(update?.status, 'the empty update reached Lambda and succeeded').toBeGreaterThanOrEqual(200);
        expect(update?.status).toBeLessThan(300);
      }
      const after = await settledFunction(ctx, port, name, 'changed');
      expect(after).toMatchObject({
        Description: edit.description ?? stored.Description,
        MemorySize: edit.memorySize ?? stored.MemorySize,
        Timeout: edit.timeout ?? stored.Timeout,
        Role: stored.Role,
        EphemeralStorage:
          edit.ephemeralStorage === undefined ? stored.EphemeralStorage : { Size: edit.ephemeralStorage },
      });
      const read = await api.readFunction(endpoint, name, signal);
      expect(read).toMatchObject({
        found: true,
        function: {
          memorySize: after.MemorySize,
          timeout: after.Timeout,
          role: after.Role,
          ephemeralStorage: (after.EphemeralStorage as { Size: number }).Size,
        },
      });
      if (read.found) expect(read.function.description).toBe(after.Description || undefined);
    }
  });
}

for (const mode of ['only', 'general-fields']) {
  test(`studio.lambda-request-role-${mode}`, async ({ ctx, studio }) => {
    const { endpoint, signal } = studio;
    const api = await studio.load<Api>(modulePath);
    const port = ctx.emulatorPort;
    const { general, seed, prefix, name, base } = settings(ctx, port, 'st-' + mode);
    const { role, fields, changed } = await general();
    const only = mode === 'only';
    const edits = { description: 'changed', memorySize: 512, timeout: 17 };
    await api.updateFunctionConfiguration(endpoint, name, only ? { role } : { role, ...edits }, signal);
    const after = await changed(
      only
        ? fields
        : {
            Description: edits.description,
            MemorySize: edits.memorySize,
            Timeout: edits.timeout,
          },
    );
    expect(await api.readFunction(endpoint, name, signal)).toMatchObject({
      found: true,
      function: {
        role: after.Role,
        description: after.Description,
        memorySize: after.MemorySize,
        timeout: after.Timeout,
        ephemeralStorage: (after.EphemeralStorage as { Size: number }).Size,
      },
    });
    if (!only) return;
    const RoleName = prefix + '-lost';
    const Role = await seed.role(RoleName);
    success(
      await iamDirect(ctx, port, 'UpdateAssumeRolePolicy', {
        RoleName,
        PolicyDocument: JSON.stringify({
          Version: '2012-10-17',
          Statement: [{ Effect: 'Allow', Principal: { Service: 'ec2.amazonaws.com' }, Action: 'sts:AssumeRole' }],
        }),
      }),
    );
    const direct = await lambdaDirect(ctx, port, 'PUT', [...base, 'configuration'], {}, { Role });
    await compareFailure(
      api.updateFunctionConfiguration(endpoint, name, { role: Role }, signal),
      direct,
      'UpdateFunctionConfiguration',
    );
    await changed();
  });
}

test('studio.lambda-request-read-concurrency', async ({ ctx, studio }) => {
  const api = await studio.load<Api>(modulePath);
  const { name, seed, reservation, reserved } = settings(ctx, ctx.emulatorPort, 'st-read');
  const read = () => api.readFunctionConcurrency(studio.endpoint, name, studio.signal);
  await seed.function(name);
  for (const count of [null, 0, 3]) {
    if (count !== null) success(await reservation('PUT', count));
    expect(await reserved()).toBe(count);
    expect(await read()).toBe(count);
  }
  success(await deleteFunctionDirect(ctx, ctx.emulatorPort, name));
  const missing = await reservation('GET');
  await compareFailure(read(), missing, 'GetFunctionConcurrency');
});

test('studio.lambda-request-put-concurrency', async ({ ctx, studio }) => {
  const api = await studio.load<Api>(modulePath);
  const { name, seed, reservation, reserved } = settings(ctx, ctx.emulatorPort, 'st-put');
  const put = (count: number) => api.putFunctionConcurrency(studio.endpoint, name, count, studio.signal);
  await seed.function(name);
  for (const count of [0, 3]) {
    await put(count);
    expect(await reserved()).toBe(count);
  }
  const account = await lambdaDirect(ctx, ctx.emulatorPort, 'GET', ['2016-08-19', 'account-settings']);
  const over = JSON.parse(success(account)).AccountLimit.ConcurrentExecutions + 1;
  expect(Number.isInteger(over) && over > 0 && over <= 2147483647).toBe(true);
  const direct = await reservation('PUT', over);
  await compareFailure(put(over), direct, 'PutFunctionConcurrency');
  expect(await reserved()).toBe(3);
});

test('studio.lambda-request-delete-concurrency', async ({ ctx, studio }) => {
  const api = await studio.load<Api>(modulePath);
  const { seed, name, reservation, reserved } = settings(ctx, ctx.emulatorPort, 'st-del');
  await seed.function(name);
  success(await reservation('PUT', 2));
  expect(await reserved()).toBe(2);
  for (const state of ['reserved', 'absent']) {
    await api.deleteFunctionConcurrency(studio.endpoint, name, studio.signal);
    expect(await reserved(), state).toBeNull();
  }
});

for (const target of ['default', 'version', 'alias']) {
  test(`studio.lambda-request-reservation-refusal-${target}`, async ({ ctx, studio }) => {
    const api = await studio.load<Api>(modulePath);
    const port = ctx.emulatorPort;
    const { name, seed, base, reservation, reserved, prefix } = settings(ctx, port, 'st-' + target);
    await seed.function(name, { code: { zip: echoNode(prefix), handler: NODE_HANDLER } });
    logs(ctx, port).own('/aws/lambda/' + name);
    const publish = await lambdaDirect(ctx, port, 'POST', [...base, 'versions'], {}, {});
    const version: string = JSON.parse(success(publish)).Version;
    const alias = prefix + '-live';
    success(await lambdaDirect(ctx, port, 'POST', [...base, 'aliases'], {}, { Name: alias, FunctionVersion: version }));
    const qualifier = target === 'default' ? undefined : target === 'alias' ? alias : version;
    const event = { target, prefix };
    const direct = () =>
      lambdaDirect(
        ctx,
        port,
        'POST',
        [...base, 'invocations'],
        qualifier === undefined ? {} : { Qualifier: qualifier },
        event,
      );
    const invoke = () => api.invoke(studio.endpoint, name, JSON.stringify(event), studio.signal, qualifier);
    success(await reservation('PUT', 0));
    expect(await reserved()).toBe(0);
    const failure = await direct();
    const error = await compareFailure(invoke(), failure, 'Invoke');
    expect(error.explanations).toEqual([
      'The function reached its reserved concurrency limit.',
      'Reserved concurrency is set to 0.',
    ]);
    const sent = studio.requests
      .map((r) => new URL(r.path, r.to))
      .filter((url) => url.pathname.endsWith('/invocations'));
    expect(sent).toHaveLength(1);
    expect(sent[0].searchParams.get('Qualifier')).toBe(qualifier ?? null);
    success(await reservation('DELETE'));
    const answer = await invoke();
    expect(answer.functionError).toBeUndefined();
    expect(answer.payload).toBe(success(await direct()));
  });
}

test('studio.lambda-request-read-async-settings', async ({ ctx, studio }) => {
  const api = await studio.load<Api>(modulePath);
  const port = ctx.emulatorPort;
  const { name, seed, config, stored, destinations, base } = settings(ctx, port, 'st-async');
  const read = () => api.readAsyncInvocation(studio.endpoint, name, studio.signal);
  await seed.function(name);
  refusalCode(await config('GET'), 'GetFunctionEventInvokeConfig before creation');
  success(await lambdaDirect(ctx, port, 'GET', base));
  expect(await read()).toBeNull();
  for (const input of [
    { DestinationConfig: await destinations() },
    { MaximumRetryAttempts: 0 },
    { MaximumEventAgeInSeconds: 150 },
    { MaximumRetryAttempts: 1, MaximumEventAgeInSeconds: 240 },
  ]) {
    success(await config('PUT', input));
    const { maximumRetryAttempts, maximumEventAgeInSeconds } = await stored();
    expect(await read()).toEqual({ maximumRetryAttempts, maximumEventAgeInSeconds });
  }
  success(await deleteFunctionDirect(ctx, port, name));
  const missing = await lambdaDirect(ctx, port, 'GET', base);
  await compareFailure(read(), missing, 'GetFunction');
});

const changes = {
  retries: { maximumRetryAttempts: 0 },
  age: { maximumEventAgeInSeconds: 180 },
  both: { maximumRetryAttempts: 1, maximumEventAgeInSeconds: 300 },
};

for (const mode of ['put', 'update']) {
  for (const [shape, change] of Object.entries(changes)) {
    test(`studio.lambda-request-${mode}-async-${shape}`, async ({ ctx, studio }) => {
      const api = await studio.load<Api>(modulePath);
      const { name, seed, config, stored, destinations } = settings(ctx, ctx.emulatorPort, mode + '-' + shape);
      await seed.function(name);
      if (mode === 'put') {
        refusalCode(await config('GET'), 'GetFunctionEventInvokeConfig before creation');
        await api.putAsyncInvocation(studio.endpoint, name, change, studio.signal);
        expect(await stored()).toEqual({ ...change, success: undefined, failure: undefined });
        return;
      }

      const DestinationConfig = await destinations();
      success(await config('PUT', { MaximumRetryAttempts: 2, MaximumEventAgeInSeconds: 600, DestinationConfig }));
      const before = await stored();
      expect(before).toEqual({
        maximumRetryAttempts: 2,
        maximumEventAgeInSeconds: 600,
        success: DestinationConfig.OnSuccess.Destination,
        failure: DestinationConfig.OnFailure.Destination,
      });
      const update = () => api.updateAsyncInvocation(studio.endpoint, name, change, studio.signal);
      await update();
      expect(await stored()).toEqual({ ...before, ...change });
      if (shape !== 'retries') return;
      success(await config('DELETE'));
      const absent = refusalCode(await config('GET'), 'GetFunctionEventInvokeConfig after removal');
      const direct = await config('POST', { MaximumRetryAttempts: changes.retries.maximumRetryAttempts });
      await compareFailure(update(), direct, 'UpdateFunctionEventInvokeConfig');
      expect(refusalCode(await config('GET'), 'GetFunctionEventInvokeConfig after refusal')).toBe(absent);
    });
  }
}
