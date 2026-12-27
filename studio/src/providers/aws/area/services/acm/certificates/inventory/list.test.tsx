import { ACMClient } from '@aws-sdk/client-acm';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { preloadArea } from '../../../../../../../test/area-preload';
import { connectedTo, FakeEngine, present, renderApp } from '../../../../../../../test/home-test-kit';
import { creationDateText } from '../../../../components/format-date';
import { CERTIFICATES_PATH } from '../../paths';

await preloadArea(() => import('../../../../index'));

type Request = (input: unknown, signal: AbortSignal) => Promise<unknown>;
const list = vi.fn<Request>();
const search = vi.fn<Request>();

beforeEach(() => {
  vi.stubGlobal('matchMedia', (media: string) => ({
    media,
    matches: false,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  const engine = new FakeEngine();
  engine.healthAnswers = [connectedTo('local')];
  vi.stubGlobal('fetch', engine.fetch);
  list.mockReset().mockRejectedValue(new Error('Unexpected certificate listing'));
  search.mockReset().mockRejectedValue(new Error('Unexpected certificate search'));
  vi.spyOn(
    ACMClient.prototype as unknown as {
      send: (command: { input: unknown }, options: { abortSignal: AbortSignal }) => Promise<unknown>;
    },
    'send',
  ).mockImplementation((command, { abortSignal }) => {
    if (command.constructor.name === 'ListCertificatesCommand') return list(command.input, abortSignal);
    if (command.constructor.name === 'SearchCertificatesCommand') return search(command.input, abortSignal);
    return Promise.reject(new Error(`Unexpected ${command.constructor.name}`));
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const arnOf = (id: string) => `arn:aws:acm:us-east-1:000000000000:certificate/${id}`;
const EXPIRES = new Date('2027-12-23T12:14:00Z');

function listed(id?: string, NextToken?: string) {
  return { CertificateSummaryList: id === undefined ? [] : [{ CertificateArn: arnOf(id) }], NextToken };
}

function found(id?: string, NextToken?: string) {
  return { Results: id === undefined ? [] : [{ CertificateArn: arnOf(id) }], NextToken };
}

const commonName = (Value: string) => ({
  Filter: { X509AttributeFilter: { Subject: { CommonName: { Value, ComparisonOperator: 'CONTAINS' } } } },
});
const alternativeName = (Value: string) => ({
  Filter: { X509AttributeFilter: { SubjectAlternativeName: { DnsName: { Value, ComparisonOperator: 'EQUALS' } } } },
});

function hold() {
  let resolve!: (value: unknown) => void;
  const promise = new Promise<unknown>((settle) => {
    resolve = settle;
  });
  return { promise, resolve };
}

const inputs = (request: typeof list) => request.mock.calls.map(([input]) => input);
const table = () => present(createWrapper().findTable(), 'certificates table');
const ID_COLUMN = 2;

/** The cells that name the certificates shown, one for each row. */
function idCells() {
  const shown = table();
  return shown.findRows().map((_, index) => present(shown.findBodyCell(index + 1, ID_COLUMN), 'ID cell').getElement());
}
const ids = () => idCells().map((cell) => cell.textContent);

/** Wait for the row of the certificate, named by its ID cell. */
async function row(id: string) {
  const cell = await waitFor(() =>
    present(
      idCells().find(({ textContent }) => textContent === id),
      `row ${id}`,
    ),
  );
  expect(cell).toHaveRole('rowheader');
}

const emptySlot = () => present(table().findEmptySlot(), 'empty slot');
const waitForEmpty = (text: string) => waitFor(() => expect(emptySlot().getElement().textContent).toBe(text));
const description = () => table().findHeaderSlot()?.findHeader()?.findDescription()?.getElement().textContent;

async function waitForUnsupported(operation: string) {
  await waitFor(() =>
    expect(emptySlot().findStatusIndicator()?.getElement().textContent).toBe('Not implemented by the emulator'),
  );
  expect(emptySlot().getElement()).toHaveTextContent(`501 Not Implemented for ${operation}`);
}

function turnPage(to: 'Next' | 'Previous') {
  const pagination = present(table().findPagination(), 'pagination');
  const button = to === 'Next' ? pagination.findNextPageButton() : pagination.findPreviousPageButton();
  expect(button.getElement()).toHaveAccessibleName(`${to} page`);
  button.click();
}

const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

function type(text: string) {
  present(createWrapper(screen.getByRole('search')).findInput(), 'name input').setInputValue(text);
}

function searchFor(text: string, mode = 'common-name') {
  const select = present(createWrapper(screen.getByRole('search')).findSelect(), 'search mode');
  select.openDropdown();
  select.selectOptionByValue(mode);
  type(text);
  press('Search');
}

function cells() {
  const shown = table();
  const headers = shown.findColumnHeaders().map((cell) => cell.getElement().textContent);
  return {
    headers,
    row: (index: number) => headers.map((_, column) => shown.findBodyCell(index, column + 1)?.getElement().textContent),
  };
}

it('shows every column as returned, keeping rows without names or dates and original algorithm spellings', async () => {
  list.mockResolvedValueOnce({
    CertificateSummaryList: [
      {
        CertificateArn: arnOf('full'),
        DomainName: 'full.example.test',
        Status: 'ISSUED',
        Type: 'AMAZON_ISSUED',
        KeyAlgorithm: 'RSA-2048',
        InUse: true,
        ExportOption: 'ENABLED',
        Exported: false,
        NotAfter: EXPIRES,
      },
      { CertificateArn: arnOf('sparse'), KeyAlgorithm: 'EC-prime256v1', InUse: false, Exported: true },
      {},
    ],
  });
  renderApp(CERTIFICATES_PATH);
  await row('full');
  const { headers, row: rowText } = cells();
  expect(headers).toEqual([
    'Domain name',
    'Certificate ID',
    'Status',
    'Expires',
    'Type',
    'Key algorithm',
    'In use',
    'Export option',
    'Exported',
  ]);
  expect(rowText(1)).toEqual([
    'full.example.test',
    'full',
    'ISSUED',
    creationDateText(EXPIRES),
    'AMAZON_ISSUED',
    'RSA-2048',
    'Yes',
    'ENABLED',
    'No',
  ]);
  expect(rowText(2)).toEqual(['-', 'sparse', '-', '-', '-', 'EC-prime256v1', 'No', '-', 'Yes']);
  expect(rowText(3)).toEqual(headers.map(() => '-'));
});

it('pages in both directions with empty Includes and the matching token each time', async () => {
  const token = ' opaque+/%= ';
  list
    .mockResolvedValueOnce(listed('first', token))
    .mockResolvedValueOnce(listed('second', 'third-token'))
    .mockResolvedValueOnce(listed())
    .mockResolvedValueOnce(listed('second-again', 'third-token'));
  renderApp(CERTIFICATES_PATH);
  await row('first');
  turnPage('Next');
  await row('second');
  turnPage('Next');
  await waitForEmpty('No certificates on this page.');
  turnPage('Previous');
  await row('second-again');
  expect(inputs(list)).toStrictEqual([
    { Includes: {}, MaxItems: 10 },
    { Includes: {}, MaxItems: 10, NextToken: token },
    { Includes: {}, MaxItems: 10, NextToken: 'third-token' },
    { Includes: {}, MaxItems: 10, NextToken: token },
  ]);
});

it('searches each way from a fresh first page, shows the search fields and clears to the inventory', async () => {
  list.mockResolvedValueOnce(listed('before', 'inventory-token')).mockResolvedValueOnce(listed('after'));
  search
    .mockResolvedValueOnce({
      Results: [
        {
          CertificateArn: arnOf('match'),
          X509Attributes: {
            Subject: { CommonName: 'www.find.example.test' },
            KeyAlgorithm: 'RSA_3072',
            NotAfter: EXPIRES,
          },
          CertificateMetadata: {
            AcmCertificateMetadata: {
              Status: 'ISSUED',
              Type: 'PRIVATE',
              InUse: false,
              ExportOption: 'DISABLED',
              Exported: true,
            },
          },
        },
        { CertificateArn: arnOf('bare') },
      ],
      NextToken: 'search-token',
    })
    .mockResolvedValueOnce(found('match-two'))
    .mockResolvedValueOnce(found());
  renderApp(CERTIFICATES_PATH);
  await row('before');

  searchFor(' find ');
  await row('match');
  expect(cells().row(1)).toEqual([
    'www.find.example.test',
    'match',
    'ISSUED',
    creationDateText(EXPIRES),
    'PRIVATE',
    'RSA_3072',
    'No',
    'DISABLED',
    'Yes',
  ]);
  expect(cells().row(2)).toEqual(['-', 'bare', '-', '-', '-', '-', '-', '-', '-']);
  expect(description()).toBe('Showing matches for common name contains “find”.');
  turnPage('Next');
  await row('match-two');

  searchFor('shared.example.test', 'alternative-name');
  await waitForEmpty('No certificates match this search.');
  expect(inputs(search)).toStrictEqual([
    { FilterStatement: commonName('find'), MaxResults: 10 },
    { FilterStatement: commonName('find'), MaxResults: 10, NextToken: 'search-token' },
    { FilterStatement: alternativeName('shared.example.test'), MaxResults: 10 },
  ]);

  press('Clear');
  await row('after');
  expect(description()).toBeUndefined();
  expect(inputs(list)).toStrictEqual([
    { Includes: {}, MaxItems: 10 },
    { Includes: {}, MaxItems: 10 },
  ]);
});

it('asks for a name before sending a search', async () => {
  list.mockResolvedValueOnce(listed('held'));
  renderApp(CERTIFICATES_PATH);
  await row('held');
  searchFor('  ');
  const field = present(createWrapper(screen.getByRole('search')).findFormField(), 'search field');
  expect(field.findError()?.getElement()).toHaveTextContent('Enter a name to search for.');
  expect(search).not.toHaveBeenCalled();
  expect(ids()).toEqual(['held']);
});

it('shows the empty inventory, then loads what an outside import added on Refresh', async () => {
  const imported = hold();
  list.mockResolvedValueOnce(listed()).mockReturnValueOnce(imported.promise);
  renderApp(CERTIFICATES_PATH);
  await waitForEmpty('No certificates in your local emulator.');
  press('Refresh');
  await waitFor(() => expect(table().findLoadingText()?.getElement()).toHaveTextContent('Loading certificates…'));
  await act(() => imported.resolve(listed('imported')));
  await row('imported');
});

it('keeps the matches of a search that answers after Clear out of the inventory', async () => {
  const late = hold();
  list.mockResolvedValueOnce(listed('before')).mockResolvedValueOnce(listed('current'));
  search.mockReturnValueOnce(late.promise);
  renderApp(CERTIFICATES_PATH);
  await row('before');
  searchFor('late');
  await waitFor(() => expect(search).toHaveBeenCalledTimes(1));
  press('Clear');
  await row('current');
  await act(() => late.resolve(found('late-match', 'late-token')));
  expect(search.mock.calls[0]?.[1].aborted).toBe(true);
  expect(ids()).toEqual(['current']);
  expect(table().findPagination()).toBeNull();
});

function refusal(status: number, name: string, message: string) {
  return { name, message, $fault: 'client', $metadata: { httpStatusCode: status } };
}

const failures: readonly [string, unknown, readonly [string, ...string[]]][] = [
  ['access denied', refusal(403, 'AccessDeniedException', 'Denied locally'), ['Access denied', 'Denied locally']],
  [
    'refused',
    refusal(400, 'ValidationException', 'Input refused'),
    ['Could not load certificates.', 'ValidationException', 'Input refused'],
  ],
  [
    'engine unavailable',
    new TypeError('network error'),
    ['The EmuForge engine did not answer.', 'Reconnect to the engine and retry.'],
  ],
  [
    'emulator unavailable',
    refusal(503, 'EmulatorUnavailable', 'No emulator'),
    ['The emulator did not answer.', 'Start the local emulator and retry.'],
  ],
];

describe.each([
  {
    read: 'the inventory',
    operation: 'ListCertificates',
    request: list,
    recovered: listed('recovered'),
    open: () => {
      renderApp(CERTIFICATES_PATH);
      return Promise.resolve();
    },
  },
  {
    read: 'a search',
    operation: 'SearchCertificates',
    request: search,
    recovered: found('recovered'),
    open: async () => {
      list.mockResolvedValueOnce(listed('held'));
      renderApp(CERTIFICATES_PATH);
      await row('held');
      searchFor('name');
    },
  },
  {
    read: 'the inventory after Clear',
    operation: 'ListCertificates',
    request: list,
    recovered: listed('recovered'),
    open: async () => {
      const failure = list.getMockImplementation();
      list.mockReset().mockResolvedValueOnce(listed('held'));
      if (failure !== undefined) list.mockImplementationOnce(failure);
      search.mockResolvedValueOnce(found('match'));
      renderApp(CERTIFICATES_PATH);
      await row('held');
      searchFor('name');
      await row('match');
      press('Clear');
    },
  },
])('$read', ({ operation, request, recovered, open }) => {
  it.each(failures)('shows %s with its reason and recovers on Retry', async (_kind, error, texts) => {
    request.mockRejectedValue(error);
    await open();
    const alert = await waitFor(() => within(emptySlot().getElement()).getByRole('alert'));
    expect(createWrapper(alert).findStatusIndicator()?.getElement()).toHaveTextContent(texts[0]);
    for (const text of texts) expect(alert).toHaveTextContent(text);
    expect(emptySlot().getElement()).not.toHaveTextContent('No certificates');
    request.mockResolvedValueOnce(recovered);
    fireEvent.click(within(alert).getByRole('button', { name: 'Retry' }));
    await row('recovered');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('names an unsupported operation without calling the list empty', async () => {
    request.mockRejectedValue(refusal(501, 'NotImplemented', 'Unavailable'));
    await open();
    await waitForUnsupported(operation);
    expect(screen.getByRole('button', { name: 'Refresh' })).toBeDisabled();
    expect(emptySlot().getElement()).not.toHaveTextContent('No certificates');
  });
});

it('keeps an unsupported search visible and unavailable after clearing to the inventory', async () => {
  list.mockResolvedValueOnce(listed('held')).mockResolvedValueOnce(listed('current'));
  search.mockRejectedValueOnce(refusal(501, 'NotImplemented', 'Unavailable'));
  renderApp(CERTIFICATES_PATH);
  await row('held');
  searchFor('name');
  await waitForUnsupported('SearchCertificates');
  press('Clear');
  await row('current');
  const button = present(createWrapper(screen.getByRole('search')).findButton('[type="submit"]'), 'search button');
  expect(button.getElement()).toHaveTextContent(/^Search/);
  expect(button.getElement()).toHaveAttribute('aria-disabled', 'true');
  expect(button.getElement()).toHaveAccessibleDescription('SearchCertificates is not implemented by the emulator.');
});
