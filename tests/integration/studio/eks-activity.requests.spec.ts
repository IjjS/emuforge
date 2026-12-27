import { randomUUID } from 'node:crypto';
import {
  InsightsRefreshStatus,
  InsightStatusValue,
  NodegroupStatus,
  ResourceNotFoundException,
  UpdateStatus,
} from '@aws-sdk/client-eks';
import { test, expect } from './support/request-check';
import { setup, refusal, type Fixture } from './services/eks/requests';
import { until } from './services/eks/direct';
import { auto } from './services/eks/config';

test('studio.eks-request-update', async ({ ctx, studio }) => {
  const w = await setup(ctx, studio);
  await w.seed((await w.base()).input);
  const { update } = await w.eks.updateClusterConfig({ name: w.name, zonalShiftConfig: { enabled: true } });
  const direct = await w.success(update!.id!);
  const result = await w.call('describeUpdate', w.name, direct.id);
  expect(result).toEqual({ found: true, value: direct });
  expect(w.api.canCancelRollback(await w.active(), result.value)).toBe(false);
  expect((await w.load('activity/status')).updateStatusType(result.value.status)).toBe('success');
});

for (const missing of ['update', 'insight', 'refresh']) {
  test('studio.eks-request-' + missing + '-missing', async ({ ctx, studio }) => {
    const w = await setup(ctx, studio);
    await w.seed((await w.base()).input);
    const clusterName = w.name,
      id = randomUUID();
    const direct =
      missing === 'update'
        ? w.eks.describeUpdate({ name: clusterName, updateId: id })
        : missing === 'insight'
          ? w.eks.describeInsight({ clusterName, id })
          : w.eks.describeInsightsRefresh({ clusterName });
    await expect(direct).rejects.toBeInstanceOf(ResourceNotFoundException);
    const read =
      missing === 'update'
        ? await w.call('describeUpdate', clusterName, id)
        : missing === 'insight'
          ? await w.call('describeInsight', clusterName, id)
          : await w.call('describeInsightsRefresh', clusterName);
    expect(read).toEqual({ found: false, missing });
  });
}

test('studio.eks-request-insight', async ({ ctx, studio }) => {
  const w = await setup(ctx, studio);
  await w.seed((await w.base()).input);
  const clusterName = w.name;
  const id = (await w.eks.listInsights({ clusterName })).insights![0].id!;
  const { insight } = await w.eks.describeInsight({ clusterName, id });
  const result = await w.call('describeInsight', clusterName, id);
  expect(result).toEqual({ found: true, value: insight });
  const { insightStatusType } = await w.load('activity/status');
  const meanings = {
    [InsightStatusValue.PASSING]: 'success',
    [InsightStatusValue.WARNING]: 'warning',
    [InsightStatusValue.ERROR]: 'error',
    [InsightStatusValue.UNKNOWN]: 'info',
  };
  for (const record of [result.value, ...(result.value.resources ?? [])]) {
    const status: InsightStatusValue = record.insightStatus?.status;
    if (status) expect(insightStatusType(status)).toBe(meanings[status]);
  }
});

test('studio.eks-request-refresh', async ({ ctx, studio }) => {
  const w = await setup(ctx, studio);
  await w.seed((await w.base()).input);
  const accepted = await w.call('startInsightsRefresh', w.name);
  expect(accepted.status).toBeTruthy();
  const direct = await w.eks.describeInsightsRefresh({ clusterName: w.name });
  expect(direct.startedAt).toBeTruthy();
  expect([accepted.status, InsightsRefreshStatus.COMPLETED]).toContain(direct.status);
  const { refreshStatusType } = await w.load('activity/status');
  expect(refreshStatusType(accepted.status)).toBe(
    accepted.status === InsightsRefreshStatus.COMPLETED ? 'success' : 'in-progress',
  );
});
test('studio.eks-request-refresh-state', async ({ ctx, studio }) => {
  const w = await setup(ctx, studio);
  await w.seed((await w.base()).input);
  const clusterName = w.name;
  await w.eks.startInsightsRefresh({ clusterName });
  const { status, message, startedAt, endedAt } = await until('completed refresh', async () => {
    const r = await w.eks.describeInsightsRefresh({ clusterName });
    return r.status === InsightsRefreshStatus.COMPLETED ? r : undefined;
  });
  const result = await w.call('describeInsightsRefresh', clusterName);
  expect(result).toEqual({ found: true, value: { status, message, startedAt, endedAt } });
  expect((await w.load('activity/status')).refreshStatusType(result.value.status)).toBe('success');
});

async function lagging(w: Fixture, previous: string, version: string) {
  const { input } = await w.base();
  const nodeRole = (await w.role('node', 'ec2')).Arn!;
  await w.seed({ ...input, version: previous });
  const group = { clusterName: w.name, nodegroupName: w.name + '-node' };
  await w.eks.createNodegroup({ ...group, nodeRole, subnets: input.resourcesVpcConfig.subnetIds });
  const read = async () => (await w.eks.describeNodegroup(group)).nodegroup;
  w.own(async () => {
    await w.active();
    await w.eks.deleteNodegroup(group);
    await until('node group removed', async () => {
      try {
        await read();
        return undefined;
      } catch (error) {
        if (error instanceof ResourceNotFoundException) return true;
        throw error;
      }
    });
  });
  await until('active node group', async () => ((await read())?.status === NodegroupStatus.ACTIVE ? true : undefined));
  const { update } = await w.eks.updateClusterVersion({ name: w.name, version });
  await w.success(update!.id!);
  expect((await w.active()).version).toBe(version);
  expect((await read())?.version).toBe(previous);
  return read;
}
for (const kind of ['upgrade', 'rollback', 'force', 'blocked-version']) {
  test('studio.eks-request-' + kind, async ({ ctx, studio }) => {
    const w = await setup(ctx, studio);
    const { previous, version, next } = await w.versions();
    const read = kind === 'force' || kind === 'blocked-version' ? await lagging(w, previous, version) : undefined;
    if (!read) await w.seed({ ...(await w.base()).input, version });
    const input = {
      name: w.name,
      version: kind === 'rollback' ? previous : next,
      ...(kind === 'upgrade' ? {} : { force: kind === 'force' }),
    };
    const request = w.call('updateClusterVersion', input);
    if (kind === 'blocked-version') await refusal(request, 'UpdateClusterVersion');
    else {
      const update = await request;
      expect((await w.success(update.id)).type).toBe(update.type);
    }
    expect((await w.active()).version).toBe(kind === 'blocked-version' ? version : input.version);
    if (read) expect((await read())?.version).toBe(previous);
  });
}
for (const completed of [false, true]) {
  test(completed ? 'studio.eks-request-settled' : 'studio.eks-request-cancel', async ({ ctx, studio }) => {
    const w = await setup(ctx, studio);
    const { previous, version } = await w.versions();
    const cluster = await w.seed({ ...(await w.base()).input, version, ...auto(true) });
    const { update } = await w.eks.updateClusterVersion({ name: w.name, version: previous });
    const updateId = update!.id!;
    const before = completed ? await w.success(updateId) : update;
    expect(w.api.canCancelRollback(cluster, before)).toBe(!completed);
    const start = studio.requests.length;
    const result = await w.call('cancelUpdate', w.name, updateId).then(
      (value: unknown) => ({ value }),
      (error: Error) => ({ error }),
    );
    const suffix = '/clusters/' + w.name + '/updates/' + updateId + '/cancel-update';
    const sent = studio.requests.slice(start).filter((r) => r.method === 'POST' && r.path.includes('/cancel-update'));
    expect(sent).toHaveLength(1);
    expect(sent[0].path.split('?')[0].endsWith(suffix)).toBe(true);
    const direct = await w.settled(updateId);
    expect(direct.id).toBe(updateId);
    const after = await w.active();
    expect(w.api.canCancelRollback(after, direct)).toBe(false);
    const { updateStatusType } = await w.load('activity/status');
    if ('error' in result) {
      expect(direct.status).toBe(UpdateStatus.SUCCESSFUL);
      expect(updateStatusType(direct.status)).toBe('success');
      expect(after.version).toBe(previous);
      const failure = await refusal(Promise.reject(result.error), 'CancelUpdate');
      const reason = await w.eks.cancelUpdate({ name: w.name, updateId }).then(
        () => undefined,
        (e) => e,
      );
      expect(reason?.message).toBeTruthy();
      expect(failure.message).toBe(reason.message);
      expect(failure.code).toBe(reason.name);
      expect(await w.settled(updateId)).toEqual(direct);
      expect((await w.active()).version).toBe(previous);
    } else {
      expect(completed).toBe(false);
      expect(direct.status).toBe(UpdateStatus.CANCELLED);
      expect(direct.cancellation?.reason).toBeTruthy();
      expect(result.value).toMatchObject({ id: updateId, status: direct.status, cancellation: direct.cancellation });
      expect(updateStatusType(direct.status)).toBe('stopped');
      expect(after.version).toBe(version);
    }
  });
}
