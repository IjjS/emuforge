import {
  DeleteHostedZoneCommand,
  GetHostedZoneCommand,
  ListHostedZonesCommand,
  Route53Client,
} from '@aws-sdk/client-route-53';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useRef } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { RequestError, type RequestFailure } from '../../../../../../lib/aws/request';
import { AreaRootContext } from '../../../area-root';
import type { AreaConnection } from '../../../components/emulator-line';
import { PageFlashContext } from '../../../components/page-flash';
import { PageHelpContext } from '../../../components/page-help';
import { PageResourcesContext } from '../../../components/page-resources';
import { ROUTE53_KEY } from '../queries';
import { ZonesPage } from './zones-page';

const engineOrigin = 'http://127.0.0.1:8310';
const emulator = { endpoint: 'https://127.0.0.1:9310', port: 9310 };
const connected = { kind: 'connected', emulator, checkedAt: 0 } as const;
const first = { Id: '/hostedzone/Z2', Name: 'orders.test.', ResourceRecordSetCount: 2 };
const second = {
  Id: '/hostedzone/Z1',
  Name: 'internal.test.',
  ResourceRecordSetCount: 3,
  Config: { Comment: 'Private testing', PrivateZone: true },
};
const createPath = '/aws/route53/hosted-zones/create';
type Command = ListHostedZonesCommand | GetHostedZoneCommand | DeleteHostedZoneCommand;

const list = vi.fn<(input: ListHostedZonesCommand['input'], signal: AbortSignal) => Promise<unknown>>();
const read = vi.fn<(input: GetHostedZoneCommand['input']) => Promise<unknown>>();
const remove = vi.fn<(input: DeleteHostedZoneCommand['input']) => Promise<unknown>>();

beforeEach(() => {
  list.mockReset().mockResolvedValue({ HostedZones: [first] });
  read.mockReset().mockResolvedValue({ HostedZone: first });
  remove.mockReset().mockResolvedValue({});
  vi.spyOn(
    Route53Client.prototype as {
      send: (command: Command, options: { abortSignal: AbortSignal }) => Promise<unknown>;
    },
    'send',
  ).mockImplementation((command, { abortSignal }) => {
    if (command instanceof ListHostedZonesCommand) return list(command.input, abortSignal);
    if (command instanceof GetHostedZoneCommand) return read(command.input);
    return remove(command.input);
  });
});
afterEach(() => vi.restoreAllMocks());

function open(result: AreaConnection['result'] = connected) {
  const client = new QueryClient();
  const resources = vi.fn();
  const help = vi.fn();
  const flash = vi.fn();

  function Area() {
    const root = useRef<HTMLDivElement>(null);
    return (
      <AreaRootContext.Provider value={root}>
        <PageResourcesContext.Provider value={resources}>
          <PageHelpContext.Provider value={help}>
            <PageFlashContext.Provider value={{ show: flash, handOver: vi.fn() }}>
              <div ref={root}>
                <ZonesPage connection={{ result, engineOrigin }} />
              </div>
            </PageFlashContext.Provider>
          </PageHelpContext.Provider>
        </PageResourcesContext.Provider>
      </AreaRootContext.Provider>
    );
  }

  const router = createMemoryRouter(
    [
      { path: '/aws/route53/hosted-zones', element: <Area /> },
      { path: createPath, element: <h1>Create hosted zone</h1> },
    ],
    { initialEntries: ['/aws/route53/hosted-zones'] },
  );
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { router, client, resources, help, flash };
}

function table() {
  const wrapper = createWrapper().findTable();
  if (wrapper === null) throw new Error('Expected the hosted zones table');
  return wrapper;
}

function tableLink(row: number) {
  return table().findBodyCell(row, 2)?.findLink()?.getElement();
}

function tableAction(name: string) {
  return within(table().getElement()).getByRole('button', { name, exact: true });
}

function emptyState() {
  const element = table().findEmptySlot()?.getElement();
  if (element === undefined) throw new Error('Expected the table state');
  return within(element);
}

function select(name = 'Select orders.test. (Z2)') {
  fireEvent.click(screen.getByRole('radio', { name, exact: true }));
}

async function openDelete() {
  await screen.findByRole('link', { name: 'orders.test.', exact: true });
  select();
  fireEvent.click(tableAction('Delete'));
  return within(await screen.findByRole('dialog', { name: 'Delete hosted zone?', exact: true }));
}

interface ListedPage {
  HostedZones: (typeof first)[];
  IsTruncated?: boolean;
  NextMarker?: string;
}

function holdPage() {
  let resolve!: (page: ListedPage) => void;
  const pending = new Promise<ListedPage>((settle) => {
    resolve = settle;
  });
  return { pending, resolve };
}

it('loads the zones and renders every column in answer order', async () => {
  const pending = holdPage();
  list.mockReturnValueOnce(pending.pending);
  open();
  expect(table().findLoadingText()?.getElement()).toHaveTextContent('Loading hosted zones');
  await act(() => pending.resolve({ HostedZones: [first, second] }));
  await waitFor(() => expect(tableLink(1)).toHaveTextContent('orders.test.'));
  expect(tableLink(1)).toHaveAttribute('href', '/aws/route53/hosted-zones/zone/Z2');
  expect(tableLink(2)).toHaveTextContent('internal.test.');
  expect(tableLink(2)).toHaveAttribute('href', '/aws/route53/hosted-zones/zone/Z1');
  for (const [row, values] of [
    ['Public', '2', '-', 'Z2'],
    ['Private', '3', 'Private testing', 'Z1'],
  ].entries()) {
    for (const [column, value] of values.entries()) {
      expect(
        table()
          .findBodyCell(row + 1, column + 3)
          ?.getElement()?.textContent,
      ).toBe(value);
    }
  }
});

it('renders the zone name with its trailing dot and literal DNS escapes', async () => {
  const Name = String.raw`\052.zone\040name.test.`;
  list.mockResolvedValueOnce({ HostedZones: [{ ...first, Name }] });
  open();
  await waitFor(() => expect(tableLink(1)?.textContent).toBe(Name));
});

it('links duplicate names to their distinct zone IDs', async () => {
  list.mockResolvedValueOnce({ HostedZones: [first, { ...second, Name: first.Name }] });
  open();
  await waitFor(() => expect(tableLink(2)).toHaveTextContent(first.Name));
  expect(tableLink(1)).toHaveTextContent(first.Name);
  expect(tableLink(1)).toHaveAttribute('href', '/aws/route53/hosted-zones/zone/Z2');
  expect(tableLink(2)).toHaveAttribute('href', '/aws/route53/hosted-zones/zone/Z1');
});

it('names its resources to the frame and offers help beside the header', () => {
  const { resources, help } = open();
  expect(resources).toHaveBeenCalledWith({ word: 'hosted zones' });
  expect(screen.getByRole('heading', { name: 'Hosted zones', level: 1 })).toBeVisible();
  expect(screen.getByText('Each hosted zone holds the DNS records of one domain name.')).toBeVisible();
  fireEvent.click(screen.getByText('Info', { exact: true }));
  expect(help).toHaveBeenCalledOnce();
});

it('offers Create hosted zone in the first empty page', async () => {
  list.mockResolvedValueOnce({ HostedZones: [] });
  const { router } = open();
  await screen.findByText('No hosted zones', { exact: true });
  expect(emptyState().getByText('The emulator holds no hosted zones.', { exact: true })).toBeVisible();
  fireEvent.click(emptyState().getByRole('link', { name: 'Create hosted zone', exact: true }));
  expect(router.state.location.pathname).toBe(createPath);
});

it('marks an empty further page as the end and keeps Create in the header', async () => {
  list.mockResolvedValueOnce({ HostedZones: [first], IsTruncated: true, NextMarker: 'next' });
  list.mockResolvedValueOnce({ HostedZones: [] });
  open();
  await screen.findByRole('link', { name: first.Name, exact: true });
  fireEvent.click(tableAction('Next page'));
  await screen.findByText('No more hosted zones', { exact: true });
  expect(emptyState().queryByRole('link', { name: 'Create hosted zone', exact: true })).toBeNull();
});

const operation = 'ListHostedZones';
const engineDown = { kind: 'engine-did-not-answer', operation } as const;
const emulatorDown = { kind: 'emulator-did-not-answer', operation, message: 'No emulator response.' } as const;
const failures: {
  label: string;
  failure: RequestFailure;
  connection: NonNullable<AreaConnection['result']>;
  text: string;
  detail?: string;
}[] = [
  {
    label: 'engine unavailable',
    failure: engineDown,
    connection: connected,
    text: `The EmuForge engine at ${engineOrigin} did not answer`,
  },
  {
    label: 'emulator stopped',
    failure: emulatorDown,
    connection: { kind: 'emulator-unreachable', emulator, checkedAt: 0, reason: 'not_started', message: '' },
    text: 'Not started on port 9310',
  },
  { label: 'emulator unavailable', failure: emulatorDown, connection: connected, text: 'The emulator did not answer' },
  {
    label: '501',
    failure: { kind: 'not-implemented', operation },
    connection: connected,
    text: 'Not implemented by the emulator',
    detail: 'ListHostedZones',
  },
  {
    label: 'access denied',
    failure: { kind: 'access-denied', operation, message: 'The policy refused this read.' },
    connection: connected,
    text: 'Access denied',
    detail: 'The policy refused this read.',
  },
  {
    label: 'other failure',
    failure: { kind: 'other', operation, code: 'InvalidInput', message: 'Unknown marker.' },
    connection: connected,
    text: 'InvalidInput',
    detail: 'Unknown marker.',
  },
];

it.each(failures)('shows the $label read state', async ({ failure, connection, text, detail }) => {
  list.mockRejectedValueOnce(new RequestError(failure));
  open(connection);
  const alert = await screen.findByRole('alert');
  expect(alert).toHaveTextContent(text);
  if (detail !== undefined) expect(alert).toHaveTextContent(detail);
  expect(emptyState().getByRole('button', { name: 'Try again', exact: true })).toBeVisible();
});

it('retries a failed read and shows a subsequent successful page', async () => {
  list.mockRejectedValueOnce(new RequestError(engineDown));
  open();
  fireEvent.click(await screen.findByRole('button', { name: 'Try again', exact: true }));
  expect(await screen.findByRole('link', { name: first.Name, exact: true })).toBeVisible();
  expect(list).toHaveBeenCalledTimes(2);
});

it('uses the marker on Next and reads the first page again on Previous', async () => {
  list.mockResolvedValueOnce({ HostedZones: [first], IsTruncated: true, NextMarker: 'next' });
  list.mockResolvedValueOnce({ HostedZones: [second] });
  open();
  await screen.findByRole('link', { name: first.Name, exact: true });
  fireEvent.click(tableAction('Next page'));
  await screen.findByRole('link', { name: second.Name, exact: true });
  fireEvent.click(tableAction('Previous page'));
  await screen.findByRole('link', { name: first.Name, exact: true });
  expect(list.mock.calls.map(([input]) => input)).toStrictEqual([
    { MaxItems: 100 },
    { MaxItems: 100, Marker: 'next' },
    { MaxItems: 100 },
  ]);
});

it('enables Delete only with a selected zone', async () => {
  open();
  await screen.findByRole('link', { name: first.Name, exact: true });
  expect(tableAction('Delete')).toBeDisabled();
  select();
  expect(tableAction('Delete')).toBeEnabled();
});

it('leads from the header to Create hosted zone', () => {
  const { router } = open();
  fireEvent.click(screen.getByRole('link', { name: 'Create hosted zone', exact: true }));
  expect(router.state.location.pathname).toBe(createPath);
});

it.each([false, true])('refreshes the shown page and clears selection when the zone vanished: %s', async (vanished) => {
  list.mockResolvedValueOnce({ HostedZones: [second], IsTruncated: true, NextMarker: 'next' });
  list.mockResolvedValueOnce({ HostedZones: [first] });
  list.mockResolvedValueOnce({ HostedZones: vanished ? [] : [first] });
  open();
  await screen.findByRole('link', { name: second.Name, exact: true });
  fireEvent.click(tableAction('Next page'));
  await screen.findByRole('link', { name: first.Name, exact: true });
  select();
  expect(tableAction('Delete')).toBeEnabled();
  fireEvent.click(tableAction('Refresh'));
  await waitFor(() =>
    expect(list).toHaveBeenNthCalledWith(3, { MaxItems: 100, Marker: 'next' }, expect.any(AbortSignal)),
  );
  if (vanished) await screen.findByText('No more hosted zones', { exact: true });
  else await screen.findByRole('link', { name: first.Name, exact: true });
  expect(tableAction('Delete')).toBeDisabled();
  expect(screen.queryByRole('radio', { checked: true })).toBeNull();
});

it('opens Delete for the selected ID and name, announces success, and rereads without selection', async () => {
  list.mockResolvedValueOnce({ HostedZones: [first, second] });
  list.mockResolvedValueOnce({ HostedZones: [second] });
  const { flash } = open();
  const dialog = await openDelete();
  expect(dialog.getByText(/is removed from your local emulator/)).toHaveTextContent('orders.test. (Z2) is removed');
  const input = dialog.getByRole('textbox', { name: "To confirm, type the hosted zone's name.", exact: true });
  fireEvent.change(input, { target: { value: first.Name } });
  const button = dialog.getByRole('button', { name: 'Delete', exact: true });
  await waitFor(() => expect(button).toBeEnabled());
  fireEvent.click(button);
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(await screen.findByRole('link', { name: second.Name, exact: true })).toBeVisible();
  expect(screen.queryByRole('link', { name: first.Name, exact: true })).toBeNull();
  expect(flash).toHaveBeenCalledOnce();
  const result = flash.mock.calls[0]?.[0] as [{ content: React.ReactNode }];
  const message = render(<>{result[0].content}</>);
  expect(message.container).toHaveTextContent('Hosted zone orders.test. deleted.');
  expect(read).toHaveBeenCalledWith({ Id: 'Z2' });
  expect(remove).toHaveBeenCalledWith({ Id: 'Z2' });
  expect(list).toHaveBeenCalledTimes(2);
  expect(tableAction('Delete')).toBeDisabled();
});

it('keeps the post-delete result when an earlier list read answers afterwards', async () => {
  const stale = holdPage();
  list.mockResolvedValueOnce({ HostedZones: [first, second] });
  list.mockReturnValueOnce(stale.pending);
  list.mockResolvedValueOnce({ HostedZones: [second] });
  const { flash, client } = open();
  const dialog = await openDelete();
  act(() => {
    void client.refetchQueries({
      queryKey: ROUTE53_KEY,
      type: 'active',
      predicate: (query) => query.queryKey[2] === 'zones',
    });
  });
  expect(list).toHaveBeenCalledTimes(2);
  fireEvent.change(dialog.getByRole('textbox', { name: "To confirm, type the hosted zone's name.", exact: true }), {
    target: { value: first.Name },
  });
  const button = dialog.getByRole('button', { name: 'Delete', exact: true });
  await waitFor(() => expect(button).toBeEnabled());
  fireEvent.click(button);
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  await waitFor(() => expect(tableLink(1)).toHaveTextContent(second.Name));
  await act(() => stale.resolve({ HostedZones: [first, second] }));
  expect(tableLink(1)).toHaveTextContent(second.Name);
  expect(tableLink(2)).toBeUndefined();
  expect(flash).toHaveBeenCalledOnce();
});

it('rereads and clears selection when a gone zone dialog is closed', async () => {
  read.mockRejectedValueOnce({ Code: 'NoSuchHostedZone', $metadata: { httpStatusCode: 404 } });
  list.mockResolvedValueOnce({ HostedZones: [first, second] });
  list.mockResolvedValueOnce({ HostedZones: [second] });
  open();
  const dialog = await openDelete();
  await dialog.findByText('This hosted zone is no longer in the emulator.', { exact: true });
  fireEvent.click(dialog.getByRole('button', { name: 'Cancel', exact: true }));
  await waitFor(() => expect(tableLink(1)).toHaveTextContent(second.Name));
  expect(list).toHaveBeenCalledTimes(2);
  expect(tableAction('Delete')).toBeDisabled();
});
