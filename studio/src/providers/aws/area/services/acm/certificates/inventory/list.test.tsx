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
const row = (id: string) => screen.findByRole('rowheader', { name: id });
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
  const table = present(createWrapper().findTable(), 'certificates table');
  const headers = table.findColumnHeaders().map((cell) => cell.getElement().textContent);
  return {
    headers,
    row: (index: number) => headers.map((_, column) => table.findBodyCell(index, column + 1)?.getElement().textContent),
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
  press('Next page');
  await row('second');
  press('Next page');
  expect(await screen.findByText('No certificates on this page.')).toBeInTheDocument();
  press('Previous page');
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
  expect(screen.getByText('Showing matches for common name contains “find”.')).toBeInTheDocument();
  press('Next page');
  await row('match-two');

  searchFor('shared.example.test', 'alternative-name');
  expect(await screen.findByText('No certificates match this search.')).toBeInTheDocument();
  expect(screen.queryByText('No certificates in your local emulator.')).not.toBeInTheDocument();
  expect(inputs(search)).toStrictEqual([
    { FilterStatement: commonName('find'), MaxResults: 10 },
    { FilterStatement: commonName('find'), MaxResults: 10, NextToken: 'search-token' },
    { FilterStatement: alternativeName('shared.example.test'), MaxResults: 10 },
  ]);

  press('Clear');
  await row('after');
  expect(screen.queryByText(/^Showing matches for/)).not.toBeInTheDocument();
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
  expect(screen.getByText('Enter a name to search for.')).toBeInTheDocument();
  expect(search).not.toHaveBeenCalled();
  expect(screen.getByRole('rowheader', { name: 'held' })).toBeInTheDocument();
});

it('shows the empty inventory, then loads what an outside import added on Refresh', async () => {
  const imported = hold();
  list.mockResolvedValueOnce(listed()).mockReturnValueOnce(imported.promise);
  renderApp(CERTIFICATES_PATH);
  expect(await screen.findByText('No certificates in your local emulator.')).toBeInTheDocument();
  press('Refresh');
  expect(await screen.findByText('Loading certificates…')).toBeInTheDocument();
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
  expect(screen.queryByRole('rowheader', { name: 'late-match' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Next page' })).not.toBeInTheDocument();
});

function refusal(status: number, name: string, message: string) {
  return { name, message, $fault: 'client', $metadata: { httpStatusCode: status } };
}

const failures: readonly [string, unknown, readonly string[]][] = [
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
    const alert = await screen.findByRole('alert');
    for (const text of texts) expect(alert).toHaveTextContent(text);
    expect(screen.queryByText(/^No certificates/)).not.toBeInTheDocument();
    request.mockResolvedValueOnce(recovered);
    fireEvent.click(within(alert).getByRole('button', { name: 'Retry' }));
    await row('recovered');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('names an unsupported operation without calling the list empty', async () => {
    request.mockRejectedValue(refusal(501, 'NotImplemented', 'Unavailable'));
    await open();
    expect(await screen.findByText('Not implemented by the emulator')).toBeInTheDocument();
    expect(screen.getByText(new RegExp(`501 Not Implemented for ${operation}`))).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Refresh' })).toBeDisabled();
    expect(screen.queryByText(/^No certificates/)).not.toBeInTheDocument();
  });
});

it('keeps an unsupported search visible and unavailable after clearing to the inventory', async () => {
  list.mockResolvedValueOnce(listed('held')).mockResolvedValueOnce(listed('current'));
  search.mockRejectedValueOnce(refusal(501, 'NotImplemented', 'Unavailable'));
  renderApp(CERTIFICATES_PATH);
  await row('held');
  searchFor('name');
  await screen.findByText('Not implemented by the emulator');
  press('Clear');
  await row('current');
  const button = present(
    createWrapper(screen.getByRole('search'))
      .findAllButtons()
      .find((candidate) => candidate.getElement().textContent?.startsWith('Search')),
    'search button',
  );
  expect(button.getElement()).toHaveAttribute('aria-disabled', 'true');
  expect(button.getElement()).toHaveAccessibleDescription('SearchCertificates is not implemented by the emulator.');
});
