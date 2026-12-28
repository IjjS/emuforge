import { test, expect, ownEmulatorStudio, type StudioCode } from './support/request-check';
import { makeKey } from './support/form-choices';
import { directKms } from './support/aws-clients-general';
import {
  Recovery,
  children,
  load,
  need,
  pairs,
  queryWrite,
  refused,
  value,
  texts,
  type snapshot,
} from './services/rds/recovery';
import { db, makeSubnet, makeGroup, makeOption } from './services/rds/groups';
import { RdsNetwork, ZONE_B } from './services/rds/choices';
import { rdsPrefix, restingInstance, instanceDirect, rds } from './services/rds/rds';
import { first } from './services/rds/rds-requests';

type Settings = import('../../../studio/src/providers/aws/area/services/rds/db-restore-api').RestoreSettings;
type Snapshot = ReturnType<typeof snapshot>;
const flags = {
  multiAz: 'MultiAZ',
  publiclyAccessible: 'PubliclyAccessible',
  customerOwnedIp: 'CustomerOwnedIpEnabled',
  iamAuthentication: 'IAMDatabaseAuthenticationEnabled',
  deletionProtection: 'DeletionProtection',
  copyTagsToSnapshot: 'CopyTagsToSnapshot',
};
async function restore(g: Recovery, studio: StudioCode, source: Snapshot, settings: Settings, suffix = 'new') {
  const { restoreDbSnapshot } = await load(studio, 'services/rds/db-restore-api');
  const id = g.prefix + '-' + suffix;
  const identifier = id.toUpperCase();
  const expected: Record<string, string> = { DBInstanceIdentifier: identifier, DBSnapshotIdentifier: source.id };
  const names = {
    ...flags,
    customerOwnedIp: 'EnableCustomerOwnedIp',
    iamAuthentication: 'EnableIAMDatabaseAuthentication',
    subnetGroupName: 'DBSubnetGroupName',
    availabilityZone: 'AvailabilityZone',
    networkType: 'NetworkType',
    parameterGroupName: 'DBParameterGroupName',
    optionGroupName: 'OptionGroupName',
    certificateId: 'CACertificateIdentifier',
    managePassword: 'ManageMasterUserPassword',
    secretKeyArn: 'MasterUserSecretKmsKeyId',
  };
  for (const key of Object.keys(names) as (keyof typeof names)[]) {
    if (settings[key] !== undefined) expected[names[key]] = String(settings[key]);
  }
  settings.securityGroupIds?.forEach((group, i) => {
    expected['VpcSecurityGroupIds.VpcSecurityGroupId.' + (i + 1)] = group;
  });
  settings.tags?.forEach(({ key, value }, i) => {
    expected['Tags.Tag.' + (i + 1) + '.Key'] = key;
    expected['Tags.Tag.' + (i + 1) + '.Value'] = value;
  });
  const answer = await queryWrite('RestoreDBInstanceFromDBSnapshot', expected, () =>
    restoreDbSnapshot(studio.endpoint, { identifier, snapshotId: source.id, ...settings }, studio.signal),
  );
  expect(answer).toBe(id);
  expect(await restingInstance(g.ctx, g.port, id)).toMatchObject({ id, engine: source.engine });
  const row = await g.database(id);
  expect(value(row, 'DBInstanceIdentifier')).toBe(answer);
  expect(value(row, 'DBClusterIdentifier')).toBeUndefined();
  expect(value(row, 'Engine')).toBe(source.engine);
  expect(id).not.toBe(source.sourceId);
  const tags = await g.tags(need(value(row, 'DBInstanceArn')));
  // An automated snapshot's own tag list can be empty even when its restored database inherits tags.
  // Compare each minimal restore with a direct restore of that very snapshot, with the same omissions.
  if (Object.keys(settings).length === 0) {
    const control = id + '-control';
    await g.call('RestoreDBInstanceFromDBSnapshot', { DBInstanceIdentifier: control, DBSnapshotIdentifier: source.id });
    expect(await restingInstance(g.ctx, g.port, control)).not.toBeNull();
    expect(tags).toEqual(await g.tags(need(value(await g.database(control), 'DBInstanceArn'))));
  } else {
    expect(tags).toEqual(settings.tags ?? (await g.tags(need(source.arn))));
  }
  for (const key of Object.keys(flags) as (keyof typeof flags)[]) {
    if (settings[key] !== undefined) expect(value(row, flags[key])).toBe(String(settings[key]));
  }
  if (settings.subnetGroupName) expect(value(row, 'DBSubnetGroup', 'DBSubnetGroupName')).toBe(settings.subnetGroupName);
  if (settings.securityGroupIds)
    expect(
      children(row, 'VpcSecurityGroups')
        .map((x) => value(x, 'VpcSecurityGroupId'))
        .sort(),
    ).toEqual([...settings.securityGroupIds].sort());
  if (settings.availabilityZone) expect(value(row, 'AvailabilityZone')).toBe(settings.availabilityZone);
  if (settings.networkType) expect(value(row, 'NetworkType')).toBe(settings.networkType);
  if (settings.parameterGroupName)
    expect(children(row, 'DBParameterGroups').map((x) => value(x, 'DBParameterGroupName'))).toContain(
      settings.parameterGroupName,
    );
  if (settings.optionGroupName)
    expect(children(row, 'OptionGroupMemberships').map((x) => value(x, 'OptionGroupName'))).toContain(
      settings.optionGroupName,
    );
  if (settings.certificateId) expect(value(row, 'CACertificateIdentifier')).toBe(settings.certificateId);
  if (settings.managePassword) {
    expect(value(row, 'MasterUserSecret', 'SecretArn')).toBeTruthy();
    const key = need(value(row, 'MasterUserSecret', 'KmsKeyId'));
    if (settings.secretKeyArn) expect(key).toBe(settings.secretKeyArn);
    else {
      const answer = await directKms(g.ctx, g.port, 'DescribeKey', { KeyId: key });
      if ('error' in answer) throw new Error(answer.error);
      expect(JSON.parse(answer.body).KeyMetadata).toMatchObject({ Arn: key, KeyManager: 'AWS' });
    }
  } else if (settings.managePassword === false) expect(first(row, 'MasterUserSecret')).toBeUndefined();
  if (settings.deletionProtection) {
    const params = { DBInstanceIdentifier: id };
    const deletion = await rds(g.ctx, g.port, 'DeleteDBInstance', { ...params, SkipFinalSnapshot: 'true' });
    expect(deletion.status).toBeGreaterThanOrEqual(400);
    expect(value(await g.database(id), 'DeletionProtection')).toBe('true');
    await g.call('ModifyDBInstance', { ...params, DeletionProtection: 'false', ApplyImmediately: 'true' });
    expect(await restingInstance(g.ctx, g.port, id)).toMatchObject({ protection: false });
  }
  return row;
}
async function rejectRestore(g: Recovery, studio: StudioCode, snapshotId: string, settings: Settings) {
  const { restoreDbSnapshot } = await load(studio, 'services/rds/db-restore-api');
  const identifier = g.prefix + '-refused';
  await refused(restoreDbSnapshot(studio.endpoint, { identifier, snapshotId, ...settings }, studio.signal));
  expect(await instanceDirect(g.ctx, g.port, identifier)).toBeNull();
}
test('studio.rds-request-db-restore-minimal', async ({ ctx, studio }) => {
  const { endpoint: e, signal: s } = studio;
  const g = new Recovery(ctx, 'batch7x');
  const dbId = await g.instance(),
    source = await g.take(dbId);
  const auto = await g.ready(await g.auto(dbId)),
    member = await g.take(await g.member(), g.prefix + '-member-snap');
  for (const [index, row] of [source, auto, member].entries()) await restore(g, studio, row, {}, 'restore' + index);
  const before = await instanceDirect(ctx, g.port, dbId);
  const api = await load(studio, 'services/rds/db-restore-api');
  await refused(api.restoreDbSnapshot(e, { identifier: dbId, snapshotId: source.id }, s));
  expect(await instanceDirect(ctx, g.port, dbId)).toEqual(before);
  await rejectRestore(g, studio, g.prefix + '-missing', {});
});
test('studio.rds-request-db-restore-subnet', async ({ ctx, studio }) => {
  const net = await RdsNetwork.make(ctx, ctx.emulatorPort, rdsPrefix(ctx, 'network8x'), 108);
  const g = new Recovery(ctx, 'batch8x');
  const dbId = await g.instance(),
    source = await g.take(dbId);
  const settings = { subnetGroupName: net.subnetGroup };
  const row = await restore(g, studio, source, settings);
  expect(value(row, 'DBSubnetGroup', 'VpcId')).toBe(net.vpcId);
  const stale = g.prefix + '-stale';
  await makeSubnet(g, net, stale);
  await g.call('DeleteDBSubnetGroup', { DBSubnetGroupName: stale });
  await rejectRestore(g, studio, source.id, { subnetGroupName: stale });
});
test('studio.rds-request-db-restore-security', async ({ ctx, studio }) => {
  const g = new Recovery(ctx, 'batch9x');
  const dbId = await g.instance(),
    source = await g.take(dbId);
  const settings = { securityGroupIds: [await g.seed.group(g.prefix + '-sg')] };
  await restore(g, studio, source, settings);
});
test('studio.rds-request-db-restore-zone', async ({ ctx, studio }) => {
  const g = new Recovery(ctx, 'batch10x');
  const dbId = await g.instance(),
    source = await g.take(dbId);
  const settings = { availabilityZone: ZONE_B };
  await restore(g, studio, source, settings);
});
test('studio.rds-request-db-restore-network', async ({ ctx, studio }) => {
  const g = new Recovery(ctx, 'batch11x');
  const dbId = await g.instance(),
    source = await g.take(dbId);
  const settings = { networkType: 'DUAL' };
  await restore(g, studio, source, settings);
});
test('studio.rds-request-db-restore-subnet-security', async ({ ctx, studio }) => {
  const net = await RdsNetwork.make(ctx, ctx.emulatorPort, rdsPrefix(ctx, 'network12x'), 112);
  const g = new Recovery(ctx, 'batch12x');
  const dbId = await g.instance(),
    source = await g.take(dbId);
  const settings = { subnetGroupName: net.subnetGroup, securityGroupIds: [net.inId] };
  const row = await restore(g, studio, source, settings);
  expect(value(row, 'DBSubnetGroup', 'VpcId')).toBe(net.vpcId);
});
test('studio.rds-request-db-restore-subnet-zone', async ({ ctx, studio }) => {
  const net = await RdsNetwork.make(ctx, ctx.emulatorPort, rdsPrefix(ctx, 'network13x'), 113);
  const g = new Recovery(ctx, 'batch13x');
  const dbId = await g.instance(),
    source = await g.take(dbId);
  const settings = { subnetGroupName: net.subnetGroup, availabilityZone: ZONE_B };
  const row = await restore(g, studio, source, settings);
  expect(value(row, 'DBSubnetGroup', 'VpcId')).toBe(net.vpcId);
});
test('studio.rds-request-db-restore-subnet-network', async ({ ctx, studio }) => {
  const net = await RdsNetwork.make(ctx, ctx.emulatorPort, rdsPrefix(ctx, 'network14x'), 114);
  const g = new Recovery(ctx, 'batch14x');
  const dbId = await g.instance(),
    source = await g.take(dbId);
  const settings = { subnetGroupName: net.subnetGroup, networkType: 'IPV4' };
  const row = await restore(g, studio, source, settings);
  expect(value(row, 'DBSubnetGroup', 'VpcId')).toBe(net.vpcId);
});
test('studio.rds-request-db-restore-subnet-multi', async ({ ctx, studio }) => {
  const net = await RdsNetwork.make(ctx, ctx.emulatorPort, rdsPrefix(ctx, 'network15x'), 115);
  const g = new Recovery(ctx, 'batch15x');
  const dbId = await g.instance(),
    source = await g.take(dbId);
  const settings = { subnetGroupName: net.subnetGroup, multiAz: true };
  const row = await restore(g, studio, source, settings);
  expect(value(row, 'DBSubnetGroup', 'VpcId')).toBe(net.vpcId);
});
test('studio.rds-request-db-restore-parameter', async ({ ctx, studio }) => {
  const g = new Recovery(ctx, 'batch16x');
  const dbId = await g.instance(),
    source = await g.take(dbId);
  const name = g.prefix + '-custom';
  await makeGroup(g, db, name);
  const settings = { parameterGroupName: name };
  await restore(g, studio, source, settings);
  const stale = g.prefix + '-stale';
  await makeGroup(g, db, stale);
  await g.call('DeleteDBParameterGroup', { DBParameterGroupName: stale });
  await rejectRestore(g, studio, source.id, { parameterGroupName: stale });
});
test('studio.rds-request-db-restore-option', async ({ ctx, studio }) => {
  const g = new Recovery(ctx, 'batch17x');
  const dbId = await g.instance(),
    source = await g.take(dbId);
  const name = g.prefix + '-custom';
  await makeOption(g, name);
  const settings = { optionGroupName: name };
  await restore(g, studio, source, settings);
  const stale = g.prefix + '-stale';
  await makeOption(g, stale);
  await g.call('DeleteOptionGroup', { OptionGroupName: stale });
  await rejectRestore(g, studio, source.id, { optionGroupName: stale });
});
test('studio.rds-request-db-restore-ca', async ({ ctx, studio }) => {
  const g = new Recovery(ctx, 'batch18x');
  const dbId = await g.instance(),
    source = await g.take(dbId);
  const version = need(
    first(
      await g.call('DescribeDBEngineVersions', {
        Engine: need(source.engine),
        EngineVersion: need(source.engineVersion),
      }),
      'DBEngineVersion',
    ),
  );
  const current = value(await g.database(dbId), 'CACertificateIdentifier');
  const certificateId = need(texts(version, 'SupportedCACertificateIdentifiers').find((id) => id !== current));
  const settings = { certificateId };
  await restore(g, studio, source, settings);
});
test('studio.rds-request-db-restore-key', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);

  const g = new Recovery(ctx, 'batch19x', emulatorPort);
  const dbId = await g.instance(),
    source = await g.take(dbId);
  const key = await makeKey(ctx, g.port, { description: g.prefix });
  const settings = { managePassword: true, secretKeyArn: key.arn };
  await restore(g, studio, source, settings);
  await rejectRestore(g, studio, source.id, {
    managePassword: true,
    secretKeyArn: key.arn.replace(key.id, '00000000-0000-4000-8000-000000000579'),
  });
});
test('studio.rds-request-db-restore-tags', async ({ ctx, studio }) => {
  const g = new Recovery(ctx, 'batch20x');
  const dbId = await g.instance(),
    source = await g.take(dbId);
  const settings = { tags: pairs };
  await restore(g, studio, source, settings);
  await rejectRestore(g, studio, source.id, { tags: [{ key: 'rds:reserved', value: 'x' }] });
});
test('studio.rds-request-db-restore-placement', async ({ ctx, studio }) => {
  const net = await RdsNetwork.make(ctx, ctx.emulatorPort, rdsPrefix(ctx, 'network21x'), 121);
  const g = new Recovery(ctx, 'batch21x');
  const dbId = await g.instance(),
    source = await g.take(dbId);
  const name = g.prefix + '-custom';
  await makeGroup(g, db, name);
  const settings = {
    subnetGroupName: net.subnetGroup,
    securityGroupIds: [net.inId],
    availabilityZone: ZONE_B,
    publiclyAccessible: false,
    deletionProtection: true,
    copyTagsToSnapshot: true,
    parameterGroupName: name,
    tags: pairs,
  };
  const row = await restore(g, studio, source, settings);
  expect(value(row, 'DBSubnetGroup', 'VpcId')).toBe(net.vpcId);
});
test('studio.rds-request-db-restore-multi', async ({ ctx, studio }) => {
  const g = new Recovery(ctx, 'batch22x');
  const dbId = await g.instance(),
    source = await g.take(dbId);
  for (const flag of [true, false]) await restore(g, studio, source, { multiAz: flag }, flag ? 'on' : 'off');
});
test('studio.rds-request-db-restore-public', async ({ ctx, studio }) => {
  const g = new Recovery(ctx, 'batch23x');
  const dbId = await g.instance(),
    source = await g.take(dbId);
  for (const flag of [true, false]) await restore(g, studio, source, { publiclyAccessible: flag }, flag ? 'on' : 'off');
});
test('studio.rds-request-db-restore-customer-ip', async ({ ctx, studio }) => {
  const g = new Recovery(ctx, 'batch24x');
  const dbId = await g.instance(),
    source = await g.take(dbId);
  for (const flag of [true, false]) await restore(g, studio, source, { customerOwnedIp: flag }, flag ? 'on' : 'off');
});
test('studio.rds-request-db-restore-iam', async ({ ctx, studio }) => {
  const g = new Recovery(ctx, 'batch25x');
  const dbId = await g.instance(),
    source = await g.take(dbId);
  for (const flag of [true, false]) await restore(g, studio, source, { iamAuthentication: flag }, flag ? 'on' : 'off');
});
test('studio.rds-request-db-restore-protection', async ({ ctx, studio }) => {
  const g = new Recovery(ctx, 'batch26x');
  const dbId = await g.instance(),
    source = await g.take(dbId);
  for (const flag of [true, false]) await restore(g, studio, source, { deletionProtection: flag }, flag ? 'on' : 'off');
});
test('studio.rds-request-db-restore-copy', async ({ ctx, studio }) => {
  const g = new Recovery(ctx, 'batch27x');
  const dbId = await g.instance(),
    source = await g.take(dbId);
  for (const flag of [true, false]) await restore(g, studio, source, { copyTagsToSnapshot: flag }, flag ? 'on' : 'off');
});
test('studio.rds-request-db-restore-managed', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);

  const g = new Recovery(ctx, 'batch28x', emulatorPort);
  const dbId = await g.instance(),
    source = await g.take(dbId);
  for (const flag of [true, false]) await restore(g, studio, source, { managePassword: flag }, flag ? 'on' : 'off');
});
