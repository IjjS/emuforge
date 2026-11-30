// Request checks of Cognito's user pools (issue 740, test-criteria.md, "Request scenarios of Cognito"): the request
// functions a pool's screens call, each with the input its caller gives it, and the emulator asked directly what it
// holds. What the emulator reports (an order, a token, a date) is read from it in the run.

import { EnvError } from './support/check';
import { expect, test } from './support/request-check';
import { cognitoPools, instant, poolIdNotHeld, readBetween, seeded } from './services/cognito/cognito-requests';
import { heldPool, idpOk, passwordPolicy, poolsDirect } from './services/cognito/cognito';

/** Studio's words for the three settings of a pool it shows through a table (`format.ts`). */
const PROTECTION_WORDS: Record<string, string> = { ACTIVE: 'On', INACTIVE: 'Off' };
const MFA_WORDS: Record<string, string> = { OFF: 'Off', OPTIONAL: 'Optional', ON: 'Required' };
const TIER_WORDS: Record<string, string> = { LITE: 'Lite', ESSENTIALS: 'Essentials', PLUS: 'Plus' };

test('studio.cognito-request-list-user-pools', async ({ ctx, studio }) => {
  test.setTimeout(300_000);
  const { port, prefix, seed } = seeded(ctx, 'rq-poollist');
  const pools = await cognitoPools(studio);
  const made: string[] = [];
  for (let index = 0; index < 25; index++) {
    made.push((await seed.pool(`${prefix}-${String(index).padStart(2, '0')}`)).id);
  }
  made.push((await seed.pool(`${prefix}-00`)).id);

  const rows: { id: string; name?: string; created?: Date }[] = [];
  let token: string | undefined;
  for (let page = 0; ; page++) {
    if (page === 200) throw new Error('listUserPools gave a token for 200 pages');
    const asked = token;
    const read = await readBetween(
      `page ${String(page + 1)} of the user pools`,
      async () => {
        const answer = await idpOk(ctx, port, 'ListUserPools', {
          MaxResults: pools.POOLS_PAGE_SIZE,
          ...(asked === undefined ? {} : { NextToken: asked }),
        });
        return ((answer.json.UserPools ?? []) as { Id: string }[]).map((pool) => pool.Id);
      },
      () => pools.listUserPools(studio.endpoint, asked, studio.signal),
    );
    expect(
      read.studio.items.map((row) => row.id),
      `page ${String(page + 1)}: the IDs of a direct ListUserPools of a page with that token, in its order`,
    ).toEqual(read.direct);
    if (page === 0) expect(read.studio.next, 'the first page gives a token').toBeTruthy();
    rows.push(...read.studio.items);
    token = read.studio.next;
    if (token === undefined) break;
  }

  const direct = await poolsDirect(ctx, port);
  for (const id of made) {
    const reported = direct.find((pool) => pool.Id === id);
    if (reported === undefined) throw new EnvError(`a direct ListUserPools holds no pool ${id}`);
    expect(
      rows.filter((row) => row.id === id).map((row) => ({ name: row.name, created: instant(row.created) })),
      `${id}: once, with the name and creation time the emulator reports`,
    ).toEqual([{ name: reported.Name, created: instant(reported.CreationDate) }]);
    expect(pools.isPoolId(id), `isPoolId accepts ${id}`).toBe(true);
  }
});

test('studio.cognito-request-read-a-user-pool', async ({ ctx, studio }) => {
  const { port, prefix, seed } = seeded(ctx, 'rq-poolread');
  const pools = await cognitoPools(studio);
  const byName = await pools.createUserPool(
    studio.endpoint,
    { ...pools.initialPoolForm(), name: `${prefix}-by-name`, signIn: 'username', caseSensitive: true },
    studio.signal,
  );
  const byEmail = await pools.createUserPool(
    studio.endpoint,
    {
      ...pools.initialPoolForm(),
      name: `${prefix}-by-email`,
      signIn: 'email',
      caseSensitive: false,
      minimumLength: '10',
      requireUppercase: true,
      requireLowercase: true,
      requireNumbers: false,
      requireSymbols: false,
    },
    studio.signal,
  );
  const guarded = (await seed.pool(`${prefix}-guarded`, { DeletionProtection: 'ACTIVE' })).id;
  await seed.optionalMfa(guarded);

  const read = async (id: string) => {
    const answer = await pools.describeUserPool(studio.endpoint, id, studio.signal);
    if (answer.kind !== 'found') throw new Error(`describeUserPool of ${id}: ${answer.kind}`);
    return answer.pool;
  };
  for (const id of [byName, byEmail, guarded]) {
    const reported = await heldPool(ctx, port, id);
    const policy = reported.Policies?.PasswordPolicy;
    const pool = await read(id);
    expect(
      {
        id: pool.id,
        arn: pool.arn,
        name: pool.name,
        schema: pool.schema.map((attribute) => attribute.name),
        policy: pool.passwordPolicy,
        tier: pool.tier,
        protection: pool.deletionProtection,
        mfa: pool.mfa,
        tags: pool.tags,
      },
      `describeUserPool of ${id}: what the emulator reports when asked directly`,
    ).toEqual({
      id: reported.Id,
      arn: reported.Arn,
      name: reported.Name,
      schema: ((reported.SchemaAttributes ?? []) as { Name: string }[]).map((attribute) => attribute.Name),
      policy: {
        minimumLength: policy?.MinimumLength,
        requireUppercase: policy?.RequireUppercase,
        requireLowercase: policy?.RequireLowercase,
        requireNumbers: policy?.RequireNumbers,
        requireSymbols: policy?.RequireSymbols,
        temporaryPasswordValidityDays: policy?.TemporaryPasswordValidityDays,
        historySize: policy?.PasswordHistorySize,
      },
      tier: reported.UserPoolTier,
      protection: reported.DeletionProtection,
      mfa: reported.MfaConfiguration,
      tags: reported.UserPoolTags ?? {},
    });
  }

  const named = await read(byName);
  const emailed = await read(byEmail);
  const choice = (pool: typeof named) => ({
    kind: pools.signInKind(pool.usernameAttributes),
    signIn: pools.signInText(pool.usernameAttributes),
    letterCase: pools.caseSensitivityText(pool.caseSensitive),
    field: pools.usernameField(pool.usernameAttributes, pool.caseSensitive).label,
  });
  expect(choice(named), 'the pool made to sign in by user name, case sensitive').toEqual({
    kind: 'username',
    signIn: 'Username',
    letterCase: 'Case sensitive',
    field: 'Username',
  });
  expect(choice(emailed), 'the pool made to sign in by email, not case sensitive').toEqual({
    kind: 'email',
    signIn: 'Email',
    letterCase: 'Not case sensitive',
    field: 'Email address',
  });
  expect(pools.passwordPolicyText(emailed.passwordPolicy), 'passwordPolicyText of the policy given').toBe(
    'Minimum length 10. Requires upper case letters, lower case letters.',
  );

  const reported = await heldPool(ctx, port, guarded);
  const shown = await read(guarded);
  const texts = [
    {
      text: pools.deletionProtectionText(shown.deletionProtection),
      value: reported.DeletionProtection,
      words: PROTECTION_WORDS,
    },
    { text: pools.mfaText(shown.mfa), value: reported.MfaConfiguration, words: MFA_WORDS },
    { text: pools.tierText(shown.tier), value: reported.UserPoolTier, words: TIER_WORDS },
  ];
  for (const { text, value, words } of texts) {
    if (value === undefined) throw new EnvError(`the emulator reports no value of a setting of ${guarded}`);
    expect(text, `the text of Studio's table for ${value}`).toBe(words[value]);
    expect(text, 'and not the value as it came').not.toBe(value);
  }

  expect([pools.isEditable(named), pools.isEditable(shown)], 'isEditable: the first, and not the MFA pool').toEqual([
    true,
    false,
  ]);

  expect(
    (await pools.describeUserPool(studio.endpoint, poolIdNotHeld(byName), studio.signal)).kind,
    'a well-formed ID not held: not found',
  ).toBe('not-found');
  expect(
    (await pools.describeUserPool(studio.endpoint, 'no id', studio.signal)).kind,
    'a text that is no ID: not found',
  ).toBe('not-found');
});

test('studio.cognito-request-create-and-delete-a-user-pool', async ({ ctx, studio }) => {
  const { port, prefix } = seeded(ctx, 'rq-poolmake');
  const pools = await cognitoPools(studio);
  const start = pools.initialPoolForm();

  const first = await pools.createUserPool(studio.endpoint, { ...start, name: `${prefix}-first` }, studio.signal);
  const plain = await heldPool(ctx, port, first);
  expect(
    { name: plain.Name, policy: plain.Policies?.PasswordPolicy },
    "the form's starting values and a name: the pool the emulator reports, with the starting policy",
  ).toMatchObject({
    name: `${prefix}-first`,
    policy: {
      MinimumLength: Number(start.minimumLength),
      RequireUppercase: start.requireUppercase,
      RequireLowercase: start.requireLowercase,
      RequireNumbers: start.requireNumbers,
      RequireSymbols: start.requireSymbols,
      TemporaryPasswordValidityDays: Number(start.temporaryPasswordDays),
    },
  });

  const second = await pools.createUserPool(
    studio.endpoint,
    {
      ...start,
      name: `${prefix}-second`,
      signIn: 'email',
      minimumLength: '12',
      requireSymbols: false,
      deletionProtection: true,
      tier: 'LITE',
      tags: [{ key: 'Purpose', value: prefix }],
    },
    studio.signal,
  );
  const whole = await heldPool(ctx, port, second);
  expect(
    {
      signIn: whole.UsernameAttributes,
      minimum: whole.Policies?.PasswordPolicy?.MinimumLength,
      symbols: whole.Policies?.PasswordPolicy?.RequireSymbols,
      protection: whole.DeletionProtection,
      tier: whole.UserPoolTier,
      tags: whole.UserPoolTags,
    },
    'email sign-in, a minimum length, one requirement off, protection, a tier and a tag: each as the form gave it',
  ).toEqual({
    signIn: ['email'],
    minimum: 12,
    symbols: false,
    protection: 'ACTIVE',
    tier: 'LITE',
    tags: { Purpose: prefix },
  });

  await pools.deleteUserPool(studio.endpoint, first, studio.signal);
  expect(
    (await poolsDirect(ctx, port)).filter((pool) => pool.Id === first),
    'deleteUserPool of the first: a direct ListUserPools, read to its end, holds no pool of that ID',
  ).toEqual([]);
});

test('studio.cognito-request-update-a-user-pool', async ({ ctx, studio }) => {
  const { port, prefix, seed } = seeded(ctx, 'rq-poolsave');
  const pools = await cognitoPools(studio);
  const id = (
    await seed.pool(`${prefix}-set`, {
      AutoVerifiedAttributes: ['email'],
      DeviceConfiguration: { ChallengeRequiredOnNewDevice: true, DeviceOnlyRememberedOnUserPrompt: false },
      Policies: passwordPolicy({ PasswordHistorySize: 3 }),
      UserPoolTags: { Purpose: 'before' },
    })
  ).id;
  const guarded = (await seed.pool(`${prefix}-guarded`, { DeletionProtection: 'ACTIVE' })).id;
  const forSave = async (pool: string) => {
    const read = await pools.readPoolForSave(studio.endpoint, pool, studio.signal);
    if (read.kind !== 'found') throw new Error(`readPoolForSave of ${pool}: ${read.kind}`);
    return read.source;
  };
  const beyond = (pool: Awaited<ReturnType<typeof heldPool>>) => ({
    verified: pool.AutoVerifiedAttributes,
    device: pool.DeviceConfiguration,
    history: pool.Policies?.PasswordPolicy?.PasswordHistorySize,
  });

  const before = await heldPool(ctx, port, id);
  const source = await forSave(id);
  expect(
    {
      id: source.Id,
      name: source.Name,
      verified: source.AutoVerifiedAttributes,
      device: source.DeviceConfiguration,
      policies: source.Policies,
      tags: source.UserPoolTags,
    },
    'readPoolForSave of the first: the pool as the emulator reports it',
  ).toEqual({
    id: before.Id,
    name: before.Name,
    verified: before.AutoVerifiedAttributes,
    device: before.DeviceConfiguration,
    policies: before.Policies,
    tags: before.UserPoolTags,
  });
  const opening = pools.poolOf(source, id);
  const form = pools.poolFormOf(opening);
  expect(
    [form.deletionProtection, pools.poolFormOf(pools.poolOf(await forSave(guarded), guarded)).deletionProtection],
    "poolFormOf: protection off for the first, on for the second's read",
  ).toEqual([false, true]);

  const save = pools.poolSave(opening, source, {
    ...form,
    minimumLength: '11',
    deletionProtection: true,
    tags: [{ key: 'Purpose', value: 'after' }],
  });
  if (save.kind !== 'input') throw new Error(`poolSave of the read and the changed form: ${save.kind}`);
  await pools.updateUserPool(studio.endpoint, id, save.input, studio.signal);
  const after = await heldPool(ctx, port, id);
  expect(
    {
      minimum: after.Policies?.PasswordPolicy?.MinimumLength,
      protection: after.DeletionProtection,
      tags: after.UserPoolTags,
    },
    'updateUserPool: the emulator reports the three changes',
  ).toEqual({ minimum: 11, protection: 'ACTIVE', tags: { Purpose: 'after' } });
  expect(beyond(after), 'and the settings the form does not offer as they were made').toEqual(beyond(before));
  expect(beyond(before), 'which the Given made').toEqual({
    verified: ['email'],
    device: { ChallengeRequiredOnNewDevice: true, DeviceOnlyRememberedOnUserPrompt: false },
    history: 3,
  });

  expect(
    await pools.readPoolForSave(studio.endpoint, poolIdNotHeld(id), studio.signal),
    'readPoolForSave of a well-formed ID not held: not found',
  ).toEqual({ kind: 'not-found' });
});
