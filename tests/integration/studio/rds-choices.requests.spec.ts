// Request check of what RDS's forms choose from (issue 740, test-criteria.md, "Request scenarios of RDS"): the
// request functions of `choices-api.ts`, each with the input its form gives it, and the emulator asked directly for
// the same. Every version, class, storage type and limit compared is read from the emulator in the run.

import { EnvError } from './support/check';
import { expect, test } from './support/request-check';
import { defaultVersion, defaultVpcId } from './services/rds/choices';
import { engineVersions } from './services/rds/rds';
import {
  orderableDirect,
  rdsApi,
  seededInNetwork,
  subnetGroupDirect,
  upgradeTargetsDirect,
  type StudioSubnetGroup,
} from './services/rds/rds-requests';

/** The engines the two create forms offer (`create-instance-page.tsx`, `create-cluster-page.tsx`). */
const ENGINES = ['postgres', 'mysql', 'mariadb', 'aurora-postgresql', 'aurora-mysql'];

const sorted = (values: readonly string[]) => [...values].sort();

test('studio.rds-request-choices', async ({ ctx, studio }) => {
  test.setTimeout(300_000);
  const { port, net } = await seededInNetwork(ctx, 'rqchoice', 73);
  const api = await rdsApi(studio);

  const defaults: Record<string, string> = {};
  for (const engine of ENGINES) {
    const reported = await defaultVersion(ctx, port, engine);
    expect(
      await api.readDefaultVersion(studio.endpoint, engine, studio.signal),
      `readDefaultVersion of ${engine}: the version the emulator marks as its default`,
    ).toBe(reported);
    defaults[engine] = reported;
  }

  const engine = 'postgres';
  const version = defaults[engine]!;
  const listed: string[] = [];
  let marker: string | undefined;
  do {
    const page = await api.listEngineVersionChoices(studio.endpoint, engine, marker, studio.signal);
    listed.push(...page.choices.map((choice) => choice.version));
    marker = page.marker;
  } while (marker !== undefined);
  const versions = await engineVersions(ctx, port, engine);
  expect(
    sorted(listed),
    `listEngineVersionChoices of ${engine}, read to its end: the versions the emulator gives, once each`,
  ).toEqual(sorted(versions));

  const rows = await api.readOrderableRows(studio.endpoint, engine, version, studio.signal);
  const reportedRows = await orderableDirect(ctx, port, engine, version);
  if (reportedRows.length === 0) throw new EnvError(`the emulator gives no orderable row of ${engine} ${version}`);
  expect(
    rows.map((row) => ({
      instanceClass: row.DBInstanceClass,
      storageType: row.StorageType,
      minSize: row.MinStorageSize,
      maxSize: row.MaxStorageSize,
      minIops: row.MinIopsPerDbInstance,
      maxIops: row.MaxIopsPerDbInstance,
    })),
    `readOrderableRows of ${engine} and its default version: the emulator's rows, each with its limits of size and IOPS`,
  ).toEqual(reportedRows);
  const sentBefore = studio.requests.length;
  expect(
    await api.readOrderableRows(studio.endpoint, engine, undefined, studio.signal),
    'readOrderableRows of an engine with no version: no row',
  ).toEqual([]);
  expect(studio.requests.length, 'and no request sent').toBe(sentBefore);

  const types = api.storageTypes(rows);
  expect(
    sorted(types.map((type) => type.type)),
    "storageTypes of those rows: the storage types the emulator's rows give",
  ).toEqual(sorted([...new Set(reportedRows.flatMap((row) => row.storageType ?? []))]));
  let sized = 0;
  for (const type of types) {
    const reported = reportedRows.find((row) => row.storageType === type.type);
    // A type that takes a number of IOPS in the form is one the emulator's row gives limits of IOPS for.
    if (api.requiresIops(type.type)) {
      expect(
        [reported?.minIops !== undefined, reported?.maxIops !== undefined],
        `requiresIops of ${type.type} is true: the emulator's row carries limits of IOPS`,
      ).toEqual([true, true]);
    }
    if (type.minSize === undefined || type.minSize < 1) continue;
    sized += 1;
    expect(
      api.storageError(String(type.minSize), type),
      `storageError of ${type.type} accepts the row's own smallest size`,
    ).toBeUndefined();
    expect(api.storageError(String(type.minSize - 1), type), 'and refuses one below it').toBeDefined();
  }
  if (sized === 0) throw new EnvError(`no row of ${engine} carries a smallest size to ask storageError with`);
  expect(types, 'impliedStorageType is one of the types the rows give').toContainEqual(api.impliedStorageType(types));

  // A version the emulator gives targets for, searched among every version it lists.
  let from = versions[0]!;
  let reportedTargets = await upgradeTargetsDirect(ctx, port, engine, from);
  for (const candidate of versions.slice(1)) {
    if (reportedTargets.length > 0) break;
    from = candidate;
    reportedTargets = await upgradeTargetsDirect(ctx, port, engine, from);
  }
  if (reportedTargets.length === 0) throw new EnvError(`the emulator gives no upgrade target for any version of ${engine}`);
  expect(
    await api.readUpgradeTargets(studio.endpoint, engine, from, studio.signal),
    `readUpgradeTargets of ${engine} ${from}: the targets the emulator gives, each marked major as the emulator marks it`,
  ).toEqual(reportedTargets);

  const groups: StudioSubnetGroup[] = [];
  marker = undefined;
  do {
    const page = await api.listSubnetGroupChoices(studio.endpoint, marker, studio.signal);
    groups.push(...page.choices);
    marker = page.marker;
  } while (marker !== undefined);
  const made = groups.find((group) => group.name === net.subnetGroup);
  const reportedGroup = await subnetGroupDirect(ctx, port, net.subnetGroup);
  expect(
    made === undefined ? null : { vpcId: made.vpcId, zones: [...(made.zones ?? [])] },
    'listSubnetGroupChoices, read to its end: holds the group made directly, with the VPC and the zones of its subnets the emulator reports',
  ).toEqual(reportedGroup);
  expect(made?.vpcId, 'which is the VPC the Given made it in').toBe(net.vpcId);

  expect(
    await api.readDefaultVpcId(studio.endpoint, studio.signal),
    'readDefaultVpcId: the VPC the emulator reports as the default',
  ).toBe(await defaultVpcId(ctx, port));
});
