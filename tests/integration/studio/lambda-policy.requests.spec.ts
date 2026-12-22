import { expect, test, type StudioCode } from './support/request-check';
import { checkPrefix } from './support/service-screens';
import type { Ctx } from './support/check';
import { lambdaDirect, type Direct } from './services/lambda/lambda';
import { refusalCode, refused } from './services/lambda/lambda-requests';
import { account, permission, policyFixture, type Fields } from './services/lambda/lambda-policy';

type Fixture = Awaited<ReturnType<typeof policyFixture>>;

async function requests(studio: StudioCode, name: string) {
  const { endpoint, signal } = studio;
  const api = await studio.load<{
    readFunctionPolicy(endpoint: string, name: string, signal: AbortSignal): Promise<unknown>;
    addFunctionPermission(
      endpoint: string,
      name: string,
      fields: Fields,
      revision: string | undefined,
      signal: AbortSignal,
    ): Promise<void>;
    removeFunctionPermission(
      endpoint: string,
      name: string,
      sid: string,
      revision: string,
      signal: AbortSignal,
    ): Promise<void>;
  }>('providers/aws/area/services/lambda/policy-api.ts');
  return {
    read: () => api.readFunctionPolicy(endpoint, name, signal),
    add: (fields: Fields, revision?: string) => api.addFunctionPermission(endpoint, name, fields, revision, signal),
    remove: (sid: string, revision: string) => api.removeFunctionPermission(endpoint, name, sid, revision, signal),
  };
}

async function compareRefusal(operation: string, direct: Direct, call: () => Promise<unknown>) {
  const code = refusalCode(direct, operation);
  if ('error' in direct) throw new Error(direct.error);
  expect(direct.message).toBeTruthy();
  expect((await refused(operation, call())).failure).toMatchObject({ operation, code, message: direct.message });
}

const original = permission('Invoke');
const next = permission('invoke', 's3.amazonaws.com');
const url = { ...permission('url', '*'), Action: 'lambda:InvokeFunctionUrl' };
const source = (fn: Fixture) => 'arn:aws:s3:::' + fn.prefix + '-*';

test('studio.lambda-request-policy-read', async ({ ctx, studio }) => {
  const fn = await policyFixture(ctx, 'pol-read');
  await fn.add(original);
  await fn.add({ ...next, SourceArn: source(fn), SourceAccount: account });
  const policy = await fn.add({ ...url, FunctionUrlAuthType: 'NONE', InvokedViaFunctionUrl: false });
  expect(policy.statements).toHaveLength(3);
  const api = await requests(studio, fn.name);
  expect(await api.read()).toEqual({ kind: 'present', revisionId: policy.revision, statements: policy.statements });
});

function verified(studio: StudioCode, name: string) {
  const path = '/functions/' + name;
  const reads = studio.requests.filter((r) => r.method === 'GET').map((r) => r.path.split('?')[0]);
  const policy = reads.findIndex((p) => p.endsWith(path + '/policy'));
  expect(policy).toBeGreaterThanOrEqual(0);
  expect(reads.slice(policy + 1).some((p) => p.endsWith(path))).toBe(true);
}

test('studio.lambda-request-policy-empty', async ({ ctx, studio }) => {
  const fn = await policyFixture(ctx, 'pol-empty');
  const api = await requests(studio, fn.name);
  expect(await api.read()).toEqual({ kind: 'absent' });
  verified(studio, fn.name);
  await fn.absent();
});

test('studio.lambda-request-policy-gone', async ({ ctx, studio }) => {
  const prefix = checkPrefix(ctx, 'pol-gone');
  const port = ctx.emulatorPort;
  const api = await requests(studio, prefix);
  await compareRefusal(
    'GetFunction',
    await lambdaDirect(ctx, port, 'GET', ['2015-03-31', 'functions', prefix]),
    api.read,
  );
  verified(studio, prefix);
});

// Check every intermediate policy, keeping all earlier statements and using the latest direct revision.
async function additions(fn: Fixture, studio: StudioCode, fields: Fields[], existing = false) {
  const api = await requests(studio, fn.name);
  const reference = await fn.reference();
  let before = existing ? await fn.add(original) : undefined;
  if (!existing) await fn.absent();
  for (const input of fields) {
    const expected = await reference(input);
    await api.add(input, before?.revision);
    const after = await fn.read();
    expect(after.statements).toEqual([...(before?.statements ?? []), expected]);
    before = after;
  }
}

test('studio.lambda-request-permission-first', async ({ ctx, studio }) => {
  await additions(await policyFixture(ctx, 'pol-first'), studio, [original]);
});

test('studio.lambda-request-permission-revision', async ({ ctx, studio }) => {
  const fn = await policyFixture(ctx, 'pol-rev');
  await additions(
    fn,
    studio,
    [{ ...permission('edited', 'arn:aws:iam::' + account + ':role/' + fn.prefix), Action: 'lambda:GetFunction' }],
    true,
  );
});

test('studio.lambda-request-permission-source', async ({ ctx, studio }) => {
  const fn = await policyFixture(ctx, 'pol-src');
  await additions(fn, studio, [{ ...next, SourceArn: source(fn) }]);
});

test('studio.lambda-request-permission-conditions', async ({ ctx, studio }) => {
  const fn = await policyFixture(ctx, 'pol-cond');
  const SourceArn = source(fn);
  const SourceAccount = account;
  const EventSourceToken = 'event-token';
  const PrincipalOrgID = 'o-abcdefghij';
  const conditions = [
    { SourceArn },
    { SourceAccount },
    { EventSourceToken },
    { PrincipalOrgID },
    { SourceArn, SourceAccount },
  ];
  await additions(
    fn,
    studio,
    conditions.map((values, i) => ({ ...next, StatementId: 'condition-' + i, ...values })),
    true,
  );

  const before = await fn.read();
  const api = await requests(studio, fn.name);
  const combined = { ...next, StatementId: 'combined', SourceArn, SourceAccount, EventSourceToken, PrincipalOrgID };
  await compareRefusal('AddPermission', await fn.post(combined, before.revision), () =>
    api.add(combined, before.revision),
  );
  expect(await fn.read()).toEqual(before);
});

test('studio.lambda-request-permission-url', async ({ ctx, studio }) => {
  const choices: Fields[] = [];
  for (const FunctionUrlAuthType of ['NONE', 'AWS_IAM'] as const) {
    choices.push({ ...url, FunctionUrlAuthType });
    for (const InvokedViaFunctionUrl of [true, false])
      choices.push({ ...url, FunctionUrlAuthType, InvokedViaFunctionUrl });
  }
  for (const InvokedViaFunctionUrl of [true, false]) choices.push({ ...url, InvokedViaFunctionUrl });
  await additions(
    await policyFixture(ctx, 'pol-url'),
    studio,
    choices.map((fields, i) => ({ ...fields, StatementId: 'url-' + i })),
  );
});

test('studio.lambda-request-permission-duplicate', async ({ ctx, studio }) => {
  const fn = await policyFixture(ctx, 'pol-dup');
  const api = await requests(studio, fn.name);
  const before = await fn.add(original);
  await compareRefusal('AddPermission', await fn.post(original, before.revision), () =>
    api.add(original, before.revision),
  );
  expect(await fn.read()).toEqual(before);
});

test('studio.lambda-request-permission-invalid', async ({ ctx, studio }) => {
  const fn = await policyFixture(ctx, 'pol-bad');
  const api = await requests(studio, fn.name);
  const invalid = permission('invalid', 'not-a-service');
  await compareRefusal('AddPermission', await fn.post(invalid), () => api.add(invalid));
  await fn.absent();
});

async function changed(ctx: Ctx, studio: StudioCode, tag: string) {
  const fn = await policyFixture(ctx, tag);
  const api = await requests(studio, fn.name);
  const { revision } = await fn.add(original);
  const current = await fn.add(next);
  expect(current.revision).not.toBe(revision);
  expect(current.statements.map((s) => s.Sid)).toEqual([original.StatementId, next.StatementId]);
  return { fn, api, revision, current };
}

test('studio.lambda-request-permission-stale-add', async ({ ctx, studio }) => {
  const { fn, api, revision, current } = await changed(ctx, studio, 'pol-old-add');
  await compareRefusal('AddPermission', await fn.post(url, revision), () => api.add(url, revision));
  expect(await fn.read()).toEqual(current);
});

test('studio.lambda-request-permission-remove', async ({ ctx, studio }) => {
  const { fn, api, current } = await changed(ctx, studio, 'pol-rm');
  await api.remove(next.StatementId, current.revision);
  const survivor = await fn.read();
  expect(survivor.statements).toEqual([current.statements[0]]);
  await api.remove(original.StatementId, survivor.revision);
  await fn.absent();
});

async function refusedRemoval(fn: Fixture, api: Awaited<ReturnType<typeof requests>>, revision: string) {
  const id = original.StatementId;
  await compareRefusal('RemovePermission', await fn.remove(id, revision), () => api.remove(id, revision));
}

test('studio.lambda-request-permission-stale-remove', async ({ ctx, studio }) => {
  const { fn, api, revision, current } = await changed(ctx, studio, 'pol-old-rm');
  await refusedRemoval(fn, api, revision);
  expect(await fn.read()).toEqual(current);
});

test('studio.lambda-request-permission-missing', async ({ ctx, studio }) => {
  const fn = await policyFixture(ctx, 'pol-miss');
  const { revision } = await fn.add(original);
  await fn.drop(original.StatementId, revision);
  await refusedRemoval(fn, await requests(studio, fn.name), revision);
  await fn.absent();
});

test('studio.lambda-request-permission-gone-add', async ({ ctx, studio }) => {
  const fn = await policyFixture(ctx, 'pol-gone-add');
  const api = await requests(studio, fn.name);
  const { revision } = await fn.add(original);
  await fn.erase();
  await compareRefusal('AddPermission', await fn.post(next, revision), () => api.add(next, revision));
  await fn.gone();
});

test('studio.lambda-request-permission-gone-remove', async ({ ctx, studio }) => {
  const fn = await policyFixture(ctx, 'pol-gone-rm');
  const { revision } = await fn.add(original);
  await fn.erase();
  await refusedRemoval(fn, await requests(studio, fn.name), revision);
  await fn.gone();
});
