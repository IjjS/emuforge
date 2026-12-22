import {
  AddTagsToResourceCommand,
  DeleteCacheClusterCommand,
  DescribeCacheClustersCommand,
  ElastiCacheClient,
  ListTagsForResourceCommand,
  RebootCacheClusterCommand,
  RemoveTagsFromResourceCommand,
  type CacheCluster,
  type DescribeCacheClustersCommandOutput,
  type ListTagsForResourceCommandOutput,
  type Tag,
} from '@aws-sdk/client-elasticache';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { RequestError, type RequestFailure } from '../../../../../../lib/aws/request';
import { preloadArea } from '../../../../../../test/area-preload';
import { connected, FakeEngine, renderApp } from '../../../../../../test/home-test-kit';
import { CLUSTERS_PATH, clusterPath } from '../paths';

await preloadArea(() => import('../../../index'));

const ID = 'member-cache';
const ARN = `arn:aws:elasticache:us-east-1:000000000000:cluster:${ID}`;
const GROUP = 'parent-group';
const DETAIL = clusterPath(ID);
const DETAIL_INPUT = { CacheClusterId: ID, ShowCacheNodeInfo: true };
const TAG_INPUT = { ResourceName: ARN };
const FIRST_PAGE = { MaxRecords: 20 };
const NODES = [
  { CacheNodeId: '0001', CustomerAvailabilityZone: 'us-east-1a', CacheNodeStatus: 'available' },
  { CacheNodeId: '0002', CustomerAvailabilityZone: 'us-east-1b', CacheNodeStatus: 'modifying' },
  { CacheNodeId: '0003', CustomerAvailabilityZone: 'us-east-1c', CacheNodeStatus: 'available' },
];

type WriteCommand =
  AddTagsToResourceCommand | DeleteCacheClusterCommand | RebootCacheClusterCommand | RemoveTagsFromResourceCommand;
type Command = DescribeCacheClustersCommand | ListTagsForResourceCommand | WriteCommand;

const describeClusters =
  vi.fn<
    (input: DescribeCacheClustersCommand['input'], signal: AbortSignal) => Promise<DescribeCacheClustersCommandOutput>
  >();
const listTags =
  vi.fn<
    (input: ListTagsForResourceCommand['input'], signal: AbortSignal) => Promise<ListTagsForResourceCommandOutput>
  >();
const write = vi.fn<(command: WriteCommand, signal: AbortSignal) => Promise<unknown>>();

function cluster(overrides: CacheCluster = {}): DescribeCacheClustersCommandOutput {
  return {
    $metadata: {},
    CacheClusters: [
      {
        CacheClusterId: ID,
        CacheClusterStatus: 'available',
        ReplicationGroupId: GROUP,
        ARN,
        CacheNodes: NODES,
        CacheParameterGroup: { CacheNodeIdsToReboot: ['0001', '0002', '0003'] },
        ...overrides,
      },
    ],
  };
}

function tags(...TagList: Tag[]): ListTagsForResourceCommandOutput {
  return { $metadata: {}, TagList };
}

function hold<T>() {
  let resolve!: (value: T) => void;
  const pending = new Promise<T>((settle) => {
    resolve = settle;
  });
  return { pending, resolve };
}

function refusal(failure: RequestFailure) {
  return new RequestError(failure);
}

function other(operation: string, code: string, message: string) {
  return refusal({ kind: 'other', operation, code, message });
}

beforeEach(() => {
  vi.stubGlobal('matchMedia', (media: string) => ({
    media,
    matches: false,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  const engine = new FakeEngine();
  engine.healthAnswers = [connected()];
  vi.stubGlobal('fetch', engine.fetch);
  describeClusters.mockReset().mockResolvedValue(cluster());
  listTags.mockReset().mockResolvedValue(tags({ Key: 'owner', Value: 'team' }));
  write.mockReset().mockResolvedValue({ $metadata: {} });
  vi.spyOn(
    ElastiCacheClient.prototype as {
      send: (command: Command, options: { abortSignal: AbortSignal }) => Promise<unknown>;
    },
    'send',
  ).mockImplementation((command, { abortSignal }) => {
    if (command instanceof DescribeCacheClustersCommand) return describeClusters(command.input, abortSignal);
    if (command instanceof ListTagsForResourceCommand) return listTags(command.input, abortSignal);
    return write(command, abortSignal);
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function writes() {
  return write.mock.calls.map(([command]) => ({ operation: command.constructor.name, input: command.input }));
}

function button(name: string, root: HTMLElement = document.body): HTMLElement {
  return within(root).getByRole('button', { name });
}

function press(name: string, root?: HTMLElement) {
  fireEvent.click(button(name, root));
}

function enter(label: string, value: string, root: HTMLElement) {
  fireEvent.change(within(root).getByRole('textbox', { name: label }), { target: { value } });
}

function flashResult(text: string) {
  return screen.findByText(text, { selector: '[data-flash-text]' });
}

function dialog(name: string) {
  return screen.findByRole('dialog', { name });
}

async function detailReady() {
  renderApp(DETAIL);
  return screen.findByRole('button', { name: 'Add tag' });
}

async function openReboot() {
  const refresh = button('Refresh');
  press('Reboot nodes');
  const modal = await dialog('Reboot nodes');
  await waitFor(() => expect(button('Review reboot', modal)).toBeEnabled());
  return { modal, refresh };
}

function selector(modal: HTMLElement) {
  const control = createWrapper(modal).findMultiselect();
  if (control === null) throw new Error('Cache node selector is missing.');
  return control;
}

async function chooseNodes(modal: HTMLElement, ...ids: string[]) {
  const control = selector(modal);
  const readCount = describeClusters.mock.calls.length;
  control.openDropdown();
  await waitFor(() => expect(describeClusters).toHaveBeenCalledTimes(readCount + 1));
  for (const id of ids) {
    await waitFor(() => expect(control.findDropdown().findOptionByValue(id)).not.toBeNull());
    control.selectOptionByValue(id);
  }
  control.closeDropdown();
}

async function reviewReboot(modal: HTMLElement, ...ids: string[]) {
  await chooseNodes(modal, ...ids);
  press('Review reboot', modal);
  return dialog(`Reboot nodes ${ids.join(', ')} on ${ID} in your local emulator?`);
}

async function confirmDelete() {
  press('Delete');
  const modal = await dialog(`Delete cache cluster ${ID}?`);
  enter(`Type ${ID} to confirm.`, ID, modal);
  return modal;
}

async function confirmRemove(key = 'owner') {
  press(`Remove tag ${key}`);
  return dialog(`Remove tag ${key} from ${ID} in your local emulator?`);
}

it('blocks writes while detail evidence loads, fails, changes status or is superseded', async () => {
  const loading = hold<DescribeCacheClustersCommandOutput>();
  describeClusters
    .mockReturnValueOnce(loading.pending)
    .mockRejectedValueOnce(other('DescribeCacheClusters', 'ClusterReadFailed', 'Read unavailable.'))
    .mockResolvedValueOnce(cluster({ CacheClusterStatus: 'modifying' }))
    .mockResolvedValueOnce(cluster());
  renderApp(DETAIL);
  await screen.findByText('Loading cache cluster');
  for (const name of ['Delete', 'Reboot nodes']) {
    expect(button(name)).toBeDisabled();
    press(name);
  }
  const stale = describeClusters.mock.calls[0]?.[1];
  press('Refresh');
  expect(await screen.findByRole('alert')).toHaveTextContent(`Could not load cache cluster ${ID}.`);
  expect(button('Delete')).toBeDisabled();
  expect(button('Reboot nodes')).toBeDisabled();
  await act(() => loading.resolve(cluster()));
  expect(stale?.aborted).toBe(true);
  press('Retry');
  expect(await screen.findByText('Refresh to check the cluster status.')).toBeInTheDocument();
  for (const name of ['Delete', 'Reboot nodes']) {
    const action = button(name);
    expect(action.matches(':disabled') || action.getAttribute('aria-disabled') === 'true').toBe(true);
    fireEvent.click(action);
  }
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(write).not.toHaveBeenCalled();
  expect(screen.queryByRole('button', { name: 'Add tag' })).toBeNull();
  press('Refresh');
  expect(await screen.findByRole('button', { name: 'Add tag' })).toBeEnabled();
  expect(button('Delete')).toBeEnabled();
  expect(button('Reboot nodes')).toBeEnabled();
  expect(write).not.toHaveBeenCalled();
});

it('keeps a tag read failure local and restores tag actions after Retry', async () => {
  listTags.mockRejectedValueOnce(other('ListTagsForResource', 'TagReadFailed', 'Could not read tag data.'));
  renderApp(DETAIL);
  const failure = await screen.findByRole('alert');
  expect(failure).toHaveTextContent('Could not load tags.');
  expect(button('Reboot nodes')).toBeEnabled();
  expect(button('Delete')).toBeEnabled();
  expect(screen.queryByRole('button', { name: 'Add tag' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Edit tag owner' })).toBeNull();
  press('Retry', failure);
  expect(await screen.findByRole('button', { name: 'Add tag' })).toBeEnabled();
  expect(describeClusters).toHaveBeenCalledTimes(1);
  expect(listTags.mock.calls.map(([input]) => input)).toEqual([TAG_INPUT, TAG_INPUT]);
  expect(write).not.toHaveBeenCalled();
});

it('reloads reboot choices by ID and cannot submit empty, failed or replaced choices', async () => {
  const changedNodes = hold<DescribeCacheClustersCommandOutput>();
  describeClusters
    .mockResolvedValueOnce(cluster())
    .mockResolvedValueOnce(cluster({ CacheNodes: [] }))
    .mockRejectedValueOnce(other('DescribeCacheClusters', 'ReadFailed', 'The nodes could not be read.'))
    .mockResolvedValueOnce(cluster())
    .mockResolvedValueOnce(cluster())
    .mockReturnValueOnce(changedNodes.pending)
    .mockResolvedValueOnce(cluster({ CacheNodes: NODES.slice(2) }));
  await detailReady();
  const refresh = button('Refresh');
  press('Reboot nodes');
  const modal = await dialog('Reboot nodes');
  expect(await within(modal).findByText('No cache nodes available')).toBeInTheDocument();
  const rule = 'Select at least one node to reboot.';
  const field = createWrapper(modal).findFormField();
  expect(field?.findConstraint()?.getElement()).toHaveTextContent(rule);
  expect(field?.findError()).toBeNull();
  press('Review reboot', modal);
  expect(field?.findError()?.getElement()).toHaveTextContent(rule);
  expect(within(modal).getAllByText(rule)).toHaveLength(1);
  selector(modal).openDropdown();
  expect(await within(modal).findByText('Could not load cache nodes.')).toBeInTheDocument();
  expect(button('Review reboot', modal)).toBeDisabled();
  press('Retry', modal);
  await waitFor(() => expect(button('Review reboot', modal)).toBeEnabled());
  const control = selector(modal);
  await chooseNodes(modal, '0001', '0002');
  expect(within(modal).getByRole('button', { name: 'Remove 0001' })).toBeEnabled();
  expect(within(modal).getByRole('button', { name: 'Remove 0002' })).toBeEnabled();
  control.openDropdown();
  await waitFor(() => expect(button('Review reboot', modal)).toBeDisabled());
  expect(control.findDropdown().findOptionByValue('0001')).toBeNull();
  press('Review reboot', modal);
  expect(write).not.toHaveBeenCalled();

  await act(() => changedNodes.resolve(cluster({ CacheNodes: NODES.slice(1) })));
  await waitFor(() => expect(control.findDropdown().findOptionByValue('0002')).not.toBeNull());
  expect(control.findDropdown().findOptionByValue('0002')?.getElement()).toHaveTextContent(
    /0002.*Zone: us-east-1b.*Status: modifying/,
  );
  expect(control.findDropdown().findOptionByValue('0001')).toBeNull();
  expect(within(modal).queryByRole('button', { name: 'Remove 0001' })).toBeNull();
  expect(within(modal).getByRole('button', { name: 'Remove 0002' })).toBeEnabled();
  control.closeDropdown();
  press('Review reboot', modal);
  await dialog(`Reboot nodes 0002 on ${ID} in your local emulator?`);
  fireEvent.click(refresh);
  await dialog('Reboot nodes');
  await waitFor(() => expect(button('Review reboot', modal)).toBeEnabled());
  expect(within(modal).queryByRole('button', { name: 'Remove 0002' })).toBeNull();
  press('Review reboot', modal);
  expect(within(modal).getByText('Select at least one node to reboot.')).toBeInTheDocument();
  expect(describeClusters.mock.calls.map(([input]) => input)).toEqual(Array(7).fill(DETAIL_INPUT));
  expect(write).not.toHaveBeenCalled();
});

it('confirms the cluster, group and exact nonconsecutive reboot IDs once', async () => {
  await detailReady();
  let { modal } = await openReboot();
  let confirmation = await reviewReboot(modal, '0001', '0003');
  expect(confirmation).toHaveTextContent(`Replication group ${GROUP}`);
  press('Cancel', confirmation);
  expect(write).not.toHaveBeenCalled();
  ({ modal } = await openReboot());
  confirmation = await reviewReboot(modal, '0001', '0003');
  const response = hold<unknown>();
  write.mockReturnValueOnce(response.pending);
  press('Reboot nodes', confirmation);
  press('Reboot nodes', confirmation);
  await waitFor(() =>
    expect(writes()).toEqual([
      { operation: 'RebootCacheClusterCommand', input: { CacheClusterId: ID, CacheNodeIdsToReboot: ['0001', '0003'] } },
    ]),
  );
  await act(() => response.resolve({}));
  expect(await flashResult(`Reboot requested for 0001, 0003 on ${ID}.`)).toBeInTheDocument();
});

it.each(['detail', 'tags'] as const)('keeps reboot acceptance when %s settles first', async (first) => {
  const detailReply = hold<DescribeCacheClustersCommandOutput>();
  const tagsReply = hold<ListTagsForResourceCommandOutput>();
  describeClusters
    .mockResolvedValueOnce(cluster())
    .mockResolvedValueOnce(cluster())
    .mockResolvedValueOnce(cluster())
    .mockReturnValueOnce(detailReply.pending);
  listTags.mockResolvedValueOnce(tags({ Key: 'owner', Value: 'team' })).mockReturnValueOnce(tagsReply.pending);
  await detailReady();
  const details = createWrapper(screen.getByRole('region', { name: ID }));
  const { modal } = await openReboot();
  const confirmation = await reviewReboot(modal, '0001', '0003');
  press('Reboot nodes', confirmation);
  const result = await flashResult(`Reboot requested for 0001, 0003 on ${ID}.`);
  await waitFor(() => {
    expect(listTags).toHaveBeenCalledTimes(2);
    expect(describeClusters).toHaveBeenCalledTimes(4);
  });
  const resolveDetail = () =>
    detailReply.resolve(
      cluster({
        CacheClusterStatus: 'rebooting cluster nodes',
        CacheParameterGroup: { CacheNodeIdsToReboot: ['0002'] },
      }),
    );
  const resolveTags = () => tagsReply.resolve(tags({ Key: 'owner', Value: 'fresh tag' }));
  await act(first === 'detail' ? resolveDetail : resolveTags);
  expect(result).toBeInTheDocument();
  await act(first === 'detail' ? resolveTags : resolveDetail);
  await waitFor(() => {
    const status = details
      .findKeyValuePairs()
      ?.findItems()
      .find((field) => field.findLabel()?.getElement().textContent === 'Status');
    expect(status?.findValue()?.getElement()).toHaveTextContent(/^rebooting cluster nodes$/);
  });
  const tagsTable = await screen.findByRole('table', { name: 'Tags' });
  expect(await within(tagsTable).findByText('fresh tag')).toBeInTheDocument();
  const rebootIds = details
    .findAllCopyToClipboards()
    .filter((copy) => copy.findCopyButton().getElement().getAttribute('aria-label') === 'Copy Node needing reboot')
    .map((copy) => copy.findDisplayedText()?.getElement().textContent);
  expect(rebootIds).toEqual(['0002']);
  expect(result).toBeInTheDocument();
});

it('offers a retry of the reboot follow-up read without repeating the write', async () => {
  describeClusters
    .mockResolvedValueOnce(cluster())
    .mockResolvedValueOnce(cluster())
    .mockResolvedValueOnce(cluster())
    .mockRejectedValueOnce(other('DescribeCacheClusters', 'ReadFailed', 'Refresh refused.'));
  await detailReady();
  const { modal } = await openReboot();
  press('Reboot nodes', await reviewReboot(modal, '0003'));
  const result = await flashResult(`Reboot requested for 0003 on ${ID}.`);
  const failure = await screen.findByRole('alert');
  expect(failure).toHaveTextContent(`Could not load cache cluster ${ID}.`);
  press('Retry', failure);
  expect(await screen.findByRole('button', { name: 'Add tag' })).toBeEnabled();
  expect(result).toBeInTheDocument();
  expect(write).toHaveBeenCalledTimes(1);
});

it('requires the exact cluster ID to delete and retains context after a primary refusal', async () => {
  write.mockRejectedValueOnce(
    other('DeleteCacheCluster', 'InvalidCacheClusterState', 'The primary cannot be deleted.'),
  );
  await detailReady();
  press('Delete');
  let modal = await dialog(`Delete cache cluster ${ID}?`);
  expect(modal).toHaveTextContent(
    `This removes ${ID} and its nodes from your local emulator without a final snapshot.`,
  );
  expect(modal).toHaveTextContent(`Replication group ${GROUP}`);
  enter(`Type ${ID} to confirm.`, ID.toUpperCase(), modal);
  expect(button('Delete', modal)).toBeDisabled();
  press('Delete', modal);
  press('Cancel', modal);
  expect(write).not.toHaveBeenCalled();

  modal = await confirmDelete();
  press('Delete', modal);
  press('Delete', modal);
  const error = await within(modal).findByRole('group', { name: /Could not delete cache cluster/ });
  expect(error).toHaveFocus();
  expect(error).toHaveTextContent(`Could not delete cache cluster ${ID}.`);
  expect(error).toHaveTextContent('InvalidCacheClusterState: The primary cannot be deleted.');
  expect(within(modal).getByRole('textbox', { name: `Type ${ID} to confirm.` })).toHaveValue(ID);
  expect(writes()).toEqual([{ operation: 'DeleteCacheClusterCommand', input: { CacheClusterId: ID } }]);
});

it.each(['missing first', 'late stale'] as const)(
  'keeps deletion acceptance and reloads the first page with %s detail',
  async (order) => {
    const old = hold<DescribeCacheClustersCommandOutput>();
    const accepting = hold<unknown>();
    const first = { ...cluster({ CacheClusterId: 'another-cache' }), Marker: 'next-page' };
    describeClusters.mockImplementation((input) => {
      if (input.CacheClusterId !== undefined) {
        const byIdReads = describeClusters.mock.calls.filter(([call]) => call.CacheClusterId === ID).length;
        return byIdReads === 1 ? Promise.resolve(cluster()) : old.pending;
      }
      if (input.Marker !== undefined) return Promise.resolve(cluster());
      const firstPageReads = describeClusters.mock.calls.filter(
        ([call]) => call.CacheClusterId === undefined && call.Marker === undefined,
      ).length;
      if (firstPageReads === 1) return Promise.resolve(first);
      if (order === 'late stale')
        return Promise.reject(other('DescribeCacheClusters', 'ListRefused', 'The list did not answer.'));
      return Promise.resolve(cluster({ CacheClusterStatus: 'deleting' }));
    });
    write.mockReturnValueOnce(accepting.pending);
    const { router } = renderApp(CLUSTERS_PATH);
    await screen.findByRole('link', { name: 'another-cache' });
    press('Next page');
    fireEvent.click(await screen.findByRole('link', { name: ID }));
    await screen.findByRole('button', { name: 'Add tag' });
    const detailContent = screen.getByRole('region', { name: ID });
    const refresh = button('Refresh');
    const modal = await confirmDelete();
    press('Delete', modal);
    await waitFor(() => expect(write).toHaveBeenCalledTimes(1));
    fireEvent.click(refresh);
    await waitFor(() =>
      expect(describeClusters.mock.calls.filter(([input]) => input.CacheClusterId === ID)).toHaveLength(2),
    );

    if (order === 'missing first') {
      await act(() => old.resolve({ $metadata: {}, CacheClusters: [] }));
      await waitFor(() => expect(detailContent).toHaveTextContent(`Cache cluster ${ID} was not found.`));
    }
    await act(() => accepting.resolve({}));
    const result = await flashResult(`Deletion requested for ${ID}.`);
    if (order === 'late stale') {
      expect(await screen.findByRole('alert')).toHaveTextContent('Could not load cache clusters.');
      await act(() => old.resolve(cluster({ EngineVersion: 'superseded detail' })));
      expect(screen.queryByText('superseded detail')).toBeNull();
    } else {
      expect(await screen.findByText('deleting')).toBeInTheDocument();
    }
    expect(router.state.location.pathname).toBe(CLUSTERS_PATH);
    expect(describeClusters.mock.calls.map(([input]) => input)).toEqual([
      FIRST_PAGE,
      { ...FIRST_PAGE, Marker: 'next-page' },
      DETAIL_INPUT,
      DETAIL_INPUT,
      FIRST_PAGE,
    ]);
    expect(result).toBeInTheDocument();
    expect(write).toHaveBeenCalledTimes(1);
  },
);

it('saves a new pair with an empty value and keeps duplicate and whitespace keys distinct for overwrites', async () => {
  const longKey = 'production-environment-x';
  const original = tags(
    { Key: 'team', Value: 'first duplicate' },
    { Key: 'team', Value: 'second duplicate' },
    { Key: ' team ', Value: 'whitespace identity' },
    { Key: longKey, Value: 'development' },
  );
  listTags.mockResolvedValue(original);
  await detailReady();
  const table = screen.getByRole('table', { name: 'Tags' });
  expect(within(table).getAllByRole('button', { name: 'Edit tag team' })).toHaveLength(2);
  expect(within(table).getByRole('button', { name: String.raw`Edit tag \u0020team\u0020` })).toBeInTheDocument();
  const keyCell = within(table).getByRole('rowheader', { name: /production-environment-x/ });
  expect(within(keyCell).getByText(longKey)).toBeVisible();
  expect(within(keyCell).getByRole('button', { name: `Edit tag ${longKey}` })).toBeEnabled();
  expect(within(keyCell).getByRole('button', { name: `Remove tag ${longKey}` })).toBeEnabled();

  press('Add tag');
  const add = await dialog('Add tag');
  enter('Key', 'new key', add);
  press('Save tag', add);
  expect(await flashResult('Tag new key saved.')).toBeInTheDocument();
  const second = await within(await screen.findByRole('row', { name: /second duplicate/ })).findByRole('button', {
    name: 'Edit tag team',
  });
  fireEvent.click(second);
  const edit = await dialog('Edit tag team');
  expect(edit).toHaveTextContent('Replace the value for team');
  expect(within(edit).getByRole('textbox', { name: 'Value - optional' })).toHaveValue('second duplicate');
  enter('Value - optional', 'replacement', edit);
  press('Save tag', edit);
  expect(await flashResult('Tag team saved.')).toBeInTheDocument();

  fireEvent.click(await screen.findByRole('button', { name: 'Add tag' }));
  const overwrite = await dialog('Add tag');
  enter('Key', ' team ', overwrite);
  expect(overwrite).toHaveTextContent(String.raw`(\u0020team\u0020)`);
  enter('Value - optional', 'exact identity', overwrite);
  press('Save tag', overwrite);
  expect(await flashResult(String.raw`Tag \u0020team\u0020 saved.`)).toBeInTheDocument();
  expect(writes()).toEqual([
    { operation: 'AddTagsToResourceCommand', input: { ...TAG_INPUT, Tags: [{ Key: 'new key', Value: '' }] } },
    { operation: 'AddTagsToResourceCommand', input: { ...TAG_INPUT, Tags: [{ Key: 'team', Value: 'replacement' }] } },
    {
      operation: 'AddTagsToResourceCommand',
      input: { ...TAG_INPUT, Tags: [{ Key: ' team ', Value: 'exact identity' }] },
    },
  ]);
});

it('requires the exact tag key with cluster and group context and sends only one key by ARN', async () => {
  listTags.mockResolvedValue(tags({ Key: ' owner ', Value: 'tag data' }));
  await detailReady();
  const key = String.raw`\u0020owner\u0020`;
  const label = `Type ${key} to confirm.`;
  let modal = await confirmRemove(key);
  expect(modal).toHaveTextContent(`Replication group ${GROUP}`);
  enter(label, 'owner', modal);
  expect(button('Remove tag', modal)).toBeDisabled();
  press('Cancel', modal);
  expect(write).not.toHaveBeenCalled();

  modal = await confirmRemove(key);
  enter(label, ' owner ', modal);
  press('Remove tag', modal);
  press('Remove tag', modal);
  expect(await flashResult(`Tag ${key} removed.`)).toBeInTheDocument();
  expect(writes()).toEqual([
    { operation: 'RemoveTagsFromResourceCommand', input: { ...TAG_INPUT, TagKeys: [' owner '] } },
  ]);
});

it.each(['save', 'remove'] as const)(
  'keeps fresh tags and %s acceptance when an older read settles out of order',
  async (action) => {
    const response = hold<unknown>();
    const old = hold<ListTagsForResourceCommandOutput>();
    const fresh = hold<ListTagsForResourceCommandOutput>();
    listTags
      .mockResolvedValueOnce(tags({ Key: 'owner', Value: 'initial value' }))
      .mockReturnValueOnce(old.pending)
      .mockReturnValueOnce(fresh.pending);
    write.mockReturnValueOnce(response.pending);
    await detailReady();
    const refresh = button('Refresh');
    if (action === 'save') {
      press('Edit tag owner');
      const modal = await dialog('Edit tag owner');
      enter('Value - optional', 'changed value', modal);
      press('Save tag', modal);
    } else {
      const modal = await confirmRemove();
      enter('Type owner to confirm.', 'owner', modal);
      press('Remove tag', modal);
    }
    await waitFor(() => expect(write).toHaveBeenCalledTimes(1));
    fireEvent.click(refresh);
    await waitFor(() => expect(listTags).toHaveBeenCalledTimes(2));
    await act(() => response.resolve({}));
    const result = await flashResult(`Tag owner ${action === 'save' ? 'saved' : 'removed'}.`);
    await waitFor(() => expect(listTags).toHaveBeenCalledTimes(3));
    const resolveOld = () => old.resolve(tags({ Key: 'obsolete', Value: 'old receipt' }));
    if (action === 'save') await act(resolveOld);
    await act(() => fresh.resolve(tags({ Key: 'current', Value: 'fresh receipt' })));
    expect(await screen.findByText('fresh receipt')).toBeInTheDocument();
    if (action === 'remove') await act(resolveOld);
    expect(screen.queryByText('old receipt')).toBeNull();
    expect(listTags.mock.calls[1]?.[1].aborted).toBe(true);

    expect(result).toBeInTheDocument();
    expect(write).toHaveBeenCalledTimes(1);
  },
);

it.each(['save', 'remove'] as const)(
  'keeps %s acceptance during a failed follow-up read and its retry',
  async (action) => {
    listTags
      .mockResolvedValueOnce(tags({ Key: 'owner', Value: 'original' }))
      .mockRejectedValueOnce(other('ListTagsForResource', 'TagReadFailed', 'Refresh failed.'))
      .mockResolvedValueOnce(tags({ Key: 'current', Value: 'retried tags' }));
    await detailReady();
    if (action === 'save') {
      press('Edit tag owner');
      const modal = await dialog('Edit tag owner');
      enter('Value - optional', 'changed value', modal);
      press('Save tag', modal);
    } else {
      const modal = await confirmRemove();
      enter('Type owner to confirm.', 'owner', modal);
      press('Remove tag', modal);
    }
    const result = await flashResult(`Tag owner ${action === 'save' ? 'saved' : 'removed'}.`);
    const failure = await screen.findByRole('alert');
    expect(failure).toHaveTextContent('Could not load tags.');
    expect(result).toBeInTheDocument();
    expect(button('Delete')).toBeEnabled();
    press('Retry', failure);
    expect(await screen.findByText('retried tags')).toBeInTheDocument();
    expect(result).toBeInTheDocument();
    expect(write).toHaveBeenCalledTimes(1);
  },
);

it('shows a refused reboot with the selected nodes and disables only the named unavailable action', async () => {
  write
    .mockRejectedValueOnce(other('RebootCacheCluster', 'InvalidParameterValue', 'The selected node is gone.'))
    .mockRejectedValueOnce(refusal({ kind: 'not-implemented', operation: 'RebootCacheCluster' }));
  await detailReady();
  const { modal } = await openReboot();
  const confirm = await reviewReboot(modal, '0003');
  press('Reboot nodes', confirm);
  const error = await within(confirm).findByRole('group', { name: /Could not reboot nodes/ });
  expect(error).toHaveFocus();
  expect(error).toHaveTextContent(`Could not reboot nodes 0003 on ${ID}.`);
  expect(error).toHaveTextContent('InvalidParameterValue: The selected node is gone.');
  expect(write).toHaveBeenCalledTimes(1);
  press('Reboot nodes', confirm);
  await within(confirm).findByText('Not implemented by the emulator');
  expect(within(confirm).getByRole('group', { name: /Not implemented by the emulator/ })).toHaveTextContent(
    'RebootCacheCluster',
  );
  expect(
    within(confirm).getByRole('group', { name: /Not implemented by the emulator.*RebootCacheCluster/ }),
  ).toHaveFocus();
  expect(button('Reboot nodes', confirm)).toBeDisabled();
  press('Cancel', confirm);
  expect(button('Reboot nodes')).toBeDisabled();
  expect(button('Delete')).toBeEnabled();
  expect(button('Add tag')).toBeEnabled();
  expect(write).toHaveBeenCalledTimes(2);
});

it('keeps tag edits after denial and keeps the typed key after a missing-tag response', async () => {
  write
    .mockRejectedValueOnce(
      refusal({ kind: 'access-denied', operation: 'AddTagsToResource', message: 'The policy denied tag writes.' }),
    )
    .mockRejectedValueOnce(other('RemoveTagsFromResource', 'TagNotFound', 'The tag is no longer present.'));
  await detailReady();
  press('Edit tag owner');
  const edit = await dialog('Edit tag owner');
  enter('Value - optional', 'keep this value', edit);
  press('Save tag', edit);
  expect(await within(edit).findByRole('group', { name: /AddTagsToResource was refused/ })).toHaveTextContent(
    'AddTagsToResource was refused: The policy denied tag writes.',
  );
  expect(within(edit).getByRole('textbox', { name: 'Value - optional' })).toHaveValue('keep this value');
  expect(write).toHaveBeenCalledTimes(1);
  press('Cancel', edit);

  const remove = await confirmRemove();
  enter('Type owner to confirm.', 'owner', remove);
  press('Remove tag', remove);
  const error = await within(remove).findByRole('group', { name: /Could not remove tag owner/ });
  expect(error).toHaveFocus();
  expect(error).toHaveTextContent('Could not remove tag owner.');
  expect(error).toHaveTextContent('TagNotFound: The tag is no longer present.');
  expect(within(remove).getByRole('textbox', { name: 'Type owner to confirm.' })).toHaveValue('owner');
  expect(write).toHaveBeenCalledTimes(2);
  expect(listTags).toHaveBeenCalledTimes(1);
});
