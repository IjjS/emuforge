import { EC2Client } from '@aws-sdk/client-ec2';
import { EKSClient, EKSServiceException } from '@aws-sdk/client-eks';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { createElement, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { usePagedChoices } from '../../components/use-paged-choices';
import type { TokenListing } from '../../components/use-token-listing';
import { groupChoices, subnetChoices } from './choices/sources';
import * as hooks from './queries';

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

function useEveryRead() {
  return [
    hooks.useClusterListing(ENGINE),
    hooks.useCluster(ENGINE, 'orders'),
    hooks.useClusterTags(ENGINE, ARN),
    hooks.useUpdateListing(ENGINE, 'orders'),
    hooks.useUpdate(ENGINE, 'orders', 'u-1'),
    hooks.useInsightListing(ENGINE, 'orders'),
    hooks.useInsight(ENGINE, 'orders', 'i-1'),
    hooks.useInsightsRefresh(ENGINE, 'orders'),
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
