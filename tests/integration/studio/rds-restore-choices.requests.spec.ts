import { test, expect, ownEmulatorStudio, type StudioCode } from './support/request-check';
import { directEc2, directKms } from './support/aws-clients-general';
import { makeKey } from './support/form-choices';
import { Recovery, children, date, load, need, pages, texts, value, type PageMode } from './services/rds/recovery';
import { makeOption, placement } from './services/rds/groups';
import { RdsNetwork, defaultVpcId } from './services/rds/choices';
import { rds, rdsPrefix, parseXml, type Xml } from './services/rds/rds';
import { first } from './services/rds/rds-requests';

async function versions(g: Recovery) {
  const db = await g.take(await g.instance());
  const member = await g.take(await g.member(), g.prefix + '-aurora');
  return Promise.all(
    [db, member].map(async (row) => {
      const engine = need(row.engine),
        version = need(row.engineVersion);
      const info = need(
        first(await g.call('DescribeDBEngineVersions', { Engine: engine, EngineVersion: version }), 'DBEngineVersion'),
      );
      return {
        engine,
        version,
        storageType: row.storageType,
        metadata: {
          family: value(info, 'DBParameterGroupFamily'),
          major: value(info, 'MajorEngineVersion'),
          certificateIds: texts(info, 'SupportedCACertificateIdentifiers'),
        },
      };
    }),
  );
}
async function orderable(g: Recovery, studio: StudioCode, mode: PageMode, net: RdsNetwork) {
  const api = await load(studio, 'services/rds/db-restore-api');
  const group = placement(
    need(first(await g.call('DescribeDBSubnetGroups', { DBSubnetGroupName: net.subnetGroup }), 'DBSubnetGroup')),
  );
  for (const [i, { engine, version, storageType }] of (await versions(g)).entries()) {
    const rows = await pages(
      g,
      i === 0 ? mode : 'all',
      (m) => api.listRestoreOptions(studio.endpoint, engine, version, m, studio.signal),
      'DescribeOrderableDBInstanceOptions',
      'OrderableDBInstanceOptions',
      (rows) =>
        rows.map((x) => ({
          storageType: value(x, 'StorageType'),
          zones: children(x, 'AvailabilityZones').map((z) => value(z, 'Name')),
          networkTypes: texts(x, 'SupportedNetworkTypes'),
          multiAz: value(x, 'MultiAZCapable') === 'true',
        })),
      { Engine: engine, EngineVersion: version },
      100,
    );
    expect(rows.length).toBeGreaterThan(0);
    for (const selection of [undefined, group]) {
      const zones = [...new Set(rows.flatMap((x) => x.zones))].filter((z) => !selection || selection.zones.includes(z));
      const networks = [...new Set(rows.flatMap((x) => x.networkTypes))].filter(
        (t) => !selection || selection.networkTypes.includes(t),
      );
      expect(api.restoreZones(rows, selection)).toEqual(zones);
      expect(api.restoreNetworkTypes(rows, selection)).toEqual(networks);
      for (const name of new Set(rows.flatMap((x) => x.zones)))
        expect(api.fitsZone({ name }, zones)).toBe(zones.includes(name));
    }
    const catalogue = await g.all('DescribeOrderableDBInstanceOptions', 'OrderableDBInstanceOptions', {
      Engine: engine,
      EngineVersion: version,
      MaxRecords: '100',
    });
    const direct = (i === 0 && mode === 'first' ? catalogue.slice(0, 100) : catalogue).map((x) => ({
      storageType: value(x, 'StorageType'),
      multiAz: value(x, 'MultiAZCapable') === 'true',
    }));
    const capable = (options: typeof direct) =>
      options.some((x) => x.multiAz && (!storageType || x.storageType === storageType));
    expect(api.supportsMultiAz(rows, { storageType })).toBe(capable(direct));
    if (engine === 'postgres') {
      const different = direct.filter((x) => x.multiAz && x.storageType !== storageType);
      expect(different.length).toBeGreaterThan(0);
      const other = rows.filter((x) => x.multiAz && x.storageType !== storageType);
      expect(other).toHaveLength(different.length);
      expect(api.supportsMultiAz(other, { storageType })).toBe(capable(different));
    }
  }
}
async function ec2(g: Recovery, operation: string, list: string, params: Record<string, string> = {}) {
  const rows: Xml[] = [];
  let token: string | undefined;
  do {
    const result = await directEc2(g.ctx, g.port, operation, { ...params, ...(token ? { NextToken: token } : {}) });
    if ('error' in result) throw new Error(result.error);
    expect(result.status).toBe(200);
    const root = parseXml(result.body);
    rows.push(...children(root, list));
    token = value(root, 'nextToken');
  } while (token);
  return rows;
}
async function security(g: Recovery, studio: StudioCode, net: RdsNetwork, typed: string) {
  const { securityGroupChoices } = await load(studio, 'components/security-group-choices');
  for (const [i, vpcId] of [net.vpcId, await defaultVpcId(g.ctx, g.port)].entries()) {
    const matching = await net.group(net.prefix + '-needle' + i, vpcId);
    await net.group(net.prefix + '-other' + i, vpcId);
    const read = securityGroupChoices(studio.endpoint, vpcId);
    let token: string | undefined;
    const got = [];
    do {
      const page = await read.read(studio.endpoint, typed, token, studio.signal);
      got.push(...page.items);
      token = page.next;
    } while (token);
    const rows = await ec2(g, 'DescribeSecurityGroups', 'securityGroupInfo');
    const expected = rows
      .filter((x) => value(x, 'vpcId') === vpcId && value(x, 'groupName')?.includes(typed))
      .map((x) => ({
        id: value(x, 'groupId'),
        name: value(x, 'groupName'),
        vpcId,
        description: value(x, 'groupDescription'),
      }));
    expect(got.map((x) => x.id)).toContain(matching);
    expect(got).toEqual(expected);
  }
}
test('studio.rds-request-db-restore-version', async ({ ctx, studio }) => {
  const { endpoint: e, signal: s } = studio;
  const api = await load(studio, 'services/rds/db-restore-api');
  const g = new Recovery(ctx, 'batch29x');
  for (const { engine, version, metadata } of await versions(g))
    expect(await api.getRestoreVersion(e, engine, version, s)).toEqual(metadata);
});
test('studio.rds-request-db-restore-orderable', async ({ ctx, studio }) => {
  const net = await RdsNetwork.make(ctx, ctx.emulatorPort, rdsPrefix(ctx, 'network30x'), 130);
  const g = new Recovery(ctx, 'batch30x');
  await orderable(g, studio, 'first', net);
});
test('studio.rds-request-db-restore-orderable-next', async ({ ctx, studio }) => {
  const net = await RdsNetwork.make(ctx, ctx.emulatorPort, rdsPrefix(ctx, 'network31x'), 131);
  const g = new Recovery(ctx, 'batch31x');
  await orderable(g, studio, 'next', net);
});
test('studio.rds-request-db-restore-options', async ({ ctx, studio }) => {
  const { endpoint: e, signal: s } = studio;
  const api = await load(studio, 'services/rds/db-restore-api');
  const g = new Recovery(ctx, 'batch36x');
  await makeOption(g, g.prefix + '-match');
  await makeOption(g, g.prefix + '-old', 'postgres', '17');
  await makeOption(g, g.prefix + '-mysql', 'mysql', '8.0');
  for (const { engine, metadata } of await versions(g)) {
    const major = need(metadata.major);
    // The member engine may have no option group catalogue. Check that refusal against the same direct filters.
    if (engine === 'aurora-postgresql') {
      const direct = await rds(ctx, g.port, 'DescribeOptionGroups', {
        EngineName: engine,
        MajorEngineVersion: major,
        MaxRecords: '20',
      });
      if (direct.status !== 200) {
        expect(direct.status).toBeGreaterThanOrEqual(400);
        expect(direct.status).toBeLessThan(500);
        await expect(api.listRestoreOptionGroups(e, engine, major, undefined, s)).rejects.toMatchObject({
          failure: { code: need(direct.code) },
        });
        continue;
      }
    }
    const rows = await pages(
      g,
      'all',
      (m) => api.listRestoreOptionGroups(e, engine, major, m, s),
      'DescribeOptionGroups',
      'OptionGroupsList',
      (rows) =>
        rows.map((x) => ({
          name: value(x, 'OptionGroupName'),
          engine: value(x, 'EngineName'),
          major: value(x, 'MajorEngineVersion'),
          description: value(x, 'OptionGroupDescription'),
        })),
      { EngineName: engine, MajorEngineVersion: major },
    );
    for (const row of rows) {
      expect(row).toMatchObject({ engine, major });
      expect(api.fitsMajor(row, engine, major)).toBe(true);
    }
    if (engine === 'postgres') {
      expect(rows.map((x) => x.name)).toContain(g.prefix + '-match');
      const catalogue = await g.all('DescribeOptionGroups', 'OptionGroupsList');
      for (const suffix of ['-old', '-mysql']) {
        const name = g.prefix + suffix;
        const raw = need(catalogue.find((x) => value(x, 'OptionGroupName') === name));
        const incompatible = {
          name,
          engine: need(value(raw, 'EngineName')),
          major: need(value(raw, 'MajorEngineVersion')),
        };
        expect(incompatible.engine === engine && incompatible.major === major).toBe(false);
        expect(api.fitsMajor(incompatible, engine, major)).toBe(false);
      }
    }
  }
});
test('studio.rds-request-db-restore-certificates', async ({ ctx, studio }) => {
  const { endpoint: e, signal: s } = studio;
  const api = await load(studio, 'services/rds/db-restore-api');
  const g = new Recovery(ctx, 'batch37x');
  const rows = await pages(
    g,
    'all',
    (m) => api.listRestoreCertificates(e, m, s),
    'DescribeCertificates',
    'Certificates',
    (rows) =>
      rows.map((x) => ({
        id: value(x, 'CertificateIdentifier'),
        type: value(x, 'CertificateType'),
        validTill: date(value(x, 'ValidTill')),
      })),
  );
  for (const { metadata } of await versions(g))
    for (const row of rows) expect(api.fitsVersion(row, metadata)).toBe(metadata.certificateIds.includes(row.id));
});
test('studio.rds-request-db-restore-default-vpc', async ({ ctx, studio }) => {
  const { endpoint: e, signal: s } = studio;
  const api = await load(studio, 'services/rds/choices-api');
  const net = await RdsNetwork.make(ctx, ctx.emulatorPort, rdsPrefix(ctx, 'network38x'), 138);
  const g = new Recovery(ctx, 'batch38x');
  const id = await defaultVpcId(ctx, g.port);
  expect(id).not.toBe(net.vpcId);
  expect(await api.readDefaultVpcId(e, s)).toBe(id);
});
test('studio.rds-request-db-restore-security-choices', async ({ ctx, studio }) => {
  const net = await RdsNetwork.make(ctx, ctx.emulatorPort, rdsPrefix(ctx, 'network39x'), 139);
  const g = new Recovery(ctx, 'batch39x');
  await security(g, studio, net, '');
});
test('studio.rds-request-db-restore-security-name', async ({ ctx, studio }) => {
  const net = await RdsNetwork.make(ctx, ctx.emulatorPort, rdsPrefix(ctx, 'network40x'), 140);
  const g = new Recovery(ctx, 'batch40x');
  await security(g, studio, net, 'needle');
});
test('studio.rds-request-db-restore-zones', async ({ ctx, studio }) => {
  const { endpoint: e, signal: s } = studio;
  const g = new Recovery(ctx, 'batch41x');
  await versions(g);
  const { listAvailabilityZoneDetails } = await load(studio, 'lib/ec2-availability-zones');
  const rows = await ec2(g, 'DescribeAvailabilityZones', 'availabilityZoneInfo');
  expect(rows.length).toBeGreaterThan(0);
  expect(await listAvailabilityZoneDetails(e, s)).toEqual(
    rows.map((x) => ({ name: value(x, 'zoneName'), id: value(x, 'zoneId'), state: value(x, 'zoneState') })),
  );
});
test('studio.rds-request-db-restore-keys', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  const { endpoint: e, signal: s } = studio;
  const g = new Recovery(ctx, 'batch42x', emulatorPort);
  const enabled = await makeKey(ctx, g.port, { alias: 'alias/' + g.prefix });
  const disabled = await makeKey(ctx, g.port, { description: g.prefix, disabled: true });
  const { kmsKeyChoices } = await load(studio, 'components/kms-key-choices');
  const source = kmsKeyChoices(e);
  let page = await source.read(e, '', undefined, s);
  const rows = [...page.items];
  while (page.next) {
    page = await (page.readNext?.(s) ?? source.read(e, '', page.next, s));
    rows.push(...page.items);
  }
  for (const { id } of [enabled, disabled]) {
    const direct = async (action: string) => {
      const answer = await directKms(ctx, g.port, action, { KeyId: id });
      if ('error' in answer) throw new Error(answer.error);
      expect(answer.status).toBe(200);
      return JSON.parse(answer.body);
    };
    const key = (await direct('DescribeKey')).KeyMetadata;
    const row = rows.find((x) => x.id === id);
    expect(!!row).toBe(key.KeyState === 'Enabled' && !!key.Arn);
    if (id === enabled.id) {
      const aliases = (await direct('ListAliases')).Aliases.map((x: { AliasName: string }) => x.AliasName);
      expect(row).toMatchObject({ id, arn: key.Arn, aliases });
      expect(source.optionOf(need(row))).toMatchObject({ value: key.Arn, label: aliases[0] });
    } else expect(row).toBeUndefined();
  }
});
test('studio.rds-request-subnet-group-vpcs', async ({ ctx, studio }) => {
  const { endpoint: e, signal: s } = studio;
  const net = await RdsNetwork.make(ctx, ctx.emulatorPort, rdsPrefix(ctx, 'network43x'), 143);
  const g = new Recovery(ctx, 'batch43x');
  const api = await load(studio, 'lib/ec2-network-choices');
  const second = await RdsNetwork.make(ctx, g.port, net.prefix + '-extra', 193);
  const rows = await ec2(g, 'DescribeVpcs', 'vpcSet');
  const got = [];
  let token: string | undefined;
  do {
    const page = await api.listVpcChoices(e, token, s);
    got.push(...page.choices);
    token = page.nextToken;
  } while (token);
  expect(got.map((x) => x.id)).toEqual(expect.arrayContaining([net.vpcId, second.vpcId]));
  expect(got).toEqual(
    rows.map((x) => ({
      id: value(x, 'vpcId'),
      cidr: value(x, 'cidrBlock'),
      isDefault: value(x, 'isDefault') === 'true',
      name: value(
        children(x, 'tagSet').find((t) => value(t, 'key') === 'Name'),
        'value',
      ),
    })),
  );
});
test('studio.rds-request-subnet-group-subnets', async ({ ctx, studio }) => {
  const { endpoint: e, signal: s } = studio;
  const net = await RdsNetwork.make(ctx, ctx.emulatorPort, rdsPrefix(ctx, 'network44x'), 144);
  const g = new Recovery(ctx, 'batch44x');
  const api = await load(studio, 'lib/ec2-network-choices');
  const second = await RdsNetwork.make(ctx, g.port, net.prefix + '-extra', 194);
  for (const vpcId of [net.vpcId, second.vpcId]) {
    const rows = await ec2(g, 'DescribeSubnets', 'subnetSet', { 'Filter.1.Name': 'vpc-id', 'Filter.1.Value.1': vpcId });
    const got = [];
    let token: string | undefined;
    do {
      const page = await api.listSubnetChoices(e, token, s, vpcId);
      got.push(...page.choices);
      token = page.nextToken;
    } while (token);
    expect(got.length).toBeGreaterThan(0);
    expect(got.map(({ id, cidr, vpcId, zone }) => ({ id, cidr, vpcId, zone }))).toEqual(
      rows.map((x) => ({
        id: value(x, 'subnetId'),
        cidr: value(x, 'cidrBlock'),
        vpcId,
        zone: value(x, 'availabilityZone'),
      })),
    );
  }
});
