import { CloudFrontClient, GetDistributionCommand, ListDistributionsCommand } from '@aws-sdk/client-cloudfront';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { preloadArea } from '../../../../../../test/area-preload';
import { advance, connectedTo, FakeEngine, present, renderApp } from '../../../../../../test/home-test-kit';
import { patternParams } from '../../../screen-paths';
import {
  CLOUDFRONT_PATH,
  CREATE_INVALIDATION_PATH,
  DISTRIBUTIONS_PATH,
  DISTRIBUTION_PATH,
  EDIT_DISTRIBUTION_PATH,
  INVALIDATIONS_PATH,
  INVALIDATION_PATH,
  createInvalidationPath,
  distributionPath,
  editDistributionPath,
  invalidationPath,
  invalidationsPath,
} from '../paths';
import { useDistribution } from '../queries';
import { CloudFrontReadFailure } from './read-failure';

await preloadArea(() => import('../../../index'));

const list = vi.fn<(input: ListDistributionsCommand['input'], signal: AbortSignal) => Promise<unknown>>();
const read = vi.fn<(input: GetDistributionCommand['input'], signal: AbortSignal) => Promise<unknown>>();
let engine: FakeEngine;

beforeEach(() => {
  vi.stubGlobal('matchMedia', (media: string) => ({
    media,
    matches: false,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  engine = new FakeEngine();
  engine.healthAnswers = [connectedTo('local')];
  vi.stubGlobal('fetch', engine.fetch);
  list.mockReset().mockRejectedValue(new Error('Unexpected distribution listing'));
  read.mockReset().mockRejectedValue(new Error('Unexpected distribution read'));
  vi.spyOn(
    CloudFrontClient.prototype as {
      send: (
        command: ListDistributionsCommand | GetDistributionCommand,
        options: { abortSignal: AbortSignal },
      ) => Promise<unknown>;
    },
    'send',
  ).mockImplementation((command, { abortSignal }) =>
    command instanceof ListDistributionsCommand ? list(command.input, abortSignal) : read(command.input, abortSignal),
  );
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const deferred: readonly [string, string, string, string?, string?][] = [
  ['Anycast IP lists', 'anycast-ip-lists', 'ListAnycastIpLists'],
  ['Cache policies', 'cache-policies', 'ListCachePolicies'],
  [
    'CloudFront origin access identities',
    'cloudfront-origin-access-identities',
    'ListCloudFrontOriginAccessIdentities',
  ],
  ['Connection functions', 'connection-functions', 'ListConnectionFunctions'],
  ['Connection groups', 'connection-groups', 'ListConnectionGroups'],
  ['Continuous deployment policies', 'continuous-deployment-policies', 'ListContinuousDeploymentPolicies'],
  ['Distribution tenants', 'distribution-tenants', 'ListDistributionTenants'],
  ['Field level encryption configs', 'field-level-encryption-configs', 'ListFieldLevelEncryptionConfigs'],
  ['Field level encryption profiles', 'field-level-encryption-profiles', 'ListFieldLevelEncryptionProfiles'],
  ['Functions', 'functions', 'ListFunctions'],
  ['Invalidations', 'invalidations', 'ListInvalidations', 'Distributions', 'distributions'],
  [
    'Invalidations for distribution tenant',
    'invalidations-for-distribution-tenant',
    'ListInvalidationsForDistributionTenant',
    'Distribution tenants',
    'distribution-tenants',
  ],
  ['Key groups', 'key-groups', 'ListKeyGroups'],
  ['Key value stores', 'key-value-stores', 'ListKeyValueStores'],
  ['Origin access controls', 'origin-access-controls', 'ListOriginAccessControls'],
  ['Origin request policies', 'origin-request-policies', 'ListOriginRequestPolicies'],
  ['Public keys', 'public-keys', 'ListPublicKeys'],
  ['Realtime log configs', 'realtime-log-configs', 'ListRealtimeLogConfigs'],
  ['Response headers policies', 'response-headers-policies', 'ListResponseHeadersPolicies'],
  ['Streaming distributions', 'streaming-distributions', 'ListStreamingDistributions'],
  ['Trust stores', 'trust-stores', 'ListTrustStores'],
  ['VPC origins', 'vpc-origins', 'ListVpcOrigins'],
];

function expectNoCloudFrontReads() {
  expect(list).not.toHaveBeenCalled();
  expect(read).not.toHaveBeenCalled();
}

it('opens the CloudFront landing with its introduction and one built resource in the ordered group', async () => {
  renderApp('/aws');
  const services = await screen.findByRole('list', { name: 'Services' });
  fireEvent.click(within(services).getByRole('link', { name: 'Amazon CloudFront' }));
  expect(await screen.findByRole('heading', { name: 'Amazon CloudFront', level: 1 })).toBeInTheDocument();
  expect(
    screen.getByText('Use CloudFront to configure distributions and submit invalidations for cached paths.'),
  ).toBeInTheDocument();
  expect(screen.getByText('1 of 23 resource kinds has a screen.')).toBeInTheDocument();
  const nav = present(createWrapper().findSideNavigation(), 'CloudFront side navigation');
  const links = within(nav.getElement())
    .getAllByRole('link')
    .filter((link) => link.getAttribute('href') !== CLOUDFRONT_PATH);
  expect(links.map((link) => link?.textContent)).toEqual(['Distributions', ...deferred.map(([label]) => label)]);
  expect(links[0]).not.toHaveAccessibleDescription('No screen yet');
  for (const link of links.slice(1)) expect(link).toHaveAccessibleDescription('No screen yet');
  expectNoCloudFrontReads();
});

it.each(deferred)(
  'opens the informational %s entry without a resource read',
  async (label, path, operation, parent, parentPath) => {
    const { router } = renderApp(CLOUDFRONT_PATH);
    const nav = present(createWrapper().findSideNavigation(), 'CloudFront side navigation').getElement();
    fireEvent.click(within(nav).getByRole('link', { name: label }));
    expect(await screen.findByRole('heading', { name: label, level: 1 })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe(`${CLOUDFRONT_PATH}/${path}`);
    const main = screen.getByRole('main');
    expect(within(main).getByText(operation)).toBeInTheDocument();
    const details = present(createWrapper(main).findKeyValuePairs(), 'Entry metadata');
    const metadata = details
      .findItems()
      .map((item) => [item.findLabel()?.getElement().textContent, item.findValue()?.getElement().textContent]);
    expect(metadata).toEqual([
      ['Resource kind', label],
      ['Listed by', operation],
      ...(parent === undefined ? [] : [['Listed inside', parent]]),
    ]);
    expect(within(main).getByRole('link', { name: `Go to ${parent ?? 'CloudFront'}` })).toHaveAttribute(
      'href',
      parentPath === undefined ? CLOUDFRONT_PATH : `${CLOUDFRONT_PATH}/${parentPath}`,
    );
    expect(within(main).getByRole('link', { name: 'Go to Home' })).toHaveAttribute('href', '/');
    if (path === 'invalidations') {
      expect(
        within(main).getByText('Studio has no screen that lists these across CloudFront yet.'),
      ).toBeInTheDocument();
      expect(within(main).getByText('It shows them in a distribution’s Invalidations page.')).toBeInTheDocument();
    }
    expectNoCloudFrontReads();
  },
);

it('encodes each route ID once in a single path segment', () => {
  const id = 'external/%2F';
  const batch = 'batch/100%';
  const detail = '/aws/cloudfront/distributions/external%2F%252F';
  expect(distributionPath(id)).toBe(detail);
  expect(patternParams(DISTRIBUTION_PATH, distributionPath(id))).toEqual({ id });
  expect(patternParams(EDIT_DISTRIBUTION_PATH, editDistributionPath(id))).toEqual({ id });
  expect(patternParams(INVALIDATIONS_PATH, invalidationsPath(id))).toEqual({ id });
  expect(patternParams(CREATE_INVALIDATION_PATH, createInvalidationPath(id))).toEqual({ id });
  expect(invalidationPath(id, batch)).toBe(`${detail}/invalidations/batch%2F100%25`);
  expect(patternParams(INVALIDATION_PATH, invalidationPath(id, batch))).toEqual({ id, batch });
});

function listing(items: object[] = [], next?: string) {
  return {
    DistributionList: { Items: items, Quantity: items.length, IsTruncated: next !== undefined, NextMarker: next },
  };
}

function named(id: string, next?: string) {
  return listing([{ Id: id }], next);
}

function hold() {
  let resolve!: (value: unknown) => void;
  const promise = new Promise<unknown>((settle) => {
    resolve = settle;
  });
  return { promise, resolve };
}

function listInputs() {
  return list.mock.calls.map(([input]) => input);
}

function press(name: string) {
  fireEvent.click(screen.getByRole('button', { name }));
}

it('loads the first page with a positive MaxItems and no marker, then shows the empty state', async () => {
  const first = hold();
  list.mockReturnValueOnce(first.promise);
  renderApp(DISTRIBUTIONS_PATH);
  expect(await screen.findByRole('heading', { name: 'Distributions', level: 1 })).toBeInTheDocument();
  const nav = present(createWrapper().findSideNavigation(), 'CloudFront side navigation').getElement();
  expect(within(nav).getByRole('link', { name: 'Distributions' })).toHaveAttribute('aria-current', 'page');
  expect(screen.getByText('These distributions are in your local emulator')).toBeInTheDocument();
  expect(await screen.findByText('Loading distributions…')).toBeInTheDocument();
  await waitFor(() => expect(listInputs()).toStrictEqual([{ MaxItems: 20 }]));
  await act(() => first.resolve(listing()));
  expect(await screen.findByText('No distributions in your local emulator.')).toBeInTheDocument();
});

it('shows all columns in service order with multiple origins, a disabled distribution and absent values', async () => {
  list.mockResolvedValueOnce(
    listing([
      {
        Id: 'DIST-Z',
        DomainName: 'cloudfront.example',
        Status: 'InProgress',
        Enabled: false,
        Comment: 'A distribution created outside Studio',
        Origins: { Items: [{ DomainName: 'origin-one.example' }, { DomainName: 'origin-two.example' }] },
        LastModifiedTime: new Date('2026-12-23T12:14:00Z'),
      },
      { Id: 'DIST-A', Status: 'Deployed', Enabled: true },
      {},
    ]),
  );
  renderApp(DISTRIBUTIONS_PATH);
  await screen.findByRole('rowheader', { name: 'DIST-Z' });
  const table = present(createWrapper().findTable(), 'Distributions table');
  const headers = table.findColumnHeaders().map((cell) => cell.getElement().textContent);
  const cells = (row: number) =>
    headers.map((_, column) => table.findBodyCell(row, column + 1)?.getElement().textContent);
  expect(headers).toEqual(['ID', 'Domain name', 'Status', 'Enabled state', 'Comment', 'Origins', 'Last modified']);
  expect(cells(1)).toEqual([
    'DIST-Z',
    'cloudfront.example',
    'InProgress',
    'Disabled',
    'A distribution created outside Studio',
    'origin-one.exampleorigin-two.example',
    expect.stringMatching(/December 23, 2026, .* \(UTC[+-]\d{2}:\d{2}\)/),
  ]);
  expect(cells(2)).toEqual(['DIST-A', '-', 'Deployed', 'Enabled', '-', '-', '-']);
  expect(cells(3)).toEqual(['-', '-', '-', '-', '-', '-', '-']);
  expect(screen.queryByRole('link', { name: 'cloudfront.example' })).not.toBeInTheDocument();
});

it('uses only supplied markers, restores Previous and ignores Quantity as an account total', async () => {
  const marker = ' opaque+/%= ';
  list
    .mockResolvedValueOnce(named('FIRST', marker))
    .mockResolvedValueOnce({ DistributionList: { Items: [], Quantity: 999, IsTruncated: false, NextMarker: 'unused' } })
    .mockResolvedValueOnce(named('FIRST AGAIN'));
  renderApp(DISTRIBUTIONS_PATH);
  await screen.findByRole('rowheader', { name: 'FIRST' });
  press('Next page');
  expect(await screen.findByText('No distributions on this page.')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Previous page' })).not.toHaveAttribute('aria-disabled', 'true');
  expect(screen.getByRole('button', { name: 'Next page' })).toHaveAttribute('aria-disabled', 'true');
  press('Previous page');
  expect(await screen.findByRole('rowheader', { name: 'FIRST AGAIN' })).toBeInTheDocument();
  expect(listInputs()).toStrictEqual([{ MaxItems: 20 }, { MaxItems: 20, Marker: marker }, { MaxItems: 20 }]);
});

it('re-requests page two with its marker and shows the fresh rows in service order when returning from page three', async () => {
  const secondMarker = ' page+two/%= ';
  const thirdMarker = 'page-three';
  list
    .mockResolvedValueOnce(named('FIRST', secondMarker))
    .mockResolvedValueOnce(named('SECOND', thirdMarker))
    .mockResolvedValueOnce(named('THIRD'))
    .mockResolvedValueOnce(listing([{ Id: 'SECOND-Z' }, { Id: 'SECOND-A' }], thirdMarker));
  renderApp(DISTRIBUTIONS_PATH);
  await screen.findByRole('rowheader', { name: 'FIRST' });
  press('Next page');
  await screen.findByRole('rowheader', { name: 'SECOND' });
  press('Next page');
  await screen.findByRole('rowheader', { name: 'THIRD' });
  press('Previous page');
  await screen.findByRole('rowheader', { name: 'SECOND-Z' });
  const rows = within(screen.getByRole('table')).getAllByRole('rowheader');
  expect(rows.map((row) => row.textContent)).toEqual(['SECOND-Z', 'SECOND-A']);
  expect(listInputs()).toStrictEqual([
    { MaxItems: 20 },
    { MaxItems: 20, Marker: secondMarker },
    { MaxItems: 20, Marker: thirdMarker },
    { MaxItems: 20, Marker: secondMarker },
  ]);
});

it('starts with fresh first-page rows when refreshed on a later page', async () => {
  list
    .mockResolvedValueOnce(named('FIRST', 'second'))
    .mockResolvedValueOnce(named('SECOND'))
    .mockResolvedValueOnce(named('EXTERNALLY ADDED'));
  renderApp(DISTRIBUTIONS_PATH);
  await screen.findByRole('rowheader', { name: 'FIRST' });
  press('Next page');
  await screen.findByRole('rowheader', { name: 'SECOND' });
  press('Refresh');
  expect(await screen.findByRole('rowheader', { name: 'EXTERNALLY ADDED' })).toBeInTheDocument();
  expect(screen.queryByRole('rowheader', { name: 'SECOND' })).not.toBeInTheDocument();
  expect(listInputs()).toStrictEqual([{ MaxItems: 20 }, { MaxItems: 20, Marker: 'second' }, { MaxItems: 20 }]);
});

it('discards old rows and markers when the emulator target switches', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
  engine.healthAnswers = [connectedTo('local'), connectedTo('other')];
  const target = hold();
  list
    .mockResolvedValueOnce(named('FIRST', 'second'))
    .mockResolvedValueOnce(named('OLD TARGET'))
    .mockReturnValueOnce(target.promise);
  renderApp(DISTRIBUTIONS_PATH);
  await advance();
  press('Next page');
  await advance();
  expect(screen.getByRole('rowheader', { name: 'OLD TARGET' })).toBeInTheDocument();

  await advance(5_000);
  expect(screen.queryByRole('rowheader', { name: 'OLD TARGET' })).not.toBeInTheDocument();
  expect(screen.getByText('Loading distributions…')).toBeInTheDocument();
  await act(() => target.resolve(named('NEW TARGET')));
  await advance();
  expect(screen.getByRole('rowheader', { name: 'NEW TARGET' })).toBeInTheDocument();
  expect(listInputs()).toStrictEqual([{ MaxItems: 20 }, { MaxItems: 20, Marker: 'second' }, { MaxItems: 20 }]);
});

it('reads newly changed rows when reopened', async () => {
  list.mockResolvedValueOnce(named('BEFORE')).mockResolvedValueOnce(named('AFTER'));
  const { router } = renderApp(DISTRIBUTIONS_PATH);
  await screen.findByRole('rowheader', { name: 'BEFORE' });
  await act(() => router.navigate(CLOUDFRONT_PATH));
  await act(() => router.navigate(DISTRIBUTIONS_PATH));
  expect(await screen.findByRole('rowheader', { name: 'AFTER' })).toBeInTheDocument();
  expect(screen.queryByRole('rowheader', { name: 'BEFORE' })).not.toBeInTheDocument();
  expect(listInputs()).toStrictEqual([{ MaxItems: 20 }, { MaxItems: 20 }]);
});

it('ignores an aborted page that returns after the new first page', async () => {
  const obsolete = hold();
  list
    .mockResolvedValueOnce(named('BEFORE', 'second'))
    .mockReturnValueOnce(obsolete.promise)
    .mockResolvedValueOnce(named('CURRENT'));
  renderApp(DISTRIBUTIONS_PATH);
  await screen.findByRole('rowheader', { name: 'BEFORE' });
  press('Next page');
  await waitFor(() => expect(list).toHaveBeenCalledTimes(2));
  press('Refresh');
  await screen.findByRole('rowheader', { name: 'CURRENT' });
  await act(() => obsolete.resolve(named('OBSOLETE', 'stale-marker')));
  expect(list.mock.calls[1]?.[1].aborted).toBe(true);
  expect(screen.queryByRole('rowheader', { name: 'OBSOLETE' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Next page' })).not.toBeInTheDocument();
  expect(screen.getByRole('rowheader', { name: 'CURRENT' })).toBeInTheDocument();
});

const engineOrigin = 'http://127.0.0.1:8319';
const routeId = 'EXTERNAL/%2F';
const config = { Enabled: false, Comment: 'Preserved configuration' };

function distribution(id: string, answerConfig: object = config, etag = 'version-1') {
  return { Distribution: { Id: id, DistributionConfig: answerConfig }, ETag: etag };
}

function ParentRead({ id }: { id: string }) {
  const { value, failure, loading, refresh } = useDistribution(engineOrigin, id);
  if (loading) return <p>Parent read pending</p>;
  if (failure) {
    return (
      <CloudFrontReadFailure
        connection={{ engineOrigin, result: undefined }}
        failure={failure}
        resource="distribution"
        onRetry={refresh}
      />
    );
  }
  if (value?.found === false) return <p>found: false</p>;
  if (value?.found) {
    return (
      <>
        <p>found: true</p>
        <p>{value.distribution.Id}</p>
        <p>{value.etag}</p>
        <p>{value.distribution.DistributionConfig?.Comment}</p>
        <p>standard: {String(value.standard)}</p>
      </>
    );
  }
  return null;
}

function renderParent(id = routeId) {
  const client = new QueryClient();
  const tree = (currentId: string, visit: number) => (
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <ParentRead key={visit} id={currentId} />
      </MemoryRouter>
    </QueryClientProvider>
  );
  const view = render(tree(id, 0));
  return (currentId: string, visit = 0) => view.rerender(tree(currentId, visit));
}

it('loads the exact parent route ID and returns its configuration and version', async () => {
  const decoded = patternParams(DISTRIBUTION_PATH, distributionPath(routeId))?.id;
  const pending = hold();
  read.mockReturnValueOnce(pending.promise);
  renderParent(present(decoded, 'distribution route ID'));
  expect(screen.getByText('Parent read pending')).toBeInTheDocument();
  await waitFor(() => expect(read.mock.calls.map(([input]) => input)).toStrictEqual([{ Id: routeId }]));
  await act(() => pending.resolve(distribution(routeId)));
  expect(await screen.findByText(routeId)).toBeInTheDocument();
  expect(screen.getByText('found: true')).toBeInTheDocument();
  expect(screen.getByText('Preserved configuration')).toBeInTheDocument();
  expect(screen.getByText('version-1')).toBeInTheDocument();
});

it.each([
  [{}, true],
  [{ Staging: false }, true],
  [{ ConnectionMode: 'direct' }, true],
  [{ Staging: false, ConnectionMode: 'direct' }, true],
  [{ Staging: true, ConnectionMode: 'direct' }, false],
  [{ Staging: false, ConnectionMode: 'tenant-only' }, false],
])('projects the parent mode from %j', async (mode, standard) => {
  read.mockResolvedValueOnce(distribution(routeId, { ...config, ...mode }));
  renderParent();
  expect(await screen.findByText(routeId)).toBeInTheDocument();
  expect(screen.getByText(`standard: ${String(standard)}`)).toBeInTheDocument();
});

function refusal(status: number, code = 'SyntaxError', message?: string) {
  return {
    name: code,
    message,
    $metadata: { httpStatusCode: status },
    ...(code === 'SyntaxError' ? {} : { $fault: status < 500 ? 'client' : 'server' }),
  };
}

it('recognizes a reported NoSuchDistribution as the missing parent, without treating all 404s as absence', async () => {
  read.mockRejectedValueOnce(refusal(404, 'NoSuchDistribution')).mockRejectedValueOnce(refusal(404));
  const rerender = renderParent();
  expect(await screen.findByText('found: false')).toBeInTheDocument();
  rerender('OTHER');
  const alert = await screen.findByRole('alert');
  expect(alert).toHaveTextContent('HTTP 404');
  expect(alert).toHaveTextContent('Could not load distribution.');
  expect(screen.queryByText('found: false')).not.toBeInTheDocument();
});

it('reopens the same parent after an outside change without the previous version', async () => {
  const pending = hold();
  read.mockResolvedValueOnce(distribution(routeId)).mockReturnValueOnce(pending.promise);
  const rerender = renderParent();
  await screen.findByText('version-1');
  rerender(routeId, 1);
  expect(screen.getByText('Parent read pending')).toBeInTheDocument();
  expect(screen.queryByText('version-1')).not.toBeInTheDocument();
  await act(() => pending.resolve(distribution(routeId, { Comment: 'Changed outside Studio' }, 'version-2')));
  expect(await screen.findByText('version-2')).toBeInTheDocument();
  expect(screen.getByText('Changed outside Studio')).toBeInTheDocument();
  expect(read.mock.calls.map(([input]) => input)).toStrictEqual([{ Id: routeId }, { Id: routeId }]);
});

it('ignores a superseded parent read that returns last', async () => {
  const obsolete = hold();
  read.mockReturnValueOnce(obsolete.promise).mockResolvedValueOnce(distribution('CURRENT', config, 'current-version'));
  const rerender = renderParent();
  await waitFor(() => expect(read).toHaveBeenCalledTimes(1));
  rerender('CURRENT');
  await screen.findByText('current-version');
  await act(() => obsolete.resolve(distribution(routeId)));
  expect(read.mock.calls[0]?.[1].aborted).toBe(true);
  expect(screen.queryByText(routeId)).not.toBeInTheDocument();
  expect(screen.getByText('current-version')).toBeInTheDocument();
});

describe.each([
  {
    operation: 'ListDistributions',
    resource: 'distributions',
    request: list,
    open: () => renderApp(DISTRIBUTIONS_PATH),
    recovered: () => named('RECOVERED'),
  },
  {
    operation: 'GetDistribution',
    resource: 'distribution',
    request: read,
    open: () => renderParent(),
    recovered: () => distribution(routeId, config, 'RECOVERED'),
  },
])('$operation read failures', ({ operation, resource, request, open, recovered }) => {
  it.each([
    [
      'denial',
      refusal(403, 'AccessDenied', 'Denied by the local policy'),
      ['Access denied', 'Denied by the local policy', operation],
    ],
    [
      'engine unreachable',
      new TypeError('network error'),
      ['The EmuForge engine did not answer.', 'Reconnect to the engine and retry.'],
    ],
    [
      'emulator unreachable',
      refusal(503, 'EmulatorUnavailable', 'Emulator port did not answer'),
      ['The emulator did not answer.', 'Start the local emulator and retry.', 'Emulator port did not answer'],
    ],
    [
      'service refusal',
      refusal(400, 'InvalidArgument', 'The emulator rejected the input'),
      [`Could not load ${resource}.`, 'InvalidArgument', 'The emulator rejected the input'],
    ],
    [
      'unreadable refusal',
      refusal(403, 'SyntaxError', 'SDK failed to decode the response'),
      [`Could not load ${resource}.`, 'HTTP 403'],
    ],
  ])('shows the %s state', async (_kind, error, text) => {
    request.mockRejectedValueOnce(error);
    open();
    const alert = await screen.findByRole('alert');
    for (const line of text) expect(alert).toHaveTextContent(line);
    expect(alert).not.toHaveTextContent('SDK failed to decode the response');
    expect(within(alert).getByRole('button', { name: 'Retry' })).toBeEnabled();
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('names the operation in the unavailable state after an actual 501', async () => {
    request.mockRejectedValueOnce(refusal(501, 'NotImplemented'));
    open();
    expect(await screen.findByText('Not implemented by the emulator')).toBeInTheDocument();
    expect(screen.getByText(new RegExp(`501 Not Implemented for ${operation}`))).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
    if (operation === 'ListDistributions') expect(screen.getByRole('button', { name: 'Refresh' })).toBeDisabled();
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('replaces a recoverable failure with a fresh answer on Retry', async () => {
    request.mockRejectedValueOnce(refusal(503)).mockResolvedValueOnce(recovered());
    open();
    fireEvent.click(within(await screen.findByRole('alert')).getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('RECOVERED')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(request.mock.calls[1]?.[0]).toStrictEqual(request.mock.calls[0]?.[0]);
    expect(request).toHaveBeenCalledTimes(2);
  });
});
