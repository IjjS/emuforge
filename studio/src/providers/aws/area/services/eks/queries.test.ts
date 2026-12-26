import { EC2Client } from '@aws-sdk/client-ec2';
import { EKSClient, EKSServiceException } from '@aws-sdk/client-eks';
import createWrapper, { type ElementWrapper } from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, renderHook, waitFor } from '@testing-library/react';
import { createElement, createRef, type ReactNode } from 'react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';

import type { CheckResult } from '../../../../../lib/engine/engine-client';
import { AreaRootContext } from '../../area-root';
import type { AreaConnection } from '../../components/emulator-line';
import { usePagedChoices } from '../../components/use-paged-choices';
import type { TokenListing } from '../../components/use-token-listing';
import type { ScreenPageProps } from '../../screens';
import { useUpdateReads } from './activity/update-reads';
import { groupChoices, subnetChoices } from './choices/sources';
import { CLUSTER_PATH, CLUSTERS_PATH } from './contracts';
import * as hooks from './queries';
import { SCREENS } from './screens';

const ENGINE = 'http://127.0.0.1:9941';
const OTHER_ENGINE = 'http://127.0.0.1:9942';
const ARN = 'arn:aws:eks:us-east-1:000000000000:cluster/orders';

/** One request the SDK client was given, left unanswered until the case answers it. */
interface Call {
  operation: string;
  input: Record<string, unknown>;
  signal: AbortSignal;
  answer: (output: object) => Promise<void>;
  refuse: (code: string) => Promise<void>;
}

let calls: Call[];
let client: QueryClient;

function record(
  command: { constructor: { name: string }; input: object },
  { abortSignal }: { abortSignal: AbortSignal },
): Promise<unknown> {
  return new Promise((resolve, reject) => {
    calls.push({
      operation: command.constructor.name.replace(/Command$/, ''),
      input: { ...command.input },
      signal: abortSignal,
      answer: (output) => act(async () => resolve({ $metadata: {}, ...output })),
      refuse: (name) =>
        act(async () =>
          reject(
            new EKSServiceException({
              name,
              message: `${name} message`,
              $fault: 'client',
              $metadata: { httpStatusCode: 400 },
            }),
          ),
        ),
    });
  });
}

beforeEach(() => {
  calls = [];
  client = new QueryClient();
  for (const { prototype } of [EKSClient, EC2Client]) {
    vi.spyOn(prototype as unknown as { send: typeof record }, 'send').mockImplementation(record);
  }
});

afterEach(() => {
  client.clear();
  vi.restoreAllMocks();
});

function mount<Props, Result>(hook: (props: Props) => Result, initialProps: NoInfer<Props>) {
  const wrapper = ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client }, children);
  return renderHook(hook, { initialProps, wrapper });
}

/** The `count`th request so far, once it is sent. */
async function call(count: number): Promise<Call> {
  await waitFor(() => expect(calls).toHaveLength(count));
  return calls[count - 1] as Call;
}

const cluster = (name: string, fields: object = {}) => ({ cluster: { name, ...fields } });

describe('a read whose identity changes while it is outstanding', () => {
  it('shows the cluster of the latest name and engine only, and stops the earlier reads', async () => {
    const { result, rerender } = mount(({ at, name }: { at: string; name: string }) => hooks.useCluster(at, name), {
      at: ENGINE,
      name: 'a',
    });
    const first = await call(1);
    rerender({ at: ENGINE, name: 'b' });
    const second = await call(2);
    expect(first.signal.aborted).toBe(true);
    rerender({ at: OTHER_ENGINE, name: 'b' });
    const third = await call(3);
    expect(second.signal.aborted).toBe(true);

    await third.answer(cluster('b', { version: '1.36' }));
    await waitFor(() => expect(result.current.value).toMatchObject({ value: { name: 'b', version: '1.36' } }));
    await first.answer(cluster('a'));
    await second.answer(cluster('b', { version: '1.30' }));
    expect(result.current.value).toMatchObject({ value: { version: '1.36' } });
  });

  it('shows only the latest version selected', async () => {
    const { result, rerender } = mount(
      (version: string) => hooks.useClusterVersion(ENGINE, { kind: 'selected', version }),
      '1.35',
    );
    const first = await call(1);
    rerender('1.36');
    const second = await call(2);
    expect(first.signal.aborted).toBe(true);
    await second.answer({ clusterVersions: [{ clusterVersion: '1.36' }] });
    await first.answer({ clusterVersions: [{ clusterVersion: '1.35' }] });
    await waitFor(() => expect(result.current.value).toEqual([{ clusterVersion: '1.36' }]));
    expect(calls.map(({ input }) => input)).toEqual([{ clusterVersions: ['1.35'] }, { clusterVersions: ['1.36'] }]);
  });

  it.each<{ record: string; hook: (id: string) => hooks.EksRead<unknown>; output: (id: string) => object }>([
    {
      record: 'update',
      hook: (id: string) => hooks.useUpdate(ENGINE, 'orders', id),
      output: (id: string) => ({ update: { id } }),
    },
    {
      record: 'insight',
      hook: (id: string) => hooks.useInsight(ENGINE, 'orders', id),
      output: (id: string) => ({ insight: { id } }),
    },
  ])('shows only the latest $record chosen', async ({ hook, output }) => {
    const { result, rerender } = mount(hook, 'one');
    const first = await call(1);
    rerender('two');
    const second = await call(2);
    expect(first.signal.aborted).toBe(true);
    await second.answer(output('two'));
    await first.answer(output('one'));
    await waitFor(() => expect(result.current.value).toEqual({ found: true, value: { id: 'two' } }));
  });

  it.each([
    { things: 'subnets', source: subnetChoices, answer: (id: string) => ({ Subnets: [{ SubnetId: id }] }) },
    { things: 'groups', source: groupChoices, answer: (id: string) => ({ SecurityGroups: [{ GroupId: id }] }) },
  ])('offers only the $things of the latest VPC, and asks nothing without one', async ({ source, answer }) => {
    const { result, rerender } = mount(
      ({ vpc }: { vpc: string | undefined }) => usePagedChoices<{ id: string }>(source(ENGINE, vpc) as never, true, ''),
      { vpc: undefined as string | undefined },
    );
    expect(calls).toEqual([]);
    rerender({ vpc: 'vpc-1' });
    const first = await call(1);
    rerender({ vpc: 'vpc-2' });
    const second = await call(2);
    expect(first.signal.aborted).toBe(true);
    await second.answer(answer('of-2'));
    await first.answer(answer('of-1'));
    await waitFor(() => expect(result.current.choices).toMatchObject([{ id: 'of-2' }]));
    expect(second.input).toMatchObject({ Filters: [{ Name: 'vpc-id', Values: ['vpc-2'] }] });
  });

  it('shows only the latest page of updates, and starts another cluster from its first page', async () => {
    const { result, rerender } = mount((name: string) => hooks.useUpdateListing(ENGINE, name, 2), 'orders');
    await (await call(1)).answer({ updateIds: ['u-1'], nextToken: 'n1' });
    await waitFor(() => expect(result.current.items).toEqual(['u-1']));

    act(() => result.current.goToPage(2));
    const next = await call(2);
    expect(next.input).toEqual({ name: 'orders', maxResults: 2, nextToken: 'n1' });
    act(() => result.current.goToPage(1));
    const again = await call(3);
    expect(next.signal.aborted).toBe(true);
    await again.answer({ updateIds: ['u-1b'], nextToken: 'n1' });
    await next.answer({ updateIds: ['u-2'] });
    await waitFor(() => expect(result.current.items).toEqual(['u-1b']));

    rerender('billing');
    expect(result.current.items).toBeUndefined();
    expect((await call(4)).input).toEqual({ name: 'billing', maxResults: 2 });
  });

  it.each<{ list: string; hook: (size: number) => TokenListing<unknown>; page: object; scope: object }>([
    {
      list: 'clusters',
      hook: (size: number) => hooks.useClusterListing(ENGINE, size),
      page: { clusters: ['orders'], nextToken: 'n1' },
      scope: { include: ['all'] },
    },
    {
      list: 'updates',
      hook: (size: number) => hooks.useUpdateListing(ENGINE, 'orders', size),
      page: { updateIds: ['u-1'], nextToken: 'n1' },
      scope: { name: 'orders' },
    },
    {
      list: 'insights',
      hook: (size: number) => hooks.useInsightListing(ENGINE, 'orders', size),
      page: { insights: [{ id: 'i-1' }], nextToken: 'n1' },
      scope: { clusterName: 'orders' },
    },
  ])('starts $list from the first page on every change of size', async ({ hook, page, scope }) => {
    const { result, rerender } = mount(hook, 25);
    await (await call(1)).answer(page);
    await waitFor(() => expect(result.current.openEnd).toBe(true));
    act(() => result.current.goToPage(2));
    const further = await call(2);
    expect(further.input).toEqual({ ...scope, maxResults: 25, nextToken: 'n1' });

    rerender(2);
    const smaller = await call(3);
    expect(further.signal.aborted).toBe(true);
    expect(smaller.input).toEqual({ ...scope, maxResults: 2 });
    expect(result.current).toMatchObject({ currentPage: 1, openEnd: false, loading: true });

    // Back before the smaller size answered: the page left at 25 must not come back.
    rerender(25);
    expect((await call(4)).input).toEqual({ ...scope, maxResults: 25 });
    expect(result.current.currentPage).toBe(1);
  });

  it('stops when the screen is left', async () => {
    const { unmount } = mount(() => hooks.useClusterTags(ENGINE, ARN), undefined);
    const read = await call(1);
    unmount();
    await waitFor(() => expect(read.signal.aborted).toBe(true));
  });

  it('starts a first read over on refresh, and keeps the shown answer while it is read again', async () => {
    const { result } = mount(() => hooks.useInsightsRefresh(ENGINE, 'orders'), undefined);
    const first = await call(1);
    act(() => result.current.refresh());
    const second = await call(2);
    expect(first.signal.aborted).toBe(true);
    await second.answer({ status: 'IN_PROGRESS' });
    await waitFor(() => expect(result.current.value).toMatchObject({ value: { status: 'IN_PROGRESS' } }));

    act(() => result.current.refresh());
    const third = await call(3);
    await waitFor(() => expect(result.current.reading).toBe(true));
    expect(result.current).toMatchObject({ loading: false, value: { value: { status: 'IN_PROGRESS' } } });
    await third.refuse('ServerException');
    await waitFor(() => expect(result.current.failure).toMatchObject({ code: 'ServerException' }));
    expect(result.current.value).toBeUndefined();
  });
});

// Every read of one cluster's pages, mounted together, so a case sees which of them a write starts again.
const READS = {
  ListClusters: { clusters: ['orders'] },
  DescribeCluster: cluster('orders'),
  ListTagsForResource: { tags: {} },
  ListUpdates: { updateIds: ['u-1'] },
  DescribeUpdate: { update: { id: 'u-1' } },
  ListInsights: { insights: [{ id: 'i-1' }] },
  DescribeInsight: { insight: { id: 'i-1' } },
  DescribeInsightsRefresh: { status: 'COMPLETED' },
};

function useEveryRead(at = ENGINE) {
  return [
    hooks.useClusterListing(at),
    hooks.useCluster(at, 'orders'),
    hooks.useClusterTags(at, ARN),
    hooks.useUpdateListing(at, 'orders'),
    hooks.useUpdate(at, 'orders', 'u-1'),
    hooks.useInsightListing(at, 'orders'),
    hooks.useInsight(at, 'orders', 'i-1'),
    hooks.useInsightsRefresh(at, 'orders'),
  ];
}

const UPDATE_READS = ['DescribeCluster', 'DescribeUpdate', 'ListUpdates'];
const INSIGHT_READS = ['DescribeInsight', 'DescribeInsightsRefresh', 'ListInsights'];
const INVENTORY_READS = ['DescribeCluster', 'ListClusters'];
const TAG_READS = ['DescribeCluster', 'ListTagsForResource'];

type Submit = (accepted: (result: unknown) => void) => void;
interface WriteCase {
  operation: string;
  /** The hook, its input already given. */
  use: () => { submit: Submit; pending: boolean; failure: unknown };
  output: object;
  reads: string[];
}

function given<Input, Result>(write: hooks.EksWrite<Input, Result>, input: Input) {
  return { ...write, submit: (accepted: (result: unknown) => void) => write.submit(input, accepted) };
}

const update = { update: { id: 'u-1', status: 'InProgress' } };
const tagged = { name: 'orders', arn: ARN };
const WRITES: WriteCase[] = [
  {
    operation: 'CreateCluster',
    use: () => given(hooks.useCreateCluster(ENGINE), { name: 'orders', roleArn: 'role', resourcesVpcConfig: {} }),
    output: cluster('orders'),
    reads: INVENTORY_READS,
  },
  {
    operation: 'RegisterCluster',
    use: () =>
      given(hooks.useRegisterCluster(ENGINE), {
        name: 'orders',
        connectorConfig: { provider: 'OTHER', roleArn: 'role' },
      }),
    output: cluster('orders'),
    reads: INVENTORY_READS,
  },
  {
    operation: 'DeleteCluster',
    use: () => given(hooks.useDeleteCluster(ENGINE, 'orders'), undefined),
    output: cluster('orders'),
    reads: INVENTORY_READS,
  },
  {
    operation: 'DeregisterCluster',
    use: () => given(hooks.useDeregisterCluster(ENGINE, 'orders'), undefined),
    output: cluster('orders'),
    reads: INVENTORY_READS,
  },
  {
    operation: 'UpdateClusterConfig',
    use: () => given(hooks.useUpdateClusterConfig(ENGINE, 'orders'), { deletionProtection: true }),
    output: update,
    reads: UPDATE_READS,
  },
  {
    operation: 'AssociateEncryptionConfig',
    use: () => given(hooks.useAssociateEncryption(ENGINE, 'orders'), 'key-arn'),
    output: update,
    reads: UPDATE_READS,
  },
  {
    operation: 'UpdateClusterVersion',
    use: () => given(hooks.useUpdateClusterVersion(ENGINE, 'orders'), { version: '1.36' }),
    output: update,
    reads: [...UPDATE_READS, ...INSIGHT_READS],
  },
  {
    operation: 'CancelUpdate',
    use: () => given(hooks.useCancelUpdate(ENGINE, 'orders', 'u-1'), 'u-1'),
    output: update,
    reads: UPDATE_READS,
  },
  {
    operation: 'StartInsightsRefresh',
    use: () => given(hooks.useStartInsightsRefresh(ENGINE, 'orders'), undefined),
    output: { status: 'IN_PROGRESS' },
    reads: INSIGHT_READS,
  },
  {
    operation: 'TagResource',
    use: () => given(hooks.useTagCluster(ENGINE, tagged), { team: 'a' }),
    output: {},
    reads: TAG_READS,
  },
  {
    operation: 'UntagResource',
    use: () => given(hooks.useUntagCluster(ENGINE, tagged), ['team']),
    output: {},
    reads: TAG_READS,
  },
];

describe('a write', () => {
  async function mountWithReads(use: WriteCase['use']) {
    const view = mount(() => {
      useEveryRead();
      return use();
    }, undefined);
    await waitFor(() => expect(calls).toHaveLength(Object.keys(READS).length));
    for (const read of [...calls]) await read.answer(READS[read.operation as keyof typeof READS]);
    await waitFor(() => expect(client.isFetching()).toBe(0));
    calls.length = 0;
    return view;
  }

  const operations = () => calls.map(({ operation }) => operation).sort();

  it.each(WRITES)('$operation is sent once, then exactly the reads it changed start again', async (each) => {
    const { result } = await mountWithReads(each.use);
    const accepted = vi.fn(() => {
      // The result is handed over before any read it changed is asked again.
      expect(operations()).toEqual([each.operation]);
    });
    act(() => {
      result.current.submit(accepted);
      result.current.submit(accepted);
    });
    expect(result.current.pending).toBe(true);
    const write = await call(1);
    expect(accepted).not.toHaveBeenCalled();
    await write.answer(each.output);

    expect(accepted).toHaveBeenCalledOnce();
    await waitFor(() => expect(operations()).toEqual([each.operation, ...each.reads].sort()));
    expect(result.current).toMatchObject({ pending: false, failure: undefined });
  });

  it.each(WRITES)('$operation, refused, hands nothing over and is not sent again', async (each) => {
    const { result } = await mountWithReads(each.use);
    const accepted = vi.fn();
    act(() => result.current.submit(accepted));
    await (await call(1)).refuse('InvalidRequestException');

    await waitFor(() =>
      expect(result.current.failure).toMatchObject({ operation: each.operation, code: 'InvalidRequestException' }),
    );
    // A refused cancellation says the rollback moved on, so its reads alone start again.
    const reads = each.operation === 'CancelUpdate' ? each.reads : [];
    await waitFor(() => expect(operations()).toEqual([each.operation, ...reads].sort()));
    expect(accepted).not.toHaveBeenCalled();
    expect(result.current.pending).toBe(false);
    expect(client.getMutationCache().getAll()).toEqual([]);
  });

  it('drops a read that was sent before the write', async () => {
    const { result } = mount(
      () => ({ read: hooks.useCluster(ENGINE, 'orders'), write: hooks.useUpdateClusterConfig(ENGINE, 'orders') }),
      undefined,
    );
    const stale = await call(1);
    act(() => result.current.write.submit({ deletionProtection: true }));
    await (await call(2)).answer(update);
    const fresh = await call(3);
    expect(stale.signal.aborted).toBe(true);
    await fresh.answer(cluster('orders', { deletionProtection: true }));
    await stale.answer(cluster('orders', { deletionProtection: false }));
    await waitFor(() => expect(result.current.read.value).toMatchObject({ value: { deletionProtection: true } }));
  });

  it('keeps the activation code out of every cache', async () => {
    const { result } = mount(() => hooks.useRegisterCluster(ENGINE), undefined);
    const accepted = vi.fn();
    act(() => result.current.submit({ name: 'edge', connectorConfig: { provider: 'OTHER', roleArn: 'r' } }, accepted));
    await (await call(1)).answer(cluster('edge', { connectorConfig: { activationCode: 'one-time-code' } }));
    expect(accepted).toHaveBeenCalledWith(expect.objectContaining({ activationCode: 'one-time-code' }));
    const cached = [...client.getQueryCache().getAll(), ...client.getMutationCache().getAll()].map(
      ({ state }) => state,
    );
    expect(JSON.stringify([cached, result.current])).not.toContain('one-time-code');
  });

  it('shows neither the wait nor the failure of another cluster', async () => {
    const { result, rerender } = mount((name: string) => hooks.useDeleteCluster(ENGINE, name), 'a');
    act(() => result.current.submit(undefined));
    rerender('b');
    expect(result.current.pending).toBe(false);
    await (await call(1)).refuse('ResourceInUseException');
    expect(result.current.failure).toBeUndefined();
  });
});

describe('a write that settles on a later visit', () => {
  const EMULATOR = { port: 9300, endpoint: 'https://127.0.0.1:9300' };
  const on = (target: string | undefined, engineOrigin = ENGINE): AreaConnection => ({
    result: { kind: 'connected', checkedAt: 1, emulator: EMULATOR, target } as CheckResult,
    engineOrigin,
  });
  const UNANSWERED: AreaConnection = { result: undefined, engineOrigin: ENGINE };
  const UNREACHABLE: AreaConnection = {
    result: { kind: 'engine-unreachable', checkedAt: 2, lastEmulatorPort: undefined },
    engineOrigin: ENGINE,
  };

  /** Every read of the pages, the row of an update among them, and none of them answered. */
  function useVisitedReads({ connection }: ScreenPageProps) {
    useEveryRead(connection.engineOrigin);
    useUpdateReads(connection.engineOrigin, 'orders', ['u-1']);
    return null;
  }
  const READ_COUNT = Object.keys(READS).length + 1;

  /**
   * One page after another over one query client, `first` the connection of the first. Another `visit` mounts the page
   * again, as the area's layout does.
   */
  function visits(use: WriteCase['use'], first = on('a')) {
    let submit: Submit = () => undefined;
    const Writer = hooks.boundToTarget(() => {
      submit = use().submit;
      return null;
    });
    const Reader = hooks.boundToTarget((props) => {
      submit = use().submit;
      return useVisitedReads(props);
    });
    const tree = (Page: typeof Reader, connection: AreaConnection, visit: number) =>
      createElement(QueryClientProvider, { client }, createElement(Page, { key: visit, connection, params: {} }));
    const view = render(tree(Writer, first, 0));
    return {
      /** The write of the page shown. */
      write: async () => {
        const before = calls.length;
        act(() => submit(() => undefined));
        return call(before + 1);
      },
      /** The reads the visit starts. */
      read: async (connection: AreaConnection, visit = 1) => {
        const before = calls.length;
        view.rerender(tree(Reader, connection, visit));
        await waitFor(() => expect(calls).toHaveLength(before + READ_COUNT));
        return calls.slice(before);
      },
      /** The same visit with a later answer of the engine. */
      hear: (connection: AreaConnection, visit = 1) => view.rerender(tree(Reader, connection, visit)),
    };
  }

  let invalidate: MockInstance<QueryClient['invalidateQueries']>;
  beforeEach(() => {
    invalidate = vi.spyOn(QueryClient.prototype, 'invalidateQueries');
  });

  /** Waits until `count` rereads have stopped what they stop and asked for what they ask for. */
  const rereads = (count: number) => waitFor(() => expect(invalidate).toHaveBeenCalledTimes(count));
  /** Waits until those rereads are over. One that asked for a read ends only with its answer, which no case gives. */
  const rereadsOver = (count: number) =>
    waitFor(() =>
      expect(invalidate.mock.settledResults.map(({ type }) => type)).toEqual(Array<string>(count).fill('fulfilled')),
    );
  const stopped = (reads: Call[]) =>
    reads
      .filter(({ signal }) => signal.aborted)
      .map(({ operation }) => operation)
      .sort();
  /** `count` rereads ran to their end and touched none of `reads`, the only ones sent since the write. */
  async function expectUntouched(reads: Call[], count = 1) {
    await rereads(count);
    expect(stopped(reads)).toEqual([]);
    await rereadsOver(count);
    expect(calls).toHaveLength(1 + READ_COUNT);
  }
  /** The row reads one update more. */
  const withRow = (reads: string[]) =>
    [...reads, ...(reads.includes('DescribeUpdate') ? ['DescribeUpdate'] : [])].sort();

  it.each(WRITES)('$operation leaves the pending reads of another target alone', async (each) => {
    const { write, read } = visits(each.use);
    const sent = await write();
    const reads = await read(on('b'));
    await sent.answer(each.output);
    await expectUntouched(reads);
  });

  it.each(WRITES)('$operation starts the pending reads it changed again on the same target', async (each) => {
    const { write, read } = visits(each.use);
    const sent = await write();
    const reads = await read(on('a'));
    await sent.answer(each.output);
    const again = withRow(each.reads);
    await waitFor(() => expect(calls).toHaveLength(1 + READ_COUNT + again.length));
    expect(stopped(reads)).toEqual(again);
    expect(
      calls
        .slice(1 + READ_COUNT)
        .map(({ operation }) => operation)
        .sort(),
    ).toEqual(again);
  });

  const versionWrite = WRITES.find(({ operation }) => operation === 'UpdateClusterVersion') as WriteCase;
  const cancelWrite = WRITES.find(({ operation }) => operation === 'CancelUpdate') as WriteCase;
  const VERSION_READS = withRow(versionWrite.reads);

  it('a refused cancellation leaves another target alone and reads its own again', async () => {
    const { write, read } = visits(cancelWrite.use);
    const sent = await write();
    const other = await read(on('b'), 1);
    const own = await read(on('a'), 2);
    // Leaving the page stopped its reads. None is sent again.
    await waitFor(() => expect(stopped(other)).toHaveLength(READ_COUNT));
    await sent.refuse('InvalidRequestException');
    const again = withRow(cancelWrite.reads);
    await waitFor(() => expect(calls).toHaveLength(1 + 2 * READ_COUNT + again.length));
    expect(stopped(own)).toEqual(again);
  });

  it('a target of the same name behind another engine is another target', async () => {
    const { write, read } = visits(versionWrite.use);
    const sent = await write();
    const reads = await read(on('a', OTHER_ENGINE));
    await sent.answer(versionWrite.output);
    await expectUntouched(reads);
  });

  it.each([
    { name: 'a', again: VERSION_READS },
    { name: 'b', again: [] },
  ])('waits for the engine to name the target, here $name', async ({ name, again }) => {
    const { write, read, hear } = visits(versionWrite.use);
    const sent = await write();
    const reads = await read(UNANSWERED);
    await sent.answer(versionWrite.output);
    await expectUntouched(reads);
    hear(on(name));
    // Each read the write could have changed is decided on its own, whatever the name says.
    const decided = 1 + VERSION_READS.length;
    if (again.length === 0) {
      await expectUntouched(reads, decided);
    } else {
      await rereads(decided);
      await waitFor(() => expect(calls).toHaveLength(1 + READ_COUNT + again.length));
      expect(stopped(reads)).toEqual(again);
    }
  });

  it.each([
    { name: 'a', again: VERSION_READS },
    { name: 'b', again: [] },
  ])('keeps the target last named, here $name, while the engine does not answer', async ({ name, again }) => {
    const { write, read, hear } = visits(versionWrite.use);
    const sent = await write();
    const reads = await read(on(name));
    hear(UNREACHABLE);
    await sent.answer(versionWrite.output);
    if (again.length === 0) {
      await expectUntouched(reads);
    } else {
      await waitFor(() => expect(calls).toHaveLength(1 + READ_COUNT + again.length));
      expect(stopped(reads)).toEqual(again);
    }
  });

  describe.each([
    { engine: 'has not answered', unnamed: UNANSWERED },
    { engine: 'names no target', unnamed: on(undefined) },
  ])('sent while the engine $engine', ({ unnamed }) => {
    it.each([
      { order: 'before', namedFirst: false },
      { order: 'after', namedFirst: true },
    ])('leaves a later visit alone when it settles $order the next target is named', async ({ namedFirst }) => {
      const { write, read, hear } = visits(versionWrite.use, unnamed);
      const sent = await write();
      const reads = await read(unnamed);
      if (namedFirst) hear(on('b'));
      await sent.answer(versionWrite.output);
      await expectUntouched(reads);
      if (!namedFirst) hear(on('b'));

      // The later visit's own write is the only one that starts its reads again, and it does so once.
      const own = await write();
      await own.answer(versionWrite.output);
      await waitFor(() => expect(calls).toHaveLength(2 + READ_COUNT + VERSION_READS.length));
      expect(stopped(reads)).toEqual(VERSION_READS);
      expect(invalidate).toHaveBeenCalledTimes(2);
    });

    it.each([
      { until: 'still unnamed', name: undefined },
      { until: 'named by then', name: 'a' },
    ])('starts the reads of its own visit again, $until', async ({ name }) => {
      const { write, read, hear } = visits(versionWrite.use, unnamed);
      const reads = await read(unnamed);
      const sent = await write();
      if (name !== undefined) hear(on(name));
      await sent.answer(versionWrite.output);
      await waitFor(() => expect(calls).toHaveLength(1 + READ_COUNT + VERSION_READS.length));
      expect(stopped(reads)).toEqual(VERSION_READS);
      expect(invalidate).toHaveBeenCalledTimes(1);
    });
  });

  it.each([
    { target: 'b', again: 0 },
    { target: 'a', again: 1 },
  ])('holds for the registered pages, from target a to $target', async ({ target, again }) => {
    const root = createRef<HTMLDivElement>();
    const tree = (path: string, connection: AreaConnection) => {
      const Page = SCREENS.find(({ paths }) => paths.includes(path))?.Page;
      if (Page === undefined) throw new Error(`No page at ${path}.`);
      const page = createElement(Page, { key: path, connection, params: { name: 'orders' } });
      return createElement(
        QueryClientProvider,
        { client },
        createElement(
          MemoryRouter,
          null,
          createElement(AreaRootContext, { value: root }, createElement('div', { ref: root }, page)),
        ),
      );
    };
    const view = render(tree(CLUSTER_PATH, on('a')));
    await (await call(1)).answer(cluster('orders', { status: 'ACTIVE', arn: ARN }));
    const buttonIn = (scope: ElementWrapper<Element> | null | undefined) =>
      scope?.findAllButtons().find((button) => button.getElement().textContent === 'Delete cluster');
    await waitFor(() => expect(buttonIn(createWrapper())).toBeDefined());
    act(() => buttonIn(createWrapper())?.click());
    await waitFor(() => expect(createWrapper().findModal()?.isVisible()).toBe(true));
    const modal = createWrapper().findModal();
    act(() => modal?.findContent().findInput()?.setInputValue('orders'));
    act(() => buttonIn(modal?.findFooter())?.click());
    await waitFor(() => expect(calls.some(({ operation }) => operation === 'DeleteCluster')).toBe(true));
    const removal = calls.find(({ operation }) => operation === 'DeleteCluster') as Call;

    view.rerender(tree(CLUSTERS_PATH, on(target)));
    const lists = () => calls.filter(({ operation }) => operation === 'ListClusters');
    await waitFor(() => expect(lists()).toHaveLength(1));
    await removal.answer(cluster('orders'));
    await rereads(1);
    expect(lists()[0]?.signal.aborted).toBe(again === 1);
    if (again === 0) await rereadsOver(1);
    else await waitFor(() => expect(lists()).toHaveLength(2));
    expect(lists()).toHaveLength(1 + again);
  });
});

it('a visit ends when the page is left or shows another subject', () => {
  const { result, rerender, unmount } = mount((name: string) => hooks.useVisit(name), 'a');
  const first = result.current();
  expect(first()).toBe(true);
  rerender('b');
  expect(first()).toBe(false);
  rerender('a');
  expect(first()).toBe(false);
  const last = result.current();
  expect(last()).toBe(true);
  unmount();
  expect(last()).toBe(false);
});
