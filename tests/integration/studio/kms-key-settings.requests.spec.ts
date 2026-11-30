// Request checks of what a key's page reads and changes beside the key itself (issue 731, test-criteria.md, "Request
// scenarios of KMS", the file of `labels-api.ts`, `access-api.ts`, `alias-target-choices.ts` and
// `principal-choices.ts`; readings K2, K4, K5, K7, K14, K17). A key stays in the run's emulator (R3.5): a check
// asserts of the keys, aliases and principals it made and of the direct answer, never that a list holds only its own.

import { EnvError } from './support/check';
import { expect, test } from './support/request-check';
import {
  accessApi,
  aliasTargets,
  everyPage,
  keyKinds,
  kmsApi,
  labelsApi,
  principals,
  seeded,
} from './services/kms/kms-requests';

/** The grants `listGrants` asks for in one page (`access-api.ts`), and one more. */
const GRANTS_PAGE = 20;

/** The most aliases a check makes before it gives up on a second page of them. */
const MOST_ALIASES = 250;

/** The aliases the check puts on one helper key. */
const ALIASES_A_KEY = 10;

test('studio.kms-request-aliases', async ({ ctx, studio }) => {
  const given = seeded(ctx, 'rq-aliases');
  const api = await kmsApi(studio);
  const labels = await labelsApi(studio);
  const first = await given.key();
  const second = await given.key();
  const [a, b, c] = ['a', 'b', 'c'].map((letter) => given.alias(`alias/${given.prefix}-${letter}`)) as [string, string, string];
  const listOf = async (keyId: string) =>
    (await everyPage((marker) => api.listKeyAliases(studio.endpoint, keyId, marker, studio.signal))).flat().sort();
  const direct = async () =>
    Object.fromEntries(
      (await given.aliases())
        .filter((alias) => [a, b, c].includes(alias.AliasName ?? ''))
        .map((alias) => [alias.AliasName, alias.TargetKeyId]),
    );

  await labels.createAlias(studio.endpoint, a, first.KeyId, studio.signal);
  await labels.createAlias(studio.endpoint, b, first.KeyId, studio.signal);
  await labels.createAlias(studio.endpoint, c, second.KeyId, studio.signal);
  expect(await listOf(first.KeyId), "the first key's two, and not the third").toEqual([a, b]);
  expect(await listOf(second.KeyId), "the second key's one").toEqual([c]);
  expect(await direct(), 'the emulator reports each with its key').toEqual({
    [a]: first.KeyId,
    [b]: first.KeyId,
    [c]: second.KeyId,
  });

  await labels.updateAlias(studio.endpoint, b, second.KeyId, studio.signal);
  expect(await listOf(first.KeyId), 'the first key no longer has it').toEqual([a]);
  expect(await listOf(second.KeyId), 'the second key has it').toEqual([b, c]);
  expect((await direct())[b], 'directly too').toBe(second.KeyId);

  await labels.deleteAlias(studio.endpoint, b, studio.signal);
  expect(await listOf(first.KeyId), "the first key's list does not give it").toEqual([a]);
  expect(await listOf(second.KeyId), "nor the second's").toEqual([c]);
  expect(Object.keys(await direct()).sort(), 'the emulator no longer reports it').toEqual([a, c]);
});

test('studio.kms-request-alias-targets', async ({ ctx, studio }) => {
  const given = seeded(ctx, 'rq-targets');
  const kinds = await keyKinds(studio);
  const targets = await aliasTargets(studio);
  const signingSpec = kinds.KEY_SPECS.find((spec) => spec !== kinds.DEFAULT_KEY_SPEC);
  const signingUsage = signingSpec === undefined ? undefined : kinds.usagesOf(signingSpec).at(-1);
  if (signingSpec === undefined || signingUsage === undefined)
    throw new Error("Studio's KEY_SPECS holds no spec but the default one");
  const present = await given.key();
  const enabled = await given.key();
  const disabled = await given.key();
  const pending = await given.key();
  const signing = await given.key({ KeySpec: signingSpec as never, KeyUsage: signingUsage as never });
  const multi = await given.key({ MultiRegion: true });
  const alias = given.alias(`alias/${given.prefix}-target`);
  await given.kms.createAlias({ AliasName: alias, TargetKeyId: present.KeyId });
  await given.kms.disableKey({ KeyId: disabled.KeyId });
  await given.kms.scheduleKeyDeletion({ KeyId: pending.KeyId, PendingWindowInDays: 7 });
  const disabledState = (await given.described(disabled.KeyId)).KeyState;

  const source = targets.aliasTargetChoices(studio.endpoint, alias);
  const offered = (await everyPage((token) => source.read(studio.endpoint, '', token, studio.signal))).flat();
  const of = (id: string) => offered.filter((choice) => choice.id === id);
  expect(of(enabled.KeyId).length, 'the second, an enabled symmetric key, is offered').toBe(1);
  expect(
    of(disabled.KeyId).map((choice) => choice.state),
    'the third is offered, with the state the emulator reports for it',
  ).toEqual([disabledState]);
  expect(of(multi.KeyId).length, 'the sixth, a multi-Region key, is offered').toBe(1);
  expect(of(present.KeyId), "the alias's present target is not offered").toEqual([]);
  expect(of(pending.KeyId), 'a key scheduled for deletion is not offered').toEqual([]);
  expect(of(signing.KeyId), 'a key of a signing spec is not offered').toEqual([]);
});

test('studio.kms-request-alias-targets-past-a-page-of-aliases', async ({ ctx, studio }) => {
  const given = seeded(ctx, 'rq-alias-pages');
  const targets = await aliasTargets(studio);
  const first = await given.key();
  const second = await given.key();
  // The emulator bounds the aliases of one key, so the aliases that fill the first page are spread over keys of
  // their own, a few each; the alias the check reads for is made last, on the first key.
  let filler = await given.key();
  for (let made = 0; (await given.kms.listAliases({})).Truncated !== true; made++) {
    if (made >= MOST_ALIASES)
      throw new EnvError(`a direct ListAliases with no limit is not truncated after ${String(MOST_ALIASES)} aliases`);
    if (made > 0 && made % ALIASES_A_KEY === 0) filler = await given.key();
    await given.kms.createAlias({
      AliasName: given.alias(`alias/${given.prefix}-${String(made).padStart(3, '0')}`),
      TargetKeyId: filler.KeyId,
    });
  }
  const last = given.alias(`alias/${given.prefix}-zz-last`);
  await given.kms.createAlias({ AliasName: last, TargetKeyId: first.KeyId });
  const firstPage = await given.kms.listAliases({});
  expect(firstPage.Truncated, 'a direct ListAliases with no limit says there are more').toBe(true);
  if ((firstPage.Aliases ?? []).some((alias) => alias.AliasName === last))
    throw new EnvError('the alias read for is on the first page of a direct ListAliases: the Given is not arranged');

  const source = targets.aliasTargetChoices(studio.endpoint, last);
  const offered = (await everyPage((token) => source.read(studio.endpoint, '', token, studio.signal))).flat();
  expect(offered.filter((choice) => choice.id === second.KeyId).length, 'the second key is offered').toBe(1);
  expect(
    offered.filter((choice) => choice.id === first.KeyId),
    "the alias's present target, past a page of aliases, is not offered",
  ).toEqual([]);
});

test('studio.kms-request-tags', async ({ ctx, studio }) => {
  const given = seeded(ctx, 'rq-tags');
  const labels = await labelsApi(studio);
  const key = await given.key();
  const read = async () => (await everyPage((marker) => labels.listKeyTags(studio.endpoint, key.KeyId, marker, studio.signal))).flat();
  const direct = async () => (await given.tags(key.KeyId)).map((tag) => ({ name: tag.TagKey, value: tag.TagValue }));

  expect(await read(), 'no tag').toEqual([]);

  await labels.tagKey(studio.endpoint, key.KeyId, { name: 'team', value: 'core' }, studio.signal);
  expect(await direct(), 'the emulator reports the tag').toEqual([{ name: 'team', value: 'core' }]);
  expect(await read(), 'the tag').toEqual(await direct());

  await labels.tagKey(studio.endpoint, key.KeyId, { name: 'team', value: 'platform' }, studio.signal);
  expect(await read(), 'one tag, the new value').toEqual([{ name: 'team', value: 'platform' }]);
  expect(await direct(), 'directly too').toEqual([{ name: 'team', value: 'platform' }]);

  await labels.untagKey(studio.endpoint, key.KeyId, 'team', studio.signal);
  expect(await read(), 'no tag').toEqual([]);
  expect(await direct(), 'directly too').toEqual([]);
});

test('studio.kms-request-default-policy', async ({ ctx, studio }) => {
  const given = seeded(ctx, 'rq-policy');
  const access = await accessApi(studio);
  const key = await given.key();
  const direct = async () =>
    (await given.kms.getKeyPolicy({ KeyId: key.KeyId, PolicyName: access.DEFAULT_POLICY })).Policy;
  const sids = (document: string | undefined) =>
    ((JSON.parse(document ?? '{}') as { Statement?: { Sid?: string }[] }).Statement ?? []).map((statement) => statement.Sid);

  expect(await access.hasDefaultPolicy(studio.endpoint, key.KeyId, studio.signal), 'the key has the default policy').toBe(true);
  const document = await access.getDefaultPolicy(studio.endpoint, key.KeyId, studio.signal);
  expect(document, 'the document the emulator reports').toBe(await direct());

  const changed = JSON.parse(document) as { Statement: object[] };
  changed.Statement.push({
    Sid: 'AddedByTheCheck',
    Effect: 'Allow',
    Principal: { AWS: `arn:aws:iam::${key.AWSAccountId ?? ''}:root` },
    Action: 'kms:DescribeKey',
    Resource: '*',
  });
  expect(sids(document), 'the statement is not there yet').not.toContain('AddedByTheCheck');
  await access.putDefaultPolicy(studio.endpoint, key.KeyId, JSON.stringify(changed, null, 2), studio.signal);
  expect(sids(await access.getDefaultPolicy(studio.endpoint, key.KeyId, studio.signal)), 'a document with that statement').toContain(
    'AddedByTheCheck',
  );
  expect(sids(await direct()), 'directly too').toContain('AddedByTheCheck');
});

test('studio.kms-request-grants', async ({ ctx, studio }) => {
  const given = seeded(ctx, 'rq-grants');
  const api = await kmsApi(studio);
  const access = await accessApi(studio);
  const kinds = await keyKinds(studio);
  const who = await principals(studio);
  const key = await given.key();
  const role = await given.role(`${given.prefix}-role`);
  const user = await given.user(`${given.prefix}-user`);
  const read = async () => (await everyPage((marker) => access.listGrants(studio.endpoint, key.KeyId, marker, studio.signal))).flat();

  expect(await read(), 'no grant').toEqual([]);

  const metadata = await api.describeKey(studio.endpoint, key.KeyId, studio.signal);
  const operations = kinds.grantOperationsOf(metadata?.KeySpec, metadata?.KeyUsage).slice(0, 2);
  expect(operations.length, 'two operations of the key as describeKey reads it').toBe(2);
  const name = `${given.prefix}-grant`;
  await access.createGrant(studio.endpoint, key.KeyId, { grantee: role, operations, name }, studio.signal);
  const one = await read();
  const oneDirect = await given.grants(key.KeyId);
  expect(oneDirect.length, 'the emulator reports one grant').toBe(1);
  expect(one, 'one grant, as the emulator reports it').toEqual([
    { id: oneDirect[0]?.GrantId, grantee: oneDirect[0]?.GranteePrincipal, operations: oneDirect[0]?.Operations },
  ]);
  expect({ grantee: one[0]?.grantee, operations: [...(one[0]?.operations ?? [])].sort() }, 'that grantee, those operations').toEqual(
    { grantee: role, operations: [...operations].sort() },
  );
  expect(oneDirect[0]?.Name, 'that name').toBe(name);

  const account = who.accountOf(metadata?.Arn);
  if (account === undefined) throw new Error("accountOf gave no account for the key's Arn");
  const accountArn = who.accountPrincipal(account).arn;
  await access.createGrant(studio.endpoint, key.KeyId, { grantee: accountArn, operations, retiring: user }, studio.signal);
  const second = (await given.grants(key.KeyId)).find((grant) => grant.GrantId !== one[0]?.id);
  expect(
    { grantee: second?.GranteePrincipal, retiring: second?.RetiringPrincipal },
    'the emulator reports the grant with both principals',
  ).toEqual({ grantee: accountArn, retiring: user });

  await access.revokeGrant(studio.endpoint, key.KeyId, one[0]!.id, studio.signal);
  expect((await read()).map((grant) => grant.id), 'the second alone').toEqual([second?.GrantId]);
  expect((await given.grants(key.KeyId)).map((grant) => grant.GrantId), 'directly too').toEqual([second?.GrantId]);
});

test('studio.kms-request-grants-pages', async ({ ctx, studio }) => {
  const given = seeded(ctx, 'rq-grant-pages');
  const api = await kmsApi(studio);
  const access = await accessApi(studio);
  const kinds = await keyKinds(studio);
  const key = await given.key();
  const role = await given.role(`${given.prefix}-role`);
  const metadata = await api.describeKey(studio.endpoint, key.KeyId, studio.signal);
  const operations = kinds.grantOperationsOf(metadata?.KeySpec, metadata?.KeyUsage).slice(0, 1);
  for (let n = 0; n <= GRANTS_PAGE; n++)
    await given.kms.createGrant({
      KeyId: key.KeyId,
      GranteePrincipal: role,
      Operations: operations as never,
      Name: `${given.prefix}-${String(n).padStart(2, '0')}`,
    });

  const first = await access.listGrants(studio.endpoint, key.KeyId, undefined, studio.signal);
  expect(first.next, 'the first page gives a marker').toBeTruthy();
  const second = await access.listGrants(studio.endpoint, key.KeyId, first.next, studio.signal);
  expect(second.next, 'no third page').toBeUndefined();
  const ids = [...first.items, ...second.items].map((grant) => grant.id);
  expect(ids.length, 'one more grant than a page').toBe(GRANTS_PAGE + 1);
  expect(new Set(ids).size, 'each once').toBe(ids.length);
  expect([...ids].sort(), 'the grant ids the emulator reports').toEqual(
    (await given.grants(key.KeyId)).map((grant) => grant.GrantId ?? '').sort(),
  );
});

test('studio.kms-request-principal-choices', async ({ ctx, studio }) => {
  const given = seeded(ctx, 'rq-principals');
  const who = await principals(studio);
  const key = await given.key();
  const role = await given.role(`${given.prefix}-role`);
  const users: string[] = [];
  for (let n = 0; n <= who.PRINCIPALS_PAGE_SIZE; n++)
    users.push(await given.user(`${given.prefix}-user-${String(n).padStart(2, '0')}`));
  const account = who.accountOf(key.Arn);
  if (account === undefined) throw new Error("accountOf gave no account for the key's Arn");

  const source = who.principalChoices(studio.endpoint, account);
  const first = await source.read(studio.endpoint, '', undefined, studio.signal);
  expect(first.items[0], "the account's principal first").toEqual(who.accountPrincipal(account));
  expect(
    first.items.slice(1).map((choice) => choice.kind).filter((kind) => kind !== 'role'),
    'then roles',
  ).toEqual([]);
  expect(first.items.filter((choice) => choice.arn === role).length, "the check's role among them").toBe(1);
  expect(first.next, 'and a token').toBeTruthy();

  const rest = (await everyPage((token) => source.read(studio.endpoint, '', token ?? first.next, studio.signal))).flat();
  for (const arn of users)
    expect(
      rest.filter((choice) => choice.arn === arn).map((choice) => choice.kind),
      `the user ${arn} is given once`,
    ).toEqual(['user']);
});
