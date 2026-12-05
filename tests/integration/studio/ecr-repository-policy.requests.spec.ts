// Request checks of a repository's policy (issue 757, test-criteria/ecr.md, "Request checks"): `policy-api.ts`, the
// read of a policy and of none, the set of a typed text with force off and on, the refusals the emulator gives to a
// policy that blocks later changes and to a set under one, and the delete. Each change ends with what the emulator
// reports, asked directly (`services/ecr/ecr-direct.ts`).
//
// The texts `P` and `D` are the checks' own (`ecr-direct.ts`); a stored text, a code and a message are read from the
// emulator in the run.

import { expect, test } from './support/request-check';
import { asJson, laidOut, POLICY_D, POLICY_P, POLICY_P_CHANGED } from './services/ecr/ecr-direct';
import { given, policyApi } from './services/ecr/ecr-requests';

/** The failure Studio's call rejected with; the check fails when it resolved. */
async function failureOf(what: string, call: Promise<unknown>): Promise<Record<string, unknown>> {
  let caught: unknown;
  try {
    await call;
  } catch (error) {
    caught = error;
  }
  const failure = (caught as { failure?: Record<string, unknown> } | undefined)?.failure;
  if (failure === undefined) throw new Error(`${what}: the call did not reject with a failure of Studio's`);
  return failure;
}

test('studio.ecr-request-read-repository-policy', async ({ ctx, studio }) => {
  const g = given(ctx);
  const api = await policyApi(studio);
  const name = `${g.prefix}-rr`;
  await g.make(name);
  await g.setRepositoryPolicy(name, POLICY_P);
  const direct = await g.repositoryPolicy(name);

  expect(
    await api.readRepositoryPolicy(studio.endpoint, name, studio.signal),
    '"set", with the text exactly as the emulator reports it',
  ).toEqual({ kind: 'set', text: direct });
});

test('studio.ecr-request-read-repository-policy-none', async ({ ctx, studio }) => {
  const g = given(ctx);
  const api = await policyApi(studio);
  const name = `${g.prefix}-rn`;
  await g.make(name);
  expect(await g.repositoryPolicy(name), 'the emulator reports no repository policy').toBeUndefined();

  expect(await api.readRepositoryPolicy(studio.endpoint, name, studio.signal), '"none", not a failure').toEqual({
    kind: 'none',
  });
});

test('studio.ecr-request-set-repository-policy', async ({ ctx, studio }) => {
  const g = given(ctx);
  const api = await policyApi(studio);
  const name = `${g.prefix}-rs`;
  await g.make(name);

  const result = await api.setRepositoryPolicy(studio.endpoint, name, laidOut(POLICY_P), false, studio.signal);
  const direct = await g.repositoryPolicy(name);
  expect(result, 'the result is the text the emulator then reports').toEqual(direct);
  expect(asJson(direct), 'which is equal as JSON to P').toEqual(asJson(POLICY_P));

  await api.setRepositoryPolicy(studio.endpoint, name, laidOut(POLICY_P_CHANGED), false, studio.signal);
  expect(
    asJson(await g.repositoryPolicy(name)),
    'over a stored policy: the emulator reports the policy with the changed Sid',
  ).toEqual(asJson(POLICY_P_CHANGED));
});

test('studio.ecr-request-set-repository-policy-with-force', async ({ ctx, studio }) => {
  const g = given(ctx);
  const api = await policyApi(studio);
  const name = `${g.prefix}-rf`;
  await g.make(name);
  const refused = await g.refusal(`a direct SetRepositoryPolicy of D to ${name} without force`, () =>
    g.setRepositoryPolicy(name, POLICY_D),
  );
  ctx.log(`the emulator refuses D without force with ${refused.name}`);
  expect(await g.repositoryPolicy(name), 'the direct refusal set no policy').toBeUndefined();

  const failure = await failureOf(
    'setRepositoryPolicy of D, force off',
    api.setRepositoryPolicy(studio.endpoint, name, POLICY_D, false, studio.signal),
  );
  expect(
    { code: failure.code, message: failure.message },
    'refused, with the code and the message of the same request asked directly',
  ).toEqual({ code: refused.name, message: refused.message });
  expect(await g.repositoryPolicy(name), 'the emulator reports no repository policy').toBeUndefined();

  await api.setRepositoryPolicy(studio.endpoint, name, POLICY_D, true, studio.signal);
  expect(asJson(await g.repositoryPolicy(name)), 'force on: the emulator reports D').toEqual(asJson(POLICY_D));
});

test('studio.ecr-request-set-repository-policy-denied', async ({ ctx, studio }) => {
  const g = given(ctx);
  const api = await policyApi(studio);
  const name = `${g.prefix}-rd`;
  await g.make(name);
  await g.setRepositoryPolicy(name, POLICY_D, true);
  const stored = await g.repositoryPolicy(name);
  const refused = await g.refusal(`a direct SetRepositoryPolicy of P to ${name} under D`, () =>
    g.setRepositoryPolicy(name, POLICY_P),
  );
  ctx.log(`the emulator refuses a set under D with ${refused.name}`);
  expect(await g.repositoryPolicy(name), 'the direct refusal left D').toEqual(stored);

  const failure = await failureOf(
    'setRepositoryPolicy of P under D, force off',
    api.setRepositoryPolicy(studio.endpoint, name, POLICY_P, false, studio.signal),
  );
  expect(
    { kind: failure.kind, message: failure.message },
    'access denied, carrying the reason the emulator gives the same request asked directly',
  ).toEqual({ kind: 'access-denied', message: refused.message });
  expect(asJson(await g.repositoryPolicy(name)), 'the emulator still reports D').toEqual(asJson(POLICY_D));

  expect(await api.deleteRepositoryPolicy(studio.endpoint, name, studio.signal), 'the delete resolves').toBeUndefined();
  expect(await g.repositoryPolicy(name), 'the emulator reports no repository policy').toBeUndefined();
});

test('studio.ecr-request-delete-repository-policy', async ({ ctx, studio }) => {
  const g = given(ctx);
  const api = await policyApi(studio);
  const name = `${g.prefix}-rx`;
  await g.make(name);
  await g.setRepositoryPolicy(name, POLICY_P);
  expect(await g.repositoryPolicy(name), 'the repository has a policy').toBeDefined();

  expect(await api.deleteRepositoryPolicy(studio.endpoint, name, studio.signal), 'it resolves').toBeUndefined();
  expect(await g.repositoryPolicy(name), `the emulator reports no repository policy for ${name}`).toBeUndefined();
});
