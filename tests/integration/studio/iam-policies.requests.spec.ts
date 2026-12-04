// Request checks of IAM's managed policies (issue 740, test-criteria.md, "Request scenarios of IAM"): the request
// functions of `api.ts` a policy's screens call, each with the input its caller gives it, and the emulator asked
// directly what it holds. What the emulator reports (an order, a date, a default) is read from it in the run.
//
// Issue 749 (its test-criteria/iam.md; requirement C2, R2.2): aws-emulator 1.0.1036 returns some AWS managed policy
// versions with no `Document`. `studio.iam-request-read-a-policy` no longer reads the first AWS managed policy's
// document as JSON; it compares Studio's reading of an AWS managed policy with a document, and of one without, each
// against a direct `GetPolicyVersion` in the run, and names no policy.

import { EnvError } from './support/check';
import { expect, test } from './support/request-check';
import {
  groupIsHeld,
  groupPoliciesDirect,
  iamApi,
  iamFormat,
  instant,
  type StudioCursor,
  policiesDirect,
  policyPathAndTagsDirect,
  seeded,
  userIsHeld,
  userPoliciesDirect,
} from './services/iam/iam-requests';
import {
  attachedPoliciesDirect,
  DOC_A,
  DOC_B,
  getRoleAnswer,
  policiesPageDirect,
  policyDefaultTextDirect,
  policyDirect,
  policyEntitiesDirect,
  policyVersionDocumentDirect,
  policyVersionsDirect,
  policyVersionTextDirect,
} from './services/iam/iam';

test('studio.iam-request-list-policies', async ({ ctx, studio }) => {
  test.setTimeout(300_000);
  const { port, prefix, seed } = seeded(ctx, 'rq-pollist');
  const api = await iamApi(studio);
  const attachedName = `${prefix}-pa`;
  const freeName = `${prefix}-pb`;
  const attached = await seed.policy(attachedName);
  const free = await seed.policy(freeName);
  const role = `${prefix}-r`;
  await seed.role(role);
  await seed.attach(role, attached);

  const local = await api.listPolicies(studio.endpoint, { pageSize: 20, filter: prefix }, studio.signal, 'Local');
  const direct = (await policiesDirect(ctx, port, 'Local')).filter((policy) => policy.name.includes(prefix));
  expect(
    local.policies.map((policy) => ({
      name: policy.name,
      arn: policy.arn,
      type: policy.type,
      attachments: policy.attachmentCount,
      updated: instant(policy.updateDate),
    })),
    'the scope Local with the prefix: the two, each customer managed, with the date of a direct ListPolicies',
  ).toEqual(
    direct.map((policy) => ({
      name: policy.name,
      arn: policy.arn,
      type: 'Customer managed',
      attachments: policy.attachmentCount,
      updated: instant(policy.updateDate),
    })),
  );
  expect(direct.map((policy) => policy.arn).sort(), 'the two of the Given, directly').toEqual([attached, free].sort());
  expect(
    local.policies.find((policy) => policy.arn === attached)?.attachmentCount,
    'the attached one counted once',
  ).toBe(1);
  expect(local.next, 'and no cursor').toBeUndefined();

  const size = 10;
  const firstDirect = await policiesPageDirect(ctx, port, 'AWS', size);
  if (firstDirect.marker === null) throw new EnvError('a direct ListPolicies of the scope AWS, 10 a page, is one page');
  const first = await api.listPolicies(studio.endpoint, { pageSize: size }, studio.signal, 'AWS');
  expect(
    first.policies.map((policy) => policy.name),
    'the scope AWS, 10 a page: the names of a direct ListPolicies of that scope and size',
  ).toEqual(firstDirect.names);
  expect(first.next, 'the first page gives a cursor').toBeDefined();
  const second = await api.listPolicies(
    studio.endpoint,
    {
      pageSize: size,
      ...(first.next === undefined ? {} : { from: first.next }),
    },
    studio.signal,
    'AWS',
  );
  expect(
    second.policies.map((policy) => policy.name),
    'with the cursor it gave: the names of the direct page at the marker',
  ).toEqual((await policiesPageDirect(ctx, port, 'AWS', size, firstDirect.marker)).names);
  expect(
    [...new Set([...first.policies, ...second.policies].map((policy) => policy.type))],
    'every one AWS managed',
  ).toEqual(['AWS managed']);

  expect(
    await api.listPolicies(studio.endpoint, { pageSize: 20, filter: prefix }, studio.signal, 'AWS'),
    'the scope AWS with the prefix: none',
  ).toEqual({ policies: [] });

  const mine = await api.listPolicies(studio.endpoint, { pageSize: 20, filter: attachedName }, studio.signal, 'All');
  expect(
    mine.policies.map((policy) => policy.arn),
    'the scope All, the name of a made policy: that policy',
  ).toEqual([attached]);
  const theirs = first.policies[0];
  if (theirs === undefined) throw new EnvError('the first page of the scope AWS holds no policy');
  const found = await api.listPolicies(studio.endpoint, { pageSize: 20, filter: theirs.name }, studio.signal, 'All');
  expect(
    found.policies.map((policy) => policy.arn),
    'the scope All, the name of a policy of the scope AWS: that policy',
  ).toContain(theirs.arn);
  for (const policy of found.policies) {
    expect(policy.name.toLowerCase(), `${policy.name}: a listed name holds the filter`).toContain(theirs.name.toLowerCase());
  }
});

test('studio.iam-request-read-a-policy', async ({ ctx, studio }) => {
  test.setTimeout(300_000);
  const { port, prefix, seed } = seeded(ctx, 'rq-polread');
  const api = await iamApi(studio);
  const format = await iamFormat(studio);
  const name = `${prefix}-p`;
  const description = `Read by ${prefix}`;
  const arn = await seed.policy(name, DOC_A, description);
  const later = await seed.version(arn, DOC_B, true);
  const role = `${prefix}-r`;
  const user = `${prefix}-u`;
  const group = `${prefix}-g`;
  await seed.role(role);
  await seed.user(user);
  await seed.group(group);
  await seed.attach(role, arn);
  await seed.attachUser(user, arn);
  await seed.attachGroup(group, arn);

  const versions = await policyVersionsDirect(ctx, port, arn);
  const read = await api.getPolicy(studio.endpoint, arn, studio.signal);
  if (read.kind !== 'found') throw new Error(`getPolicy of ${arn}: ${read.kind}`);
  expect(
    {
      name: read.policy.name,
      description: read.policy.description,
      type: read.policy.type,
    },
    'getPolicy: the name, the description and the type',
  ).toEqual({ name, description, type: 'Customer managed' });
  if (read.versions.kind !== 'read') throw new Error(`the versions of getPolicy: ${read.versions.kind}`);
  expect(
    read.versions.items.map((version) => ({
      id: version.id,
      isDefault: version.isDefault,
    })),
    'its versions as a direct ListPolicyVersions reports them, the default marked as the emulator reports it',
  ).toEqual(versions);
  expect(
    read.versions.items.filter((version) => version.isDefault).map((version) => version.id),
    'and only that one',
  ).toEqual([later]);
  if (read.entities.kind !== 'read') throw new Error(`the entities of getPolicy: ${read.entities.kind}`);
  const entities = await policyEntitiesDirect(ctx, port, arn);
  expect(
    { roles: entities.roles, users: entities.users, groups: entities.groups },
    'the role, the user and the group, directly',
  ).toEqual({ roles: [role], users: [user], groups: [group] });
  expect(
    [...read.entities.items].sort((a, b) => a.kind.localeCompare(b.kind)),
    'what it is attached to, each with its kind',
  ).toEqual([
    { kind: 'group', name: group },
    { kind: 'role', name: role },
    { kind: 'user', name: user },
  ]);

  expect(format.policyNameOfArn(arn), 'policyNameOfArn of the ARN').toBe(name);

  expect(
    await api.getPolicyDocument(studio.endpoint, arn, undefined, studio.signal),
    "getPolicyDocument with no version: the default version's text as sent, its ID, marked the default",
  ).toEqual({ kind: 'found', text: DOC_B, versionId: later, isDefault: true });
  const earlier = versions.find((version) => !version.isDefault)?.id;
  if (earlier === undefined) throw new EnvError(`a direct ListPolicyVersions of ${arn} holds one version`);
  expect(
    await api.getPolicyDocument(studio.endpoint, arn, earlier, studio.signal),
    "with the other version's ID: that text, not the default",
  ).toEqual({
    kind: 'found',
    text: DOC_A,
    versionId: earlier,
    isDefault: false,
  });

  // An ARN not held, made from the held policy's own; the emulator, asked directly, lists no policy of it.
  const none = `${arn}-none`;
  if ((await policiesDirect(ctx, port, 'Local')).some((policy) => policy.arn === none)) {
    throw new EnvError(`the emulator holds a policy ${none}`);
  }
  expect(await api.getPolicy(studio.endpoint, none, studio.signal), 'getPolicy of an ARN not held: not found').toEqual({
    kind: 'not-found',
  });
  expect(
    await api.getPolicyDocument(studio.endpoint, none, undefined, studio.signal),
    'getPolicyDocument of an ARN not held: not found',
  ).toEqual({ kind: 'not-found' });

  // The AWS managed policies the emulator holds, 10 a page: the first whose default version a direct
  // `GetPolicyVersion` reports with a document, and the first it reports without one. The default version's ID is
  // the one a direct `GetPolicy` reports.
  let withDocument: { arn: string; versionId: string; text: string } | undefined;
  let withoutDocument: { arn: string; versionId: string } | undefined;
  let from: StudioCursor | undefined;
  for (let page = 0; withDocument === undefined || withoutDocument === undefined; page++) {
    if (page === 400) throw new Error('listPolicies of the scope AWS gave a cursor for 400 pages');
    const listed = await api.listPolicies(
      studio.endpoint,
      { pageSize: 10, ...(from === undefined ? {} : { from }) },
      studio.signal,
      'AWS',
    );
    for (const policy of listed.policies) {
      const versionId = (await policyDirect(ctx, port, policy.arn)).defaultVersionId;
      const text = await policyVersionDocumentDirect(ctx, port, policy.arn, versionId);
      if (text === null) withoutDocument ??= { arn: policy.arn, versionId };
      else withDocument ??= { arn: policy.arn, versionId, text };
      if (withDocument !== undefined && withoutDocument !== undefined) break;
    }
    if (listed.next === undefined) break;
    from = listed.next;
  }
  if (withDocument === undefined) {
    throw new EnvError('the emulator returned no document for the default version of any AWS managed policy');
  }
  expect(
    await api.getPolicyDocument(studio.endpoint, withDocument.arn, undefined, studio.signal),
    `getPolicyDocument of ${withDocument.arn}, no version: the text of a direct GetPolicyVersion of its default version, that ID, marked the default`,
  ).toEqual({ kind: 'found', text: withDocument.text, versionId: withDocument.versionId, isDefault: true });
  if (withoutDocument === undefined) {
    ctx.log(
      'not asserted: the no-document result. The emulator returned a document for the default version of every AWS managed policy',
    );
  } else {
    expect(
      await api.getPolicyDocument(studio.endpoint, withoutDocument.arn, undefined, studio.signal),
      `getPolicyDocument of ${withoutDocument.arn}, no version: no document, the default version's ID of a direct GetPolicy, marked the default`,
    ).toEqual({ kind: 'no-document', versionId: withoutDocument.versionId, isDefault: true });
  }
});

test('studio.iam-request-policy-versions', async ({ ctx, studio }) => {
  const { port, prefix, seed } = seeded(ctx, 'rq-polver');
  const api = await iamApi(studio);
  const description = `Made by ${prefix}`;

  const arn = await api.createPolicy(
    studio.endpoint,
    { name: `${prefix}-p`, description, document: DOC_A },
    studio.signal,
  );
  expect(arn, 'createPolicy gives an ARN').not.toBe('');
  seed.adoptPolicy(arn);
  expect((await policyDirect(ctx, port, arn)).description, 'the policy the emulator reports: the description').toBe(
    description,
  );
  expect(await policyDefaultTextDirect(ctx, port, arn), 'and the document as its default version').toBe(DOC_A);

  const bare = await api.createPolicy(studio.endpoint, { name: `${prefix}-bare`, document: DOC_A }, studio.signal);
  expect(bare, 'createPolicy with a name and a document alone gives an ARN').not.toBe('');
  seed.adoptPolicy(bare);
  expect((await policyDirect(ctx, port, bare)).description ?? '', 'and the emulator reports no description').toBe('');

  const first = (await policyDirect(ctx, port, arn)).defaultVersionId;
  const second = await api.createPolicyVersion(studio.endpoint, arn, DOC_B, studio.signal);
  expect((await policyDirect(ctx, port, arn)).defaultVersionId, 'createPolicyVersion: its ID is the default').toBe(
    second,
  );
  expect(second, 'a version other than the first').not.toBe(first);
  expect(await policyVersionTextDirect(ctx, port, arn, second), 'with that text').toBe(DOC_B);

  await api.setDefaultPolicyVersion(studio.endpoint, arn, first, studio.signal);
  expect(
    (await policyDirect(ctx, port, arn)).defaultVersionId,
    'setDefaultPolicyVersion of the first: the default',
  ).toBe(first);
  const read = await api.getPolicy(studio.endpoint, arn, studio.signal);
  if (read.kind !== 'found' || read.versions.kind !== 'read') throw new Error(`getPolicy of ${arn}: ${read.kind}`);
  expect(
    read.versions.items.filter((version) => version.isDefault).map((version) => version.id),
    'getPolicy marks it and no other',
  ).toEqual([first]);

  await api.deletePolicyVersion(studio.endpoint, arn, second, studio.signal);
  expect(
    (await policyVersionsDirect(ctx, port, arn)).map((version) => version.id),
    'deletePolicyVersion of the second: one version',
  ).toEqual([first]);
});

test('studio.iam-request-delete-a-policy', async ({ ctx, studio }) => {
  const { port, prefix, seed } = seeded(ctx, 'rq-poldel');
  const api = await iamApi(studio);
  const arn = await seed.policy(`${prefix}-p`);
  const free = await seed.policy(`${prefix}-free`);
  const role = `${prefix}-r`;
  const user = `${prefix}-u`;
  const group = `${prefix}-g`;
  await seed.role(role);
  await seed.user(user);
  await seed.group(group);
  await seed.attach(role, arn);
  await seed.attachUser(user, arn);
  await seed.attachGroup(group, arn);
  const held = async () => (await policiesDirect(ctx, port, 'Local')).map((policy) => policy.arn);

  expect(
    await api.deletePolicy(studio.endpoint, arn, studio.signal),
    'deletePolicy: its result names the role detached',
  ).toEqual({
    kind: 'deleted',
    detachedRoles: [role],
  });
  expect(await held(), 'the emulator reports no such policy').not.toContain(arn);
  expect(
    [(await getRoleAnswer(ctx, port, role)).ok, await userIsHeld(ctx, port, user), await groupIsHeld(ctx, port, group)],
    'and the role, the user and the group still',
  ).toEqual([true, true, true]);
  expect(
    [
      (await attachedPoliciesDirect(ctx, port, role)).map((policy) => policy.arn),
      await userPoliciesDirect(ctx, port, user),
      await groupPoliciesDirect(ctx, port, group),
    ],
    'none with it attached',
  ).toEqual([[], [], []]);

  expect(
    await api.deletePolicy(studio.endpoint, free, studio.signal),
    'deletePolicy of the policy attached to nothing',
  ).toEqual({
    kind: 'deleted',
    detachedRoles: [],
  });
  expect(await held(), 'the emulator reports no such policy').not.toContain(free);
});

// Issue 680 (test-criteria/iam.md): the path and the tags the create form gives.
test('studio.iam-request-create-a-policy-with-path-and-tags', async ({ ctx, studio }) => {
  const { port, prefix, seed } = seeded(ctx, 'rq-polpath');
  const api = await iamApi(studio);
  const byKey = (tags: { key: string; value: string }[]) => [...tags].sort((a, b) => (a.key < b.key ? -1 : 1));
  const name = `${prefix}-p`;
  const path = `/${prefix}/teams/`;
  const tags = [
    { key: 'Purpose', value: prefix },
    { key: 'Stage', value: 'local' },
  ];

  const arn = await api.createPolicy(studio.endpoint, { name, path, tags, document: DOC_A }, studio.signal);
  seed.adoptPolicy(arn);
  const direct = await policyPathAndTagsDirect(ctx, port, arn);
  expect(arn, "the result is the policy's ARN as the emulator reports it, which holds the path").toBe(direct.arn);
  expect(arn, 'which holds the path').toContain(`${path}${name}`);
  expect(
    { path: direct.path, tags: byKey(direct.tags) },
    'the path and the tags the emulator reports',
  ).toEqual({ path, tags: byKey(tags) });

  const read = await api.getPolicy(studio.endpoint, arn, studio.signal);
  if (read.kind !== 'found') throw new Error(`getPolicy of ${arn}: ${read.kind}`);
  expect(
    { path: read.policy.path, tags: byKey(read.policy.tags ?? []) },
    'getPolicy: the path and the tags the page shows',
  ).toEqual({ path: direct.path, tags: byKey(direct.tags) });
});
