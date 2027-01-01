import { expect } from '../../support/check';
import { type Check, pages, listing, refusal } from './check';
import type { Data } from './direct';

export async function role(w: Check, RoleName = w.name, service = 'athena.amazonaws.com') {
  const { Role } = await w.iam.createRole({
    RoleName,
    Description: 'Test ' + RoleName,
    AssumeRolePolicyDocument: JSON.stringify({
      Version: '2012-10-17',
      Statement: [{ Effect: 'Allow', Principal: { Service: service }, Action: 'sts:AssumeRole' }],
    }),
  });
  w.own(() => w.iam.deleteRole({ RoleName }));
  return Role!.Arn!;
}
export async function key(w: Check) {
  return (await w.kms.createKey({ Description: w.name })).KeyMetadata!;
}
export async function choices(w: Check, id: string) {
  const { a, name, e, s, api, load } = w;
  const shared = await api('api'),
    adv = await api('advanced/requests'),
    groups = await api('groups/requests'),
    loc = await api('results/location');
  const read = (fn: any) => (token?: string) => fn(e, { token, limit: 1 }, s);
  if (id === 'identity') {
    expect(await groups.getCallerIdentity(e, s)).toEqual({ account: await w.account() });
    expect(await groups.workGroupArn(e, name, s)).toBe(await w.arn());
    return;
  }
  if (id === 'groups') {
    await w.group();
    await w.group(name + 'other');
    await a.updateWorkGroup({ WorkGroup: name, State: 'DISABLED' });
    const all = await pages(read(shared.listWorkGroups), listing(a, 'listWorkGroups', 'WorkGroups'));
    for (const match of [undefined, name, name + 'gone']) {
      const expected = all.find((x) => x.Name === (match ?? 'primary'));
      expect(all.find((x) => shared.isScopeGroup(x, match))).toEqual(expected);
      expect(await shared.findScopeGroup(e, match, s)).toEqual(expected);
    }
    expect(groups.workGroupStatus(all.find((x) => x.Name === name).State)).toBe('disabled');
    return;
  }
  if (id === 'group-missing') {
    await w.group();
    await a.deleteWorkGroup({ WorkGroup: name });
    await refusal(w.detail(), () => shared.getWorkGroup(e, name, s));
    return;
  }
  if (id === 'group') {
    await w.bucket();
    const KmsKey = (await key(w)).Arn!,
      engine = (await a.listEngineVersions({})).EngineVersions![0]!.SelectedEngineVersion;
    await w.group(name, {
      Description: name,
      Configuration: {
        ...w.output,
        EnforceWorkGroupConfiguration: true,
        EngineVersion: { SelectedEngineVersion: engine },
        ManagedQueryResultsConfiguration: { Enabled: true, EncryptionConfiguration: { KmsKey } },
      },
    });
    for (const group of [name, 'primary']) {
      const got = await shared.getWorkGroup(e, group, s);
      expect(got).toEqual(await w.detail(group));
      expect(shared.isPrimaryWorkGroup(got.Name)).toBe(group === 'primary');
      if (group === name) {
        expect(loc.locationDraft(got.Configuration.ResultConfiguration.OutputLocation)).toEqual({
          bucket: name,
          prefix: '',
        });
        expect(got.Configuration.ManagedQueryResultsConfiguration.EncryptionConfiguration.KmsKey).toBe(KmsKey);
      }
    }
    return;
  }
  if (id === 'catalogs' || id === 'databases') {
    const account = await w.account();
    for (const Name of [name, name + 'two'])
      await a.createDataCatalog({ Name, Type: 'GLUE', Parameters: { 'catalog-id': account } });
    const catalog = 'AwsDataCatalog';
    if (id === 'catalogs') {
      const all = await pages(
        (t) => shared.listDataCatalogs(e, { token: t, limit: 2 }, s),
        listing(a, 'listDataCatalogs', 'DataCatalogsSummary', {}, 2),
      );
      expect(all.map((x) => x.CatalogName)).toEqual(expect.arrayContaining([catalog, name]));
      for (const value of [catalog, name, name + 'absent']) {
        const target = all.find((x) => x.CatalogName === value);
        expect(all.find((x) => shared.isDataCatalog(x, value))).toEqual(target);
        expect(await shared.findDataCatalog(e, value, s)).toEqual(target);
      }
    } else {
      await w.database();
      await w.database(name + 'two');
      for (const parent of [catalog, name]) {
        async function underParent(read: () => Promise<any>) {
          const start = w.bodies('ListDatabases').length;
          const answer = await read();
          const calls = w.bodies('ListDatabases').slice(start);
          expect(calls.length).toBeGreaterThan(0);
          for (const call of calls) expect(call.CatalogName).toBe(parent);
          return answer;
        }
        const all = await pages(
          (t) => underParent(() => shared.listDatabases(e, parent, { token: t, limit: 1 }, s)),
          listing(a, 'listDatabases', 'DatabaseList', { CatalogName: parent }),
        );
        expect(all.map((x) => x.Name)).toContain(name);
        for (const value of [name, name + 'absent']) {
          const target = all.find((x) => x.Name === value);
          expect(all.find((x) => shared.isDatabase(x, value))).toEqual(target);
          expect(await underParent(() => shared.findDatabase(e, parent, value, s))).toEqual(target);
        }
      }
    }
    return;
  }
  if (id === 'engines' || id === 'instances') {
    const engine = id === 'engines',
      fn = engine ? 'listEngineVersions' : 'listInstances',
      field = engine ? 'SelectedEngineVersion' : 'InstanceArn';
    const all = await pages(read(adv[fn]), listing(engine ? a : w.sso, fn, engine ? 'EngineVersions' : 'Instances'));
    expect(all.length).toBeGreaterThan(0);
    for (const item of all)
      expect(all.filter((x) => (engine ? adv.isEngineVersion : adv.isInstance)(x, item[field]))).toEqual([item]);
    return;
  }
  if (id === 'sizes') {
    const all = await pages(
      read(adv.listApplicationDPUSizes),
      listing(a, 'listApplicationDPUSizes', 'ApplicationDPUSizes'),
    );
    for (const part of ['coordinator', 'worker']) {
      const expected = all
        .filter((x) => (part === 'worker' ? /worker/i : /coo?rdinator/i).test(x.ApplicationRuntimeId))
        .flatMap((x) => x.SupportedDPUSizes.map((size: number) => ({ runtime: x.ApplicationRuntimeId, size })));
      expect(expected.length).toBeGreaterThan(0);
      expect(adv.sizesOf(part, all)).toEqual(expected);
      for (const item of expected) expect(adv.isSize(item, String(item.size))).toBe(true);
    }
    return;
  }
  if (id === 'buckets') {
    await w.bucket();
    await w.bucket(name + 'two');
    const b = await load('components/bucket-list');
    const all = await pages(
      async (token) => {
        const p = await b.listBuckets(e, { pageSize: 1, token }, s);
        return { items: p.buckets, next: p.nextToken };
      },
      async (ContinuationToken) => {
        const p = await w.s3.listBuckets({ MaxBuckets: 1, ContinuationToken });
        return {
          items: p.Buckets?.map((x) => ({
            name: x.Name,
            creationDate: x.CreationDate,
            arn: x.BucketArn,
            region: x.BucketRegion,
          })),
          next: p.ContinuationToken,
        };
      },
    );
    expect(
      all.filter((x) => loc.isLocationBucket(x, loc.locationDraft(w.location + 'prefix'))).map((x) => x.name),
    ).toEqual([name]);
    return;
  }
  if (id === 'roles') {
    const arn = await role(w, name, 'lambda.amazonaws.com');
    for (let i = 0; i < 50; i++) await role(w, name + i);
    const source = (await load('components/role-choices')).roleChoices(e, () => ({}));
    const all = await pages(
      (t) => source.read(e, '', t, s),
      async (Marker) => {
        const p = await w.iam.listRoles({ MaxItems: 50, Marker });
        return {
          items: p.Roles?.map((x) => ({ name: x.RoleName, arn: x.Arn, description: x.Description })),
          next: p.Marker,
        };
      },
      (actual, expected) =>
        expect(actual.map(({ name, arn, description }) => ({ name, arn, description }))).toEqual(expected),
    );
    expect(all.filter((x) => adv.isRole(x, arn)).map((x) => x.name)).toEqual([name]);
    return;
  }
  if (id === 'logs') {
    for (let i = 0; i < 26; i++) await w.logs.createLogGroup({ logGroupName: name + i });
    const logs = await load('lib/log-choices-api');
    const all = await pages(
      (t) => logs.listLogGroups(e, '', t, s),
      async (nextToken) => {
        const p = await w.logs.describeLogGroups({ limit: 25, nextToken });
        return { items: p.logGroups, next: p.nextToken };
      },
    );
    expect(all.filter((x) => adv.isLogGroup(x, name + '0')).map((x) => x.logGroupName)).toEqual([name + '0']);
    return;
  }
  expect(id).toBe('keys');
  const k = await key(w),
    alias = 'alias/' + name;
  await w.kms.createAlias({ AliasName: alias, TargetKeyId: k.KeyId! });
  await w.kms.disableKey({ KeyId: (await key(w)).KeyId! });
  // Discover the default page boundary on this isolated emulator without overriding the source's limit.
  for (let batch = 0; batch < 128 && !(await w.kms.listKeys({})).NextMarker; batch++) {
    await Promise.all(Array.from({ length: 8 }, () => key(w)));
  }
  const source = (await load('components/kms-key-choices')).kmsKeyChoices(e, { references: 'key' });
  const { matchesKmsKeyReference } = await load('components/kms-key-reference');
  const aliases = (await w.kms.listAliases({})).Aliases!;
  let previous: Data | undefined;
  const all = await pages(
    async () => {
      previous = await (previous ? previous.readNext(s) : source.read(e, '', undefined, s));
      if (!previous) throw new Error('Missing KMS key page');
      return previous;
    },
    async (Marker) => {
      const list = await w.kms.listKeys({ Marker });
      if (Marker === undefined) expect(list.NextMarker).toBeTruthy();
      const items = await Promise.all(
        list.Keys!.map(async ({ KeyId }) => {
          const m = (await w.kms.describeKey({ KeyId: KeyId! })).KeyMetadata!;
          return {
            id: KeyId,
            arn: m.Arn,
            usage: m.KeyUsage,
            state: m.KeyState,
            aliases: aliases.filter((x) => x.TargetKeyId === KeyId).map((x) => x.AliasName),
          };
        }),
      );
      return { items, next: list.NextMarker };
    },
    (actual, expected) =>
      expect(actual.map(({ id, arn, usage, state, aliases }) => ({ id, arn, usage, state, aliases }))).toEqual(
        expected,
      ),
  );
  for (const ref of [k.KeyId, k.Arn, alias, aliases.find((x) => x.AliasName === alias)!.AliasArn])
    expect(all.filter((x) => matchesKmsKeyReference(x, ref)).map((x) => x.id)).toEqual([k.KeyId]);
  for (const op of ['ListKeys', 'ListAliases', 'DescribeKey']) expect(w.bodies(op).length).toBeGreaterThan(0);
}
