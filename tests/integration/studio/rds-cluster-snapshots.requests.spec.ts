// Request check of RDS's DB cluster snapshots (issue 740, test-criteria.md, "Request scenarios of RDS"): the request
// functions of `cluster-snapshot-api.ts`, each with the input its dialog gives it, and the emulator asked directly
// what it holds. A snapshot's and a cluster's status are read from the emulator in the run.

import { EnvError } from './support/check';
import { expect, test } from './support/request-check';
import { waitFor } from './support/wait';
import { STATUS_BOUND_MS } from './services/rds/rds';
import { clusterAtRest, ownSnapshots, rdsApi, seededInNetwork, snapshotDirect } from './services/rds/rds-requests';

test('studio.rds-request-cluster-snapshots', async ({ ctx, studio }) => {
  test.setTimeout(480_000);
  const { port, prefix, seed, net } = await seededInNetwork(ctx, 'rqsnap', 75);
  ownSnapshots(ctx, port, prefix);
  const api = await rdsApi(studio);
  const source = await seed.cluster({ id: `${prefix}-c`, engine: 'aurora-postgresql' });
  await clusterAtRest(ctx, port, api, source.id);
  const id = `${prefix}-snap`;

  expect(
    await api.createClusterSnapshot(studio.endpoint, source.id, id, studio.signal, [{ key: 'Team', value: 'checks' }]),
    'createClusterSnapshot answers the identifier',
  ).toBe(id);
  const taken = await waitFor(STATUS_BOUND_MS, async () => {
    const snapshot = await snapshotDirect(ctx, port, id);
    return snapshot !== null && !api.isInProgress(snapshot.status) ? snapshot : undefined;
  });
  if (taken === undefined) throw new Error(`the emulator reports no snapshot ${id} at rest`);
  expect([taken.sourceId, taken.tags], 'the emulator reports the snapshot of that cluster with the tag').toEqual([
    source.id,
    { Team: 'checks' },
  ]);

  let listed: { id: string; sourceId?: string; engine?: string; status: string } | undefined;
  let marker: string | undefined;
  let pages = 0;
  do {
    const page = await api.listClusterSnapshots(studio.endpoint, marker, studio.signal);
    listed = page.items.find((item) => item.id === id);
    marker = page.next;
    pages += 1;
  } while (listed === undefined && marker !== undefined);
  ctx.log(`listClusterSnapshots held ${id} on page ${String(pages)}`);
  expect(
    listed === undefined ? null : { sourceId: listed.sourceId, engine: listed.engine, status: listed.status },
    'listClusterSnapshots: holds it, with the source, engine and status the emulator reports',
  ).toEqual({ sourceId: taken.sourceId, engine: taken.engine, status: taken.status });

  const restored = `${prefix}-r`;
  if (taken.engine === undefined) throw new EnvError(`the emulator reports no engine of the snapshot ${id}`);
  expect(
    await api.restoreClusterSnapshot(
      studio.endpoint,
      id,
      taken.engine,
      {
        identifier: restored,
        subnetGroupName: net.subnetGroup,
        securityGroupIds: [net.inId],
        deletionProtection: true,
        tags: [{ key: 'Restored', value: 'yes' }],
      },
      studio.signal,
    ),
    'restoreClusterSnapshot answers the new identifier',
  ).toBe(restored);
  const cluster = await clusterAtRest(ctx, port, api, restored);
  expect(
    {
      engine: cluster.engine,
      subnetGroup: cluster.subnetGroup,
      groups: cluster.groups,
      protection: cluster.protection,
      tags: cluster.tags,
    },
    'the emulator reports a cluster of the new identifier with each value sent',
  ).toEqual({
    engine: taken.engine,
    subnetGroup: net.subnetGroup,
    groups: [net.inId],
    protection: true,
    tags: { Restored: 'yes' },
  });

  await api.deleteClusterSnapshot(studio.endpoint, id, studio.signal);
  const gone = await waitFor(STATUS_BOUND_MS, async () =>
    (await snapshotDirect(ctx, port, id)) === null ? true : undefined,
  );
  expect(gone, 'after deleteClusterSnapshot: the emulator holds no snapshot of the identifier').toBe(true);
});
