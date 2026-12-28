import { expect } from '../../support/check';
import type { StudioCode } from '../../support/request-check';
import { type Xml } from './rds';
import { first } from './rds-requests';
import { load, need, pages, Recovery, texts, value, type PageMode } from './recovery';
import { type RdsNetwork } from './choices';

export const db = 'DBParameterGroup',
  cluster = 'DBClusterParameterGroup';
export type Kind = typeof db | typeof cluster;
export const opposite = (kind: Kind) => (kind === db ? cluster : db);
export const family = (kind: Kind) => (kind === db ? 'postgres18' : 'aurora-postgresql17');
export async function makeGroup(g: Recovery, kind: Kind, name: string, f = family(kind)) {
  g.ownGroup(kind, name);
  await g.call('Create' + kind, { [kind + 'Name']: name, DBParameterGroupFamily: f, Description: name });
}
export function group(row: Xml, kind: Kind) {
  return {
    name: need(value(row, kind + 'Name')),
    family: value(row, 'DBParameterGroupFamily'),
    description: value(row, 'Description'),
    arn: need(value(row, kind + 'Arn')),
  };
}
export async function detail(g: Recovery, kind: Kind, name: string) {
  return group(need(first(await g.call('Describe' + kind + 's', { [kind + 'Name']: name }), kind)), kind);
}
export async function inventory(g: Recovery, kind: Kind) {
  return (await g.all('Describe' + kind + 's', kind + 's')).map((row) => group(row, kind));
}
export async function groupPages(g: Recovery, studio: StudioCode, kind: Kind, mode: PageMode, restore = false) {
  const { endpoint: e, signal: s } = studio;
  const api = await load(studio, 'services/rds/parameter-group-api');
  const read = restore
    ? (await load(studio, 'services/rds/db-restore-api')).listRestoreParameterGroups
    : kind === db
      ? api.listDbParameterGroups
      : api.listClusterParameterGroups;
  await makeGroup(g, opposite(kind), g.prefix + '-0');
  for (let n = 0; n < 21; n++)
    await makeGroup(g, kind, g.prefix + '-' + n, n % 2 ? family(opposite(kind)) : family(kind));
  const rows = await pages(
    g,
    mode,
    (m) => read(e, m, s),
    'Describe' + kind + 's',
    kind + 's',
    (rows) =>
      rows.map((row) => {
        const x = group(row, kind);
        return restore ? { name: x.name, family: x.family, description: x.description } : x;
      }),
  );
  if (restore) {
    const { fitsFamily } = await load(studio, 'services/rds/db-restore-api');
    for (const row of rows) expect(fitsFamily(row, family(db))).toBe(row.family === family(db));
  }
}
export async function makeSubnet(g: Recovery, net: RdsNetwork, name: string) {
  g.ownGroup('DBSubnetGroup', name);
  await g.call('CreateDBSubnetGroup', {
    DBSubnetGroupName: name,
    DBSubnetGroupDescription: name,
    'SubnetIds.SubnetIdentifier.1': net.subnets[0]!,
    'SubnetIds.SubnetIdentifier.2': net.subnets[1]!,
  });
}
export function subnet(row: Xml) {
  return {
    name: need(value(row, 'DBSubnetGroupName')),
    description: value(row, 'DBSubnetGroupDescription'),
    arn: value(row, 'DBSubnetGroupArn'),
    vpcId: value(row, 'VpcId'),
    status: value(row, 'SubnetGroupStatus'),
    subnets: (first(row, 'Subnets')?.children ?? []).map((x) => ({
      id: need(value(x, 'SubnetIdentifier')),
      zone: value(x, 'SubnetAvailabilityZone', 'Name'),
    })),
  };
}
export function placement(row: Xml) {
  const { name, description, vpcId, subnets } = subnet(row);
  return {
    name,
    description,
    vpcId,
    zones: [...new Set(subnets.flatMap((x) => x.zone ?? []))].sort(),
    networkTypes: texts(row, 'SupportedNetworkTypes'),
  };
}
export async function subnetPages(g: Recovery, net: RdsNetwork, studio: StudioCode, mode: PageMode, restore: boolean) {
  for (let n = 0; n < 20; n++) await makeSubnet(g, net, g.prefix + '-sn' + n);
  const read = restore
    ? (await load(studio, 'services/rds/db-restore-api')).listRestoreSubnetGroups
    : (await load(studio, 'services/rds/subnet-group-api')).listSubnetGroups;
  await pages<unknown>(
    g,
    mode,
    (m) => read(studio.endpoint, m, studio.signal),
    'DescribeDBSubnetGroups',
    'DBSubnetGroups',
    (rows) => (restore ? rows.map(placement) : rows.map(subnet)),
  );
}
export function parameter(row: Xml) {
  const modes = texts(row, 'SupportedEngineModes');
  return {
    name: need(value(row, 'ParameterName')),
    value: value(row, 'ParameterValue'),
    description: value(row, 'Description') || undefined,
    source: value(row, 'Source'),
    applyType: value(row, 'ApplyType'),
    dataType: value(row, 'DataType'),
    allowedValues: value(row, 'AllowedValues') || undefined,
    modifiable: value(row, 'IsModifiable') === undefined ? undefined : value(row, 'IsModifiable') === 'true',
    applyMethod: value(row, 'ApplyMethod'),
    minimumEngineVersion: value(row, 'MinimumEngineVersion'),
    engineModes: modes.length ? modes : undefined,
  };
}
export const parameterAction = (kind: Kind) => (kind === db ? 'DescribeDBParameters' : 'DescribeDBClusterParameters');
export async function parameters(g: Recovery, kind: Kind, name: string, filter?: string) {
  return (
    await g.all(parameterAction(kind), 'Parameters', { [kind + 'Name']: name, ...(filter ? { Source: filter } : {}) })
  ).map(parameter);
}
export async function parameterPages(g: Recovery, studio: StudioCode, kind: Kind, mode: PageMode) {
  const api = await load(studio, 'services/rds/parameter-group-api');
  const editor = await load(studio, 'services/rds/parameter-group-editor');
  const read = kind === db ? api.listDbParameters : api.listClusterParameters;
  for (const f of mode === 'first' ? [family(kind), 'db2-ae-11.5'] : [family(kind)]) {
    const name = g.prefix + (f === family(kind) ? '-full' : '-empty');
    await makeGroup(g, kind, name, f);
    const items = await pages(
      g,
      f === family(kind) ? mode : 'all',
      (m) => read(studio.endpoint, name, m, studio.signal),
      parameterAction(kind),
      'Parameters',
      (rows) => rows.map(parameter),
      { [kind + 'Name']: name },
    );
    if (f !== family(kind)) expect(items).toEqual([]);
    for (const row of items) {
      const members = [
        ...new Set(
          (row.allowedValues ?? '')
            .split(',')
            .map((x) => x.trim())
            .filter(Boolean),
        ),
      ];
      const numericRange = members.some((x) => /^[-+]?\d+(?:\.\d+)?\s*-\s*[-+]?\d/.test(x));
      const finite = members.length && !numericRange;
      expect(editor.parameterControl(row)).toEqual(
        finite
          ? { kind: row.dataType === 'list' ? 'list' : 'choice', values: members }
          : { kind: 'text', offersEmpty: row.value === '' || !['integer', 'float'].includes(row.dataType ?? '') },
      );
      expect(editor.applyMethodsOf(row)).toEqual(
        row.applyType === 'dynamic' ? ['immediate', 'pending-reboot'] : ['pending-reboot'],
      );
      expect(editor.isEditable(row)).toBe(row.modifiable !== false);
    }
  }
}
export async function makeOption(g: Recovery, name: string, engine = 'postgres', major = '18') {
  g.ownGroup('OptionGroup', name);
  await g.call('CreateOptionGroup', {
    OptionGroupName: name,
    EngineName: engine,
    MajorEngineVersion: major,
    OptionGroupDescription: name,
  });
}
