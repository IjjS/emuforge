import {
  ChangeResourceRecordSetsCommand,
  GetHostedZoneCommand,
  ListHealthChecksCommand,
  ListResourceRecordSetsCommand,
  ListTagsForResourceCommand,
  Route53Client,
  TestDNSAnswerCommand,
} from '@aws-sdk/client-route-53';
import Flashbar from '@cloudscape-design/components/flashbar';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useRef, useState } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { AreaRootContext } from '../../../area-root';
import type { AreaConnection } from '../../../components/emulator-line';
import { PageFlashContext, type FlashResult } from '../../../components/page-flash';
import { PageHelpContext } from '../../../components/page-help';
import { PageResourcesContext } from '../../../components/page-resources';
import type { TagsActions } from '../components/tags-actions';
import type { ZoneActions } from '../components/zone-actions';
import { ZoneHelp } from '../help/zone-help';
import { recordTypeOptions } from '../record-types';
import { ZonePage } from './zone-page';

const actions = vi.hoisted(() => ({
  zone: vi.fn(),
  records: vi.fn(),
  tags: vi.fn(),
  realRecords: false,
}));

vi.mock('../components/zone-actions', () => ({
  ZoneActions: (props: Parameters<typeof ZoneActions>[0]) => {
    actions.zone(props);
    return <button onClick={props.onChanged}>Zone changed</button>;
  },
}));
vi.mock('../components/record-actions', async (importOriginal) => {
  const { RecordActions } = await importOriginal<typeof import('../components/record-actions')>();
  return {
    RecordActions: (props: Parameters<typeof RecordActions>[0]) => {
      actions.records(props);
      return actions.realRecords ? (
        <RecordActions {...props} />
      ) : (
        <button onClick={props.onChanged}>Records changed</button>
      );
    },
  };
});
vi.mock('../components/tags-actions', () => ({
  TagsActions: (props: Parameters<typeof TagsActions>[0]) => {
    actions.tags(props);
    return <button onClick={props.onChanged}>Tags changed</button>;
  },
}));

const id = 'Z0123456789ABCD';
const name = 'example.test.';
const origin = 'http://127.0.0.1:8318';
const emulator = { endpoint: 'https://127.0.0.1:9318', port: 9318 };
const connection: AreaConnection = {
  engineOrigin: origin,
  result: { kind: 'connected', emulator, checkedAt: 0 },
};
const stopped: AreaConnection = {
  ...connection,
  result: { kind: 'emulator-unreachable', emulator, checkedAt: 0, reason: 'not_started', message: '' },
};
const notFound = { Code: 'NoSuchHostedZone', message: 'Zone missing.', $metadata: { httpStatusCode: 404 } };
const refusal = { Code: 'InvalidInput', message: 'Refused by Route 53.', $metadata: { httpStatusCode: 400 } };

function zone(comment = 'Original comment', count = 2) {
  return {
    HostedZone: { Id: `/hostedzone/${id}`, Name: name, ResourceRecordSetCount: count, Config: { Comment: comment } },
  };
}

function records(label = 'first') {
  return {
    ResourceRecordSets: [{ Name: `${label}.${name}`, Type: 'TXT', TTL: 300, ResourceRecords: [{ Value: 'value' }] }],
  };
}

function tags(value = 'Original tag') {
  return { ResourceTagSet: { Tags: [{ Key: 'team', Value: value }] } };
}

type Command =
  | GetHostedZoneCommand
  | ListResourceRecordSetsCommand
  | ListTagsForResourceCommand
  | ListHealthChecksCommand
  | TestDNSAnswerCommand
  | ChangeResourceRecordSetsCommand;
const readZone = vi.fn<(input: GetHostedZoneCommand['input']) => Promise<unknown>>();
const readRecords = vi.fn<(input: ListResourceRecordSetsCommand['input']) => Promise<unknown>>();
const readTags = vi.fn<(input: ListTagsForResourceCommand['input']) => Promise<unknown>>();
const readAnswer = vi.fn<(input: TestDNSAnswerCommand['input']) => Promise<unknown>>();
const change = vi.fn<(input: ChangeResourceRecordSetsCommand['input']) => Promise<unknown>>();
let client: QueryClient;

beforeEach(() => {
  vi.clearAllMocks();
  actions.realRecords = false;
  change.mockReset().mockResolvedValue({});
  readZone.mockReset().mockResolvedValue(zone());
  readRecords.mockReset().mockResolvedValue(records());
  readTags.mockReset().mockResolvedValue(tags());
  readAnswer.mockReset().mockResolvedValue({ ResponseCode: 'NOERROR', RecordData: [] });
  vi.spyOn(Route53Client.prototype as { send: (command: Command) => Promise<unknown> }, 'send').mockImplementation(
    (command) => {
      if (command instanceof GetHostedZoneCommand) return readZone(command.input);
      if (command instanceof ListResourceRecordSetsCommand) return readRecords(command.input);
      if (command instanceof ListTagsForResourceCommand) return readTags(command.input);
      if (command instanceof TestDNSAnswerCommand) return readAnswer(command.input);
      if (command instanceof ChangeResourceRecordSetsCommand) return change(command.input);
      return Promise.resolve({});
    },
  );
  client = new QueryClient();
});
afterEach(() => {
  client.clear();
  vi.restoreAllMocks();
});

function open(zoneId = id, areaConnection = connection) {
  const help = vi.fn();
  const resources = vi.fn();
  function Area() {
    const [flash, setFlash] = useState<FlashResult>();
    const [showHelp, setShowHelp] = useState(false);
    const root = useRef<HTMLDivElement>(null);
    return (
      <AreaRootContext.Provider value={root}>
        <PageFlashContext.Provider value={{ show: setFlash, handOver: vi.fn() }}>
          <div ref={root}>
            {flash && <Flashbar items={[...flash]} />}
            {showHelp && <ZoneHelp />}
            <PageHelpContext.Provider
              value={() => {
                help();
                setShowHelp(true);
              }}
            >
              <MemoryRouter initialEntries={[`/aws/route53/hosted-zones/zone/${zoneId}`]}>
                <Routes>
                  <Route
                    path="/aws/route53/hosted-zones/zone/:id"
                    element={<ZonePage connection={areaConnection} params={{ id: zoneId }} />}
                  />
                  <Route path="/aws/route53/hosted-zones" element={<h1>Hosted zones</h1>} />
                </Routes>
              </MemoryRouter>
            </PageHelpContext.Provider>
          </div>
        </PageFlashContext.Provider>
      </AreaRootContext.Provider>
    );
  }
  render(
    <QueryClientProvider client={client}>
      <PageResourcesContext.Provider value={resources}>
        <Area />
      </PageResourcesContext.Provider>
    </QueryClientProvider>,
  );
  return { help, resources };
}

function hold<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((settle, fail) => {
    resolve = settle;
    reject = fail;
  });
  return { promise, resolve, reject };
}

function click(name: string) {
  fireEvent.click(screen.getByRole('button', { name }));
}

function select(label = 'first') {
  fireEvent.click(screen.getByRole('radio', { name: `Select ${label}.${name} TXT` }));
}

function noParts() {
  for (const label of ['Details', 'Records', 'Tags']) {
    expect(screen.queryByRole('heading', { name: label })).toBeNull();
  }
}

async function expectNotFound(zoneId: string) {
  expect(await screen.findByRole('heading', { level: 1, name: 'Hosted zone not found' })).toBeVisible();
  expect(screen.getByText(/The emulator holds no hosted zone with the ID/)).toHaveTextContent(
    `The emulator holds no hosted zone with the ID ${zoneId}.`,
  );
  expect(screen.getByRole('link', { name: 'Go to Hosted zones' })).toHaveAttribute('href', '/aws/route53/hosted-zones');
  noParts();
}

it('reads all three parts together, then shows the zone with its help and notice', async () => {
  const pending = hold<ReturnType<typeof zone>>();
  readZone.mockReturnValueOnce(pending.promise);
  const { help, resources } = open();

  expect(screen.getByText('Loading hosted zone', { exact: true })).toBeVisible();
  expect(readZone).toHaveBeenCalledExactlyOnceWith({ Id: id });
  expect(readRecords).toHaveBeenCalledExactlyOnceWith({ HostedZoneId: id, MaxItems: 100 });
  expect(readTags).toHaveBeenCalledExactlyOnceWith({ ResourceType: 'hostedzone', ResourceId: id });
  expect(resources).toHaveBeenCalledWith({ word: 'hosted zones' });

  await act(() => pending.resolve(zone()));
  expect(await screen.findByRole('heading', { level: 1, name })).toBeVisible();
  for (const label of ['Details', 'Records', 'Tags']) {
    expect(screen.getByRole('heading', { level: 2, name: label })).toBeVisible();
  }
  fireEvent.click(screen.getByText('Info', { exact: true }));
  expect(help).toHaveBeenCalledOnce();
});

it('shows an invalid ID as not found without dispatching any read', async () => {
  open('lower-case');
  await expectNotFound('lower-case');
  expect(readZone).not.toHaveBeenCalled();
  expect(readRecords).not.toHaveBeenCalled();
  expect(readTags).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('link', { name: 'Go to Hosted zones' }));
  expect(await screen.findByRole('heading', { name: 'Hosted zones' })).toBeVisible();
});

it.each(['records first', 'zone first'])('shows only not found when the %s read fails', async (order) => {
  const pendingZone = hold<unknown>();
  const pendingRecords = hold<unknown>();
  readZone.mockReturnValueOnce(pendingZone.promise);
  readRecords.mockReturnValueOnce(pendingRecords.promise);
  open();

  if (order === 'records first') {
    await act(() => pendingRecords.reject(refusal));
    expect(screen.queryByRole('alert')).toBeNull();
    await act(() => pendingZone.reject(notFound));
  } else {
    await act(() => pendingZone.reject(notFound));
    await expectNotFound(id);
    await act(() => pendingRecords.reject(refusal));
  }

  await expectNotFound(id);
  expect(screen.queryByRole('alert')).toBeNull();
});

const otherZoneFailures: [unknown, string, AreaConnection?][] = [
  [new Error('No engine response'), 'did not answer'],
  [refusal, 'Not started on port 9318', stopped],
  [{ Code: 'EmulatorUnavailable', $metadata: { httpStatusCode: 502 } }, 'The emulator did not answer'],
  [{ $metadata: { httpStatusCode: 501 } }, 'Not implemented by the emulator'],
  [{ Code: 'AccessDenied', message: 'Denied by policy.', $metadata: { httpStatusCode: 403 } }, 'Denied by policy.'],
  [refusal, 'Refused by Route 53.'],
];

it.each(otherZoneFailures)(
  'keeps the tables when the zone read fails with %j and retries Details alone',
  async (error, message, areaConnection) => {
    readZone.mockRejectedValueOnce(error);
    open(id, areaConnection);
    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    expect(screen.getByRole('heading', { level: 1, name: id })).toBeVisible();
    expect(await screen.findByRole('rowheader', { name: `first.${name}` })).toBeVisible();
    expect(await screen.findByText('Original tag')).toBeVisible();
    expect(actions.zone).toHaveBeenLastCalledWith(expect.objectContaining({ zone: undefined }));

    click('Try again');
    expect(await screen.findByRole('heading', { level: 1, name })).toBeVisible();
    expect(readZone).toHaveBeenCalledTimes(2);
    expect(readRecords).toHaveBeenCalledOnce();
    expect(readTags).toHaveBeenCalledOnce();
  },
);

it.each(['Records', 'Tags'])('keeps the other parts when %s fails and retries only that part', async (section) => {
  const isRecords = section === 'Records';
  const failed = isRecords ? readRecords : readTags;
  const unaffected = isRecords ? readTags : readRecords;
  failed.mockRejectedValueOnce(refusal);
  open();

  const alert = await screen.findByRole('alert');
  expect(alert).toHaveTextContent('InvalidInput: Refused by Route 53.');
  const table = createWrapper().findAllTables()[isRecords ? 0 : 1];
  const empty = table?.findEmptySlot()?.getElement();
  if (empty === undefined) throw new Error(`Expected the ${section} failure in its table`);
  expect(within(empty).getByRole('alert')).toBe(alert);
  expect(screen.getByText('Original comment')).toBeVisible();
  expect(await screen.findByText(isRecords ? 'Original tag' : `first.${name}`, { exact: true })).toBeVisible();
  if (!isRecords) expect(actions.tags).toHaveBeenLastCalledWith(expect.objectContaining({ tags: undefined }));

  fireEvent.click(within(empty).getByRole('button', { name: 'Try again' }));
  expect(await screen.findByText(isRecords ? `first.${name}` : 'Original tag', { exact: true })).toBeVisible();
  expect(failed).toHaveBeenCalledTimes(2);
  expect(unaffected).toHaveBeenCalledOnce();
  expect(readZone).toHaveBeenCalledOnce();
});

it('passes read values, connection and the current selection to the action parts', async () => {
  const pendingTags = hold<ReturnType<typeof tags>>();
  readTags.mockReturnValueOnce(pendingTags.promise);
  open();
  await screen.findByText(`first.${name}`);
  const expectedZone = {
    id,
    name,
    private: false,
    nameServers: [],
    vpcs: [],
    recordCount: 2,
    comment: 'Original comment',
  };
  expect(actions.zone).toHaveBeenLastCalledWith({ zone: expectedZone, connection, onChanged: expect.any(Function) });
  expect(actions.records).toHaveBeenLastCalledWith({
    zone: expectedZone,
    selected: undefined,
    connection,
    onChanged: expect.any(Function),
  });
  expect(actions.tags).toHaveBeenLastCalledWith({
    zoneId: id,
    tags: undefined,
    connection,
    onChanged: expect.any(Function),
  });
  await act(() => pendingTags.resolve(tags()));
  await screen.findByText('Original tag');
  expect(actions.tags).toHaveBeenLastCalledWith({
    zoneId: id,
    tags: [{ key: 'team', value: 'Original tag' }],
    connection,
    onChanged: expect.any(Function),
  });
  select();
  expect(actions.records).toHaveBeenLastCalledWith(
    expect.objectContaining({
      selected: expect.objectContaining({ name: `first.${name}`, type: 'TXT', ttl: 300 }),
    }),
  );
});

it('refreshes all three reads and clears the selected record', async () => {
  open();
  await screen.findByText(`first.${name}`);
  select();
  expect(screen.getByRole('radio', { name: `Select first.${name} TXT` })).toBeChecked();
  readRecords.mockResolvedValueOnce(records('updated'));
  click('Refresh');
  expect(await screen.findByRole('rowheader', { name: `updated.${name}` })).toBeVisible();

  expect(readZone).toHaveBeenCalledTimes(2);
  expect(readRecords).toHaveBeenCalledTimes(2);
  expect(readTags).toHaveBeenCalledTimes(2);
  expect(actions.records).toHaveBeenLastCalledWith(expect.objectContaining({ selected: undefined }));
});

it('reads the zone alone after a zone change and drops a pre-change read that answers later', async () => {
  const old = hold<ReturnType<typeof zone>>();
  open();
  await screen.findByText('Original comment');
  readZone.mockReturnValueOnce(old.promise).mockResolvedValueOnce(zone('Changed comment'));
  click('Refresh');
  expect(readZone).toHaveBeenCalledTimes(2);
  expect(actions.zone).toHaveBeenLastCalledWith(expect.objectContaining({ zone: undefined }));
  click('Zone changed');

  expect(await screen.findByText('Changed comment')).toBeVisible();
  await act(() => old.resolve(zone('Old comment')));
  expect(screen.getByText('Changed comment')).toBeVisible();
  expect(screen.queryByText('Old comment')).toBeNull();
  expect(readZone).toHaveBeenCalledTimes(3);
  expect(readRecords).toHaveBeenCalledTimes(2);
  expect(readTags).toHaveBeenCalledTimes(2);
});

it('reads the current records page and the zone after a record change and clears selection', async () => {
  readRecords
    .mockResolvedValueOnce({
      ...records(),
      IsTruncated: true,
      NextRecordName: `second.${name}`,
      NextRecordType: 'TXT',
    })
    .mockResolvedValueOnce(records('second'))
    .mockResolvedValueOnce(records('changed'));
  open();
  await screen.findByText(`first.${name}`);
  click('Next page');
  await screen.findByText(`second.${name}`);
  select('second');

  click('Records changed');
  expect(await screen.findByText(`changed.${name}`)).toBeVisible();
  expect(readRecords.mock.calls[2]).toEqual(readRecords.mock.calls[1]);
  expect(readRecords.mock.calls[2]?.[0].StartRecordName).toBe(`second.${name}`);
  expect(readZone).toHaveBeenCalledTimes(2);
  expect(readTags).toHaveBeenCalledOnce();
  expect(actions.records).toHaveBeenLastCalledWith(expect.objectContaining({ selected: undefined }));
});

it.each(['zone first', 'records first'])(
  'shows both updates when the %s answer arrives after a record change',
  async (order) => {
    const oldZone = hold<ReturnType<typeof zone>>();
    const oldRecords = hold<ReturnType<typeof records>>();
    const newZone = hold<ReturnType<typeof zone>>();
    const newRecords = hold<ReturnType<typeof records>>();
    open();
    await screen.findByText(`first.${name}`);

    readZone.mockReturnValueOnce(oldZone.promise).mockReturnValueOnce(newZone.promise);
    readRecords.mockReturnValueOnce(oldRecords.promise).mockReturnValueOnce(newRecords.promise);
    click('Refresh');
    click('Records changed');
    expect(readZone).toHaveBeenCalledTimes(3);
    expect(readRecords).toHaveBeenCalledTimes(3);

    if (order === 'zone first') {
      await act(() => newZone.resolve(zone('Changed count', 17)));
      await screen.findByText('Changed count');
      await act(() => newRecords.resolve(records('new')));
    } else {
      await act(() => newRecords.resolve(records('new')));
      await screen.findByText(`new.${name}`);
      await act(() => newZone.resolve(zone('Changed count', 17)));
    }
    await screen.findByText('Changed count');
    await screen.findByText(`new.${name}`);
    await act(() => {
      oldZone.resolve(zone('Stale comment', 13));
      oldRecords.resolve(records('stale'));
    });

    expect(screen.getByText('17', { exact: true })).toBeVisible();
    expect(screen.getByText(`new.${name}`)).toBeVisible();
    expect(screen.queryByText('13', { exact: true })).toBeNull();
    expect(screen.queryByText(`stale.${name}`)).toBeNull();
  },
);

it('reads tags alone after a tags change and drops a pre-change tags read that answers later', async () => {
  const old = hold<ReturnType<typeof tags>>();
  open();
  await screen.findByText('Original tag');
  readTags.mockReturnValueOnce(old.promise).mockResolvedValueOnce(tags('Updated tag'));
  click('Refresh');
  expect(readTags).toHaveBeenCalledTimes(2);
  click('Tags changed');

  expect(await screen.findByText('Updated tag')).toBeVisible();
  await act(() => old.resolve(tags('Stale tag')));
  await waitFor(() => expect(screen.getByText('Updated tag')).toBeVisible());
  expect(screen.queryByText('Stale tag')).toBeNull();
  expect(readTags).toHaveBeenCalledTimes(3);
  expect(readZone).toHaveBeenCalledTimes(2);
  expect(readRecords).toHaveBeenCalledTimes(2);
});

const routedName = `routed.${name}`;
const siblings = ['blue', 'green'].map((SetIdentifier, index) => ({
  Name: routedName,
  Type: 'A' as const,
  SetIdentifier,
  Weight: index,
  TTL: 60,
  ResourceRecords: [{ Value: `192.0.2.${String(index + 1)}` }],
}));

it('keeps the full cursor and opens the selected outside sibling with current help', async () => {
  actions.realRecords = true;
  readRecords
    .mockResolvedValueOnce({
      ...records(),
      IsTruncated: true,
      NextRecordName: routedName,
      NextRecordType: 'A',
      NextRecordIdentifier: 'blue',
    })
    .mockResolvedValueOnce({ ResourceRecordSets: siblings });
  open();
  await screen.findByText(`first.${name}`);
  click('Next page');
  const green = await screen.findByRole('radio', { name: `Select ${routedName} A green` });
  expect(readRecords).toHaveBeenLastCalledWith({
    HostedZoneId: id,
    MaxItems: 100,
    StartRecordName: routedName,
    StartRecordType: 'A',
    StartRecordIdentifier: 'blue',
  });
  fireEvent.click(green);
  expect(green).toBeChecked();
  expect(screen.getByRole('radio', { name: `Select ${routedName} A blue` })).not.toBeChecked();
  click('Edit');
  const dialog = within(await screen.findByRole('dialog', { name: 'Edit record' }));
  expect(dialog.getByText('green', { exact: true })).toBeVisible();
  expect(dialog.getByRole('textbox', { name: 'Value' })).toHaveValue('192.0.2.2');
  expect(dialog.getByRole('spinbutton', { name: 'Weight' })).toHaveValue(1);
  fireEvent.click(dialog.getByRole('button', { name: 'Cancel' }));
  fireEvent.click(screen.getByText('Info', { exact: true }));
  expect(
    screen.getByText('Create or edit one record at a time. Use values or choose a target record in a hosted zone.'),
  ).toBeVisible();
  expect(change).not.toHaveBeenCalled();
  expect(readRecords).toHaveBeenCalledTimes(2);
});

it.each([
  ['create', 'zone'],
  ['create', 'records'],
  ['edit', 'zone'],
  ['edit', 'records'],
] as const)('keeps the %s flash while %s respond first', async (action, first) => {
  actions.realRecords = true;
  const nextZone = hold<ReturnType<typeof zone>>();
  const nextRecords = hold<unknown>();
  readZone.mockResolvedValueOnce(zone()).mockReturnValueOnce(nextZone.promise);
  readRecords.mockResolvedValueOnce({ ResourceRecordSets: siblings }).mockReturnValueOnce(nextRecords.promise);
  open();
  const selected = await screen.findByRole('radio', { name: `Select ${routedName} A green` });
  const creating = action === 'create';
  if (!creating) fireEvent.click(selected);
  click(creating ? 'Create record' : 'Edit');
  const dialog = within(await screen.findByRole('dialog', { name: creating ? 'Create record' : 'Edit record' }));
  const Name = creating ? `new.${name}` : routedName;
  if (creating) fireEvent.change(dialog.getByRole('textbox', { name: 'Record name' }), { target: { value: 'new' } });
  fireEvent.change(dialog.getByRole('textbox', { name: 'Value' }), { target: { value: '192.0.2.5' } });
  const set = {
    ...(creating ? { Name, Type: 'A', TTL: 300 } : siblings[1]),
    ResourceRecords: [{ Value: '192.0.2.5' }],
  };
  fireEvent.click(dialog.getByRole('button', { name: creating ? 'Create record' : 'Save' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(change).toHaveBeenCalledExactlyOnceWith({
    HostedZoneId: id,
    ChangeBatch: { Changes: [{ Action: creating ? 'CREATE' : 'UPSERT', ResourceRecordSet: set }] },
  });
  expect(readZone).toHaveBeenNthCalledWith(2, { Id: id });
  expect(readRecords).toHaveBeenNthCalledWith(2, { HostedZoneId: id, MaxItems: 100 });
  const message = `Record ${Name} A ${creating ? 'created' : 'saved'}.`;
  const flash = () =>
    expect(createWrapper().findFlashbar()?.findItemsByType('success')[0]?.getElement()).toHaveTextContent(message);
  const finishZone = () => act(() => nextZone.resolve(zone('Updated zone', 3)));
  const finishRecords = () => act(() => nextRecords.resolve({ ResourceRecordSets: [set] }));
  flash();
  if (first === 'zone') {
    await finishZone();
    expect(await screen.findByText('Updated zone')).toBeVisible();
    flash();
    await finishRecords();
  } else {
    await finishRecords();
    expect(await screen.findByText('192.0.2.5')).toBeVisible();
    flash();
    await finishZone();
  }
  expect(await screen.findByText('Updated zone')).toBeVisible();
  expect(await screen.findByText('192.0.2.5')).toBeVisible();
  flash();
  expect(readTags).toHaveBeenCalledOnce();
});

it('keeps the selected row and the existing reads after an edit refusal and Cancel', async () => {
  actions.realRecords = true;
  change.mockRejectedValueOnce({ ...refusal, Code: 'InvalidChangeBatch' });
  readRecords.mockResolvedValueOnce({ ResourceRecordSets: siblings });
  open();
  const selected = await screen.findByRole('radio', { name: `Select ${routedName} A green` });
  fireEvent.click(selected);
  click('Edit');
  const dialog = within(await screen.findByRole('dialog', { name: 'Edit record' }));
  fireEvent.change(dialog.getByRole('textbox', { name: 'Value' }), { target: { value: '192.0.2.5' } });
  fireEvent.click(dialog.getByRole('button', { name: 'Save' }));
  expect(await dialog.findByRole('alert')).toHaveTextContent(refusal.message);
  fireEvent.click(dialog.getByRole('button', { name: 'Cancel' }));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.getByText('192.0.2.2')).toBeVisible();
  expect(selected).toBeChecked();
  expect(readZone).toHaveBeenCalledOnce();
  expect(readRecords).toHaveBeenCalledOnce();
  expect(createWrapper().findFlashbar()).toBeNull();
});

it('tests the apex and a relative name in the current zone without changing its records or selection', async () => {
  actions.realRecords = true;
  open();
  const row = await screen.findByRole('radio', { name: `Select first.${name} TXT` });
  expect(row).not.toBeChecked();
  click('Test DNS answer');

  const modal = await screen.findByRole('dialog', { name: 'Test DNS answer' });
  const dialog = within(modal);
  const recordName = dialog.getByRole('textbox', { name: 'Record name' });
  expect(recordName).toHaveValue('');
  expect(recordName).toHaveAccessibleDescription("Leave empty for the zone's own name.");
  expect(dialog.getByText(name, { exact: true })).toBeVisible();
  expect(dialog.getByText('Ask the emulator for an answer by name and type.')).toBeVisible();

  const type = createWrapper(modal).findSelect();
  if (type === null) throw new Error('Expected a DNS answer type selector');
  act(() => type.openDropdown());
  const dropdown = type.findDropdown();
  expect(dropdown.findOptions()).toHaveLength(17);
  for (const option of recordTypeOptions) {
    expect(dropdown.findOptionByValue(option.value)?.findDescription()?.getElement()).toHaveTextContent(
      option.description,
    );
  }
  fireEvent.mouseUp(dialog.getByText('TXT', { exact: true, selector: '[role="option"] *' }));
  fireEvent.click(dialog.getByRole('button', { name: 'Test DNS answer' }));
  expect(await dialog.findByText('NOERROR')).toBeVisible();
  expect(readAnswer).toHaveBeenNthCalledWith(1, { HostedZoneId: id, RecordName: name, RecordType: 'TXT' });
  fireEvent.click(dialog.getByRole('button', { name: 'Close' }));
  expect(row).not.toBeChecked();

  fireEvent.click(row);
  click('Test DNS answer');
  const reopened = within(await screen.findByRole('dialog', { name: 'Test DNS answer' }));
  fireEvent.change(reopened.getByRole('textbox', { name: 'Record name' }), { target: { value: '*.new' } });
  fireEvent.click(reopened.getByRole('button', { name: 'Test DNS answer' }));
  expect(await reopened.findByText('NOERROR')).toBeVisible();
  expect(readAnswer).toHaveBeenNthCalledWith(2, { HostedZoneId: id, RecordName: `*.new.${name}`, RecordType: 'A' });
  fireEvent.click(reopened.getByRole('button', { name: 'Close' }));

  expect(screen.getByRole('heading', { level: 1, name })).toBeVisible();
  expect(row).toBeChecked();
  expect(change).not.toHaveBeenCalled();
  expect(readZone).toHaveBeenCalledOnce();
  expect(readRecords).toHaveBeenCalledOnce();
  expect(readTags).toHaveBeenCalledOnce();
});
