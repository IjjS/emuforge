// Request checks of RDS's DB instances (issue 740, test-criteria.md, "Request scenarios of RDS"): the request
// functions the instance screens call, each with the input its caller gives it, and the emulator asked directly what
// it holds. A status, a version, a class and a limit are read from the emulator in the run; a DB instance is waited
// for by asking the emulator directly until Studio's own `isInProgress` is false for the status it reports.

import { EnvError } from './support/check';
import { expect, test } from './support/request-check';
import { waitFor } from './support/wait';
import { instanceDirect, runPassword, STATUS_BOUND_MS, type DirectInstance } from './services/rds/rds';
import {
  groupChoices,
  instanceAtRest,
  instancePageDirect,
  rdsApi,
  readBetween,
  seeded,
  seededInNetwork,
  subnetGroupDirect,
  tagRecord,
  type Api,
  type InstanceAction,
  type StudioInstance,
  type StudioOrderableRow,
} from './services/rds/rds-requests';

const CLASS = 'db.t3.micro';
const ACTIONS: readonly InstanceAction[] = ['start', 'stop', 'reboot'];

/** What a row of Studio's and the direct answer both say of a DB instance. */
function rowOf(instance: StudioInstance) {
  return {
    id: instance.id,
    status: instance.status,
    engine: instance.engine,
    version: instance.engineVersion,
    instanceClass: instance.instanceClass,
    address: instance.address,
    port: instance.port === undefined ? undefined : String(instance.port),
  };
}

function rowOfDirect(instance: DirectInstance) {
  return {
    id: instance.id,
    status: instance.status,
    engine: instance.engine,
    version: instance.version,
    instanceClass: instance.instanceClass,
    address: instance.address,
    port: instance.port,
  };
}

/** Which of starting, stopping and rebooting Studio's `availability` allows for what `getInstance` gives. */
async function allowed(api: Api, endpoint: string, id: string, signal: AbortSignal) {
  const read = await api.getInstance(endpoint, id, signal);
  if (!read.found) throw new Error(`getInstance of ${id}: not found`);
  return {
    actions: ACTIONS.filter((action) => api.availability(action, read.instance).available),
    kind: api.statusKind(read.instance.status),
    status: read.instance.status,
  };
}

/** A row of the orderable rows whose storage type needs no IOPS, with a class. */
function plainRow(
  api: Api,
  rows: readonly StudioOrderableRow[],
  otherThanType?: string,
): StudioOrderableRow | undefined {
  const usable = rows.filter(
    (row) => row.DBInstanceClass !== undefined && row.StorageType !== undefined && !api.requiresIops(row.StorageType),
  );
  return usable.find((row) => row.StorageType !== otherThanType) ?? usable[0];
}

test('studio.rds-request-list-and-read-instances', async ({ ctx, studio }) => {
  test.setTimeout(300_000);
  const { port, prefix, seed } = seeded(ctx, 'rqlist');
  const api = await rdsApi(studio);
  const group = await seed.group(`${prefix}-sg`);
  const a = await seed.instance({
    id: `${prefix}-a`,
    engine: 'postgres',
    instanceClass: CLASS,
    storage: 20,
    masterUsername: 'appadmin',
    password: runPassword(),
    groupIds: [group],
    tags: { Team: 'checks', Stage: 'local' },
    protection: true,
  });
  const b = await seed.instance({ id: `${prefix}-b`, engine: 'mysql', instanceClass: CLASS });
  await instanceAtRest(ctx, port, api, a);
  await instanceAtRest(ctx, port, api, b);

  const { direct: page, studio: lists } = await readBetween(
    'the first page of DB instances',
    () => instancePageDirect(ctx, port, api.INSTANCES_PAGE_SIZE),
    async () => ({
      listed: await api.listInstances(studio.endpoint, undefined, studio.signal),
      described: await api.describeInstances(studio.endpoint, { size: api.INSTANCES_PAGE_SIZE }, studio.signal),
    }),
  );
  expect(
    lists.listed.instances.map((instance) => instance.id),
    "listInstances with no marker: the identifiers of the emulator's page of Studio's size, in its order",
  ).toEqual(page.ids);
  expect(lists.listed.marker !== undefined, 'a marker exactly when the emulator, asked directly, gives one').toBe(
    page.marker,
  );
  for (const id of [a, b]) {
    const listed = lists.listed.instances.find((instance) => instance.id === id);
    const reported = await instanceDirect(ctx, port, id);
    if (reported === null) throw new EnvError(`a direct DescribeDBInstances gives no ${id}`);
    expect(listed, `the page holds ${id}`).toBeDefined();
    expect(
      rowOf(listed!),
      `${id}: the identifier, status, engine, version, class, endpoint and port the emulator reports`,
    ).toEqual(rowOfDirect(reported));
  }
  expect(
    lists.described.instances.map(rowOf),
    'describeInstances with the same size and no filter: the same page',
  ).toEqual(lists.listed.instances.map(rowOf));
  expect(lists.described.marker, 'and the same marker').toBe(lists.listed.marker);

  for (const [id, engine, protection] of [
    [a, 'postgres', true],
    [b, 'mysql', false],
  ] as const) {
    const read = await api.getInstance(studio.endpoint, id, studio.signal);
    const reported = await instanceDirect(ctx, port, id);
    if (reported === null) throw new EnvError(`a direct DescribeDBInstances gives no ${id}`);
    if (!read.found) throw new Error(`getInstance of ${id}: not found`);
    const instance = read.instance;
    expect(
      {
        storage: instance.allocatedStorage === undefined ? undefined : String(instance.allocatedStorage),
        storageType: instance.storageType,
        subnetGroup: instance.subnetGroup?.name,
        vpcId: instance.subnetGroup?.vpcId,
        subnets: instance.subnetGroup?.subnets ?? [],
        groups: instance.securityGroups.map((each) => each.id),
        tags: tagRecord(instance.tags),
        protection: instance.deletionProtection,
      },
      `getInstance of ${id}: the storage, subnet group, security groups, tags and protection the emulator reports`,
    ).toEqual({
      storage: reported.storage,
      storageType: reported.storageType,
      subnetGroup: reported.subnetGroup,
      vpcId: reported.vpcId,
      subnets: reported.subnets,
      groups: reported.groups.map((each) => each.id),
      tags: reported.tags,
      protection: reported.protection,
    });
    expect(
      [instance.engine, instance.deletionProtection],
      `${id}: the engine and the protection the Given made it with`,
    ).toEqual([engine, protection]);
    expect(api.isAurora(instance.engine), `isAurora of the engine of ${id}`).toBe(false);
  }
  const first = await api.getInstance(studio.endpoint, a, studio.signal);
  expect(
    first.found ? [first.instance.securityGroups.map((each) => each.id), tagRecord(first.instance.tags)] : null,
    `${a}: the group and the tags the Given made it with`,
  ).toEqual([[group], { Team: 'checks', Stage: 'local' }]);

  const none = `${prefix}-none`;
  expect(await instanceDirect(ctx, port, none), `the emulator holds no ${none}`).toBeNull();
  expect(await api.getInstance(studio.endpoint, none, studio.signal), 'getInstance of an identifier not held').toEqual({
    found: false,
  });
});

test('studio.rds-request-create-and-act-on-an-instance', async ({ ctx, studio }) => {
  test.setTimeout(480_000);
  const { port, prefix, net } = await seededInNetwork(ctx, 'rqact', 71);
  const api = await rdsApi(studio);
  const groups = await groupChoices(studio);

  // The Given, read as the form reads it: the subnet group among the choices, the group among the VPC's.
  let marker: string | undefined;
  let chosen: string | undefined;
  do {
    const choices = await api.listSubnetGroupChoices(studio.endpoint, marker, studio.signal);
    chosen ??= choices.choices.find((choice) => choice.name === net.subnetGroup)?.name;
    marker = choices.marker;
  } while (marker !== undefined && chosen === undefined);
  if (chosen === undefined) throw new Error(`listSubnetGroupChoices does not hold ${net.subnetGroup}`);
  const offered = await groups.listSecurityGroupChoices(
    studio.endpoint,
    { vpcId: net.vpcId },
    undefined,
    studio.signal,
  );
  const group = offered.choices.find((choice) => choice.id === net.inId)?.id;
  if (group === undefined) throw new Error(`the area's security group choices of ${net.vpcId} do not hold ${net.inId}`);

  // The engine is the one the create form starts with (the first of its list).
  const engine = 'postgres';
  const version = await api.readDefaultVersion(studio.endpoint, engine, studio.signal);
  if (version === undefined) throw new Error(`readDefaultVersion of ${engine} gives none`);
  // A row of the storage type the form takes when none is chosen, when the emulator gives one.
  const rows = await api.readOrderableRows(studio.endpoint, engine, version, studio.signal);
  const implied = api.impliedStorageType(api.storageTypes(rows))?.type;
  const row =
    rows.find((each) => each.DBInstanceClass !== undefined && each.StorageType === implied) ?? plainRow(api, rows);
  if (row?.DBInstanceClass === undefined || row.StorageType === undefined) {
    throw new EnvError(`the emulator gives no orderable row of ${engine} ${version} with a class and a storage type`);
  }
  // The size the create form starts with, raised to the row's least when that is more. (The pinned emulator
  // refuses the least its own row of gp2 names, so the row's least is not the size sent.)
  const size = Math.max(20, row.MinStorageSize ?? 20);
  const id = `${prefix}-new`;
  const created = await api
    .createInstance(
      studio.endpoint,
      {
        identifier: id,
        engine,
        engineVersion: version,
        instanceClass: row.DBInstanceClass,
        allocatedStorage: size,
        storageType: row.StorageType,
        masterUsername: 'checkadmin',
        masterPassword: runPassword(),
        subnetGroupName: chosen,
        securityGroupIds: [group],
        tags: [{ key: 'Team', value: 'checks' }],
      },
      studio.signal,
    )
    .catch((error: unknown) => {
      // What the emulator refused is said in the log; the check fails on the error itself.
      ctx.log(
        `createInstance of ${row.DBInstanceClass ?? ''}, ${row.StorageType ?? ''}, ${String(size)} GiB failed: ${JSON.stringify((error as { failure?: unknown }).failure)}`,
      );
      throw error;
    });
  expect(created, 'createInstance answers the identifier').toBe(id);
  const made = await instanceAtRest(ctx, port, api, id);
  expect(
    {
      engine: made.engine,
      version: made.version,
      instanceClass: made.instanceClass,
      storage: made.storage,
      storageType: made.storageType,
      masterUsername: made.masterUsername,
      subnetGroup: made.subnetGroup,
      groups: made.groups.map((each) => each.id),
      tags: made.tags,
    },
    'the emulator reports the instance with each value sent',
  ).toEqual({
    engine,
    version,
    instanceClass: row.DBInstanceClass,
    storage: String(size),
    storageType: row.StorageType,
    masterUsername: 'checkadmin',
    subnetGroup: chosen,
    groups: [group],
    tags: { Team: 'checks' },
  });

  const atFirst = await allowed(api, studio.endpoint, id, studio.signal);
  expect(atFirst.actions, 'at rest: stopping and rebooting are allowed, starting is not').toEqual(['stop', 'reboot']);
  expect(atFirst.kind, 'and the kind of its status is that of a thing at rest').toBe('success');

  await api.actOnInstance(studio.endpoint, 'stop', id, studio.signal);
  const stopped = await instanceAtRest(ctx, port, api, id, made.status);
  expect(stopped.status, 'after stop: the emulator reports another status than before').not.toBe(made.status);
  const afterStop = await allowed(api, studio.endpoint, id, studio.signal);
  expect(afterStop.actions, 'starting alone of the three is allowed').toEqual(['start']);
  expect(afterStop.kind, 'and the kind of its status differs from before').not.toBe(atFirst.kind);
  expect(afterStop.status, 'getInstance gives the status the emulator reports').toBe(stopped.status);

  await api.actOnInstance(studio.endpoint, 'start', id, studio.signal);
  await instanceAtRest(ctx, port, api, id, stopped.status);
  await api.actOnInstance(studio.endpoint, 'reboot', id, studio.signal);
  await instanceAtRest(ctx, port, api, id, stopped.status);
  const again = await allowed(api, studio.endpoint, id, studio.signal);
  expect([again.actions, again.kind], 'after start, then reboot: at rest again, as at first').toEqual([
    atFirst.actions,
    atFirst.kind,
  ]);

  await api.actOnInstance(studio.endpoint, 'delete', id, studio.signal);
  const gone = await waitFor(STATUS_BOUND_MS, async () =>
    (await api.getInstance(studio.endpoint, id, studio.signal)).found ? undefined : true,
  );
  expect(gone, 'after delete: getInstance, repeated, comes to "not found"').toBe(true);
  expect(
    await instanceDirect(ctx, port, id),
    'and a direct DescribeDBInstances holds no instance of the identifier',
  ).toBeNull();
});

test('studio.rds-request-modify-an-instance', async ({ ctx, studio }) => {
  test.setTimeout(480_000);
  const { port, prefix, seed, net } = await seededInNetwork(ctx, 'rqmod', 72);
  const api = await rdsApi(studio);
  await net.group(`${prefix}-second`, net.vpcId);
  const engine = 'postgres';
  const id = await seed.instance({
    id: `${prefix}-db`,
    engine,
    instanceClass: CLASS,
    storage: 20,
    subnetGroup: net.subnetGroup,
  });
  const before = await instanceAtRest(ctx, port, api, id);
  if (before.version === undefined) throw new EnvError(`the emulator reports no version of ${id}`);
  const rows = await api.readOrderableRows(studio.endpoint, engine, before.version, studio.signal);

  const otherClass = rows.find(
    (row) => row.DBInstanceClass !== undefined && row.DBInstanceClass !== before.instanceClass,
  )?.DBInstanceClass;
  if (otherClass === undefined) throw new EnvError(`the emulator gives no second class of ${engine} ${before.version}`);
  expect(
    await api.modifyInstance(studio.endpoint, id, { instanceClass: otherClass }, studio.signal),
    'modifyInstance with a class alone answers the identifier',
  ).toBe(id);
  const reclassed = await waitFor(STATUS_BOUND_MS, async () => {
    const instance = await instanceAtRest(ctx, port, api, id);
    return instance.instanceClass === otherClass ? instance : undefined;
  });
  expect(reclassed, 'at rest, the emulator reports that class and everything else as it was').toEqual({
    ...before,
    instanceClass: otherClass,
  });

  const renamed = `${prefix}-renamed`;
  await api.modifyInstance(studio.endpoint, id, { identifier: renamed, deletionProtection: true }, studio.signal);
  const under = await waitFor(STATUS_BOUND_MS, async () => {
    const instance = await instanceDirect(ctx, port, renamed);
    return instance !== null && !api.isInProgress(instance.status) ? instance : undefined;
  });
  expect(
    [under?.id, under?.protection],
    'modifyInstance with a new identifier and protection: the instance under the new identifier, protection on',
  ).toEqual([renamed, true]);
  expect(await instanceDirect(ctx, port, id), 'and none under the old').toBeNull();

  const storageRow = plainRow(api, rows, under?.storageType);
  if (storageRow?.StorageType === undefined) throw new EnvError(`the emulator gives no storage type of ${engine}`);
  const size = Math.max(Number(under?.storage ?? '20') + 5, storageRow.MinStorageSize ?? 0);
  await api.modifyInstance(
    studio.endpoint,
    renamed,
    { allocatedStorage: size, storageType: storageRow.StorageType },
    studio.signal,
  );
  const resized = await waitFor(STATUS_BOUND_MS, async () => {
    const instance = await instanceAtRest(ctx, port, api, renamed);
    return instance.storage === String(size) ? instance : undefined;
  });
  expect(
    [resized?.storage, resized?.storageType],
    'modifyInstance with a size and a storage type of a row: the emulator reports both',
  ).toEqual([String(size), storageRow.StorageType]);

  const targets = await api.readUpgradeTargets(studio.endpoint, engine, before.version, studio.signal);
  const target = targets.find((each) => !each.major) ?? targets[0];
  if (target === undefined) {
    ctx.log(
      `readUpgradeTargets gives no target of ${engine} ${before.version}: the version line has nothing to modify`,
    );
  } else {
    await api.modifyInstance(studio.endpoint, renamed, { engineVersion: target }, studio.signal);
    const upgraded = await waitFor(STATUS_BOUND_MS, async () => {
      const instance = await instanceAtRest(ctx, port, api, renamed);
      return instance.version === target.version ? instance : undefined;
    });
    expect(upgraded?.version, 'modifyInstance with the version of a target: the emulator reports that version').toBe(
      target.version,
    );
  }

  const held = await instanceDirect(ctx, port, renamed);
  if (held?.subnetGroup === undefined) throw new EnvError(`the emulator reports no subnet group of ${renamed}`);
  const reported = await subnetGroupDirect(ctx, port, held.subnetGroup);
  const found = await api.findSubnetGroup(studio.endpoint, held.subnetGroup, studio.signal);
  expect(
    found === undefined ? null : { name: found.name, vpcId: found.vpcId, zones: [...(found.zones ?? [])] },
    "findSubnetGroup of the instance's subnet group: the group with the VPC and zones the emulator reports",
  ).toEqual({ name: held.subnetGroup, vpcId: reported.vpcId, zones: reported.zones });
  expect(held.subnetGroup, 'which is the group the Given made it in').toBe(net.subnetGroup);
  expect(
    await api.findSubnetGroup(studio.endpoint, `${prefix}-nosuch`, studio.signal),
    'of a name not held: none',
  ).toBeUndefined();

  const cluster = await seed.cluster({ id: `${prefix}-c`, engine: 'aurora-postgresql' });
  const member = await seed.instance({
    id: `${prefix}-member`,
    engine: cluster.engine,
    instanceClass: 'db.r6g.large',
    clusterId: cluster.id,
  });
  const memberBefore = await instanceAtRest(ctx, port, api, member);
  if (memberBefore.version === undefined) throw new EnvError(`the emulator reports no version of ${member}`);
  const memberClass = (
    await api.readOrderableRows(studio.endpoint, cluster.engine, memberBefore.version, studio.signal)
  ).find(
    (row) => row.DBInstanceClass !== undefined && row.DBInstanceClass !== memberBefore.instanceClass,
  )?.DBInstanceClass;
  if (memberClass === undefined) throw new EnvError(`the emulator gives no second class of ${cluster.engine}`);
  await api.modifyInstance(
    studio.endpoint,
    member,
    { instanceClass: memberClass, deletionProtection: true },
    studio.signal,
  );
  const changed = await waitFor(STATUS_BOUND_MS, async () => {
    const instance = await instanceAtRest(ctx, port, api, member);
    return instance.instanceClass === memberClass ? instance : undefined;
  });
  expect(
    [changed?.instanceClass, changed?.protection, changed?.clusterId],
    "modifyInstance of a cluster's member with a class and protection: the emulator reports both for the member",
  ).toEqual([memberClass, true, cluster.id]);
});
