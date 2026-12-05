import {
  GetHostedZoneCommand,
  ListResourceRecordSetsCommand,
  ListTagsForResourceCommand,
  Route53Client,
} from '@aws-sdk/client-route-53';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import type { AreaConnection } from '../../../components/emulator-line';
import { PageHelpContext } from '../../../components/page-help';
import { PageResourcesContext } from '../../../components/page-resources';
import type { RecordActions } from '../components/record-actions';
import type { TagsActions } from '../components/tags-actions';
import type { ZoneActions } from '../components/zone-actions';
import { ZonePage } from './zone-page';

const actions = vi.hoisted(() => ({
  zone: vi.fn(),
  records: vi.fn(),
  tags: vi.fn(),
}));

vi.mock('../components/zone-actions', () => ({
  ZoneActions: (props: Parameters<typeof ZoneActions>[0]) => {
    actions.zone(props);
    return <button onClick={props.onChanged}>Zone changed</button>;
  },
}));
vi.mock('../components/record-actions', () => ({
  RecordActions: (props: Parameters<typeof RecordActions>[0]) => {
    actions.records(props);
    return <button onClick={props.onChanged}>Records changed</button>;
  },
}));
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

type Command = GetHostedZoneCommand | ListResourceRecordSetsCommand | ListTagsForResourceCommand;
const readZone = vi.fn<(input: GetHostedZoneCommand['input']) => Promise<unknown>>();
const readRecords = vi.fn<(input: ListResourceRecordSetsCommand['input']) => Promise<unknown>>();
const readTags = vi.fn<(input: ListTagsForResourceCommand['input']) => Promise<unknown>>();
let client: QueryClient;

beforeEach(() => {
  vi.clearAllMocks();
  readZone.mockReset().mockResolvedValue(zone());
  readRecords.mockReset().mockResolvedValue(records());
  readTags.mockReset().mockResolvedValue(tags());
  vi.spyOn(Route53Client.prototype as { send: (command: Command) => Promise<unknown> }, 'send').mockImplementation(
    (command) => {
      if (command instanceof GetHostedZoneCommand) return readZone(command.input);
      if (command instanceof ListResourceRecordSetsCommand) return readRecords(command.input);
      return readTags(command.input);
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
  render(
    <QueryClientProvider client={client}>
      <PageResourcesContext.Provider value={resources}>
        <PageHelpContext.Provider value={help}>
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
  fireEvent.click(screen.getByRole('button', { name, exact: true }));
}

function select(label = 'first') {
  fireEvent.click(screen.getByRole('radio', { name: `Select ${label}.${name} TXT` }));
}

function noParts() {
  for (const label of ['Details', 'Records', 'Tags']) {
    expect(screen.queryByRole('heading', { name: label, exact: true })).toBeNull();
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
  expect(resources).toHaveBeenCalledWith('hosted zones');

  await act(() => pending.resolve(zone()));
  expect(await screen.findByRole('heading', { level: 1, name })).toBeVisible();
  for (const label of ['Details', 'Records', 'Tags']) {
    expect(screen.getByRole('heading', { level: 2, name: label, exact: true })).toBeVisible();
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
