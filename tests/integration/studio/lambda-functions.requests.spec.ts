// Request checks of Lambda's functions (issue 730, test-criteria.md, "Request scenarios of Lambda", the file of
// `api.ts`): Studio's own request functions, called with the shapes the screens give them, through the check's
// engine against the run's emulator, and the readings of an answer a request check holds (requirement, table 2).
// Every value of the emulator's a check compares is read from the emulator in the run.

import { MadeNetwork } from './support/made-network';
import { expect, test } from './support/request-check';
import { checkPrefix } from './support/service-screens';
import {
  attachedPoliciesDirect,
  CHECK_ANSWER,
  checkCode,
  createFunctionDirect,
  deleteFunctionDirect,
  functionConfigurationDirect,
  functionUrlDirect,
  getFunctionDirect,
  getRoleDirect,
  invokeDirect,
  isGreeting,
  listFunctionsDirect,
  listFunctionsPage,
  lambdaDirect,
  listRolesDirect,
  removeRoleDirect,
  settledFunction,
  storedZip,
} from './services/lambda/lambda';
import {
  allowEverything,
  functionTagsDirect,
  makeKey,
  roleTrusting,
  tagFunctionDirect,
} from './services/lambda/lambda-given';
import {
  echoNode,
  echoPython,
  lambdaApi,
  layers,
  markerPython,
  monitorApi,
  NODE_HANDLER,
  NODE_RUNTIME,
  optionsToEnd,
  PY_HANDLER,
  PY_RUNTIME,
  pyZip,
  readings,
  readSettled,
  refusalCode,
  refused,
  roleSource,
  seeded,
  type Failure,
  type StudioCreatedRole,
} from './services/lambda/lambda-requests';

const names = (items: { name: string }[]) => items.map((item) => item.name);
const directNames = (items: { FunctionName: string }[]) => items.map((item) => item.FunctionName);
const numbered = (stem: string, count: number) =>
  Array.from({ length: count }, (_, index) => `${stem}${String(index + 1).padStart(2, '0')}`);

test('studio.lambda-request-list-functions-pages', async ({ ctx, studio }) => {
  const { port, prefix, seed } = seeded(ctx, 'rq-pages');
  const api = await lambdaApi(studio);
  for (const name of numbered(`${prefix}-fn-`, 11)) await seed.function(name);

  const first = await api.listFunctions(studio.endpoint, { pageSize: 10 }, studio.signal);
  const directFirst = await listFunctionsPage(ctx, port, { maxItems: 10 });
  expect(names(first.functions), 'the first page of 10').toEqual(directNames(directFirst.functions));
  expect(first.nextMarker, 'the first page gives a next marker').toBeTruthy();
  expect(directFirst.nextMarker, 'the direct first page gives a next marker').toBeTruthy();

  const second = await api.listFunctions(studio.endpoint, { pageSize: 10, marker: first.nextMarker }, studio.signal);
  const directSecond = await listFunctionsPage(ctx, port, { maxItems: 10, marker: first.nextMarker });
  expect(names(second.functions), 'the second page, with the marker the first gave').toEqual(
    directNames(directSecond.functions),
  );
  expect(second.functions.length, 'the second page holds a function').toBeGreaterThan(0);
});

test('studio.lambda-request-list-functions-with-a-filter', async ({ ctx, studio }) => {
  const { port, prefix, seed } = seeded(ctx, 'rq-filter');
  const api = await lambdaApi(studio);
  const text = `${prefix}-run-`;
  const run = numbered(text, 11);
  // Before the run, in it, differing from the text by case alone, and after the run, in code point order.
  for (const name of [`${prefix}-a-before`, ...run, `${prefix}-RUN-00`, `${prefix}-s-after`]) await seed.function(name);
  const held = directNames(await listFunctionsDirect(ctx, port)).filter((name) => name.startsWith(text));
  expect([...held].sort(), 'the emulator holds the run').toEqual(run);

  const whole = await api.listFunctions(studio.endpoint, { pageSize: 25, filter: text }, studio.signal);
  expect(names(whole.functions), "the names that start with the text, in the emulator's order").toEqual(held);
  expect(whole.nextMarker, 'no next marker after the whole run').toBeUndefined();

  const first = await api.listFunctions(studio.endpoint, { pageSize: 10, filter: text }, studio.signal);
  expect(first.nextMarker, 'a page of 10 of a run of eleven gives a next marker').toBeTruthy();
  const second = await api.listFunctions(
    studio.endpoint,
    { pageSize: 10, filter: text, marker: first.nextMarker },
    studio.signal,
  );
  expect([...names(first.functions), ...names(second.functions)], 'the run in two pages, no name twice').toEqual(held);
  expect(names(first.functions).length, 'the first page is full').toBe(10);

  const none = await api.listFunctions(studio.endpoint, { pageSize: 25, filter: `${prefix}-zz-none` }, studio.signal);
  expect(none.functions, 'a filter no name starts with gives an empty page').toEqual([]);
  expect(none.nextMarker, 'and no next marker').toBeUndefined();
});

test('studio.lambda-request-read-function', async ({ ctx, studio }) => {
  const { port, prefix, seed } = seeded(ctx, 'rq-read');
  const api = await lambdaApi(studio);
  const reads = await readings(studio);
  const monitor = await monitorApi(studio);
  const withUrl = `${prefix}-with-url`;
  const withoutUrl = `${prefix}-without-url`;
  await seed.function(withUrl, {
    runtime: PY_RUNTIME,
    architecture: 'arm64',
    description: 'A function of the request checks',
    url: true,
  });
  await seed.function(withoutUrl, { runtime: PY_RUNTIME });

  const read = await api.readFunction(studio.endpoint, withUrl, studio.signal);
  expect(read.found, `readFunction ${withUrl}`).toBe(true);
  if (!read.found) return;
  const fn = read.function;
  const direct = await getFunctionDirect(ctx, port, withUrl);
  expect(direct.found, `direct GetFunction ${withUrl}`).toBe(true);
  if (!direct.found) return;
  const c = direct.configuration;
  expect(
    {
      description: fn.description,
      arn: fn.arn,
      handler: fn.handler,
      architectures: fn.architectures,
      memorySize: fn.memorySize,
      timeout: fn.timeout,
      role: fn.role,
      codeSize: fn.codeSize,
      codeSha256: fn.codeSha256,
    },
    'what the read holds is what the emulator reports',
  ).toEqual({
    description: c.Description,
    arn: c.FunctionArn,
    handler: c.Handler,
    architectures: c.Architectures,
    memorySize: c.MemorySize,
    timeout: c.Timeout,
    role: c.Role,
    codeSize: c.CodeSize,
    codeSha256: c.CodeSha256,
  });
  expect(fn.url, 'the URL the emulator reports').toEqual({
    kind: 'url',
    url: await functionUrlDirect(ctx, port, withUrl),
  });

  const second = await api.readFunction(studio.endpoint, withoutUrl, studio.signal);
  expect(second.found && second.function.url, 'a function without a URL').toEqual({ kind: 'none' });

  // The form of `LastModified`: Studio reads an instant of it.
  const listed = (
    await api.listFunctions(studio.endpoint, { pageSize: 10, filter: withUrl }, studio.signal)
  ).functions.find((item) => item.name === withUrl);
  expect(listed, `listFunctions holds ${withUrl}`).toBeDefined();
  for (const [what, value] of [
    ['readFunction', fn.lastModified],
    ['listFunctions', listed?.lastModified],
  ] as const) {
    expect(
      value instanceof Date && !Number.isNaN(value.getTime()),
      `lastModified of ${what} is an instant: ${String(value)}`,
    ).toBe(true);
  }

  // The settled read.
  expect(reads.isChanging(read), 'isChanging of the settled read').toBe(false);
  expect(reads.functionStatus(fn), 'functionStatus of the settled read').toBeUndefined();
  expect(
    { state: fn.state, lastUpdateStatus: fn.lastUpdateStatus },
    'the state and last update status the read holds',
  ).toEqual({
    state: c.State,
    lastUpdateStatus: c.LastUpdateStatus,
  });

  // The runtime lookups.
  const offered = reads.RUNTIMES.find((runtime) => runtime.value === PY_RUNTIME);
  expect(offered, `Studio offers ${PY_RUNTIME}`).toBeDefined();
  for (const [what, runtime] of [
    ['readFunction', fn.runtime],
    ['listFunctions', listed?.runtime],
  ] as const) {
    expect(reads.offeredRuntime(runtime), `offeredRuntime of the runtime ${what} gives`).toEqual(offered);
    expect(reads.runtimeOptions(runtime).length, `runtimeOptions adds no option for it (${what})`).toBe(
      reads.RUNTIMES.length,
    );
    expect(reads.runtimeText(runtime), `runtimeText has a name for it (${what})`).toBe(offered?.label);
    expect(reads.runtimeText(runtime), 'and the name is not the identifier').not.toBe(runtime);
  }

  // The default log group.
  if (fn.logGroup !== undefined) {
    expect(fn.logGroup, 'the log group the read holds').toBe(monitor.defaultLogGroup(withUrl));
  }
});

test('studio.lambda-request-read-function-not-held', async ({ ctx, studio }) => {
  const { prefix } = seeded(ctx, 'rq-nofn');
  const api = await lambdaApi(studio);
  const read = await api.readFunction(studio.endpoint, `${prefix}-not-held`, studio.signal);
  expect(read, 'readFunction of a name not held').toEqual({ found: false });
});

test('studio.lambda-request-role-choices-trusting-lambda', async ({ ctx, studio }) => {
  const { port, prefix, seed } = seeded(ctx, 'rq-trust');
  const trusting = `${prefix}-trusts-lambda`;
  await seed.role(trusting);
  const other = await roleTrusting(ctx, port, `${prefix}-trusts-ecs`, 'ecs-tasks.amazonaws.com');
  const reported = await getRoleDirect(ctx, port, trusting);
  expect(reported, `the emulator holds the role ${trusting}`).not.toBeNull();

  const options = await optionsToEnd(studio, await roleSource(studio, 'lambda.amazonaws.com'));
  expect(
    options.filter((option) => option.label === trusting).map((option) => option.value),
    'the source holds the role that trusts Lambda, with the ARN the emulator reports',
  ).toEqual([reported?.arn]);
  expect(
    options.map((option) => option.value),
    'the source does not hold the role that trusts another service',
  ).not.toContain(other);
});

test('studio.lambda-request-create-function-with-the-default-role', async ({ ctx, studio }) => {
  const { port, prefix } = seeded(ctx, 'rq-default');
  const api = await lambdaApi(studio);
  const offered = (await readings(studio)).RUNTIMES.find((runtime) => runtime.value === NODE_RUNTIME);
  expect(offered, `Studio offers ${NODE_RUNTIME}`).toBeDefined();
  // 64 characters with an upper-case letter, a digit, `-` and `_`.
  const name = `${prefix}-Fn_0-`.padEnd(64, 'Ab1_');
  expect(name.length, 'the name has 64 characters').toBe(64);

  const created = await api.createFunction(
    studio.endpoint,
    { name, runtime: NODE_RUNTIME, architecture: 'x86_64', role: { kind: 'default' }, code: { kind: 'starter' } },
    studio.signal,
  );
  const roleName = created.roleName;
  // The role's name starts with the function's, cut: the prefix may be longer than what is kept of it.
  if (roleName !== undefined) ctx.own({ dispose: () => removeRoleDirect(ctx, port, roleName) });
  ctx.own({ dispose: async () => void (await deleteFunctionDirect(ctx, port, name)) });
  expect(created.name, 'the result names the function').toBe(name);
  expect(roleName, 'the result names the role made').toBeTruthy();

  const role = await getRoleDirect(ctx, port, roleName ?? '');
  expect(role, `the emulator holds the role ${String(roleName)}`).not.toBeNull();
  const direct = await getFunctionDirect(ctx, port, name);
  expect(direct.found, `the emulator holds the function ${name}`).toBe(true);
  if (!direct.found) return;
  expect({ runtime: direct.configuration.Runtime, role: direct.configuration.Role }, 'its runtime and role').toEqual({
    runtime: NODE_RUNTIME,
    role: role?.arn,
  });
  expect(
    (await attachedPoliciesDirect(ctx, port, roleName ?? '')).map((policy) => policy.arn),
    'the policy attached to the role',
  ).toContain(api.BASIC_EXECUTION_POLICY);

  await settledFunction(ctx, port, name, 'changed');
  const invoked = await invokeDirect(ctx, port, name);
  expect(isGreeting(invoked.payload), `a direct invoke answers the starter code's greeting: ${invoked.payload}`).toBe(
    true,
  );
});

test('studio.lambda-request-create-function-from-a-zip-file', async ({ ctx, studio }) => {
  const { port, prefix, seed } = seeded(ctx, 'rq-zip');
  const api = await lambdaApi(studio);
  const name = `${prefix}-fn`;
  const roleArn = await seed.role(`${prefix}-role`);
  const own = checkCode(PY_RUNTIME);

  const created = await api.createFunction(
    studio.endpoint,
    {
      name,
      runtime: PY_RUNTIME,
      architecture: 'x86_64',
      role: { kind: 'existing', arn: roleArn },
      code: { kind: 'zip', bytes: new Uint8Array(storedZip(own.file, own.text)), handler: own.handler },
    },
    studio.signal,
  );
  expect(created, 'the result names the function and no role').toEqual({ name });

  const direct = await getFunctionDirect(ctx, port, name);
  expect(direct.found, `the emulator holds the function ${name}`).toBe(true);
  if (!direct.found) return;
  expect({ handler: direct.configuration.Handler, role: direct.configuration.Role }, 'its handler and role').toEqual({
    handler: own.handler,
    role: roleArn,
  });
  await settledFunction(ctx, port, name, 'changed');
  const invoked = await invokeDirect(ctx, port, name);
  expect(
    JSON.parse((JSON.parse(invoked.payload) as { body: string }).body),
    "a direct invoke answers from the file's code",
  ).toBe(CHECK_ANSWER);
});

test('studio.lambda-request-create-function-name-held', async ({ ctx, studio }) => {
  const { port, prefix, seed } = seeded(ctx, 'rq-held');
  const api = await lambdaApi(studio);
  const name = `${prefix}-fn`;
  const roleArn = await seed.functionRole();
  const made = await seed.function(name, { runtime: PY_RUNTIME });
  const code = refusalCode(
    await createFunctionDirect(ctx, port, name, { role: roleArn, runtime: PY_RUNTIME }),
    `a direct CreateFunction of the held name ${name}`,
  );
  const request = { name, runtime: PY_RUNTIME, architecture: 'x86_64', code: { kind: 'starter' as const } };

  const existing = await refused<{ failure: Failure }>(
    'createFunction with a held name and an existing role',
    api.createFunction(studio.endpoint, { ...request, role: { kind: 'existing', arn: roleArn } }, studio.signal),
  );
  expect({ kind: existing.failure.kind, code: existing.failure.code }, 'its failure').toEqual({ kind: 'other', code });
  const after = await functionConfigurationDirect(ctx, port, name);
  expect(
    {
      sha: after?.CodeSha256,
      modified: after?.LastModified,
      runtime: after?.Runtime,
      role: after?.Role,
      handler: after?.Handler,
    },
    'the function is as it was made',
  ).toEqual({
    sha: made.CodeSha256,
    modified: made.LastModified,
    runtime: made.Runtime,
    role: made.Role,
    handler: made.Handler,
  });

  type CreateRefusal = { failure: Failure; step: string; createdRole: StudioCreatedRole | undefined };
  const madeRoles = async () =>
    (await listRolesDirect(ctx, port, prefix))
      .map((role) => role.name)
      .filter((role) => role !== `${prefix}-checks-role`);
  const first = await refused<CreateRefusal>(
    'createFunction with a held name and "Create default role"',
    api.createFunction(studio.endpoint, { ...request, role: { kind: 'default' } }, studio.signal),
  );
  expect(first.step, 'the refusal names its step').toBeTruthy();
  expect({ kind: first.failure.kind, code: first.failure.code }, 'its failure').toEqual({ kind: 'other', code });
  const left = first.createdRole;
  expect(left, 'the refusal names the role made').toBeDefined();
  if (left === undefined) return;
  expect(await madeRoles(), 'the emulator holds the role made').toEqual([left.name]);

  const again = await refused<CreateRefusal>(
    'createFunction again, with the role the earlier attempt left',
    api.createFunction(studio.endpoint, { ...request, role: { kind: 'default', created: left } }, studio.signal),
  );
  expect(again.createdRole?.name, 'the second refusal names the same role').toBe(left.name);
  expect(await madeRoles(), 'no second role is in the emulator').toEqual([left.name]);
});

test('studio.lambda-request-delete-functions', async ({ ctx, studio }) => {
  const { port, prefix, seed } = seeded(ctx, 'rq-delete');
  const api = await lambdaApi(studio);
  const [one, missing, two] = [`${prefix}-one`, `${prefix}-not-held`, `${prefix}-two`];
  await seed.function(one);
  await seed.function(two);
  const code = refusalCode(await deleteFunctionDirect(ctx, port, missing), `a direct DeleteFunction of ${missing}`);

  const result = await api.deleteFunctions(studio.endpoint, [one, missing, two], studio.signal);
  expect(result.deleted, 'the two held are deleted').toEqual([one, two]);
  expect(
    result.failed.map(({ name, failure }) => ({ name, kind: failure.kind, code: failure.code })),
    'the name not held failed',
  ).toEqual([{ name: missing, kind: 'other', code }]);
  for (const name of [one, two]) {
    expect((await getFunctionDirect(ctx, port, name)).found, `the emulator holds ${name}`).toBe(false);
  }
  expect(
    (await listFunctionsDirect(ctx, port, prefix)).map((held) => held.FunctionName),
    'a direct ListFunctions under the prefix',
  ).toEqual([]);
});

test('studio.lambda-request-invoke', async ({ ctx, studio }) => {
  const { port, prefix, seed } = seeded(ctx, 'rq-invoke');
  const api = await lambdaApi(studio);
  const python = `${prefix}-python`;
  const node = `${prefix}-node`;
  const pythonLine = `${prefix} python wrote this`;
  const nodeLine = `${prefix} node wrote this`;
  await seed.function(python, { runtime: PY_RUNTIME, code: { zip: echoPython(pythonLine), handler: PY_HANDLER } });
  await seed.function(node, { runtime: NODE_RUNTIME, code: { zip: echoNode(nodeLine), handler: NODE_HANDLER } });

  const object = { greeting: 'hello', list: [1, 'two', null], nested: { yes: true } };
  for (const [name, line, events] of [
    [python, pythonLine, [{}, object, 'a JSON string']],
    [node, nodeLine, [object]],
  ] as const) {
    for (const event of events) {
      const text = JSON.stringify(event);
      const direct = await invokeDirect(ctx, port, name, event as object);
      const answer = await api.invoke(studio.endpoint, name, text, studio.signal);
      expect(answer.payload, `invoke ${name} with ${text}: the payload a direct invoke gives`).toBe(direct.payload);
      expect(JSON.parse(answer.payload), 'which is the event').toEqual(event);
      expect(answer.functionError, 'no function error').toBeUndefined();
      expect(answer.log, "the log holds the function's own line").toContain(line);
    }
  }
});

test('studio.lambda-request-invoke-function-error', async ({ ctx, studio }) => {
  const { port, prefix, seed } = seeded(ctx, 'rq-raise');
  const api = await lambdaApi(studio);
  const name = `${prefix}-fn`;
  const raised = `${prefix} raised this`;
  await seed.function(name, {
    runtime: PY_RUNTIME,
    code: {
      zip: pyZip(`def handler(event, context):\n    raise Exception(${JSON.stringify(raised)})\n`),
      handler: PY_HANDLER,
    },
  });

  // The payload of a raised error may name the invoke it belongs to: that field differs between two invokes.
  const withoutRequest = (payload: string) => {
    const parsed = JSON.parse(payload) as Record<string, unknown>;
    delete parsed.requestId;
    return parsed;
  };
  const direct = await invokeDirect(ctx, port, name, {});
  const answer = await api.invoke(studio.endpoint, name, '{}', studio.signal);
  expect(answer.functionError, 'invoke resolves with a function error').toBeTruthy();
  expect(withoutRequest(answer.payload), 'the payload a direct invoke gives').toEqual(withoutRequest(direct.payload));
  expect(answer.log, 'the log holds the raised text').toContain(raised);
});

test('studio.lambda-request-update-function-code', async ({ ctx, studio }) => {
  const { port, prefix, seed } = seeded(ctx, 'rq-code');
  const api = await lambdaApi(studio);
  const reads = await readings(studio);
  const name = `${prefix}-fn`;
  const before = await seed.function(name, {
    runtime: PY_RUNTIME,
    code: { zip: markerPython('before'), handler: PY_HANDLER },
  });

  await api.updateFunctionCode(studio.endpoint, name, new Uint8Array(markerPython('after')), studio.signal);
  const direct = await settledFunction(ctx, port, name, 'changed');
  expect(direct.CodeSha256, 'the emulator reports another SHA-256').not.toBe(before.CodeSha256);
  const read = await readSettled(studio, api, reads, name);
  expect(
    read.found && { codeSize: read.function.codeSize, codeSha256: read.function.codeSha256 },
    'readFunction, once settled',
  ).toEqual({
    codeSize: direct.CodeSize,
    codeSha256: direct.CodeSha256,
  });
  expect(
    JSON.parse((await invokeDirect(ctx, port, name)).payload),
    'a direct invoke answers from the new code',
  ).toEqual({
    marker: 'after',
  });

  const missing = await refused(
    'updateFunctionCode of a name not held',
    api.updateFunctionCode(studio.endpoint, `${prefix}-not-held`, new Uint8Array(markerPython('none')), studio.signal),
  );
  expect(api.isFunctionNotFound(missing.failure), `isFunctionNotFound of ${JSON.stringify(missing.failure)}`).toBe(
    true,
  );
});

test('studio.lambda-request-update-function-configuration', async ({ ctx, studio }) => {
  const { port, prefix, seed } = seeded(ctx, 'rq-config');
  const api = await lambdaApi(studio);
  const reads = await readings(studio);
  const name = `${prefix}-fn`;
  const variables = { SECOND: 'two', FIRST: 'one' };
  await seed.function(name, {
    runtime: PY_RUNTIME,
    code: { zip: markerPython('configured'), handler: PY_HANDLER },
    environment: variables,
  });
  const change = async (input: Parameters<typeof api.updateFunctionConfiguration>[2]) => {
    await api.updateFunctionConfiguration(studio.endpoint, name, input, studio.signal);
    return settledFunction(ctx, port, name, 'changed');
  };

  // What "Runtime settings" saves.
  const runtime = await change({ runtime: 'python3.13', handler: 'handler.other' });
  expect({ runtime: runtime.Runtime, handler: runtime.Handler }, 'the runtime and the handler').toEqual({
    runtime: 'python3.13',
    handler: 'handler.other',
  });

  // What "General configuration" saves.
  const general = await change({ description: 'Changed by a request check', memorySize: 256, timeout: 7 });
  expect(
    { description: general.Description, memorySize: general.MemorySize, timeout: general.Timeout },
    'the description, the memory size and the timeout',
  ).toEqual({ description: 'Changed by a request check', memorySize: 256, timeout: 7 });
  expect(general.Environment?.Variables, 'the variables are as they were').toEqual(variables);

  // What "Environment variables" saves: the whole list, in an order of its own, then none.
  const list = [
    { key: 'ZULU', value: 'last by key' },
    { key: 'ALPHA', value: 'first by key' },
    { key: 'MIKE', value: 'between' },
  ];
  const set = await change({ variables: list });
  expect(set.Environment?.Variables, 'exactly those variables').toEqual(
    Object.fromEntries(list.map(({ key, value }) => [key, value])),
  );
  const read = await readSettled(studio, api, reads, name);
  expect(read.found && read.function.environment, 'readFunction gives them by key').toEqual(
    [...list].sort((a, b) => (a.key < b.key ? -1 : 1)),
  );
  const cleared = await change({ variables: [] });
  expect(cleared.Environment?.Variables ?? {}, 'then none').toEqual({});
  const empty = await readSettled(studio, api, reads, name);
  expect(empty.found && empty.function.environment, 'readFunction gives none').toEqual([]);

  const missing = await refused(
    'updateFunctionConfiguration of a name not held',
    api.updateFunctionConfiguration(studio.endpoint, `${prefix}-not-held`, { description: 'none' }, studio.signal),
  );
  expect(api.isFunctionNotFound(missing.failure), `isFunctionNotFound of ${JSON.stringify(missing.failure)}`).toBe(
    true,
  );
});

test('studio.lambda-request-function-url', async ({ ctx, studio }) => {
  const { port, prefix, seed } = seeded(ctx, 'rq-url');
  const api = await lambdaApi(studio);
  const name = `${prefix}-fn`;
  await seed.function(name);

  await api.createFunctionUrl(studio.endpoint, name, studio.signal);
  const url = await functionUrlDirect(ctx, port, name);
  expect(url, 'the emulator reports a URL').toBeTruthy();
  const withUrl = await api.readFunction(studio.endpoint, name, studio.signal);
  expect(withUrl.found && withUrl.function.url, 'readFunction gives the URL the emulator reports').toEqual({
    kind: 'url',
    url,
  });

  await api.deleteFunctionUrl(studio.endpoint, name, studio.signal);
  expect(await functionUrlDirect(ctx, port, name), 'the emulator reports no URL').toBeNull();
  const without = await api.readFunction(studio.endpoint, name, studio.signal);
  expect(without.found && without.function.url, 'readFunction gives "none"').toEqual({ kind: 'none' });

  const notHeld = `${prefix}-not-held`;
  for (const [what, call] of [
    ['createFunctionUrl', () => api.createFunctionUrl(studio.endpoint, notHeld, studio.signal)],
    ['deleteFunctionUrl', () => api.deleteFunctionUrl(studio.endpoint, notHeld, studio.signal)],
  ] as const) {
    const missing = await refused(`${what} of a name not held`, call());
    expect(
      api.isFunctionNotFound(missing.failure),
      `${what}: isFunctionNotFound of ${JSON.stringify(missing.failure)}`,
    ).toBe(true);
  }
});

test('studio.lambda-request-function-layers', async ({ ctx, studio }) => {
  const { port, prefix, seed } = seeded(ctx, 'rq-fnlayers');
  const api = await lambdaApi(studio);
  const name = `${prefix}-fn`;
  const direct = layers(ctx, port);
  // The function goes before the layers: it is made after them.
  const first = (await direct.publish(`${prefix}-layer-one`, 'one')).LayerVersionArn;
  const second = (await direct.publish(`${prefix}-layer-two`, 'two')).LayerVersionArn;
  await seed.function(name, { runtime: PY_RUNTIME });
  const reported = async () => {
    const configuration = await settledFunction(ctx, port, name, 'changed');
    return ((configuration.Layers as { Arn: string }[] | undefined) ?? []).map((layer) => layer.Arn);
  };

  await api.updateFunctionConfiguration(studio.endpoint, name, { layers: [second, first] }, studio.signal);
  expect(await reported(), 'the emulator reports the two, in that order').toEqual([second, first]);
  expect(
    await api.readFunctionLayers(studio.endpoint, name, studio.signal),
    'readFunctionLayers gives them in that order',
  ).toEqual([second, first]);

  await api.updateFunctionConfiguration(studio.endpoint, name, { layers: [first] }, studio.signal);
  expect(await reported(), 'with the first alone, the emulator reports one').toEqual([first]);
  await api.updateFunctionConfiguration(studio.endpoint, name, { layers: [] }, studio.signal);
  expect(await reported(), 'with an empty list, none').toEqual([]);
  expect(await api.readFunctionLayers(studio.endpoint, name, studio.signal), 'readFunctionLayers gives none').toEqual(
    [],
  );
});

// ---------------------------------------------------------------------------------------------------------------
// Issue 680 (test-criteria/lambda.md): the members the create and modify forms now choose from the emulator.
// ---------------------------------------------------------------------------------------------------------------

/** What a direct `GetFunctionConfiguration` reports of the members issue 680 added to the forms. */
function placed(c: Awaited<ReturnType<typeof functionConfigurationDirect>>) {
  const vpc = c?.VpcConfig as { SubnetIds?: string[]; SecurityGroupIds?: string[]; VpcId?: string } | undefined;
  return {
    role: c?.Role,
    storage: (c?.EphemeralStorage as { Size?: number } | undefined)?.Size,
    key: (c?.KMSKeyArn as string | undefined) ?? '',
    subnets: vpc?.SubnetIds ?? [],
    groups: vpc?.SecurityGroupIds ?? [],
    vpc: vpc?.VpcId ?? '',
  };
}

test('studio.lambda-request-create-function-with-optional-members', async ({ ctx, studio }) => {
  // The network first: it goes after the functions placed in it.
  const network = await MadeNetwork.make(ctx, ctx.emulatorPort, `${checkPrefix(ctx, 'rq-optional')}-group`, 87, 1);
  const { port, prefix, seed } = seeded(ctx, 'rq-optional');
  const api = await lambdaApi(studio);
  const reads = await readings(studio);
  const all = await seed.role(`${prefix}-all`);
  await allowEverything(ctx, port, `${prefix}-all`);
  const none = await seed.role(`${prefix}-none`);
  const key = await makeKey(ctx, port);
  const vpcConfig = { subnetIds: [(network.subnetIds[0] as string)], securityGroupIds: [network.groupId] };
  const variables = [{ key: 'STAGE', value: 'check' }];
  const tags = { team: 'checks', stage: 'local' };

  // Every optional field filled, a runtime of the ten.
  const name = `${prefix}-fn`;
  const created = await api.createFunction(
    studio.endpoint,
    {
      name,
      runtime: NODE_RUNTIME,
      architecture: 'x86_64',
      role: { kind: 'existing', arn: all },
      code: { kind: 'starter' },
      description: 'Created with every optional member',
      memory: 256,
      ephemeralStorage: 1024,
      variables,
      kmsKeyArn: key,
      vpcConfig,
      tags,
    },
    studio.signal,
  );
  expect(created, 'the result names the function and no role').toEqual({ name });
  const direct = await functionConfigurationDirect(ctx, port, name);
  expect(direct, `the emulator holds the function ${name}`).not.toBeNull();
  if (direct === null) return;
  expect(
    {
      description: direct.Description,
      memory: direct.MemorySize,
      variables: direct.Environment?.Variables,
      runtime: direct.Runtime,
      ...placed(direct),
    },
    'the emulator reports each value sent',
  ).toEqual({
    description: 'Created with every optional member',
    memory: 256,
    variables: { STAGE: 'check' },
    runtime: NODE_RUNTIME,
    role: all,
    storage: 1024,
    key,
    subnets: vpcConfig.subnetIds,
    groups: vpcConfig.securityGroupIds,
    vpc: network.vpcId,
  });
  expect(await functionTagsDirect(ctx, port, direct.FunctionArn), 'and the tags').toEqual(tags);
  const read = await readSettled(studio, api, reads, name);
  expect(
    read.found && {
      description: read.function.description,
      memorySize: read.function.memorySize,
      ephemeralStorage: read.function.ephemeralStorage,
      environment: read.function.environment,
      kmsKeyArn: read.function.kmsKeyArn,
      subnetIds: read.function.subnetIds,
      securityGroupIds: read.function.securityGroupIds,
      vpcId: read.function.vpcId,
      role: read.function.role,
    },
    'readFunction gives the function as the page reads it',
  ).toEqual({
    description: 'Created with every optional member',
    memorySize: 256,
    ephemeralStorage: 1024,
    environment: variables,
    kmsKeyArn: key,
    subnetIds: vpcConfig.subnetIds,
    securityGroupIds: vpcConfig.securityGroupIds,
    vpcId: network.vpcId,
    role: all,
  });

  // The same network with the role that may do nothing: refused, with the reason a direct call of it gives.
  const refusedName = `${prefix}-refused`;
  const own = checkCode(NODE_RUNTIME);
  const directRefusal = await lambdaDirect(
    ctx,
    port,
    'POST',
    ['2015-03-31', 'functions'],
    {},
    {
      FunctionName: refusedName,
      Runtime: NODE_RUNTIME,
      Role: none,
      Handler: own.handler,
      Code: { ZipFile: storedZip(own.file, own.text).toString('base64') },
      VpcConfig: { SubnetIds: vpcConfig.subnetIds, SecurityGroupIds: vpcConfig.securityGroupIds },
    },
  );
  const code = refusalCode(directRefusal, `a direct CreateFunction in the network with the role ${none}`);
  const reason = 'error' in directRefusal ? null : directRefusal.message;
  expect(reason, 'the direct refusal gives a reason').toBeTruthy();
  const failed = await refused<{ failure: Failure }>(
    'createFunction in the network with the role that may do nothing',
    api.createFunction(
      studio.endpoint,
      {
        name: refusedName,
        runtime: NODE_RUNTIME,
        architecture: 'x86_64',
        role: { kind: 'existing', arn: none },
        code: { kind: 'starter' },
        vpcConfig,
      },
      studio.signal,
    ),
  );
  expect(
    { kind: failed.failure.kind, code: failed.failure.code, message: failed.failure.message },
    'its failure, as the form reads it',
  ).toEqual({ kind: 'other', code, message: reason });
  expect((await getFunctionDirect(ctx, port, refusedName)).found, `the emulator holds ${refusedName}`).toBe(false);

  // A runtime the form has no starter code for, with a ZIP file.
  const outside = reads.RUNTIMES.find((runtime) => runtime.hasStarterCode === false);
  expect(outside, 'Studio offers a runtime without starter code').toBeDefined();
  if (outside === undefined) return;
  const zipName = `${prefix}-zip`;
  const zipped = await api.createFunction(
    studio.endpoint,
    {
      name: zipName,
      runtime: outside.value,
      architecture: 'x86_64',
      role: { kind: 'existing', arn: all },
      code: { kind: 'zip', bytes: new Uint8Array(pyZip('def handler(event, context):\n    return event\n')), handler: PY_HANDLER },
    },
    studio.signal,
  );
  expect(zipped, 'the result names the function').toEqual({ name: zipName });
  expect((await functionConfigurationDirect(ctx, port, zipName))?.Runtime, 'the emulator reports that runtime').toBe(
    outside.value,
  );
});

test('studio.lambda-request-update-function-role-network-and-key', async ({ ctx, studio }) => {
  const network = await MadeNetwork.make(ctx, ctx.emulatorPort, `${checkPrefix(ctx, 'rq-placed')}-group`, 88, 1);
  const { port, prefix, seed } = seeded(ctx, 'rq-placed');
  const api = await lambdaApi(studio);
  const reads = await readings(studio);
  const name = `${prefix}-fn`;
  const first = await seed.role(`${prefix}-first`);
  await allowEverything(ctx, port, `${prefix}-first`);
  const second = await seed.role(`${prefix}-second`);
  await allowEverything(ctx, port, `${prefix}-second`);
  const key = await makeKey(ctx, port);
  await seed.function(name, { runtime: PY_RUNTIME, role: first });
  const change = async (input: Parameters<typeof api.updateFunctionConfiguration>[2]) => {
    const result = await api.updateFunctionConfiguration(studio.endpoint, name, input, studio.signal);
    expect(result, 'updateFunctionConfiguration resolves with nothing').toBeUndefined();
    return placed(await settledFunction(ctx, port, name, 'changed'));
  };
  /** What `readFunction` holds of the same members, in the shape of `placed`. */
  const shown = async () => {
    const read = await readSettled(studio, api, reads, name);
    expect(read.found, `readFunction ${name}`).toBe(true);
    if (!read.found) return null;
    const fn = read.function;
    return {
      role: fn.role,
      storage: fn.ephemeralStorage,
      key: fn.kmsKeyArn ?? '',
      subnets: fn.subnetIds ?? [],
      groups: fn.securityGroupIds ?? [],
      vpc: fn.vpcId ?? '',
    };
  };

  // What "General configuration" saves for another role, a storage size and a network.
  const vpcConfig = { subnetIds: [(network.subnetIds[0] as string)], securityGroupIds: [network.groupId] };
  const general = await change({ role: second, ephemeralStorage: 1024, vpcConfig });
  expect(general, 'the role, the size, the subnet and the group').toEqual({
    role: second,
    storage: 1024,
    key: '',
    subnets: vpcConfig.subnetIds,
    groups: vpcConfig.securityGroupIds,
    vpc: network.vpcId,
  });
  expect(await shown(), 'readFunction holds them').toEqual(general);

  // The network emptied.
  const emptied = await change({ vpcConfig: { subnetIds: [], securityGroupIds: [] } });
  expect({ subnets: emptied.subnets, groups: emptied.groups }, 'no subnets and no groups').toEqual({
    subnets: [],
    groups: [],
  });
  expect(await shown(), 'readFunction holds none').toEqual(emptied);

  // What "Environment variables" saves for a key, then for "Default key".
  const variables = [{ key: 'STAGE', value: 'check' }];
  const withKey = await change({ variables, kmsKeyArn: key });
  expect(withKey.key, 'the key').toBe(key);
  expect(await shown(), 'readFunction holds the key').toEqual(withKey);
  const withoutKey = await change({ variables, kmsKeyArn: '' });
  expect(withoutKey.key, 'then none').toBe('');
  expect(await shown(), 'readFunction holds no key').toEqual(withoutKey);
});

test('studio.lambda-request-update-function-code-architecture', async ({ ctx, studio }) => {
  const { port, prefix, seed } = seeded(ctx, 'rq-arch');
  const api = await lambdaApi(studio);
  const name = `${prefix}-fn`;
  const before = await seed.function(name, {
    runtime: PY_RUNTIME,
    architecture: 'x86_64',
    code: { zip: markerPython('before'), handler: PY_HANDLER },
  });
  expect(before.Architectures, 'the function is made on x86_64').toEqual(['x86_64']);

  const result = await api.updateFunctionCode(
    studio.endpoint,
    name,
    new Uint8Array(markerPython('after')),
    studio.signal,
    'arm64',
  );
  expect(result, 'updateFunctionCode resolves with nothing').toBeUndefined();
  const direct = await settledFunction(ctx, port, name, 'changed');
  expect(direct.Architectures, 'the emulator reports the architecture arm64').toEqual(['arm64']);
  expect(direct.CodeSha256, 'and another SHA-256').not.toBe(before.CodeSha256);
});

test('studio.lambda-request-function-tags', async ({ ctx, studio }) => {
  const { port, prefix, seed } = seeded(ctx, 'rq-tags');
  const api = await lambdaApi(studio);
  const tagged = await seed.function(`${prefix}-tagged`);
  const bare = await seed.function(`${prefix}-bare`);
  await tagFunctionDirect(ctx, port, tagged.FunctionArn, { team: 'checks', stage: 'local' });

  // The emulator writes a map in an order of its own on each answer: both sides by key.
  const byKey = (rows: { key: string; value: string }[]) => [...rows].sort((a, b) => (a.key < b.key ? -1 : 1));
  const asRows = (tags: Record<string, string>) => byKey(Object.entries(tags).map(([key, value]) => ({ key, value })));
  const reported = await functionTagsDirect(ctx, port, tagged.FunctionArn);
  expect(reported, 'the emulator reports the two tags').toEqual({ team: 'checks', stage: 'local' });
  expect(
    byKey(await api.listFunctionTags(studio.endpoint, tagged.FunctionArn, studio.signal)),
    'the rows the page shows, as the emulator reports them',
  ).toEqual(asRows(reported));
  expect(
    await api.listFunctionTags(studio.endpoint, bare.FunctionArn, studio.signal),
    'a function without tags',
  ).toEqual(asRows(await functionTagsDirect(ctx, port, bare.FunctionArn)));
});
