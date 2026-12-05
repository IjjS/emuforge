// Request checks of a repository's lifecycle policy (issue 757, test-criteria/ecr.md, "Request checks"):
// `lifecycle-api.ts`, the read of a policy and of none, the put of a typed text over a stored one and the delete,
// and `policy-text.ts`'s layout of a real stored text. Each change ends with what the emulator reports, asked
// directly (`services/ecr/ecr-direct.ts`).
//
// The texts `L` and `T` are the checks' own (`ecr-direct.ts`); a stored text is read from the emulator in the run.

import { expect, test } from './support/request-check';
import { asJson, laidOut, LIFECYCLE_L, LIFECYCLE_T } from './services/ecr/ecr-direct';
import { given, lifecycleApi, policyText } from './services/ecr/ecr-requests';

test('studio.ecr-request-read-lifecycle-policy', async ({ ctx, studio }) => {
  const g = given(ctx);
  const api = await lifecycleApi(studio);
  const text = await policyText(studio);
  const name = `${g.prefix}-lr`;
  await g.make(name);
  await g.putLifecyclePolicy(name, LIFECYCLE_L);
  const direct = await g.lifecyclePolicy(name);
  if (direct === undefined) throw new Error(`the emulator reports no lifecycle policy for ${name}`);

  expect(
    await api.readLifecyclePolicy(studio.endpoint, name, studio.signal),
    '"set", with the text exactly as the emulator reports it',
  ).toEqual({ kind: 'set', text: direct });

  const shown = text.layOutLifecyclePolicy(direct);
  expect(shown, 'laid out, the stored text is a different text').not.toEqual(direct);
  expect(shown.split('\n').length, 'on more than one line').toBeGreaterThan(1);
  expect(asJson(shown), 'equal as JSON to the stored text').toEqual(asJson(direct));
});

test('studio.ecr-request-read-lifecycle-policy-none', async ({ ctx, studio }) => {
  const g = given(ctx);
  const api = await lifecycleApi(studio);
  const name = `${g.prefix}-ln`;
  await g.make(name);
  expect(await g.lifecyclePolicy(name), 'the emulator reports no lifecycle policy').toBeUndefined();

  expect(await api.readLifecyclePolicy(studio.endpoint, name, studio.signal), '"none", not a failure').toEqual({
    kind: 'none',
  });
});

test('studio.ecr-request-put-lifecycle-policy', async ({ ctx, studio }) => {
  const g = given(ctx);
  const api = await lifecycleApi(studio);
  const name = `${g.prefix}-lu`;
  await g.make(name);
  await g.putLifecyclePolicy(name, LIFECYCLE_L);
  expect(asJson(await g.lifecyclePolicy(name)), 'the repository holds L').toEqual(asJson(LIFECYCLE_L));

  const result = await api.putLifecyclePolicy(studio.endpoint, name, laidOut(LIFECYCLE_T), studio.signal);
  const direct = await g.lifecyclePolicy(name);
  expect(result, 'the result is the text the emulator then reports').toEqual(direct);
  expect(asJson(direct), 'which is equal as JSON to T').toEqual(asJson(LIFECYCLE_T));
});

test('studio.ecr-request-delete-lifecycle-policy', async ({ ctx, studio }) => {
  const g = given(ctx);
  const api = await lifecycleApi(studio);
  const name = `${g.prefix}-lx`;
  await g.make(name);
  await g.putLifecyclePolicy(name, LIFECYCLE_L);
  expect(await g.lifecyclePolicy(name), 'the repository has a lifecycle policy').toBeDefined();

  expect(await api.deleteLifecyclePolicy(studio.endpoint, name, studio.signal), 'it resolves').toBeUndefined();
  expect(await g.lifecyclePolicy(name), `the emulator reports no lifecycle policy for ${name}`).toBeUndefined();
});
