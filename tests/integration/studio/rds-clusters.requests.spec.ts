// Request checks of RDS's DB clusters (issue 740, test-criteria.md, "Request scenarios of RDS"): the request
// functions the cluster screens call, each with the input its caller gives it, and the emulator asked directly what
// it holds. A status, a writer, an endpoint and a version are read from the emulator in the run; a cluster or a
// member is waited for by asking the emulator directly until Studio's own `isInProgress` is false for its status.

import { EnvError } from './support/check';
import { expect, test } from './support/request-check';
import { waitFor } from './support/wait';
import { clusterDirect, instanceDirect, runPassword, STATUS_BOUND_MS } from './services/rds/rds';
import {
  clusterAtRest,
  clusterStorageDirect,
  instanceAtRest,
  rdsApi,
  seeded,
  seededInNetwork,
  type Api,
  type StudioCluster,
} from './services/rds/rds-requests';

async function held(api: Api, endpoint: string, id: string, signal: AbortSignal): Promise<StudioCluster> {
  const read = await api.getCluster(endpoint, id, signal);
  if (!read.found) throw new Error(`getCluster of ${id}: not found`);
  return read.cluster;
}

/** Whether Studio's `clusterActionReason` allows stopping and starting, and the kind of the cluster's status. */
function offered(api: Api, cluster: StudioCluster) {
  return {
    stop: api.clusterActionReason('stop', cluster) === undefined,
    start: api.clusterActionReason('start', cluster) === undefined,
    kind: api.statusKind(cluster.status),
  };
}

test('studio.rds-request-cluster-from-create-to-delete', async ({ ctx, studio }) => {
  test.setTimeout(540_000);
  const { port, prefix, net } = await seededInNetwork(ctx, 'rqclus', 74);
  const api = await rdsApi(studio);
  const engine = 'aurora-postgresql';
  const version = await api.readDefaultVersion(studio.endpoint, engine, studio.signal);
  if (version === undefined) throw new Error(`readDefaultVersion of ${engine} gives none`);
  const id = `${prefix}-c`;

  const created = await api.createCluster(
    studio.endpoint,
    {
      identifier: id,
      engine,
      engineVersion: version,
      masterUsername: 'checkadmin',
      masterPassword: runPassword(),
      subnetGroupName: net.subnetGroup,
      securityGroupIds: [net.inId],
      tags: [{ key: 'Team', value: 'checks' }],
    },
    studio.signal,
  );
  expect(created, 'createCluster answers the identifier').toBe(id);
  const made = await clusterAtRest(ctx, port, api, id);
  expect(
    {
      engine: made.engine,
      version: made.version,
      masterUsername: made.masterUsername,
      subnetGroup: made.subnetGroup,
      groups: made.groups,
      tags: made.tags,
    },
    'the emulator reports the cluster with each value sent',
  ).toEqual({
    engine,
    version,
    masterUsername: 'checkadmin',
    subnetGroup: net.subnetGroup,
    groups: [net.inId],
    tags: { Team: 'checks' },
  });

  const memberClass = (await api.readOrderableRows(studio.endpoint, engine, version, studio.signal)).find(
    (row) => row.DBInstanceClass !== undefined,
  )?.DBInstanceClass;
  if (memberClass === undefined) throw new EnvError(`the emulator gives no orderable class of ${engine} ${version}`);
  const members = [`${prefix}-m1`, `${prefix}-m2`];
  for (const member of members) {
    expect(
      await api.addInstance(
        studio.endpoint,
        { id: member, clusterId: id, engine, engineVersion: version, instanceClass: memberClass },
        studio.signal,
      ),
      `addInstance of ${member} answers its identifier`,
    ).toBe(member);
    await instanceAtRest(ctx, port, api, member);
  }
  const withTwo = await clusterAtRest(ctx, port, api, id, undefined, (cluster) => cluster.members.length === 2);
  const listedMembers = await api.listMembers(studio.endpoint, id, studio.signal);
  const reportedMembers = await Promise.all(members.map((member) => instanceDirect(ctx, port, member)));
  expect(
    listedMembers.map((member) => [member.id, member.instanceClass, member.clusterId]).sort(),
    'listMembers of the cluster: the two, with the classes the emulator reports',
  ).toEqual(reportedMembers.map((member) => [member?.id, member?.instanceClass, member?.clusterId]).sort());
  expect(
    listedMembers.map((member) => member.instanceClass),
    'which are the class sent',
  ).toEqual([memberClass, memberClass]);
  const one = await api.getInstance(studio.endpoint, members[0]!, studio.signal);
  expect(one.found && api.isAurora(one.instance.engine), 'isAurora of the engine getInstance gives for a member').toBe(
    true,
  );

  const cluster = await held(api, studio.endpoint, id, studio.signal);
  expect(
    {
      endpoint: cluster.endpoint,
      readerEndpoint: cluster.readerEndpoint,
      port: cluster.port === undefined ? undefined : String(cluster.port),
      protection: cluster.deletionProtection,
    },
    'getCluster: the endpoint, reader endpoint, port and protection the emulator reports',
  ).toEqual({
    endpoint: withTwo.endpoint,
    readerEndpoint: withTwo.readerEndpoint,
    port: withTwo.port,
    protection: withTwo.protection,
  });
  const writer = withTwo.members.find((member) => member.writer)?.id;
  const reader = withTwo.members.find((member) => !member.writer)?.id;
  if (writer === undefined || reader === undefined) {
    throw new EnvError(`the emulator reports no writer and reader among the two members of ${id}`);
  }
  expect(
    cluster.members.filter((member) => member.writer).map((member) => member.id),
    'its writer is the member the emulator reports as the writer',
  ).toEqual([writer]);
  expect(
    api.clusterDeleteAvailability(api.deleteTarget(cluster)),
    'clusterDeleteAvailability of a cluster with two members: unavailable for its members',
  ).toEqual({ available: false, reason: api.CLUSTER_REASONS.members });

  const listed = (await api.listClusters(studio.endpoint, undefined, studio.signal)).clusters.find(
    (each) => each.id === id,
  );
  expect(
    [listed?.status, listed?.engine],
    'listClusters with no marker: holds the cluster with the status and engine the emulator reports',
  ).toEqual([withTwo.status, withTwo.engine]);

  expect(
    await api.getClusterSignIn(studio.endpoint, id, studio.signal),
    'getClusterSignIn: the user name and database the emulator reports',
  ).toEqual({
    ...(withTwo.masterUsername === undefined ? {} : { masterUsername: withTwo.masterUsername }),
    ...(withTwo.databaseName === undefined ? {} : { databaseName: withTwo.databaseName }),
  });
  const none = `${prefix}-none`;
  expect(await clusterDirect(ctx, port, none), `the emulator holds no ${none}`).toBeNull();
  expect(await api.getClusterSignIn(studio.endpoint, none, studio.signal), 'of a cluster not held: no value').toEqual(
    {},
  );

  expect(
    (await api.readFailoverTargets(studio.endpoint, id, studio.signal)).map((target) => target.id),
    'readFailoverTargets: the reader alone',
  ).toEqual([reader]);
  await api.operateCluster(studio.endpoint, id, { kind: 'failover', target: reader }, studio.signal);
  const failedOver = await clusterAtRest(
    ctx,
    port,
    api,
    id,
    undefined,
    (each) => each.members.find((member) => member.writer)?.id === reader,
  );
  expect(
    (await held(api, studio.endpoint, id, studio.signal)).members
      .filter((member) => member.writer)
      .map((member) => member.id),
    'after a fail-over to it: getCluster names it the writer, as the emulator reports',
  ).toEqual(failedOver.members.filter((member) => member.writer).map((member) => member.id));

  for (const member of members) {
    await instanceAtRest(ctx, port, api, member);
    await api.actOnInstance(studio.endpoint, 'delete', member, studio.signal);
  }
  const emptied = await waitFor(STATUS_BOUND_MS, async () => {
    for (const member of members) if ((await instanceDirect(ctx, port, member)) !== null) return undefined;
    return true;
  });
  expect(emptied, 'the members deleted with actOnInstance: the emulator holds neither').toBe(true);
  await clusterAtRest(ctx, port, api, id, undefined, (each) => each.members.length === 0);
  expect(
    api.clusterDeleteAvailability(api.deleteTarget(await held(api, studio.endpoint, id, studio.signal))),
    'clusterDeleteAvailability of what getCluster then gives: the cluster can be deleted',
  ).toEqual({ available: true });

  await api.deleteCluster(studio.endpoint, id, studio.signal);
  const gone = await waitFor(STATUS_BOUND_MS, async () =>
    (await api.getCluster(studio.endpoint, id, studio.signal)).found ? undefined : true,
  );
  expect(gone, 'after deleteCluster: getCluster, repeated, comes to "not found"').toBe(true);
  expect(await clusterDirect(ctx, port, id), 'and the emulator holds no cluster of the identifier').toBeNull();
});

test('studio.rds-request-operate-a-cluster', async ({ ctx, studio }) => {
  test.setTimeout(540_000);
  const { port, prefix, seed } = seeded(ctx, 'rqoper');
  const api = await rdsApi(studio);
  const second = await seed.group(`${prefix}-sg2`);
  const given = await seed.cluster({ id: `${prefix}-c`, engine: 'aurora-postgresql' });
  const id = given.id;
  const member = await seed.instance({
    id: `${prefix}-m`,
    engine: given.engine,
    instanceClass: 'db.r6g.large',
    clusterId: id,
  });
  await instanceAtRest(ctx, port, api, member);
  const before = await clusterAtRest(ctx, port, api, id);
  const endpoint = studio.endpoint;

  const atFirst = await held(api, endpoint, id, studio.signal);
  expect(offered(api, atFirst), 'at rest: stopping is allowed and starting is not').toEqual({
    stop: true,
    start: false,
    kind: 'success',
  });
  expect(
    [atFirst.deletionProtection, before.protection],
    'its protection is off, as the emulator reports for this cluster made without it',
  ).toEqual([false, false]);

  await api.operateCluster(endpoint, id, { kind: 'stop' }, studio.signal);
  const stopped = await clusterAtRest(ctx, port, api, id, before.status);
  expect(stopped.status, 'after stop: the emulator reports another status').not.toBe(before.status);
  const whileStopped = offered(api, await held(api, endpoint, id, studio.signal));
  expect([whileStopped.stop, whileStopped.start], 'stopping is not allowed and starting is').toEqual([false, true]);
  expect(whileStopped.kind, 'and the kind of its status differs').not.toBe('success');

  await api.operateCluster(endpoint, id, { kind: 'start' }, studio.signal);
  await clusterAtRest(ctx, port, api, id, stopped.status);
  expect(offered(api, await held(api, endpoint, id, studio.signal)), 'after start: as at first').toEqual({
    stop: true,
    start: false,
    kind: 'success',
  });

  await api.operateCluster(endpoint, id, { kind: 'modify', changes: { deletionProtection: true } }, studio.signal);
  const guarded = await clusterAtRest(ctx, port, api, id, undefined, (cluster) => cluster.protection);
  expect(
    [guarded.protection, (await held(api, endpoint, id, studio.signal)).deletionProtection],
    'a modify of deletion protection alone: the emulator reports it on, and getCluster gives it on',
  ).toEqual([true, true]);

  await api.operateCluster(endpoint, id, { kind: 'modify', changes: { securityGroupIds: [second] } }, studio.signal);
  const regrouped = await clusterAtRest(
    ctx,
    port,
    api,
    id,
    undefined,
    (cluster) => cluster.groups.length === 1 && cluster.groups[0] === second,
  );
  expect(regrouped.groups, 'a modify of the security groups: the emulator reports them').toEqual([second]);

  if (before.version === undefined) throw new EnvError(`the emulator reports no version of ${id}`);
  const current = await clusterStorageDirect(ctx, port, id);
  const types = api
    .storageTypes(await api.readOrderableRows(endpoint, given.engine, before.version, studio.signal))
    .map((type) => type.type);
  const storageType = types.find((type) => type !== current) ?? types[0];
  if (storageType === undefined) throw new EnvError(`the emulator gives no storage type of ${given.engine}`);
  await api.operateCluster(endpoint, id, { kind: 'modify', changes: { storageType } }, studio.signal);
  const stored = await waitFor(STATUS_BOUND_MS, async () => {
    await clusterAtRest(ctx, port, api, id);
    return (await clusterStorageDirect(ctx, port, id)) === storageType ? true : undefined;
  });
  expect(
    stored,
    `a modify of the storage type to ${storageType}, of a row the emulator gives: the emulator reports it`,
  ).toBe(true);

  const targets = await api.readUpgradeTargets(endpoint, given.engine, before.version, studio.signal);
  const target = targets.find((each) => !each.major) ?? targets[0];
  if (target === undefined) {
    ctx.log(
      `readUpgradeTargets gives no target of ${given.engine} ${before.version}: the version line has nothing to modify`,
    );
  } else {
    await api.operateCluster(endpoint, id, { kind: 'modify', changes: { version: target } }, studio.signal);
    const upgraded = await clusterAtRest(
      ctx,
      port,
      api,
      id,
      undefined,
      (cluster) => cluster.version === target.version,
    );
    expect(upgraded.version, 'a modify to the version of a target: the emulator reports that version').toBe(
      target.version,
    );
  }

  await api.operateCluster(endpoint, id, { kind: 'modify', changes: { deletionProtection: false } }, studio.signal);
  const open = await clusterAtRest(ctx, port, api, id, undefined, (cluster) => !cluster.protection);
  expect(
    [open.protection, (await held(api, endpoint, id, studio.signal)).deletionProtection],
    'a modify of deletion protection to off: the emulator reports it off and getCluster gives it off',
  ).toEqual([false, false]);
});
