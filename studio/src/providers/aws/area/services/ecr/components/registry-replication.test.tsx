import { DescribeRegionsCommand, type DescribeRegionsResult } from '@aws-sdk/client-ec2';
import {
  DescribeRegistryCommand,
  PutReplicationConfigurationCommand,
  type DescribeRegistryResponse,
  type ReplicationDestination,
  type ReplicationRule,
} from '@aws-sdk/client-ecr';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useRef } from 'react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { createAwsClient } from '../../../../../../lib/aws/client-factory';
import { AreaRootContext } from '../../../area-root';
import { AreaFlash } from '../../../components/area-flash';
import { PageFlashContext } from '../../../components/page-flash';
import { useAreaFlash } from '../../../components/use-area-flash';
import { RegistryReplicationSection } from './registry-replication';

vi.mock('../../../../../../lib/aws/client-factory', () => ({ createAwsClient: vi.fn() }));

const endpoint = 'http://127.0.0.1:8309';
const registryId = '000000000007';
const east = 'us-east-1';
const africa = 'af-south-1';
const china = 'cn-north-1';
const editTitle = 'Edit replication';
const clearTitle = 'Clear all replication rules?';
const regionList = {
  Regions: [
    { RegionName: east, OptInStatus: 'opt-in-not-required' },
    { RegionName: africa, OptInStatus: 'not-opted-in' },
  ],
};

type Options = { abortSignal: AbortSignal };
const read = vi.fn<(command: DescribeRegistryCommand, options: Options) => Promise<DescribeRegistryResponse>>();
const regions = vi.fn<(command: DescribeRegionsCommand, options: Options) => Promise<DescribeRegionsResult>>();
const put = vi.fn<(command: PutReplicationConfigurationCommand, options: Options) => Promise<unknown>>();

function registry(rules: ReplicationRule[] = [], id = registryId): DescribeRegistryResponse {
  return { registryId: id, replicationConfiguration: { rules } };
}

function destination(region = east, id = '000000000012'): ReplicationDestination {
  return { region, registryId: id };
}

function rule(destinations: ReplicationDestination[], ...prefixes: string[]): ReplicationRule {
  return {
    destinations,
    ...(prefixes.length === 0
      ? {}
      : { repositoryFilters: prefixes.map((filter) => ({ filter, filterType: 'PREFIX_MATCH' })) }),
  };
}

function refusal(name: string, status: number, message: string) {
  return { name, $metadata: { httpStatusCode: status }, $fault: 'client', message };
}

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  let reject: (error: unknown) => void = () => undefined;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

beforeEach(() => {
  read.mockReset().mockResolvedValue(registry());
  regions.mockReset().mockResolvedValue(regionList);
  put.mockReset().mockResolvedValue({});
  vi.mocked(createAwsClient).mockImplementation(
    () =>
      ({
        send(
          command: DescribeRegistryCommand | DescribeRegionsCommand | PutReplicationConfigurationCommand,
          options: Options,
        ) {
          if (command instanceof DescribeRegistryCommand) return read(command, options);
          if (command instanceof DescribeRegionsCommand) return regions(command, options);
          return put(command, options);
        },
      }) as unknown as ReturnType<typeof createAwsClient>,
  );
});
afterEach(() => vi.unstubAllGlobals());

function mount() {
  const client = new QueryClient();
  function Area({ shown }: { shown: boolean }) {
    const root = useRef<HTMLDivElement>(null);
    const flash = useAreaFlash('/aws/ecr/registry-settings', 0, true);
    return (
      <AreaRootContext.Provider value={root}>
        <PageFlashContext.Provider value={flash.pageFlash}>
          <div ref={root}>
            {flash.shown && <AreaFlash result={flash.shown} onDismiss={flash.dismiss} onAnnounce={flash.announce} />}
            {shown && <RegistryReplicationSection connection={{ engineOrigin: endpoint, result: undefined }} />}
          </div>
        </PageFlashContext.Provider>
      </AreaRootContext.Provider>
    );
  }
  const scene = (shown: boolean) => (
    <MemoryRouter>
      <QueryClientProvider client={client}>
        <Area shown={shown} />
      </QueryClientProvider>
    </MemoryRouter>
  );
  const view = render(scene(true));
  return (shown: boolean) => view.rerender(scene(shown));
}

const editor = () => within(screen.getByRole('dialog', { name: editTitle }));
const save = () => editor().getByRole('button', { name: 'Save changes' });
const refresh = () => fireEvent.click(screen.getByRole('button', { name: 'Refresh replication' }));

async function openEditor() {
  const edit = screen.getByRole('button', { name: 'Edit replication' });
  await waitFor(() => expect(edit).not.toHaveAttribute('aria-disabled', 'true'));
  fireEvent.click(edit);
  const dialog = within(await screen.findByRole('dialog', { name: editTitle }));
  await dialog.findByRole('button', { name: 'Add rule' });
  return dialog;
}

function textField(label: string, groups: ReturnType<typeof within>) {
  return groups.getByRole('textbox', { name: label });
}

function enter(input: HTMLElement, value: string) {
  fireEvent.change(input, { target: { value } });
}

function destinationGroup(index = 1, owner = 1) {
  return editor().getByRole('group', { name: `Destination ${index} in rule ${owner}` });
}

function select(index = 1, owner = 1) {
  const field = createWrapper(destinationGroup(index, owner)).findSelect();
  if (field === null) throw new Error('Expected the destination Region picker.');
  return field;
}

async function chooseRegion(region: string, index = 1, owner = 1) {
  const field = select(index, owner);
  field.openDropdown();
  await waitFor(() => expect(field.findDropdown().findOptionByValue(region)).not.toBeNull());
  act(() => field.selectOptionByValue(region));
}

function escape(target: HTMLElement) {
  fireEvent.keyDown(target, { key: 'Escape', code: 'Escape', keyCode: 27 });
}

function addDestination(owner = 1) {
  fireEvent.click(editor().getByRole('button', { name: `Add destination to rule ${owner}` }));
}

function addRule() {
  fireEvent.click(editor().getByRole('button', { name: 'Add rule' }));
}

function addPrefix(prefix: string, owner = 1) {
  fireEvent.click(editor().getByRole('button', { name: `Add filter to rule ${owner}` }));
  const fields = editor().getAllByRole<HTMLInputElement>('textbox', { name: 'Repository prefix' });
  const input = fields.at(-1);
  if (input === undefined) throw new Error('Expected the new repository prefix field.');
  enter(input, prefix);
}

function expectWrite(rules: ReplicationRule[]) {
  expect(put).toHaveBeenCalledTimes(1);
  expect(put.mock.calls[0]?.[0].input).toStrictEqual({ replicationConfiguration: { rules } });
}

it('reads an empty registry without parameters, copies its exact ID, and renders ordered replacement data', async () => {
  const writeText = vi.fn<(value: string) => Promise<void>>().mockResolvedValue(undefined);
  vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
  const repeated = rule([destination(), destination(), destination(africa, '000000000056')], 'team/', 'p', 'team/');
  read.mockResolvedValueOnce(registry()).mockResolvedValueOnce(registry([repeated, rule([]), repeated, rule([])]));
  mount();
  expect(await screen.findByText('No replication rules')).toBeInTheDocument();
  expect(read).toHaveBeenCalledTimes(1);
  expect(read.mock.calls[0]?.[0].input).toStrictEqual({});
  fireEvent.click(screen.getByRole('button', { name: 'Copy Registry ID' }));
  await waitFor(() => expect(writeText).toHaveBeenCalledExactlyOnceWith(registryId));

  refresh();
  expect(screen.queryByText('No replication rules')).not.toBeInTheDocument();
  const rules = await screen.findAllByRole('region', { name: /^Rule / });
  expect(rules.map((item) => item.getAttribute('aria-label'))).toEqual(['Rule 1', 'Rule 2', 'Rule 3', 'Rule 4']);
  const first = within(screen.getByRole('region', { name: 'Rule 1' }));
  expect(first.getAllByRole('cell').map((cell) => cell.textContent)).toEqual([
    east,
    '000000000012',
    east,
    '000000000012',
    africa,
    '000000000056',
  ]);
  expect(first.getAllByRole('listitem').map((item) => item.textContent)).toEqual(['team/', 'p', 'team/']);
  expect(within(screen.getByRole('region', { name: 'Rule 3' })).getAllByRole('cell')).toHaveLength(6);
  const second = within(screen.getByRole('region', { name: 'Rule 2' }));
  expect(second.getByText('No destinations')).toBeInTheDocument();
  expect(second.getByText('No repository filters')).toBeInTheDocument();
});

it('distinguishes a missing replication configuration from saved empty rules', async () => {
  read.mockResolvedValueOnce({ registryId });
  mount();
  expect(await screen.findByText('No replication configuration')).toBeInTheDocument();
  expect(screen.queryByText('No replication rules')).not.toBeInTheDocument();
});

it('offers all returned Region codes and statuses and sends an unlisted starting Region unchanged', async () => {
  read.mockResolvedValue(registry([rule([destination(china)])]));
  mount();
  await openEditor();
  expect(regions).not.toHaveBeenCalled();
  const field = select();
  field.openDropdown();
  await waitFor(() =>
    expect(field.findDropdown().findOptionByValue(east)?.getElement()).toHaveTextContent('opt-in-not-required'),
  );
  expect(field.findDropdown().findOptionByValue(africa)?.getElement()).toHaveTextContent('not-opted-in');
  expect(regions.mock.calls[0]?.[0].input).toStrictEqual({ AllRegions: true });
  expect(field.findTrigger().getElement()).toHaveTextContent("Not in the emulator's list");
  field.closeDropdown();
  addPrefix('p');
  fireEvent.click(save());
  expectWrite([rule([destination(china)], 'p')]);
  expect(await screen.findByText('Replication saved.')).toBeInTheDocument();
});

it('keeps remaining identities when removing a middle destination, filter and rule', async () => {
  const first = rule([destination(), destination(africa), destination(china)], 'one', 'two', 'three');
  read.mockResolvedValue(registry([first, rule([]), rule([destination(east, '000000000055')], 'last')]));
  mount();
  const body = await openEditor();
  const remainingId = textField('Registry ID', within(destinationGroup(3)));
  const remainingRegion = select(3).findTrigger().getElement();
  const remainingPrefix = textField(
    'Repository prefix',
    within(body.getByRole('group', { name: 'Filter 3 in rule 1' })),
  );
  const lastRuleId = textField('Registry ID', within(destinationGroup(1, 3)));
  enter(remainingId, '000000000021');
  enter(remainingPrefix, 'three/updated');
  enter(lastRuleId, '000000000056');
  await chooseRegion(africa, 3);
  for (const label of ['Remove destination 2 in rule 1', 'Remove filter 2 in rule 1', 'Remove rule 2']) {
    fireEvent.click(body.getByRole('button', { name: label }));
  }
  expect(textField('Registry ID', within(destinationGroup(2)))).toBe(remainingId);
  expect(select(2).findTrigger().getElement()).toBe(remainingRegion);
  expect(textField('Repository prefix', within(body.getByRole('group', { name: 'Filter 2 in rule 1' })))).toBe(
    remainingPrefix,
  );
  expect(textField('Registry ID', within(destinationGroup(1, 2)))).toBe(lastRuleId);
  fireEvent.click(save());
  expectWrite([
    rule([destination(), destination(africa, '000000000021')], 'one', 'three/updated'),
    rule([destination(east, '000000000056')], 'last'),
  ]);
  expect(await screen.findByText('Replication saved.')).toBeInTheDocument();
});

it('requires a Region and twelve-digit ID and saves an unfiltered destination with its leading zeros', async () => {
  mount();
  await openEditor();
  addRule();
  addDestination();
  const row = within(destinationGroup());
  expect(row.getByText('Choose a Region.')).toBeInTheDocument();
  const id = textField('Registry ID', row);
  expect(id).toHaveAccessibleDescription('Enter 12 digits.');
  enter(id, '00012345678x');
  fireEvent.click(save());
  expect(put).not.toHaveBeenCalled();
  await chooseRegion(east);
  expect(row.getByText('Registry ID must contain 12 digits.')).toBeInTheDocument();
  expect(save()).toBeDisabled();
  enter(id, '000123456789');
  fireEvent.click(save());
  expectWrite([rule([destination(east, '000123456789')])]);
  expect(await screen.findByText('Replication saved.')).toBeInTheDocument();
});

it('sends eleven ordered rules including repeated destinations, repeated prefixes, and zero destinations', async () => {
  mount();
  await openEditor();
  addRule();
  for (const index of [1, 2]) {
    addDestination();
    await chooseRegion(east, index);
    enter(textField('Registry ID', within(destinationGroup(index))), registryId);
  }
  for (const prefix of ['p', 'team/', 'prod*', 'p']) addPrefix(prefix);
  for (let position = 2; position <= 11; position += 1) addRule();
  addPrefix('last', 11);
  fireEvent.click(save());
  expectWrite([
    rule([destination(east, registryId), destination(east, registryId)], 'p', 'team/', 'prod*', 'p'),
    ...Array.from({ length: 9 }, () => rule([])),
    rule([], 'last'),
  ]);
  expect(await screen.findByText('Replication saved.')).toBeInTheDocument();
});

it('opens on the latest externally replaced fields and sends nothing when the values are restored', async () => {
  read.mockResolvedValueOnce(registry([rule([destination()], 'previous')]));
  read.mockResolvedValueOnce(
    registry([rule([destination(china), destination(africa, '000000000055')], 'fresh'), rule([], 'second')]),
  );
  mount();
  expect(await screen.findByText('previous')).toBeInTheDocument();
  const body = await openEditor();
  expect(select().findTrigger().getElement()).toHaveTextContent(china);
  expect(select(2).findTrigger().getElement()).toHaveTextContent(africa);
  const prefixes = body.getAllByRole<HTMLInputElement>('textbox', { name: 'Repository prefix' });
  expect(prefixes.map((input) => input.value)).toEqual(['fresh', 'second']);
  const id = textField('Registry ID', within(destinationGroup(2)));
  expect(id).toHaveValue('000000000055');
  expect(save()).toBeDisabled();
  enter(id, '000000000056');
  expect(save()).toBeEnabled();
  enter(id, '000000000055');
  expect(save()).toBeDisabled();
  fireEvent.click(save());
  expect(put).not.toHaveBeenCalled();
});

it('confirms clearing saved rules with the required word and keeps an empty draft when returning to edit', async () => {
  read.mockResolvedValue(registry([rule([destination()]), rule([], 'team/')]));
  mount();
  const body = await openEditor();
  fireEvent.click(body.getByRole('button', { name: 'Remove rule 1' }));
  fireEvent.click(body.getByRole('button', { name: 'Remove rule 1' }));
  fireEvent.click(save());
  let confirmation = within(screen.getByRole('dialog', { name: clearTitle }));
  fireEvent.click(confirmation.getByRole('button', { name: 'Keep editing' }));
  expect(editor().getByText('No replication rules')).toBeInTheDocument();
  expect(put).not.toHaveBeenCalled();

  fireEvent.click(save());
  confirmation = within(screen.getByRole('dialog', { name: clearTitle }));
  const input = textField('To confirm, type “clear” in the field.', confirmation);
  const clear = confirmation.getByRole('button', { name: 'Clear rules' });
  enter(input, 'CLEAR');
  fireEvent.click(clear);
  expect(clear).toBeDisabled();
  expect(put).not.toHaveBeenCalled();
  read.mockResolvedValueOnce(registry());
  enter(input, 'clear');
  fireEvent.click(clear);
  expectWrite([]);
  expect(await screen.findByText('Replication saved.')).toBeInTheDocument();
  expect(await screen.findByText('No replication rules')).toBeInTheDocument();
});

it.each([
  [
    refusal('AccessDeniedException', 403, 'The session cannot read the registry'),
    /The session cannot read the registry/,
  ],
  [refusal('ServerException', 500, 'Registry unavailable'), /Registry unavailable/],
  [new TypeError('Failed to fetch'), /Check the engine connection/],
  [refusal('EmulatorUnavailable', 503, 'Local target failed'), /Check the emulator in Connection status/],
])('shows a pending read, request-specific guidance and a working retry for %j', async (problem, guidance) => {
  const answer = deferred<DescribeRegistryResponse>();
  read.mockReturnValueOnce(answer.promise);
  mount();
  expect(screen.getByText('Loading replication…')).toBeInTheDocument();
  expect(screen.queryByText('No replication rules')).not.toBeInTheDocument();
  await act(async () => answer.reject(problem));
  expect(await screen.findByText(guidance)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(await screen.findByText('No replication rules')).toBeInTheDocument();
  expect(read).toHaveBeenCalledTimes(2);
});

it('retries a denied editor read before showing the new fields', async () => {
  read
    .mockResolvedValueOnce(registry([rule([destination()], 'previous')]))
    .mockRejectedValueOnce(refusal('AccessDeniedException', 403, 'The editor read was refused'))
    .mockResolvedValueOnce(registry([rule([destination(africa)], 'fresh')]));
  mount();
  await screen.findByText('previous');
  fireEvent.click(screen.getByRole('button', { name: 'Edit replication' }));
  const body = within(await screen.findByRole('dialog', { name: editTitle }));
  expect(await body.findByText(/The editor read was refused/)).toBeInTheDocument();
  expect(save()).toBeDisabled();
  fireEvent.click(body.getByRole('button', { name: 'Retry' }));
  expect(await body.findByDisplayValue('fresh')).toBeInTheDocument();
  expect(body.queryByDisplayValue('previous')).not.toBeInTheDocument();
});

it('names an unavailable read and leaves Refresh disabled on 501', async () => {
  read.mockRejectedValueOnce(refusal('NotImplemented', 501, 'Unavailable'));
  mount();
  expect(await screen.findByText('Not implemented by the emulator')).toBeInTheDocument();
  expect(screen.getByText(/501 Not Implemented for DescribeRegistry/)).toBeInTheDocument();
  const refreshAction = screen.getByRole('button', { name: 'Refresh replication' });
  expect(refreshAction).toHaveAttribute('aria-disabled', 'true');
  expect(refreshAction).toHaveAccessibleDescription('DescribeRegistry is not implemented by the emulator.');
  expect(screen.getByRole('button', { name: 'Edit replication' })).toHaveAttribute('aria-disabled', 'true');
  expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
});

it('replaces a pending refresh and reads again after leaving and re-entering the section', async () => {
  const outdated = deferred<DescribeRegistryResponse>();
  const previousVisit = deferred<DescribeRegistryResponse>();
  read
    .mockResolvedValueOnce(registry([], '000000000010'))
    .mockReturnValueOnce(outdated.promise)
    .mockResolvedValueOnce(registry([], '000000000020'))
    .mockReturnValueOnce(previousVisit.promise)
    .mockResolvedValueOnce(registry([], '000000000030'));
  const show = mount();
  await screen.findByText('000000000010');
  refresh();
  expect(screen.getByText('Loading replication…')).toBeInTheDocument();
  expect(screen.queryByText('000000000010')).not.toBeInTheDocument();
  await waitFor(() => expect(read).toHaveBeenCalledTimes(2));
  refresh();
  expect(await screen.findByText('000000000020')).toBeInTheDocument();
  await act(async () => outdated.resolve(registry([], '000000000090')));
  expect(screen.queryByText('000000000090')).not.toBeInTheDocument();

  refresh();
  await waitFor(() => expect(read).toHaveBeenCalledTimes(4));
  show(false);
  show(true);
  expect(await screen.findByText('000000000030')).toBeInTheDocument();
  await act(async () => previousVisit.resolve(registry([], '000000000099')));
  expect(screen.queryByText('000000000099')).not.toBeInTheDocument();
  expect(read).toHaveBeenCalledTimes(5);
});

it.each(['Cancel', 'Close', 'Escape'])('dismisses an edited dialog via %s without a save', async (method) => {
  mount();
  const body = await openEditor();
  addRule();
  if (method === 'Escape') escape(body.getByRole('button', { name: 'Cancel' }));
  else fireEvent.click(body.getByRole('button', { name: method }));
  expect(screen.queryByRole('dialog', { name: editTitle })).not.toBeInTheDocument();
  expect(put).not.toHaveBeenCalled();
});

it.each([
  ['InvalidParameterException', 400, 'Cannot replicate to the source Region and registry'],
  ['AccessDeniedException', 403, 'This session cannot change replication'],
])('keeps the draft editable when the save returns %s', async (code, status, reason) => {
  read.mockResolvedValue(registry([rule([destination(east, registryId)])]));
  put.mockRejectedValueOnce(refusal(code, status, reason));
  mount();
  const body = await openEditor();
  addPrefix('prod*');
  fireEvent.click(save());
  const alert = await body.findByRole('group', { name: /Could not save replication/ });
  expect(alert).toHaveFocus();
  expect(alert).toHaveTextContent('Could not save replication.');
  expect(alert).toHaveTextContent(code);
  expect(alert).toHaveTextContent(reason);
  expect(textField('Repository prefix', body)).toHaveValue('prod*');
  expect(save()).toBeEnabled();
  expectWrite([rule([destination(east, registryId)], 'prod*')]);
  expect(screen.queryByText('Replication saved.')).not.toBeInTheDocument();
});

it('names the write operation on 501 and leaves its action unavailable', async () => {
  put.mockRejectedValueOnce(refusal('NotImplemented', 501, 'Unavailable'));
  mount();
  const body = await openEditor();
  addRule();
  fireEvent.click(save());
  expect(await body.findByRole('group', { name: /Not implemented by the emulator/ })).toHaveTextContent(
    /501 Not Implemented for PutReplicationConfiguration/,
  );
  expect(save()).toHaveAttribute('aria-disabled', 'true');
  expect(save()).toHaveAccessibleDescription('PutReplicationConfiguration is not implemented by the emulator.');
  fireEvent.click(save());
  expect(put).toHaveBeenCalledTimes(1);
  fireEvent.click(body.getByRole('button', { name: 'Cancel' }));
  expect(screen.getByRole('button', { name: 'Edit replication' })).toHaveAccessibleDescription(
    'PutReplicationConfiguration is not implemented by the emulator.',
  );
});

it('names the unavailable write on the clear rules confirmation', async () => {
  read.mockResolvedValue(registry([rule([destination()])]));
  put.mockRejectedValueOnce(refusal('NotImplemented', 501, 'Unavailable'));
  mount();
  const body = await openEditor();
  fireEvent.click(body.getByRole('button', { name: 'Remove rule 1' }));
  fireEvent.click(save());
  const confirmation = within(screen.getByRole('dialog', { name: clearTitle }));
  enter(textField('To confirm, type “clear” in the field.', confirmation), 'clear');
  const clear = confirmation.getByRole('button', { name: 'Clear rules' });
  fireEvent.click(clear);
  expect(await confirmation.findByRole('group', { name: /Not implemented by the emulator/ })).toHaveTextContent(
    /501 Not Implemented for PutReplicationConfiguration/,
  );
  expect(clear).toHaveAttribute('aria-disabled', 'true');
  expect(clear).toHaveAccessibleDescription('PutReplicationConfiguration is not implemented by the emulator.');
  fireEvent.click(clear);
  expectWrite([]);
});

it.each(['stale first', 'fresh first', 'read failure'])(
  'blocks duplicate or dismissed saves and keeps the success flash with %s',
  async (order) => {
    const stale = deferred<DescribeRegistryResponse>();
    mount();
    await screen.findByText('No replication rules');
    read.mockReturnValueOnce(stale.promise);
    refresh();
    await waitFor(() => expect(read).toHaveBeenCalledTimes(2));
    refresh();
    await screen.findByText('No replication rules');
    const body = await openEditor();
    addRule();

    const saved = deferred<unknown>();
    const fresh = deferred<DescribeRegistryResponse>();
    put.mockReturnValueOnce(saved.promise);
    read.mockReturnValueOnce(fresh.promise);
    const submit = save();
    fireEvent.click(submit);
    fireEvent.click(submit);
    const cancel = body.getByRole('button', { name: 'Cancel' });
    fireEvent.click(cancel);
    fireEvent.click(body.getByRole('button', { name: 'Close' }));
    escape(submit);
    expect(cancel).toBeDisabled();
    expect(screen.getByRole('dialog', { name: editTitle })).toBeInTheDocument();
    expectWrite([rule([])]);
    expect(read).toHaveBeenCalledTimes(4);

    await act(async () => saved.resolve({}));
    expect(await screen.findByText('Replication saved.')).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: editTitle })).not.toBeInTheDocument();
    expect(screen.getByText('Loading replication…')).toBeInTheDocument();
    await waitFor(() => expect(read).toHaveBeenCalledTimes(5));
    if (order === 'stale first') {
      await act(async () => stale.resolve(registry([], '000000000090')));
      expect(screen.getByText('Loading replication…')).toBeInTheDocument();
    }
    if (order === 'read failure') {
      await act(async () => fresh.reject(refusal('ServerException', 500, 'Read after save failed')));
      expect(await screen.findByText(/Read after save failed/)).toBeInTheDocument();
      expect(screen.queryByText('Could not save replication.')).not.toBeInTheDocument();
    } else {
      await act(async () => fresh.resolve(registry([rule([], 'saved')], '000000000019')));
      expect(await screen.findByText('000000000019')).toBeInTheDocument();
      expect(screen.getByText('saved')).toBeInTheDocument();
    }
    if (order !== 'stale first') await act(async () => stale.resolve(registry([], '000000000090')));
    expect(screen.queryByText('000000000090')).not.toBeInTheDocument();
    expect(screen.queryByText(registryId)).not.toBeInTheDocument();
    expect(screen.getByText('Replication saved.')).toBeInTheDocument();
  },
);

it('loads each picker again on opening, retains its selection, and retries its failed page independently', async () => {
  read.mockResolvedValue(registry([rule([destination(east), destination(africa)])]));
  const stale = deferred<DescribeRegionsResult>();
  regions
    .mockResolvedValueOnce(regionList)
    .mockResolvedValueOnce(regionList)
    .mockReturnValueOnce(stale.promise)
    .mockRejectedValueOnce(refusal('ServerException', 500, 'Regions unavailable'))
    .mockResolvedValueOnce({ Regions: [] })
    .mockResolvedValueOnce({ Regions: [{ RegionName: china, OptInStatus: 'opted-in' }] })
    .mockResolvedValueOnce({ Regions: [{ RegionName: china, OptInStatus: 'opted-in' }] });
  mount();
  await openEditor();
  await chooseRegion(africa, 1);
  await chooseRegion(east, 2);
  const first = select(1);
  const second = select(2);
  first.openDropdown();
  await waitFor(() => expect(regions).toHaveBeenCalledTimes(3));
  expect(first.findStatusIndicator()?.getElement()).toHaveTextContent('Loading Regions');
  first.closeDropdown();
  first.openDropdown();
  await waitFor(() => expect(first.findStatusIndicator()?.getElement()).toHaveTextContent('Regions unavailable'));
  expect(first.findTrigger().getElement()).toHaveTextContent(africa);
  expect(second.findTrigger().getElement()).toHaveTextContent(east);
  const retry = first.findErrorRecoveryButton();
  expect(retry?.getElement()).toHaveAccessibleName('Retry');
  retry?.click();
  await waitFor(() => expect(first.findDropdown().getElement()).toHaveTextContent('No Regions available'));
  first.closeDropdown();
  first.openDropdown();
  await waitFor(() => expect(first.findDropdown().findOptionByValue(china)).not.toBeNull());
  await act(async () => stale.resolve({ Regions: [{ RegionName: 'us-west-1' }] }));
  expect(first.findDropdown().findOptionByValue(china)).not.toBeNull();
  expect(first.findDropdown().findOptionByValue('us-west-1')).toBeNull();
  act(() => first.selectOptionByValue(china));
  await chooseRegion(china, 2);
  fireEvent.click(save());
  expectWrite([rule([destination(china), destination(china)])]);
  expect(await screen.findByText('Replication saved.')).toBeInTheDocument();
});

it('names the Region operation on 501 and keeps the selected Region', async () => {
  read.mockResolvedValue(registry([rule([destination(east)])]));
  regions.mockRejectedValueOnce(refusal('NotImplemented', 501, 'Unavailable'));
  mount();
  await openEditor();
  select().openDropdown();
  expect(await within(destinationGroup()).findByText(/501 Not Implemented for DescribeRegions/)).toBeInTheDocument();
  const trigger = select().findTrigger().getElement();
  expect(trigger).toBeDisabled();
  expect(trigger).toHaveAttribute('aria-expanded', 'false');
  expect(trigger).toHaveTextContent(east);
});
