// Request checks of KMS's keys (issue 731, test-criteria.md, "Request scenarios of KMS", the file of `api.ts`,
// `lifecycle-api.ts`, `rotation-api.ts` and `access-api.ts`; readings K1, K3, K12, K13, K16). A key stays in the
// run's emulator (R3.5), so a check asserts of the keys it made and of the direct answer, never of a number of keys.
// A state, a code or a period a line compares is read from the emulator in the run.

import { randomUUID } from 'node:crypto';

import { EnvError } from './support/check';
import { expect, test } from './support/request-check';
import {
  accessApi,
  codeOf,
  everyPage,
  keyKinds,
  kmsApi,
  lifecycleApi,
  refused,
  rotationApi,
  seeded,
} from './services/kms/kms-requests';

/** The most keys a check makes before it gives up on a second page. */
const MOST_KEYS = 60;

/** How often a list is read again while the emulator still changes it; a guard, not a condition. */
const MOST_READS = 20;

const time = (date: Date | undefined) => date?.getTime();

test('studio.kms-request-list-customer-keys-pages', async ({ ctx, studio }) => {
  const given = seeded(ctx, 'rq-keys');
  const api = await kmsApi(studio);
  const made = [await given.key(), await given.key()];
  for (let n = 0; (await given.kms.listKeys({ Limit: api.KEY_PAGE_SIZE })).Truncated !== true; n++) {
    if (n >= MOST_KEYS)
      throw new EnvError(`a direct ListKeys of ${String(api.KEY_PAGE_SIZE)} is not truncated after ${String(MOST_KEYS)} more keys`);
    made.push(await given.key());
  }
  const managed = await given.managedKey();

  const pages = await everyPage((marker) => api.listCustomerKeys(studio.endpoint, marker, studio.signal));
  expect(pages.length, 'the first page gives a marker').toBeGreaterThan(1);
  const listed = pages.flat();
  for (const key of made) {
    const direct = await given.described(key.KeyId);
    expect(
      listed.filter((item) => item.id === key.KeyId).map((item) => ({ id: item.id, state: item.state })),
      `the key ${key.KeyId} is given once, with the state the emulator reports`,
    ).toEqual([{ id: direct.KeyId, state: direct.KeyState }]);
    expect(direct.KeyManager, "the emulator's own key has another manager than a key the check made").not.toBe(
      managed.KeyManager,
    );
  }
  expect(managed.KeyId, 'the emulator reports its own key').toBeTruthy();
  expect(
    listed.filter((item) => item.id === managed.KeyId),
    "the emulator's own key is not given",
  ).toEqual([]);
});

test('studio.kms-request-describe-key', async ({ ctx, studio }) => {
  const given = seeded(ctx, 'rq-describe');
  const api = await kmsApi(studio);
  const key = await given.key({ Description: `${given.prefix} described` });

  const read = await api.describeKey(studio.endpoint, key.KeyId, studio.signal);
  const direct = await given.described(key.KeyId);
  expect({
    id: read?.KeyId,
    arn: read?.Arn,
    description: read?.Description,
    state: read?.KeyState,
    spec: read?.KeySpec,
    usage: read?.KeyUsage,
    created: time(read?.CreationDate),
  }).toEqual({
    id: direct.KeyId,
    arn: direct.Arn,
    description: direct.Description,
    state: direct.KeyState,
    spec: direct.KeySpec,
    usage: direct.KeyUsage,
    created: time(direct.CreationDate),
  });
  expect(read?.Description, 'the description given').toBe(`${given.prefix} described`);

  expect(await api.describeKey(studio.endpoint, randomUUID(), studio.signal), 'an id the emulator does not hold').toBeNull();
});

test('studio.kms-request-create-key', async ({ ctx, studio }) => {
  const given = seeded(ctx, 'rq-create');
  const life = await lifecycleApi(studio);

  const described = given.ownKey(await life.createKey(studio.endpoint, `${given.prefix} quick`, studio.signal));
  const direct = await given.described(described);
  expect(direct.Description, 'the description given').toBe(`${given.prefix} quick`);
  expect(direct.Enabled, 'enabled').toBe(true);

  const bare = given.ownKey(await life.createKey(studio.endpoint, '', studio.signal));
  expect((await given.described(bare)).Description ?? '', 'no description').toBe('');
});

test('studio.kms-request-create-key-of-kind', async ({ ctx, studio }) => {
  const given = seeded(ctx, 'rq-kinds');
  const api = await kmsApi(studio);
  const access = await accessApi(studio);
  const kinds = await keyKinds(studio);
  const role = await given.role(`${given.prefix}-grantee`);

  // One spec of each usage `usagesOf` offers, the default spec first; and encryption with a second spec.
  const cases: { spec: string; usage: string }[] = [];
  for (const spec of [kinds.DEFAULT_KEY_SPEC, ...kinds.KEY_SPECS])
    for (const usage of kinds.usagesOf(spec)) if (!cases.some((kind) => kind.usage === usage)) cases.push({ spec, usage });
  const encryption = cases[0]!.usage;
  const second = kinds.KEY_SPECS.find((spec) => spec !== kinds.DEFAULT_KEY_SPEC && kinds.usagesOf(spec).includes(encryption));
  if (second !== undefined) cases.push({ spec: second, usage: encryption });
  ctx.log(`the kinds: ${cases.map((kind) => `${kind.spec}/${kind.usage}`).join(', ')}`);

  for (const kind of cases) {
    const what = `${kind.spec}/${kind.usage}`;
    const id = given.ownKey(
      await api.createKeyOfKind(
        studio.endpoint,
        { ...kind, multiRegion: false, description: `${given.prefix} ${what}`, tags: [] },
        studio.signal,
      ),
    );
    const read = await api.describeKey(studio.endpoint, id, studio.signal);
    const direct = await given.described(id);
    expect({ spec: read?.KeySpec, usage: read?.KeyUsage }, `${what}: the spec and the usage given`).toEqual(kind);
    expect({ spec: direct.KeySpec, usage: direct.KeyUsage }, `${what}: as the emulator reports`).toEqual(kind);

    const operations = kinds.grantOperationsOf(read?.KeySpec, read?.KeyUsage);
    expect(operations, `${what}: the operations of the key as read are those of the kind given`).toEqual(
      kinds.grantOperationsOf(kind.spec, kind.usage),
    );
    expect(operations.length, `${what}: there are operations to grant`).toBeGreaterThan(0);

    await access.createGrant(studio.endpoint, id, { grantee: role, operations }, studio.signal);
    const grants = await given.grants(id);
    expect(grants.map((grant) => grant.GranteePrincipal), `${what}: the emulator reports a grant to the role`).toEqual([role]);
    expect([...(grants[0]?.Operations ?? [])].sort(), `${what}: with those operations`).toEqual([...operations].sort());
  }

  const multi = given.ownKey(
    await api.createKeyOfKind(
      studio.endpoint,
      {
        spec: kinds.DEFAULT_KEY_SPEC,
        usage: encryption,
        multiRegion: true,
        description: `${given.prefix} multi`,
        tags: [
          { key: 'team', value: 'core' },
          { key: 'stage', value: 'local' },
        ],
      },
      studio.signal,
    ),
  );
  expect((await given.described(multi)).MultiRegion, 'multi-Region').toBe(true);
  expect(
    (await given.tags(multi)).map((tag) => `${String(tag.TagKey)}=${String(tag.TagValue)}`).sort(),
    'with those tags',
  ).toEqual(['stage=local', 'team=core']);

  const single = given.ownKey(
    await api.createKeyOfKind(
      studio.endpoint,
      { spec: kinds.DEFAULT_KEY_SPEC, usage: encryption, multiRegion: false, description: `${given.prefix} single`, tags: [] },
      studio.signal,
    ),
  );
  expect((await given.described(single)).MultiRegion, 'not multi-Region').not.toBe(true);
});

test('studio.kms-request-change-a-key', async ({ ctx, studio }) => {
  const given = seeded(ctx, 'rq-change');
  const api = await kmsApi(studio);
  const life = await lifecycleApi(studio);
  const key = await given.key();
  const made = (await given.described(key.KeyId)).KeyState;
  const stateRead = async () => (await api.describeKey(studio.endpoint, key.KeyId, studio.signal))?.KeyState;

  await life.updateKeyDescription(studio.endpoint, key.KeyId, `${given.prefix} changed`, studio.signal);
  expect((await given.described(key.KeyId)).Description, 'the description given').toBe(`${given.prefix} changed`);

  await life.disableKey(studio.endpoint, key.KeyId, studio.signal);
  const disabled = (await given.described(key.KeyId)).KeyState;
  expect(await stateRead(), 'the state the emulator reports').toBe(disabled);
  expect(disabled, 'no longer the state the key had').not.toBe(made);

  await life.enableKey(studio.endpoint, key.KeyId, studio.signal);
  expect(await stateRead(), 'the state it had when made').toBe(made);

  await life.scheduleKeyDeletion(studio.endpoint, key.KeyId, 7, studio.signal);
  const pending = await given.described(key.KeyId);
  const pendingRead = await api.describeKey(studio.endpoint, key.KeyId, studio.signal);
  expect([made, disabled], 'a third state').not.toContain(pending.KeyState);
  expect(pendingRead?.KeyState, 'the state the emulator reports').toBe(pending.KeyState);
  expect(pending.DeletionDate, 'the emulator reports a deletion date').toBeDefined();
  expect(time(pendingRead?.DeletionDate), 'that date').toBe(time(pending.DeletionDate));

  await life.cancelKeyDeletion(studio.endpoint, key.KeyId, studio.signal);
  const cancelled = await given.described(key.KeyId);
  const cancelledRead = await api.describeKey(studio.endpoint, key.KeyId, studio.signal);
  expect(cancelledRead?.DeletionDate, 'no deletion date').toBeUndefined();
  expect(cancelledRead?.KeyState, 'the state the emulator reports').toBe(cancelled.KeyState);
  expect(cancelled.KeyState, 'not the third state').not.toBe(pending.KeyState);
});

test('studio.kms-request-rotation', async ({ ctx, studio }) => {
  const given = seeded(ctx, 'rq-rotation');
  const rotation = await rotationApi(studio);
  const key = await given.key();
  const status = () => rotation.getKeyRotationStatus(studio.endpoint, key.KeyId, studio.signal);
  const shown = (rotations: { RotationDate?: Date; RotationType?: string }[]) =>
    rotations.map((entry) => ({ date: time(entry.RotationDate), type: entry.RotationType }));

  expect((await status()).KeyRotationEnabled, 'rotation is not on').not.toBe(true);
  expect((await given.kms.getKeyRotationStatus({ KeyId: key.KeyId })).KeyRotationEnabled, 'directly too').not.toBe(true);

  await rotation.changeKeyRotation(studio.endpoint, key.KeyId, 'enable', studio.signal);
  const enabled = await status();
  const enabledDirect = await given.kms.getKeyRotationStatus({ KeyId: key.KeyId });
  expect(enabled.KeyRotationEnabled, 'rotation is on (K16)').toBe(true);
  expect(enabledDirect.RotationPeriodInDays, 'the emulator reports a period').toBeDefined();
  expect(enabled.RotationPeriodInDays, 'the period the emulator reports').toBe(enabledDirect.RotationPeriodInDays);

  await rotation.changeKeyRotation(studio.endpoint, key.KeyId, 'rotate', studio.signal);
  await rotation.changeKeyRotation(studio.endpoint, key.KeyId, 'rotate', studio.signal);
  // The list is compared with a direct one that is the same before and after Studio's read.
  let compared = false;
  for (let reads = 0; reads < MOST_READS && !compared; reads++) {
    const before = shown((await given.kms.listKeyRotations({ KeyId: key.KeyId })).Rotations ?? []);
    const listed = await rotation.listKeyRotations(studio.endpoint, key.KeyId, undefined, studio.signal);
    const after = shown((await given.kms.listKeyRotations({ KeyId: key.KeyId })).Rotations ?? []);
    if (JSON.stringify(before) !== JSON.stringify(after)) continue;
    expect(shown(listed.items), 'the rotations the emulator reports, each with its date and type').toEqual(after);
    expect(after.length, 'the emulator reports a rotation').toBeGreaterThan(0);
    compared = true;
  }
  expect(compared, 'the direct list was the same before and after a read').toBe(true);

  await rotation.changeKeyRotation(studio.endpoint, key.KeyId, 'disable', studio.signal);
  expect((await status()).KeyRotationEnabled, 'rotation is not on').not.toBe(true);
});

test('studio.kms-request-rotation-refused', async ({ ctx, studio }) => {
  const given = seeded(ctx, 'rq-refused');
  const api = await kmsApi(studio);
  const rotation = await rotationApi(studio);
  const kinds = await keyKinds(studio);
  const spec = kinds.KEY_SPECS.find((candidate) => candidate !== kinds.DEFAULT_KEY_SPEC);
  const usage = spec === undefined ? undefined : kinds.usagesOf(spec)[0];
  if (spec === undefined || usage === undefined) throw new Error("Studio's KEY_SPECS holds no spec but the default one");
  const id = given.ownKey(
    await api.createKeyOfKind(
      studio.endpoint,
      { spec, usage, multiRegion: false, description: `${given.prefix} ${spec}`, tags: [] },
      studio.signal,
    ),
  );
  const code = await codeOf(`a direct EnableKeyRotation of a key of ${spec}`, given.kms.enableKeyRotation({ KeyId: id }));
  ctx.log(`the emulator refuses EnableKeyRotation of a key of ${spec} with ${code}`);

  const failure = await refused(
    `changeKeyRotation to enable, of a key of ${spec}`,
    rotation.changeKeyRotation(studio.endpoint, id, 'enable', studio.signal),
  );
  expect(failure.kind, "Studio's failure of kind other (K12)").toBe('other');
  expect(failure.code, 'the code the emulator answers the same request asked directly').toBe(code);
  expect((await given.kms.getKeyRotationStatus({ KeyId: id })).KeyRotationEnabled, 'rotation is not on').not.toBe(true);
});
