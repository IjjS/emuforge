import type { Repository } from '@aws-sdk/client-ecr';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useRef, useState } from 'react';
import { MemoryRouter, useLocation } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { RequestError, type RequestFailure } from '../../../../../../lib/aws/request';
import { AreaRootContext } from '../../../area-root';
import type { AreaConnection } from '../../../components/emulator-line';
import { creationDateText } from '../../../components/format-date';
import { PageFlashContext, type FlashResult } from '../../../components/page-flash';
import { PageResourcesContext } from '../../../components/page-resources';
import { deleteRepository, listRepositories } from '../repositories-api';
import { RepositoriesPage } from './repositories-page';

vi.mock('../repositories-api', async (original) => ({
  ...(await original<typeof import('../repositories-api')>()),
  listRepositories: vi.fn(),
  deleteRepository: vi.fn(),
}));

const read = vi.mocked(listRepositories);
const drop = vi.mocked(deleteRepository);
const endpoint = 'http://127.0.0.1:8306';
const emulator = { port: 9306, endpoint: 'https://127.0.0.1:9306' };
const connected = { kind: 'connected', checkedAt: 0, emulator } as const;
const operation = 'DescribeRepositories';
const name = 'team/app';
const uri = '000000000000.dkr.ecr.us-east-1.localhost/team/app';
const createdAt = new Date('2026-11-29T10:00:00Z');
const repository: Repository = {
  repositoryName: name,
  repositoryUri: uri,
  createdAt,
  imageTagMutability: 'IMMUTABLE_WITH_EXCLUSION',
  imageScanningConfiguration: { scanOnPush: true },
  encryptionConfiguration: { encryptionType: 'KMS_DSSE' },
};
const first = { items: [repository, { repositoryName: 'another' }], next: 'next' };
const second = { items: [{ repositoryName: 'team/other' }] };

beforeEach(() => {
  read.mockReset();
  drop.mockReset();
});

const clipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
afterEach(() => {
  if (clipboard) Object.defineProperty(navigator, 'clipboard', clipboard);
  else Reflect.deleteProperty(navigator, 'clipboard');
});

function Address() {
  const { pathname, search } = useLocation();
  return <output aria-label="Current address">{pathname + search}</output>;
}

function renderPage(result: AreaConnection['result'] = connected) {
  const resources = vi.fn();
  const client = new QueryClient();
  function Area() {
    const root = useRef<HTMLDivElement>(null);
    const [flash, show] = useState<FlashResult>();
    return (
      <AreaRootContext.Provider value={root}>
        <div ref={root}>
          <PageResourcesContext.Provider value={resources}>
            <PageFlashContext.Provider value={{ show, handOver: vi.fn() }}>
              <div aria-label="Page flash">
                {flash?.map((item, index) => (
                  <div key={index}>{item.content}</div>
                ))}
              </div>
              <RepositoriesPage connection={{ engineOrigin: endpoint, result }} />
              <Address />
            </PageFlashContext.Provider>
          </PageResourcesContext.Provider>
        </div>
      </AreaRootContext.Provider>
    );
  }
  const { container } = render(
    <MemoryRouter initialEntries={['/aws/ecr/repositories']}>
      <QueryClientProvider client={client}>
        <Area />
      </QueryClientProvider>
    </MemoryRouter>,
  );
  const table = required(createWrapper(container).findTable());
  return { table, resources };
}

function required<T>(value: T | null | undefined): T {
  if (value == null) throw new Error('Expected a Cloudscape wrapper');
  return value;
}

function select(name: string) {
  fireEvent.click(screen.getByRole('radio', { name }));
}

function expectRead(token?: string) {
  expect(read).toHaveBeenLastCalledWith(endpoint, token, expect.any(AbortSignal));
}

function expectNoSelection() {
  for (const name of ['Copy URI', 'Edit', 'Delete']) {
    expect(screen.getByRole('button', { name })).toHaveAttribute('aria-disabled', 'true');
  }
}

it('shows loading, then counts and renders the rows in emulator order with their read values', async () => {
  read.mockResolvedValueOnce(first);
  const { table, resources } = renderPage();
  expect(resources).toHaveBeenCalledWith({ word: 'repositories' });
  expect(table.findLoadingText()?.getElement()).toHaveTextContent(/^Loading repositories$/);
  await waitFor(() => expect(table.findRows()).toHaveLength(2));
  const [row, another] = table.findRows();
  expect(required(row?.findLink()).getElement()).toHaveAttribute(
    'href',
    '/aws/ecr/repositories/detail?name=team%2Fapp',
  );
  expect(
    required(row)
      .findAll('td')
      .slice(-5)
      .map((cell) => cell.getElement().textContent),
  ).toEqual([uri, creationDateText(createdAt), 'Immutable, with exclusions', 'On', 'KMS, dual-layer']);
  expect(another?.findLink()?.getElement()).toHaveTextContent('another');
  expect(table.findHeaderSlot()?.findHeader()?.findCounter()?.getElement()).toHaveTextContent('(2)');
});

it('shows Cloudscape’s sticky Name divider when scrolling an overflowing table with room for it', async () => {
  // Provide the column and viewport measurements that jsdom does not calculate.
  const bounds = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const width = this.tagName === 'TABLE' ? 1200 : this.matches('th, td') ? 100 : 390;
    return new DOMRect(0, 0, width, 40);
  });
  try {
    read.mockResolvedValueOnce(first);
    const { table } = renderPage();
    await waitFor(() => expect(table.findRows()).toHaveLength(2));
    fireEvent.scroll(required(screen.getByRole('table', { name: 'Repositories' }).parentElement), {
      target: { scrollLeft: 100 },
    });

    await waitFor(() => {
      const [, nameHeader, ...otherHeaders] = table.findColumnHeaders();
      expect(required(nameHeader).getElement().className).toMatch(/sticky-cell-last-inline-start/);
      expect(otherHeaders.some((header) => /sticky-cell/.test(header.getElement().className))).toBe(false);
    });
  } finally {
    bounds.mockRestore();
  }
});

it.each([
  { width: 390, items: first.items, hint: true },
  { width: 1280, items: first.items, hint: false },
  { width: 390, items: [], hint: false },
])('shows the scroll hint only when rows overflow at width $width (hint: $hint)', async ({ width, items, hint }) => {
  // jsdom does not measure the table's scroll pane.
  const scrollWidth = vi.spyOn(Element.prototype, 'scrollWidth', 'get').mockImplementation(function (this: Element) {
    return this.querySelector(':scope > table') ? 850 : 0;
  });
  const clientWidth = vi.spyOn(Element.prototype, 'clientWidth', 'get').mockImplementation(function (this: Element) {
    return this.querySelector(':scope > table') ? width : 0;
  });
  try {
    read.mockResolvedValueOnce({ items });
    const { table } = renderPage();
    await waitFor(() => expect(table.findLoadingText()).toBeNull());
    expect(table.findRows()).toHaveLength(items.length);
    const description = table.findHeaderSlot()?.findHeader()?.findDescription();
    const name = hint ? 'Repositories. Scroll sideways for more columns.' : 'Repositories';
    expect(screen.getByRole('table')).toHaveAccessibleName(name);
    if (hint) {
      expect(description?.getElement()).toBeVisible();
      expect(description?.getElement()).toHaveTextContent('Scroll sideways for more columns.');
    } else {
      expect(description).toBeNull();
    }
  } finally {
    scrollWidth.mockRestore();
    clientWidth.mockRestore();
  }
});

it('offers Create repository from an empty first page', async () => {
  read.mockResolvedValueOnce({ items: [] });
  const { table } = renderPage();
  const empty = await waitFor(() => {
    const slot = required(table.findEmptySlot());
    expect(slot.getElement()).toHaveTextContent('No repositories');
    return slot;
  });
  const create = within(empty.getElement()).getByRole('link', { name: 'Create repository' });
  fireEvent.click(create);
  expect(screen.getByLabelText('Current address')).toHaveTextContent('/aws/ecr/repositories/create');
});

it('opens the create route from the table header', async () => {
  read.mockResolvedValueOnce(first);
  const { table } = renderPage();
  await screen.findByRole('link', { name });
  fireEvent.click(
    within(required(table.findHeaderSlot()).getElement()).getByRole('link', { name: 'Create repository' }),
  );
  expect(screen.getByLabelText('Current address')).toHaveTextContent('/aws/ecr/repositories/create');
});

it.each([
  ['empty', 'No repositories', () => read.mockResolvedValueOnce({ items: [] })],
  ['populated', name, () => read.mockResolvedValueOnce(first)],
  [
    'failed',
    'The repository list could not be read',
    () => read.mockRejectedValueOnce(new RequestError({ kind: 'other', operation, code: 'ServerException' })),
  ],
])('opens Registry settings without a selection when repositories are %s', async (_, visible, respond) => {
  respond();
  const { table } = renderPage();
  await screen.findByText(visible);
  expectNoSelection();

  const header = within(required(table.findHeaderSlot()).getElement());
  expect(header.getByRole('link', { name: 'Create repository' })).toHaveAttribute(
    'href',
    '/aws/ecr/repositories/create',
  );
  fireEvent.click(header.getByRole('link', { name: 'Registry settings' }));
  expect(screen.getByLabelText('Current address')).toHaveTextContent(/^\/aws\/ecr\/registry-settings$/);
});

it('reads the next page by token, counts that page, and rereads the earlier page on Previous', async () => {
  read.mockResolvedValueOnce(first).mockResolvedValueOnce(second).mockResolvedValueOnce(first);
  const { table } = renderPage();
  await screen.findByRole('link', { name });
  const pagination = required(table.findPagination());
  expect(pagination.findNextPageButton().getElement()).toBeEnabled();
  fireEvent.click(pagination.findNextPageButton().getElement());
  await screen.findByRole('link', { name: 'team/other' });
  expectRead('next');
  expect(table.findHeaderSlot()?.findHeader()?.findCounter()?.getElement()).toHaveTextContent('(1)');
  fireEvent.click(pagination.findPreviousPageButton().getElement());
  await screen.findByRole('link', { name });
  expectRead();
  expect(read).toHaveBeenCalledTimes(3);
});

it('makes Copy URI, Edit and Delete available only for a selection and opens Edit for that name', async () => {
  read.mockResolvedValueOnce(first);
  renderPage();
  await screen.findByRole('link', { name });
  expectNoSelection();
  select(name);
  expect(screen.getByRole('button', { name: 'Copy URI' })).toBeEnabled();
  expect(screen.getByRole('button', { name: 'Delete' })).toBeEnabled();
  fireEvent.click(screen.getByRole('link', { name: 'Edit' }));
  expect(screen.getByLabelText('Current address')).toHaveTextContent('/aws/ecr/repositories/edit?name=team%2Fapp');
});

it.each([
  [true, 'URI copied'],
  [false, 'URI could not be copied'],
])('copies the exact URI and reports the clipboard result (%s)', async (ok, message) => {
  read.mockResolvedValueOnce(first);
  const writeText = vi.fn(() => (ok ? Promise.resolve() : Promise.reject(new Error('Clipboard refused'))));
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  renderPage();
  await screen.findByRole('link', { name });
  select(name);
  fireEvent.click(screen.getByRole('button', { name: 'Copy URI' }));
  expect(writeText).toHaveBeenCalledExactlyOnceWith(uri);
  expect(await within(screen.getByLabelText('Page flash')).findByText(message)).toBeVisible();
});

it.each([
  [second, 'team/other'],
  [{ items: [{ repositoryName: 'replacement' }] }, 'replacement'],
])('rereads the shown page and clears its selection on Refresh', async (refreshed, visible) => {
  read.mockResolvedValueOnce(first).mockResolvedValueOnce(second).mockResolvedValueOnce(refreshed);
  const { table } = renderPage();
  await screen.findByRole('link', { name });
  fireEvent.click(required(table.findPagination()).findNextPageButton().getElement());
  await screen.findByRole('link', { name: 'team/other' });
  select('team/other');
  fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
  await waitFor(() => expect(read).toHaveBeenCalledTimes(3));
  await screen.findByRole('link', { name: visible });
  expectRead('next');
  expectNoSelection();
});

it('returns to the first page and clears selection after confirming a successful delete', async () => {
  read
    .mockResolvedValueOnce(first)
    .mockResolvedValueOnce(second)
    .mockResolvedValueOnce({ items: [repository] });
  drop.mockResolvedValueOnce(undefined);
  const { table } = renderPage();
  await screen.findByRole('link', { name });
  fireEvent.click(required(table.findPagination()).findNextPageButton().getElement());
  await screen.findByRole('link', { name: 'team/other' });
  select('team/other');
  fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
  const dialog = await screen.findByRole('dialog', { name: 'Delete repository team/other?' });
  fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: 'team/other' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
  await waitFor(() => expect(dialog).not.toBeInTheDocument());
  expect(screen.getByLabelText('Page flash')).toHaveTextContent('Repository team/other deleted.');
  await screen.findByRole('link', { name });
  expectRead();
  expect(read).toHaveBeenCalledTimes(3);
  expectNoSelection();
});

const engineFailure: RequestFailure = { kind: 'engine-did-not-answer', operation };
const emulatorFailure: RequestFailure = { kind: 'emulator-did-not-answer', operation, message: 'Timed out' };
const refusals: {
  failure: RequestFailure;
  status: string;
  detail?: string;
  connection?: AreaConnection['result'];
}[] = [
  { failure: engineFailure, status: `The EmuForge engine at ${endpoint} did not answer` },
  {
    failure: emulatorFailure,
    status: 'Not started on port 9306',
    connection: { kind: 'emulator-unreachable', reason: 'not_started', message: '', emulator, checkedAt: 0 },
  },
  { failure: emulatorFailure, status: 'The emulator did not answer', detail: 'Timed out' },
  {
    failure: { kind: 'not-implemented', operation },
    status: 'Not implemented by the emulator',
    detail: operation,
  },
  {
    failure: { kind: 'access-denied', operation, message: 'This request was denied' },
    status: 'Access denied',
    detail: 'This request was denied',
  },
  {
    failure: { kind: 'other', operation, code: 'ValidationException', message: 'Bad token' },
    status: 'The repository list could not be read',
    detail: 'ValidationException: Bad token',
  },
];

it.each(refusals)(
  'shows $status and rereads from the emulator on Retry',
  async ({ failure, status, detail, connection }) => {
    read.mockRejectedValueOnce(new RequestError(failure)).mockResolvedValueOnce(first);
    const { table } = renderPage(connection);
    const empty = await waitFor(() => {
      const slot = required(table.findEmptySlot());
      expect(slot.getElement()).toHaveTextContent(status);
      return slot;
    });
    if (detail !== undefined) expect(empty.getElement()).toHaveTextContent(detail);
    fireEvent.click(within(empty.getElement()).getByRole('button', { name: 'Retry' }));
    await screen.findByRole('link', { name });
    expectRead();
    expect(read).toHaveBeenCalledTimes(2);
  },
);
