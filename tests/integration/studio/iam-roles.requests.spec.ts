// Request checks of IAM's roles (issue 740, test-criteria.md, "Request scenarios of IAM"): the request functions of
// `api.ts` a role's screens call, each with the input its caller gives it, and the emulator asked directly what it
// holds. What the emulator reports (an order, a date, a code) is read from it in the run.

import { EnvError } from './support/check';
import { expect, test } from './support/request-check';
import { waitFor } from './support/wait';
import {
  everyPage,
  failureOf,
  GONE_BOUND_MS,
  iamApi,
  iamFormat,
  instant,
  readBetween,
  seeded,
} from './services/iam/iam-requests';
import {
  accountTrust,
  attachedPoliciesDirect,
  callerUserDirect,
  containing,
  createRoleParams,
  directSts,
  DOC_A,
  DOC_B,
  getInstanceProfileDirect,
  getPolicyAnswer,
  getRoleAnswer,
  getRoleDirect,
  iamAnswer,
  inlinePolicyNamesDirect,
  LAMBDA_BASIC,
  LAMBDA_BASIC_NAME,
  LAMBDA_TRUST,
  READ_ONLY_ACCESS,
  readAnswer,
  roleNamesDirect,
  SERVICE_ROLE_PATH,
  serviceTrust,
} from './services/iam/iam';

test('studio.iam-request-list-roles-pages', async ({ ctx, studio }) => {
  test.setTimeout(300_000);
  const { port, prefix, seed } = seeded(ctx, 'rq-rolepages');
  const api = await iamApi(studio);
  for (let index = 0; index < 12; index++) await seed.role(`${prefix}-${String(index).padStart(2, '0')}`);
  const mine = containing(await roleNamesDirect(ctx, port), prefix);
  expect(mine.length, 'the twelve roles of the Given, directly').toBe(12);

  const first = await api.listRoles(studio.endpoint, { pageSize: 10, filter: prefix }, studio.signal);
  expect(first.roles.length, 'a page of 10 with the prefix: the first page holds 10').toBe(10);
  expect(first.next, 'and gives a cursor').toBeDefined();
  const second = await api.listRoles(
    studio.endpoint,
    {
      pageSize: 10,
      filter: prefix,
      ...(first.next === undefined ? {} : { from: first.next }),
    },
    studio.signal,
  );
  expect(second.roles.length, 'the second page holds the other 2').toBe(2);
  expect(second.next, 'and gives no cursor').toBeUndefined();
  expect(
    [...first.roles, ...second.roles].map((role) => role.name),
    'the twelve names once each, in the order of a direct ListRoles',
  ).toEqual(mine);

  const whole = await api.listRoles(studio.endpoint, { pageSize: 20, filter: prefix }, studio.signal);
  expect(
    whole.roles.map((role) => role.name),
    'a page of 20: the twelve in one page',
  ).toEqual(mine);
  expect(whole.next, 'and no cursor').toBeUndefined();

  const every = await readBetween(
    'every role, 50 a page',
    () => roleNamesDirect(ctx, port),
    () =>
      everyPage(async (from) => {
        const page = await api.listRoles(
          studio.endpoint,
          { pageSize: 50, ...(from === undefined ? {} : { from }) },
          studio.signal,
        );
        return {
          items: page.roles.map((role) => role.name),
          ...(page.next === undefined ? {} : { next: page.next }),
        };
      }),
  );
  expect(every.studio, 'a page of 50 and no filter, every page: every role of a direct ListRoles, once each').toEqual(
    every.direct,
  );
});

test('studio.iam-request-list-roles-with-a-filter', async ({ ctx, studio }) => {
  const { port, prefix, seed } = seeded(ctx, 'rq-rolefilter');
  const api = await iamApi(studio);
  for (const name of [`${prefix}-abc`, `${prefix}-xabcx`, `${prefix}-ABC2`, `${prefix}-abd`, `x${prefix}-abc`]) {
    await seed.role(name);
  }
  const held = await roleNamesDirect(ctx, port);
  const list = async (filter: string, pageSize: number) => {
    const page = await api.listRoles(studio.endpoint, { pageSize, filter }, studio.signal);
    return { names: page.roles.map((role) => role.name), next: page.next };
  };

  const filter = `${prefix}-abc`;
  const three = containing(held, filter);
  expect([...three].sort(), 'the three names that contain the filter, directly').toEqual(
    [`${prefix}-abc`, `${prefix}-ABC2`, `x${prefix}-abc`].sort(),
  );
  expect(await list(filter, 20), 'the filter <p>-abc: the three, in the order of a direct ListRoles').toEqual({
    names: three,
    next: undefined,
  });

  const other = filter.toUpperCase();
  expect(other, 'the filter in the other letter case').not.toBe(filter);
  expect((await list(other, 20)).names, 'the filter in the other letter case: the same three').toEqual(three);

  expect(await list(`${prefix}-no-such-name`, 20), 'a filter no name contains: no role and no cursor').toEqual({
    names: [],
    next: undefined,
  });

  // A page smaller than the emulator's list, so the matches are found over several of the emulator's pages.
  const size = 10;
  // Roles of other names, made until the emulator holds more than a page: the Given of this line.
  for (let index = 0; held.length + index <= size; index++) await seed.role(`${prefix}-fill-${String(index)}`);
  const all = await roleNamesDirect(ctx, port);
  if (all.length <= size) throw new EnvError(`the emulator holds ${String(all.length)} roles, no more than a page`);
  const several = containing(all, `${prefix}-ab`);
  expect([...several].sort(), 'the names that contain <p>-ab, directly').toEqual(
    [`${prefix}-abc`, `${prefix}-ABC2`, `${prefix}-abd`, `x${prefix}-abc`].sort(),
  );
  expect(
    await list(`${prefix}-ab`, size),
    'a filter several names contain, a page smaller than the list held: each of them, in the direct order',
  ).toEqual({ names: several, next: undefined });
});

test('studio.iam-request-list-roles-what-a-row-holds', async ({ ctx, studio }) => {
  const { port, prefix, seed } = seeded(ctx, 'rq-rolerow');
  const api = await iamApi(studio);
  const format = await iamFormat(studio);
  const account = (await callerUserDirect(ctx, port)).account;
  const service = `${prefix}-svc`;
  const linkedService = `${prefix}-lnk`;
  const byService = `${prefix}-service`;
  const byAccount = `${prefix}-account`;
  const linked = `${prefix}-linked`;
  await seed.role(byService, {
    trust: serviceTrust(`${service}.amazonaws.com`),
  });
  const assumed = await seed.role(byAccount, { trust: accountTrust(account) });
  await seed.role(linked, {
    path: `${SERVICE_ROLE_PATH}${prefix}/`,
    trust: serviceTrust(`${linkedService}.amazonaws.com`),
  });
  const credentials = await seed.assume(assumed.arn);
  const call = readAnswer(await directSts(ctx, port, 'GetCallerIdentity', {}, credentials));
  if (!call.ok) throw new EnvError(`the call made as ${byAccount} answered ${String(call.status)} ${call.code}`);

  const page = await api.listRoles(studio.endpoint, { pageSize: 20, filter: prefix }, studio.signal);
  const row = (name: string) => {
    const found = page.roles.find((role) => role.name === name);
    if (found === undefined) throw new Error(`listRoles with the prefix gave no role ${name}`);
    return found;
  };
  for (const name of [byService, byAccount, linked]) {
    const direct = await getRoleDirect(ctx, port, name);
    const role = row(name);
    expect(
      { path: role.path, arn: role.arn, created: instant(role.createDate) },
      `${name}: the path, ARN and creation date of a direct GetRole`,
    ).toEqual({
      path: direct.path,
      arn: direct.arn,
      created: instant(direct.createDate),
    });
  }

  const entities = (name: string) => format.trustedEntitiesText(row(name).trustPolicy, row(name).path);
  expect(entities(byService), 'the trusted entities of the role a service assumes name the service').toContain(service);
  expect(entities(byAccount), "of the role the account assumes, the account's root").toContain(
    `arn:aws:iam::${account}:root`,
  );
  expect(entities(linked), 'of the linked role, its service').toContain(linkedService);
  expect(
    [byService, byAccount, linked].map((name) => format.isServiceLinked(row(name).path)),
    'isServiceLinked of each path: the third alone',
  ).toEqual([false, false, true]);

  // The emulator may write the last use a moment after the call; the two reads are compared once it stays the same.
  const used = await readBetween(
    'the last use of the assumed role',
    async () => (await getRoleDirect(ctx, port, byAccount)).lastUsedDate,
    async () => {
      const again = await api.listRoles(studio.endpoint, { pageSize: 20, filter: byAccount }, studio.signal);
      return instant(again.roles.find((role) => role.name === byAccount)?.lastUsed);
    },
  );
  expect(used.studio, 'the last use of the assumed role: the date a direct GetRole reports, or none').toBe(
    instant(used.direct),
  );
});

test('studio.iam-request-read-a-role', async ({ ctx, studio }) => {
  const { port, prefix, seed } = seeded(ctx, 'rq-roleread');
  const api = await iamApi(studio);
  const format = await iamFormat(studio);
  const full = `${prefix}-full`;
  const plain = `${prefix}-plain`;
  const made = await seed.policy(`${prefix}-made`);
  await seed.role(full, {
    path: `/${prefix}/`,
    description: `Read by ${prefix}`,
    maxSessionDuration: 7200,
    tags: [{ key: 'Purpose', value: prefix }],
    boundary: READ_ONLY_ACCESS,
  });
  await seed.attach(full, LAMBDA_BASIC);
  await seed.attach(full, made);
  await seed.inline(full, `${prefix}-inline`);
  await seed.role(plain);

  const direct = await getRoleDirect(ctx, port, full);
  const read = await api.getRole(studio.endpoint, full, studio.signal);
  if (read.kind !== 'found') throw new Error(`getRole of ${full}: ${read.kind}`);
  expect(
    {
      arn: read.role.arn,
      created: instant(read.role.createDate),
      path: read.role.path,
      description: read.role.description,
      duration: read.role.maxSessionDuration,
      tags: read.role.tags,
      boundary: read.role.permissionsBoundary,
    },
    'getRole of the first: what a direct GetRole reports',
  ).toEqual({
    arn: direct.arn,
    created: instant(direct.createDate),
    path: direct.path,
    description: direct.description,
    duration: direct.maxSessionDuration,
    tags: direct.tags,
    boundary: direct.permissionsBoundaryArn,
  });
  const attached = await attachedPoliciesDirect(ctx, port, full);
  const inline = await inlinePolicyNamesDirect(ctx, port, full);
  expect(
    read.policies,
    'its policies: the attached in the direct order, then the inline names, both lists whole',
  ).toEqual({
    kind: 'read',
    items: [
      ...attached.map((policy) => ({
        kind: 'managed',
        name: policy.name,
        arn: policy.arn,
      })),
      ...inline.map((name) => ({ kind: 'inline', name })),
    ],
    truncated: false,
  });
  expect(attached.map((policy) => policy.arn).sort(), 'the two attached, directly').toEqual(
    [LAMBDA_BASIC, made].sort(),
  );
  expect(format.managedPolicyType(LAMBDA_BASIC), 'managedPolicyType of the AWS one').toBe('AWS managed');
  expect(format.managedPolicyType(made), 'managedPolicyType of the made one').toBe('Customer managed');

  const other = full.toUpperCase();
  expect(other, 'the name in the other letter case').not.toBe(full);
  const otherDirect = await getRoleAnswer(ctx, port, other);
  const otherRead = await api.getRole(studio.endpoint, other, studio.signal);
  if (otherDirect.ok) {
    expect(
      otherRead.kind === 'found' ? otherRead.role.name : otherRead.kind,
      'the other letter case: the name held',
    ).toBe(otherDirect.role.name);
  } else {
    expect(otherRead.kind, 'the other letter case, refused directly: not found').toBe('not-found');
  }

  const plainRead = await api.getRole(studio.endpoint, plain, studio.signal);
  if (plainRead.kind !== 'found') throw new Error(`getRole of ${plain}: ${plainRead.kind}`);
  expect(plainRead.role.description ?? '', 'the plain role: no description').toBe('');
  expect(plainRead.role.permissionsBoundary, 'no boundary').toBeUndefined();
  expect(plainRead.policies, 'no policy').toEqual({
    kind: 'read',
    items: [],
    truncated: false,
  });

  expect(await api.getRole(studio.endpoint, `${prefix}-none`, studio.signal), 'a name not held: not found').toEqual({
    kind: 'not-found',
  });
});

test('studio.iam-request-caller-account', async ({ ctx, studio }) => {
  const api = await iamApi(studio);
  const caller = await callerUserDirect(ctx, ctx.emulatorPort);
  expect(await api.getCallerAccount(studio.endpoint, studio.signal), "the account of a direct GetUser's ARN").toBe(
    caller.account,
  );
});

test('studio.iam-request-create-a-role', async ({ ctx, studio }) => {
  const { port, prefix, seed } = seeded(ctx, 'rq-rolemake');
  const api = await iamApi(studio);
  const madeName = `${prefix}-made`;
  const made = await seed.policy(madeName);
  const trust = JSON.stringify(LAMBDA_TRUST, null, 2);

  const bare = `${prefix}-bare`;
  seed.adopt(bare);
  const created = await api.createRole(studio.endpoint, { name: bare, trustPolicy: trust }, studio.signal);
  expect(created, 'a name and a trust policy alone: created, nothing to attach').toEqual({
    name: bare,
    attachFailures: [],
  });
  const bareDirect = await getRoleDirect(ctx, port, bare);
  expect(bareDirect.trustPolicy, 'the trust policy the emulator reports, as JSON').toEqual(LAMBDA_TRUST);
  expect(bareDirect.description ?? '', 'and no description').toBe('');

  const whole = `${prefix}-whole`;
  seed.adopt(whole);
  const tags = [{ key: 'Purpose', value: prefix }];
  const second = await api.createRole(
    studio.endpoint,
    {
      name: whole,
      trustPolicy: trust,
      description: `Made by ${prefix}`,
      tags,
      policies: [
        { name: LAMBDA_BASIC_NAME, arn: LAMBDA_BASIC },
        { name: madeName, arn: made },
      ],
    },
    studio.signal,
  );
  expect(second.attachFailures, 'a description, a tag and two policies: none failed to attach').toEqual([]);
  const wholeDirect = await getRoleDirect(ctx, port, whole);
  expect(
    { description: wholeDirect.description, tags: wholeDirect.tags },
    'the description and the tag the emulator reports',
  ).toEqual({ description: `Made by ${prefix}`, tags });
  expect(
    (await attachedPoliciesDirect(ctx, port, whole)).map((policy) => policy.arn).sort(),
    'both policies attached, directly',
  ).toEqual([LAMBDA_BASIC, made].sort());

  const failure = await failureOf(
    'createRole of a name already held',
    api.createRole(studio.endpoint, { name: bare, trustPolicy: trust }, studio.signal),
  );
  const refused = await iamAnswer(ctx, port, 'CreateRole', createRoleParams(bare), 'of a name already held');
  if (refused.ok) throw new EnvError(`a direct CreateRole of ${bare}, already held, was accepted`);
  expect(
    { kind: failure.kind, code: failure.code },
    'the first name again: a failure of kind other with the code of the same CreateRole asked directly',
  ).toEqual({
    kind: 'other',
    code: refused.code,
  });
  expect(
    (await roleNamesDirect(ctx, port)).filter((name) => name === bare),
    'a direct ListRoles holds the name once',
  ).toEqual([bare]);
});

test('studio.iam-request-update-a-role', async ({ ctx, studio }) => {
  const { port, prefix, seed } = seeded(ctx, 'rq-roleupd');
  const api = await iamApi(studio);
  const name = `${prefix}-r`;
  await seed.role(name);
  const read = (await getRoleDirect(ctx, port, name)).maxSessionDuration;
  if (read === null) throw new EnvError(`a direct GetRole of ${name} reports no session duration`);

  const description = `Changed by ${prefix}`;
  await api.updateRole(studio.endpoint, { name, description, maxSessionDuration: read }, read, studio.signal);
  const first = await getRoleDirect(ctx, port, name);
  expect(
    { description: first.description, duration: first.maxSessionDuration },
    'a description and the duration as read: the description, and the same duration',
  ).toEqual({ description, duration: read });

  const longer = read === 7200 ? 10_800 : 7200;
  await api.updateRole(studio.endpoint, { name, description, maxSessionDuration: longer }, read, studio.signal);
  expect((await getRoleDirect(ctx, port, name)).maxSessionDuration, 'a new duration: the emulator reports it').toBe(
    longer,
  );

  await api.updateRole(studio.endpoint, { name, description: '', maxSessionDuration: longer }, longer, studio.signal);
  const emptied = await api.getRole(studio.endpoint, name, studio.signal);
  if (emptied.kind !== 'found') throw new Error(`getRole of ${name}: ${emptied.kind}`);
  expect(emptied.role.description ?? '', 'an empty description: getRole gives none').toBe('');
});

test('studio.iam-request-delete-roles', async ({ ctx, studio }) => {
  const { port, prefix, seed } = seeded(ctx, 'rq-roledel');
  const api = await iamApi(studio);
  const one = await seed.role(`${prefix}-one`);
  const two = await seed.role(`${prefix}-two`);
  const made = await seed.policy(`${prefix}-made`);
  const laden = await seed.role(`${prefix}-laden`);
  await seed.attach(laden.name, LAMBDA_BASIC);
  await seed.attach(laden.name, made);
  await seed.inline(laden.name, `${prefix}-inline`);
  const profile = `${prefix}-profile`;
  await seed.profile(profile);
  await seed.addToProfile(profile, laden.name);
  const linked = await seed.role(`${prefix}-linked`, {
    path: `${SERVICE_ROLE_PATH}${prefix}/`,
  });
  const gone = await seed.role(`${prefix}-gone`);
  await seed.remove(gone.name);
  const held = await seed.role(`${prefix}-held`);
  const holds = async (name: string) => (await roleNamesDirect(ctx, port)).includes(name);
  const asGiven = (role: { name: string; path: string }) => ({
    name: role.name,
    path: role.path,
  });

  expect(
    await api.deleteRoles(studio.endpoint, [asGiven(one), asGiven(two)], studio.signal),
    'the two plain roles: both deleted',
  ).toEqual({ deleted: [one.name, two.name], failed: [] });
  expect([await holds(one.name), await holds(two.name)], 'a direct ListRoles holds neither').toEqual([false, false]);
  seed.forget(one.name);
  seed.forget(two.name);

  expect(
    await api.deleteRoles(studio.endpoint, [asGiven(laden)], studio.signal),
    'the role with policies and a profile: deleted',
  ).toEqual({ deleted: [laden.name], failed: [] });
  expect(await holds(laden.name), 'a direct ListRoles holds it no more').toBe(false);
  seed.forget(laden.name);
  expect(
    (await getInstanceProfileDirect(ctx, port, profile)).roles,
    'the instance profile is still there, with no role',
  ).toEqual([]);
  expect((await getPolicyAnswer(ctx, port, made)).ok, 'and so is the customer managed policy').toBe(true);

  expect(
    await api.deleteRoles(studio.endpoint, [asGiven(linked)], studio.signal),
    'the service-linked role, with its path: deleted',
  ).toEqual({ deleted: [linked.name], failed: [] });
  const linkedGone = await waitFor(GONE_BOUND_MS, async () => ((await holds(linked.name)) ? undefined : true));
  expect(linkedGone, 'the emulator reports no such role').toBe(true);
  seed.forget(linked.name);

  const mixed = await api.deleteRoles(studio.endpoint, [asGiven(gone), asGiven(held)], studio.signal);
  expect(mixed.deleted, 'a role deleted before the call and a held one: the held one deleted').toEqual([held.name]);
  expect(
    mixed.failed.map((each) => each.name),
    'the gone one failed',
  ).toEqual([gone.name]);
  expect(mixed.failed[0]?.failure.kind ?? '', 'with a failure').not.toBe('');
  expect(await holds(held.name), 'a direct ListRoles holds the held one no more').toBe(false);
  seed.forget(held.name);
});

test('studio.iam-request-role-permissions', async ({ ctx, studio }) => {
  const { port, prefix, seed } = seeded(ctx, 'rq-roleperm');
  const api = await iamApi(studio);
  const role = `${prefix}-r`;
  await seed.role(role);
  const first = {
    name: `${prefix}-pa`,
    arn: await seed.policy(`${prefix}-pa`),
  };
  const second = {
    name: `${prefix}-pb`,
    arn: await seed.policy(`${prefix}-pb`),
  };
  const attachedArns = async () => (await attachedPoliciesDirect(ctx, port, role)).map((policy) => policy.arn).sort();

  expect(
    await api.attachRolePolicies(studio.endpoint, role, [first, second], studio.signal),
    'attachRolePolicies of the two: both attached',
  ).toEqual({ attached: [first, second] });
  expect(await attachedArns(), 'the emulator reports both attached').toEqual([first.arn, second.arn].sort());

  await api.detachRolePolicy(studio.endpoint, role, first.arn, studio.signal);
  expect(await attachedArns(), 'detachRolePolicy of one: the other alone attached').toEqual([second.arn]);
  expect((await getPolicyAnswer(ctx, port, first.arn)).ok, 'the emulator still holds the detached policy').toBe(true);

  const inline = `${prefix}-inline`;
  await api.putRolePolicy(studio.endpoint, role, inline, DOC_A, studio.signal);
  expect(
    await api.getRolePolicyDocument(studio.endpoint, role, inline, studio.signal),
    "putRolePolicy: getRolePolicyDocument gives the document's text as sent",
  ).toEqual({ kind: 'found', text: DOC_A });
  expect(await inlinePolicyNamesDirect(ctx, port, role), 'the emulator reports the inline policy').toEqual([inline]);
  await api.putRolePolicy(studio.endpoint, role, inline, DOC_B, studio.signal);
  expect(
    await api.getRolePolicyDocument(studio.endpoint, role, inline, studio.signal),
    'putRolePolicy of the same name with a second document: the second text',
  ).toEqual({ kind: 'found', text: DOC_B });

  expect(
    await api.getRolePolicyDocument(studio.endpoint, role, `${prefix}-none`, studio.signal),
    'a policy name not held: not found',
  ).toEqual({ kind: 'not-found' });

  await api.deleteRolePolicy(studio.endpoint, role, inline, studio.signal);
  expect(await inlinePolicyNamesDirect(ctx, port, role), 'deleteRolePolicy: no inline policy of the role').toEqual([]);
});

test('studio.iam-request-update-a-trust-policy', async ({ ctx, studio }) => {
  const { port, prefix, seed } = seeded(ctx, 'rq-roletrust');
  const api = await iamApi(studio);
  const format = await iamFormat(studio);
  const role = `${prefix}-r`;
  const one = `${prefix}-one`;
  const two = `${prefix}-two`;
  await seed.role(role, { trust: serviceTrust(`${one}.amazonaws.com`) });
  const document = {
    Version: '2012-10-17',
    Statement: [
      {
        Effect: 'Allow',
        Principal: {
          Service: [`${one}.amazonaws.com`, `${two}.amazonaws.com`],
        },
        Action: 'sts:AssumeRole',
      },
    ],
  };

  await api.updateTrustPolicy(studio.endpoint, role, JSON.stringify(document, null, 2), studio.signal);
  expect((await getRoleDirect(ctx, port, role)).trustPolicy, 'the trust policy the emulator reports, as JSON').toEqual(
    document,
  );
  const read = await api.getRole(studio.endpoint, role, studio.signal);
  if (read.kind !== 'found') throw new Error(`getRole of ${role}: ${read.kind}`);
  const entities = format.trustedEntitiesText(read.role.trustPolicy, read.role.path);
  expect(entities, 'the trusted entities of the document getRole gives name the first service').toContain(one);
  expect(entities, 'and the second').toContain(two);
});

// Issue 680 (test-criteria/iam.md): the path and the tags the wizard's last step gives.
test('studio.iam-request-create-a-role-with-a-path', async ({ ctx, studio }) => {
  const { port, prefix, seed } = seeded(ctx, 'rq-rolepath');
  const api = await iamApi(studio);
  const trust = JSON.stringify(LAMBDA_TRUST, null, 2);
  const byKey = (tags: { key: string; value: string }[]) => [...tags].sort((a, b) => (a.key < b.key ? -1 : 1));

  const name = `${prefix}-pathed`;
  const path = `/${prefix}/teams/`;
  const tags = [
    { key: 'Purpose', value: prefix },
    { key: 'Stage', value: 'local' },
  ];
  seed.adopt(name);
  const created = await api.createRole(studio.endpoint, { name, trustPolicy: trust, path, tags }, studio.signal);
  expect(created, 'a path and two tags: created, nothing to attach').toEqual({ name, attachFailures: [] });
  const direct = await getRoleDirect(ctx, port, name);
  expect(direct.path, 'the path the emulator reports').toBe(path);
  expect(direct.arn, 'the ARN the emulator reports holds the path').toContain(`:role${path}${name}`);
  expect(byKey(direct.tags ?? []), 'and the tags').toEqual(byKey(tags));

  // A path the wizard's own check refuses, given here to hold how the failure is read.
  const refusedName = `${prefix}-refused`;
  const badPath = `/${prefix}/teams`;
  seed.adopt(refusedName);
  const refused = await iamAnswer(
    ctx,
    port,
    'CreateRole',
    { ...createRoleParams(refusedName), Path: badPath },
    'with a path that does not end in /',
  );
  if (refused.ok) throw new EnvError(`a direct CreateRole of ${refusedName} under ${badPath} was accepted`);
  const failure = await failureOf(
    'createRole with a path that does not end in /',
    api.createRole(studio.endpoint, { name: refusedName, trustPolicy: trust, path: badPath }, studio.signal),
  );
  expect(
    { kind: failure.kind, operation: failure.operation, code: failure.code, message: failure.message },
    'a failure of CreateRole with the code and the reason of the same request asked directly',
  ).toEqual({ kind: 'other', operation: 'CreateRole', code: refused.code, message: refused.message });
  expect(
    (await roleNamesDirect(ctx, port)).filter((held) => held === refusedName),
    'a direct ListRoles holds no role of that name',
  ).toEqual([]);

  const read = await api.getRole(studio.endpoint, name, studio.signal);
  if (read.kind !== 'found') throw new Error(`getRole of ${name}: ${read.kind}`);
  expect(
    { path: read.role.path, tags: byKey(read.role.tags) },
    'getRole: the path and the tags the page shows',
  ).toEqual({ path: direct.path, tags: byKey(direct.tags ?? []) });
});
