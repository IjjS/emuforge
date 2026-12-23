import {
  CloudFrontClient,
  CreateInvalidationCommand,
  GetDistributionCommand,
  GetDistributionConfigCommand,
  GetInvalidationCommand,
  GetMonitoringSubscriptionCommand,
  ListDistributionsCommand,
  ListInvalidationsCommand,
  ListTagsForResourceCommand,
  type DistributionConfig,
  type InvalidationSummary,
} from '@aws-sdk/client-cloudfront';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient } from '@tanstack/react-query';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { EngineCommandSessionRefusal } from '../../../../../../lib/aws/engine-session';
import { preloadArea } from '../../../../../../test/area-preload';
import { connectedTo, FakeEngine, present, renderApp } from '../../../../../../test/home-test-kit';
import { creationDateText } from '../../../components/format-date';
import {
  CLOUDFRONT_PATH,
  CREATE_DISTRIBUTION_PATH,
  createInvalidationPath,
  distributionPath,
  DISTRIBUTIONS_PATH,
  editDistributionPath,
  invalidationPath,
  invalidationsPath,
} from '../paths';
import { distributionConfigKey, distributionKey, DISTRIBUTIONS_KEY } from '../queries';
import { invalidationKey, invalidationsKey } from './queries';

await preloadArea(() => import('../../../index'));

const ID = 'DIST/%2F';
const OTHER = 'DIST-OTHER';
const BATCH = 'BATCH/%2F';
const CREATED = 'NEW/%2F';
const LIST = invalidationsPath(ID);
const DETAIL = invalidationPath(ID, BATCH);
const CREATE = createInvalidationPath(ID);
const DATE = new Date('2026-12-23T12:14:00Z');
const EMPTY = 'No invalidations for this distribution.';
const CONSTRAINT = 'Start each path with / and use no spaces.';
const GUIDANCE = 'Manage this configuration with the CloudFront API.';
const SUCCESS = `Submitted invalidation ${CREATED} for ${ID}.`;
const MISSING_PARENT = `Distribution ${ID} was not found in your local emulator.`;

const config: DistributionConfig = {
  CallerReference: 'distribution-reference',
  DefaultCacheBehavior: {
    TargetOriginId: 'main',
    ViewerProtocolPolicy: 'allow-all',
    Compress: false,
    SmoothStreaming: false,
  },
  Origins: { Quantity: 1, Items: [{ Id: 'main', DomainName: 'origin.example.test' }] },
  Comment: '',
  PriceClass: 'None',
  Enabled: false,
};

function parent(id = ID, settings = config) {
  return { Distribution: { Id: id, DistributionConfig: settings }, ETag: 'etag' };
}

function summary(id: string, status = 'InProgress'): InvalidationSummary {
  return { Id: id, CreateTime: DATE, Status: status };
}

function listing(items: InvalidationSummary[] = [], next?: string) {
  return { InvalidationList: { Items: items, Quantity: 73, IsTruncated: next !== undefined, NextMarker: next } };
}

function batch(id = BATCH, paths = ['/last/*', '/first', '/한국어'], status = 'Completed') {
  return {
    Invalidation: {
      ...summary(id, status),
      InvalidationBatch: { CallerReference: 'external-reference', Paths: { Items: paths, Quantity: paths.length } },
    },
  };
}

function refusal(status: number, code = 'SyntaxError', message?: string) {
  return {
    name: code,
    message,
    $metadata: { httpStatusCode: status },
    ...(code === 'SyntaxError' ? {} : { $fault: status < 500 ? 'client' : 'server' }),
  };
}

function hold() {
  let resolve!: (value: unknown) => void;
  const promise = new Promise<unknown>((settle) => {
    resolve = settle;
  });
  return { promise, resolve };
}

type Command =
  | GetDistributionCommand
  | ListInvalidationsCommand
  | GetInvalidationCommand
  | CreateInvalidationCommand
  | GetDistributionConfigCommand
  | ListDistributionsCommand
  | ListTagsForResourceCommand
  | GetMonitoringSubscriptionCommand;
const getParent = vi.fn<(input: GetDistributionCommand['input'], signal: AbortSignal) => Promise<unknown>>();
const listBatches = vi.fn<(input: ListInvalidationsCommand['input'], signal: AbortSignal) => Promise<unknown>>();
const getBatch = vi.fn<(input: GetInvalidationCommand['input'], signal: AbortSignal) => Promise<unknown>>();
const createBatch = vi.fn<(input: CreateInvalidationCommand['input'], signal: AbortSignal) => Promise<unknown>>();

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

  getParent.mockReset().mockImplementation(async ({ Id }) => parent(Id));
  listBatches.mockReset().mockResolvedValue(listing());
  getBatch.mockReset().mockImplementation(async ({ Id }) => batch(Id));
  createBatch.mockReset().mockRejectedValue(refusal(400, 'InvalidArgument', 'Unexpected invalidation write'));
  vi.spyOn(
    CloudFrontClient.prototype as {
      send: (command: Command, options: { abortSignal: AbortSignal }) => Promise<unknown>;
    },
    'send',
  ).mockImplementation(async (command, { abortSignal }) => {
    if (command instanceof GetDistributionCommand) return getParent(command.input, abortSignal);
    if (command instanceof ListInvalidationsCommand) return listBatches(command.input, abortSignal);
    if (command instanceof GetInvalidationCommand) return getBatch(command.input, abortSignal);
    if (command instanceof CreateInvalidationCommand) return createBatch(command.input, abortSignal);
    if (command instanceof GetDistributionConfigCommand) return { DistributionConfig: config, ETag: 'etag' };
    if (command instanceof ListDistributionsCommand) return { DistributionList: { Items: [{ Id: ID }] } };
    if (command instanceof ListTagsForResourceCommand) return { Tags: { Items: [] } };
    if (command instanceof GetMonitoringSubscriptionCommand) throw refusal(404, 'NoSuchMonitoringSubscription');
    throw new Error('Unexpected CloudFront command');
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function heading(name: string) {
  return screen.findByRole('heading', { level: 1, name });
}

function button(name: string) {
  return screen.getByRole('button', { name });
}

function press(name: string) {
  fireEvent.click(button(name));
}

function field(index = 1) {
  return screen.getByRole('textbox', { name: `Path ${index}` });
}

function enter(value: string, index = 1) {
  fireEvent.change(field(index), { target: { value } });
}

function batchPaths(first: string) {
  const paths = present(screen.getByText(first).closest('ol'), 'ordered invalidation paths');
  return within(paths)
    .getAllByRole('listitem')
    .map((item) => item.textContent);
}

function flash() {
  return present(createWrapper().findFlashbar(), 'invalidation result').getElement();
}

async function openCreate() {
  const app = renderApp(CREATE);
  await screen.findByRole('button', { name: 'Create invalidation' });
  return app;
}

function validationSummary() {
  return present(createWrapper().findForm()?.findError(), 'invalidation validation summary').getElement();
}

function liveRegion() {
  return present(
    createWrapper().findContentLayout()?.findContent().find('[aria-live="polite"][aria-atomic="true"]'),
    'invalidation live region',
  ).getElement();
}

type Crumb = [string, string | null];
const distributionsCrumb: Crumb = ['Distributions', DISTRIBUTIONS_PATH];
const distributionCrumb: Crumb = [ID, distributionPath(ID)];
const invalidationsCrumb: Crumb = ['Invalidations', LIST];
const routes: { path: string; title: string; crumbs: Crumb[]; notice: string }[] = [
  { path: DISTRIBUTIONS_PATH, title: 'Distributions', crumbs: [['Distributions', null]], notice: 'distributions' },
  {
    path: CREATE_DISTRIBUTION_PATH,
    title: 'Create distribution',
    crumbs: [distributionsCrumb, ['Create distribution', null]],
    notice: 'distributions',
  },
  {
    path: distributionPath(ID),
    title: ID,
    crumbs: [distributionsCrumb, [ID, null]],
    notice: 'distributions',
  },
  {
    path: editDistributionPath(ID),
    title: 'Edit distribution',
    crumbs: [distributionsCrumb, distributionCrumb, ['Edit distribution', null]],
    notice: 'distributions',
  },
  {
    path: LIST,
    title: 'Invalidations',
    crumbs: [distributionsCrumb, distributionCrumb, ['Invalidations', null]],
    notice: 'invalidations',
  },
  {
    path: CREATE,
    title: 'Create invalidation',
    crumbs: [distributionsCrumb, distributionCrumb, invalidationsCrumb, ['Create invalidation', null]],
    notice: 'invalidations',
  },
  {
    path: DETAIL,
    title: BATCH,
    crumbs: [distributionsCrumb, distributionCrumb, invalidationsCrumb, [BATCH, null]],
    notice: 'invalidations',
  },
];

it.each(routes)('opens $path with its R3 title, heading, ancestors, notice and active entry', async (route) => {
  renderApp(route.path);
  await waitFor(() => {
    expect(screen.getByRole('heading', { level: 1, name: route.title })).toBeInTheDocument();
    expect(document.title).toBe(`${route.title} | EmuForge Studio`);
    expect(screen.getByText(`These ${route.notice} are in your local emulator`)).toBeInTheDocument();
  });
  const wrapper = createWrapper();
  const nav = present(wrapper.findSideNavigation(), 'CloudFront side navigation').getElement();
  expect(within(nav).getByRole('link', { name: 'Distributions' })).toHaveAttribute('aria-current', 'page');
  const crumbs = present(wrapper.findBreadcrumbGroup(), 'CloudFront breadcrumbs')
    .findBreadcrumbLinks()
    .map((crumb) => {
      const element = crumb.getElement();
      const link = element.closest('a[href]') ?? element.querySelector('a[href]');
      return [element.textContent, link?.getAttribute('href') ?? null];
    });
  expect(crumbs).toEqual([['EmuForge', '/'], ['AWS', '/aws'], ['CloudFront', CLOUDFRONT_PATH], ...route.crumbs]);
});

it.each([
  [LIST, 'link', 'Create invalidation'],
  [CREATE, 'button', 'Create invalidation'],
  [DETAIL, 'button', 'Copy distribution ID'],
] as const)('links the header distribution ID to its encoded detail route from %s', async (path, role, name) => {
  const { router } = renderApp(path);
  await screen.findByRole(role, { name });
  const description = present(
    createWrapper().findContentLayout()?.findHeader()?.findHeader()?.findDescription(),
    'invalidation header description',
  ).getElement();
  expect(description).toHaveTextContent(`Distribution ID ${ID}`);
  const link = within(description).getByRole('link', { name: ID });
  const target = `${DISTRIBUTIONS_PATH}/DIST%2F%252F`;
  expect(link).toHaveAttribute('href', target);
  fireEvent.click(link);
  expect(await heading(ID)).toBeInTheDocument();
  expect(router.state.location.pathname).toBe(target);
});

it('keeps the account Invalidations entry informational', async () => {
  const sdk = vi.mocked(CloudFrontClient.prototype.send);
  renderApp(`${CLOUDFRONT_PATH}/invalidations`);
  expect(await heading('Invalidations')).toBeInTheDocument();
  expect(screen.getByText('It shows them in a distribution’s Invalidations page.')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Go to Distributions' })).toHaveAttribute('href', DISTRIBUTIONS_PATH);
  expect(sdk).not.toHaveBeenCalled();
});

it('links distribution detail, the batches list and the scoped creation form', async () => {
  const { router } = renderApp(distributionPath(ID));
  const invalidations = await waitFor(() =>
    present(
      screen.getAllByRole('link', { name: 'Invalidations' }).find((link) => link.getAttribute('href') === LIST),
      'distribution-scoped invalidations link',
    ),
  );
  fireEvent.click(invalidations);
  const create = await screen.findByRole('link', { name: 'Create invalidation' });
  expect(create).toHaveAttribute('href', CREATE);
  fireEvent.click(create);
  expect(await screen.findByRole('button', { name: 'Create invalidation' })).toBeInTheDocument();
  expect(router.state.location.pathname).toBe(CREATE);
  expect(getBatch).not.toHaveBeenCalled();
});

it.each([
  [LIST, 'link', 'Create invalidation'],
  [DETAIL, 'heading', 'Paths'],
  [CREATE, 'button', 'Create invalidation'],
] as const)('checks ID and mode again on Refresh at %s', async (path, role, name) => {
  renderApp(path);
  await screen.findByRole(role, { name });
  if (path === LIST) await screen.findByText(EMPTY);
  const firstRead = hold();
  getParent.mockReturnValueOnce(firstRead.promise);
  press('Refresh');
  expect(await screen.findByText('Loading distribution…')).toBeInTheDocument();
  expect(screen.queryByRole(role, { name })).not.toBeInTheDocument();
  await act(() => firstRead.resolve(parent()));
  expect(await screen.findByRole(role, { name })).toBeInTheDocument();
  expect(getParent.mock.calls.map(([input]) => input)).toEqual([{ Id: ID }, { Id: ID }]);
  if (path === DETAIL) expect(getBatch).toHaveBeenCalledTimes(2);
  if (path === LIST) {
    await screen.findByText(EMPTY);
    expect(listBatches).toHaveBeenCalledTimes(2);
  }
  expect(createBatch).not.toHaveBeenCalled();
});

it.each([
  [LIST, 'link'],
  [CREATE, 'button'],
] as const)('applies staging mode on Refresh and replaces creation with guidance at %s', async (path, role) => {
  renderApp(path);
  expect(await screen.findByRole(role, { name: 'Create invalidation' })).toBeInTheDocument();
  if (path === LIST) await screen.findByText(EMPTY);
  getParent.mockResolvedValueOnce(parent(ID, { ...config, Staging: true }));
  press('Refresh');
  expect(await screen.findByText(GUIDANCE)).toBeInTheDocument();
  expect(screen.getByText('This is a staging distribution.')).toBeInTheDocument();
  expect(screen.queryByRole(role, { name: 'Create invalidation' })).not.toBeInTheDocument();
  expect(getParent.mock.calls.map(([input]) => input)).toEqual([{ Id: ID }, { Id: ID }]);
  if (path === LIST) expect(await screen.findByText(EMPTY)).toBeInTheDocument();
  expect(createBatch).not.toHaveBeenCalled();
});

it.each([LIST, DETAIL, CREATE])('offers Distributions when the required parent is missing at %s', async (path) => {
  getParent.mockRejectedValueOnce(refusal(404, 'NoSuchDistribution'));
  renderApp(path);
  expect(await screen.findByRole('link', { name: 'Go to Distributions' })).toHaveAttribute('href', DISTRIBUTIONS_PATH);
  expect(screen.getByRole('main')).toHaveTextContent(MISSING_PARENT);
  expect(screen.queryByText('Distribution ID')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Create invalidation' })).not.toBeInTheDocument();
  expect(createBatch).not.toHaveBeenCalled();
});

it('blocks creation when the successful read identifies a different parent', async () => {
  getParent.mockResolvedValueOnce(parent(OTHER));
  renderApp(CREATE);
  expect(await screen.findByText('Could not load distribution.')).toBeInTheDocument();
  expect(screen.getByText('The response did not identify the requested distribution')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Create invalidation' })).not.toBeInTheDocument();
  expect(createBatch).not.toHaveBeenCalled();
});

it.each([
  [{ Staging: true }, 'This is a staging distribution.'],
  [{ ConnectionMode: 'tenant-only' as const }, 'This distribution is tenant-only.'],
] as const)('keeps batches readable for %j and shows guidance in place of creation', async (mode, reason) => {
  getParent.mockResolvedValue(parent(ID, { ...config, ...mode }));
  listBatches.mockResolvedValue(listing([summary(BATCH)]));
  const { router } = renderApp(LIST);
  const row = await screen.findByRole('link', { name: BATCH });
  expect(screen.getByText(GUIDANCE)).toBeInTheDocument();
  expect(screen.getByText(reason)).toBeInTheDocument();
  expect(screen.queryByRole('link', { name: 'Create invalidation' })).not.toBeInTheDocument();
  fireEvent.click(row);
  expect(await screen.findByText('external-reference')).toBeInTheDocument();
  await act(() => router.navigate(CREATE));
  expect(await screen.findByText(GUIDANCE)).toBeInTheDocument();
  expect(screen.getByText(reason)).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Cancel' })).toHaveAttribute('href', LIST);
  expect(screen.queryByRole('button', { name: 'Create invalidation' })).not.toBeInTheDocument();
  expect(createBatch).not.toHaveBeenCalled();
});

it('uses positive MaxItems, no initial marker and the parent ID for an empty first page', async () => {
  renderApp(LIST);
  expect(await screen.findByText(EMPTY)).toBeInTheDocument();
  expect(listBatches.mock.calls.map(([input]) => input)).toStrictEqual([{ DistributionId: ID, MaxItems: 20 }]);
});

it('links external batches and shows their dates and statuses in service order', async () => {
  listBatches.mockResolvedValueOnce(
    listing([summary(BATCH), summary('OLDER', 'Completed'), {} as InvalidationSummary]),
  );
  renderApp(LIST);
  const link = await screen.findByRole('link', { name: BATCH });
  expect(link).toHaveAttribute('href', DETAIL);
  const table = present(createWrapper().findTable(), 'invalidations table');
  const headers = table.findColumnHeaders().map((cell) => cell.getElement().textContent);
  expect(headers).toEqual(['ID', 'Created', 'Status']);
  const row = (at: number) => headers.map((_, column) => table.findBodyCell(at, column + 1)?.getElement().textContent);
  expect(row(1)).toEqual([BATCH, creationDateText(DATE), 'InProgress']);
  expect(row(2)).toEqual(['OLDER', creationDateText(DATE), 'Completed']);
  expect(row(3)).toEqual(['-', '-', '-']);
});

it('follows the returned markers, restores earlier markers and resets on refresh or switching distribution', async () => {
  const firstMarker = 'token/+first';
  const secondMarker = 'token/+next';
  listBatches.mockImplementation(async ({ DistributionId, Marker }) => {
    if (DistributionId === OTHER) return listing([summary('OTHER-ONE')]);
    if (Marker === firstMarker) return listing([summary('SECOND')], secondMarker);
    if (Marker === secondMarker) return listing([summary('THIRD')]);
    return listing([summary(BATCH)], firstMarker);
  });
  const { router } = renderApp(LIST);
  await screen.findByRole('link', { name: BATCH });
  press('Next page');
  await screen.findByRole('link', { name: 'SECOND' });
  press('Next page');
  await screen.findByRole('link', { name: 'THIRD' });
  press('Previous page');
  await screen.findByRole('link', { name: 'SECOND' });
  press('Refresh');
  await screen.findByRole('link', { name: BATCH });
  press('Next page');
  await screen.findByRole('link', { name: 'SECOND' });
  await act(() => router.navigate(invalidationsPath(OTHER)));
  await screen.findByRole('link', { name: 'OTHER-ONE' });

  const initial = { DistributionId: ID, MaxItems: 20 };
  expect(listBatches.mock.calls.map(([input]) => input)).toStrictEqual([
    initial,
    { ...initial, Marker: firstMarker },
    { ...initial, Marker: secondMarker },
    { ...initial, Marker: firstMarker },
    initial,
    { ...initial, Marker: firstMarker },
    { DistributionId: OTHER, MaxItems: 20 },
  ]);
  expect(getParent.mock.calls.map(([input]) => input)).toEqual([{ Id: ID }, { Id: ID }, { Id: OTHER }]);
});

it('reads both IDs and renders the returned identity, creation time, status, reference, count and ordered paths', async () => {
  const { container } = renderApp(DETAIL);
  expect(await screen.findByText('external-reference')).toBeInTheDocument();
  expect(getBatch.mock.calls.map(([input]) => input)).toStrictEqual([{ DistributionId: ID, Id: BATCH }]);
  const details = present(createWrapper(container).findKeyValuePairs(), 'batch details');
  const values = details
    .findItems()
    .map((item) => [item.findLabel()?.getElement().textContent, item.findValue()?.getElement().textContent]);
  expect(values).toEqual([
    ['ID', BATCH],
    ['Distribution ID', ID],
    ['Created', creationDateText(DATE)],
    ['Status', 'Completed'],
    ['Caller reference', 'external-reference'],
    ['Path count', '3'],
  ]);
  expect(batchPaths('/last/*')).toEqual(['/last/*', '/first', '/한국어']);
  expect(screen.getByRole('button', { name: 'Copy ID' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Copy distribution ID' })).toBeInTheDocument();
});

it('returns to the parent list for a specifically missing batch', async () => {
  getBatch.mockRejectedValueOnce(refusal(404, 'NoSuchInvalidation'));
  renderApp(DETAIL);
  const link = await screen.findByRole('link', { name: 'Go to Invalidations' });
  expect(link).toHaveAttribute('href', LIST);
  expect(screen.getByRole('main')).toHaveTextContent(`Invalidation ${BATCH} was not found in your local emulator.`);
});

it('shows a session refusal carrying NoSuchInvalidation as a read failure', async () => {
  getBatch.mockRejectedValueOnce(
    new EngineCommandSessionRefusal(refusal(401, 'NoSuchInvalidation', 'The engine refused the session.')),
  );
  renderApp(DETAIL);
  expect(await screen.findByText('Could not load invalidation.')).toBeInTheDocument();
  expect(screen.getByRole('main')).toHaveTextContent('NoSuchInvalidation: The engine refused the session.');
  expect(screen.queryByRole('link', { name: 'Go to Invalidations' })).not.toBeInTheDocument();
});

it.each([LIST, DETAIL])(
  'returns to Distributions if the parent disappears before the child read at %s',
  async (path) => {
    listBatches.mockRejectedValueOnce(refusal(404, 'NoSuchDistribution'));
    getBatch.mockRejectedValueOnce(refusal(404, 'NoSuchDistribution'));
    renderApp(path);
    expect(await screen.findByRole('link', { name: 'Go to Distributions' })).toHaveAttribute(
      'href',
      DISTRIBUTIONS_PATH,
    );
    expect(screen.getByRole('main')).toHaveTextContent(MISSING_PARENT);
    expect(screen.queryByText('Distribution ID')).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Go to Invalidations' })).not.toBeInTheDocument();
  },
);

const readCases = [
  {
    operation: 'GetDistribution',
    path: CREATE,
    mock: getParent,
    resource: 'distribution',
    ready: () => screen.findByRole('button', { name: 'Create invalidation' }),
    recovered: () => parent(),
    stale: () => parent(ID, { ...config, Staging: true }),
    obsolete: GUIDANCE,
    next: createInvalidationPath(OTHER),
  },
  {
    operation: 'ListInvalidations',
    path: LIST,
    mock: listBatches,
    resource: 'invalidations',
    ready: () => screen.findByText(EMPTY),
    recovered: () => listing(),
    stale: () => listing([summary('OLD-BATCH')], 'old-marker'),
    obsolete: 'OLD-BATCH',
    next: invalidationsPath(OTHER),
  },
  {
    operation: 'GetInvalidation',
    path: DETAIL,
    mock: getBatch,
    resource: 'invalidation',
    ready: () => screen.findByText('external-reference'),
    recovered: () => batch(),
    stale: () => batch(BATCH, ['/obsolete']),
    obsolete: '/obsolete',
    next: invalidationPath(OTHER, BATCH),
  },
] as const;

describe.each(readCases)(
  '$operation',
  ({ operation, path, mock, resource, ready, recovered, stale, obsolete, next }) => {
    it('shows loading while awaiting the reply', async () => {
      const pending = hold();
      mock.mockReturnValueOnce(pending.promise);
      renderApp(path);
      await waitFor(() => {
        expect(mock).toHaveBeenCalledTimes(1);
        expect(screen.getByText(`Loading ${resource}…`)).toBeInTheDocument();
      });
      await act(() => pending.resolve(recovered()));
      expect(await ready()).toBeInTheDocument();
    });

    it.each([
      {
        kind: 'denied',
        error: refusal(403, 'AccessDenied', 'Outside scope'),
        text: 'Access denied',
        reason: 'Outside scope',
      },
      { kind: 'unavailable', error: refusal(501, 'NotImplemented'), text: 'Not implemented by the emulator' },
      {
        kind: 'engine unreachable',
        error: new TypeError('network error'),
        text: 'The EmuForge engine did not answer.',
        reason: 'Reconnect to the engine and retry.',
      },
      {
        kind: 'emulator unreachable',
        error: refusal(503, 'EmulatorUnavailable', 'Local port did not answer'),
        text: 'The emulator did not answer.',
        reason: 'Start the local emulator and retry.',
      },
      { kind: 'other refusal', error: refusal(404, 'InvalidAction', 'Actual refusal'), reason: 'InvalidAction' },
      {
        kind: 'unreadable refusal',
        error: refusal(502, 'SyntaxError', 'Invented decoder reason'),
        reason: 'HTTP 502',
      },
    ])('shows the R5 state for $kind', async ({ kind, error, text, reason }) => {
      mock.mockRejectedValueOnce(error);
      renderApp(path);
      expect(await screen.findByText(text ?? `Could not load ${resource}.`)).toBeInTheDocument();
      const main = screen.getByRole('main');
      if (reason !== undefined) expect(main).toHaveTextContent(reason);
      if (kind === 'unavailable') {
        expect(main).toHaveTextContent(operation);
        expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
        if (operation === 'ListInvalidations') {
          expect(button('Refresh')).toBeDisabled();
          press('Refresh');
          expect(getParent).toHaveBeenCalledTimes(1);
          expect(listBatches).toHaveBeenCalledTimes(1);
        }
      }
      if (kind === 'unreadable refusal') expect(main).not.toHaveTextContent('Invented decoder reason');
      expect(screen.queryByRole('link', { name: 'Go to Invalidations' })).not.toBeInTheDocument();
    });

    it('retries a recoverable failure and replaces it with a fresh answer', async () => {
      mock.mockRejectedValueOnce(refusal(400, 'InvalidArgument', 'Temporary refusal'));
      mock.mockResolvedValueOnce(recovered());
      renderApp(path);
      await screen.findByText(`Could not load ${resource}.`);
      press('Retry');
      expect(await ready()).toBeInTheDocument();
      expect(screen.queryByText(`Could not load ${resource}.`)).not.toBeInTheDocument();
      expect(mock).toHaveBeenCalledTimes(2);
      expect(mock.mock.calls[0]?.[0]).toEqual(mock.mock.calls[1]?.[0]);
    });

    it('reads fresh values after the same route reopens following an outside change', async () => {
      const { router } = renderApp(path);
      expect(await ready()).toBeInTheDocument();
      await act(() => router.navigate(CLOUDFRONT_PATH));
      await heading('Amazon CloudFront');
      mock.mockResolvedValueOnce(stale());
      await act(() => router.navigate(path));
      expect(await screen.findByText(obsolete)).toBeInTheDocument();
      expect(mock).toHaveBeenCalledTimes(2);
    });

    it('aborts the old read and ignores its answer after a newer visit to a different parent', async () => {
      const older = hold();
      mock.mockReturnValueOnce(older.promise);
      const { router } = renderApp(path);
      await waitFor(() => expect(mock).toHaveBeenCalledTimes(1));
      const signal = present(mock.mock.calls[0], 'original read')[1];
      await act(() => router.navigate(next));
      expect(await ready()).toBeInTheDocument();
      expect(signal.aborted).toBe(true);
      await act(() => older.resolve(stale()));
      expect(await ready()).toBeInTheDocument();
      expect(screen.queryByText(obsolete)).not.toBeInTheDocument();
    });
  },
);

it('keeps changed paths on Keep editing and discards them back to the scoped list without writing', async () => {
  const app = await openCreate();
  enter('/keep');
  press('Add path');
  enter('/also-keep', 2);
  press('Cancel');
  const dialog = await screen.findByRole('dialog', { name: 'Discard what you entered?' });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Keep editing' }));
  expect(field()).toHaveValue('/keep');
  expect(field(2)).toHaveValue('/also-keep');
  press('Cancel');
  const reopened = await screen.findByRole('dialog', { name: 'Discard what you entered?' });
  fireEvent.click(within(reopened).getByRole('button', { name: 'Discard' }));
  await heading('Invalidations');
  expect(app.router.state.location.pathname).toBe(LIST);
  expect(createBatch).not.toHaveBeenCalled();
});

it('returns to the scoped list immediately when path edits are reverted', async () => {
  const app = await openCreate();
  enter('/changed');
  enter('');
  press('Add path');
  press('Remove path 2');
  press('Cancel');
  expect(app.router.state.location.pathname).toBe(LIST);
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(createBatch).not.toHaveBeenCalled();
});

it('requires at least one path and rejects a blank path row', async () => {
  await openCreate();
  press('Create invalidation');
  const editor = present(createWrapper().findAttributeEditor(), 'paths editor');
  expect(editor.findRow(1)?.findField(1)?.findError()?.getElement()).toHaveTextContent(/^Enter a path\.$/u);
  expect(validationSummary()).toHaveTextContent(/^1 field needs attention\. First: Path 1\.$/u);
  expect(liveRegion()).toHaveTextContent(/^1 field needs attention\. First: Path 1\.$/u);
  expect(field()).toHaveFocus();
  press('Remove path 1');
  expect(button('Add path')).toHaveFocus();
  button('Create invalidation').focus();
  press('Create invalidation');
  expect(editor.findRows()).toHaveLength(0);
  expect(validationSummary()).toHaveTextContent(/^1 field needs attention\. First: Paths\.$/u);
  expect(liveRegion()).toHaveTextContent(/^1 field needs attention\. First: Paths\.$/u);
  expect(button('Add path')).toHaveFocus();
  const pathsError = createWrapper().findForm()?.findContent()?.findFormField()?.findError()?.getElement();
  expect(pathsError).toHaveTextContent(/^Enter at least one path\.$/u);
  expect(createBatch).not.toHaveBeenCalled();
});

it('announces, focuses and scrolls the first invalid path on every blocked submit in a long list', async () => {
  await openCreate();
  enter('/valid/1');
  for (let index = 2; index <= 15; index += 1) {
    press('Add path');
    enter(`/valid/${index}`, index);
  }
  enter('bad path', 3);
  enter('', 12);
  const firstPath = field(3);
  const laterPath = field(12);
  const scrollFirst = vi.fn();
  const scrollLater = vi.fn();
  Object.defineProperty(firstPath, 'scrollIntoView', { value: scrollFirst });
  Object.defineProperty(laterPath, 'scrollIntoView', { value: scrollLater });
  const create = button('Create invalidation');
  const region = liveRegion();
  let previousAnnouncement: Element | null = null;
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    create.focus();
    press('Create invalidation');
    expect(validationSummary()).toHaveTextContent(/^2 fields need attention\. First: Path 3\.$/u);
    expect(region).toHaveTextContent(/^2 fields need attention\. First: Path 3\.$/u);
    expect(region.firstElementChild).not.toBe(previousAnnouncement);
    previousAnnouncement = region.firstElementChild;
    expect(firstPath).toHaveFocus();
    expect(scrollFirst).toHaveBeenCalledTimes(attempt);
    expect(scrollFirst).toHaveBeenLastCalledWith({ block: 'center' });
    expect(scrollLater).not.toHaveBeenCalled();
    expect(createBatch).not.toHaveBeenCalled();
  }

  enter('/fixed', 3);
  create.focus();
  press('Create invalidation');
  expect(validationSummary()).toHaveTextContent(/^1 field needs attention\. First: Path 12\.$/u);
  expect(region).toHaveTextContent(/^1 field needs attention\. First: Path 12\.$/u);
  expect(laterPath).toHaveFocus();
  expect(scrollLater).toHaveBeenCalledExactlyOnceWith({ block: 'center' });
  expect(createBatch).not.toHaveBeenCalled();
});

it('focuses the next path after a middle removal and the previous path after a tail removal', async () => {
  await openCreate();
  enter('/first');
  press('Add path');
  enter('/middle', 2);
  press('Add path');
  enter('/last', 3);

  button('Remove path 2').focus();
  press('Remove path 2');
  expect(field(2)).toHaveValue('/last');
  expect(field(2)).toHaveFocus();

  button('Remove path 2').focus();
  press('Remove path 2');
  expect(field()).toHaveValue('/first');
  expect(field()).toHaveFocus();

  button('Remove path 1').focus();
  press('Remove path 1');
  expect(button('Add path')).toHaveFocus();
  expect(createBatch).not.toHaveBeenCalled();
});

it.each(['/contains spaces', 'missing-slash'])(
  'shows the path limit for the group and the error for %s in its row',
  async (path) => {
    await openCreate();
    const row = present(createWrapper().findAttributeEditor()?.findRows()[0], 'path row').getElement();
    const groupConstraint = screen.getByText(`Enter at least one path. ${CONSTRAINT}`, { exact: false });
    expect(within(row).queryByText(CONSTRAINT)).not.toBeInTheDocument();
    expect(groupConstraint.compareDocumentPosition(row)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(field()).toHaveAccessibleDescription(expect.stringContaining('/* matches all paths.'));
    enter(path);
    press('Create invalidation');
    expect(within(row).getByText(CONSTRAINT)).toBeInTheDocument();
    expect(field()).toHaveAccessibleDescription(expect.stringContaining('/* matches all paths.'));
    expect(field()).toHaveValue(path);
    expect(createBatch).not.toHaveBeenCalled();
  },
);

it('sends the exact ordered wildcard, Unicode and repeated paths and their input count', async () => {
  await openCreate();
  const paths = ['/assets/*', '/한국어', '/assets/*'];
  enter(paths[0] ?? '');
  press('Add path');
  enter(paths[1] ?? '', 2);
  press('Add path');
  enter(paths[2] ?? '', 3);
  press('Create invalidation');
  expect(createBatch.mock.calls.map(([input]) => input)).toStrictEqual([
    {
      DistributionId: ID,
      InvalidationBatch: { CallerReference: expect.any(String), Paths: { Items: paths, Quantity: 3 } },
    },
  ]);
  await screen.findByText('Could not create invalidation.');
});

it('retains refused input, shows the operation and reason, and only retries on submission with the correct reference', async () => {
  createBatch.mockRejectedValue(refusal(400, 'InvalidArgument', 'Invalidation was refused'));
  await openCreate();
  enter('/retry/*');
  press('Create invalidation');
  expect(await screen.findByText('Could not create invalidation.')).toBeInTheDocument();
  expect(flash()).toHaveTextContent('CreateInvalidation failed. InvalidArgument: Invalidation was refused');
  expect(field()).toHaveValue('/retry/*');
  expect(createBatch).toHaveBeenCalledTimes(1);

  press('Create invalidation');
  await screen.findByText('Could not create invalidation.');
  enter('/changed/*');
  press('Create invalidation');
  await screen.findByText('Could not create invalidation.');
  const references = createBatch.mock.calls.map(([input]) => input.InvalidationBatch?.CallerReference);
  expect(references).toEqual([expect.any(String), references[0], expect.any(String)]);
  expect(references[2]).not.toBe(references[0]);
});

it('leaves the action visible but unavailable for the visit after an actual 501', async () => {
  createBatch.mockRejectedValueOnce(refusal(501, 'NotImplemented'));
  await openCreate();
  enter('/unsupported');
  press('Create invalidation');
  expect(await screen.findByText('Not implemented by the emulator')).toBeInTheDocument();
  expect(flash()).toHaveTextContent('CreateInvalidation');
  expect(button('Create invalidation')).toHaveAttribute('aria-disabled', 'true');
  expect(field()).toHaveValue('/unsupported');
  press('Create invalidation');
  expect(createBatch).toHaveBeenCalledTimes(1);
});

it('announces pending, disables resubmission and sends only one request', async () => {
  const pending = hold();
  createBatch.mockReturnValueOnce(pending.promise);
  await openCreate();
  enter('/pending');
  const form = present(field().closest('form'), 'invalidation form');
  const announcement = liveRegion();
  expect(announcement).toBeEmptyDOMElement();
  act(() => {
    fireEvent.submit(form);
    fireEvent.submit(form);
  });
  expect(createBatch).toHaveBeenCalledTimes(1);
  expect(announcement).toHaveTextContent(/^Saving…$/u);
  expect(button('Create invalidation')).toHaveAttribute('aria-disabled', 'true');
  await act(() => pending.resolve(batch(CREATED)));
  expect(await heading(CREATED)).toBeInTheDocument();
});

it('retires affected reads, follows the returned ID and shows the fresh normalized result and refreshed list', async () => {
  const invalidate = vi.spyOn(QueryClient.prototype, 'invalidateQueries');
  const app = await openCreate();
  enter('/repeat');
  press('Add path');
  enter('/repeat', 2);
  createBatch.mockResolvedValueOnce(batch(CREATED, ['/repeat', '/repeat']));
  getBatch.mockResolvedValueOnce(batch(CREATED, ['/repeat']));
  listBatches.mockResolvedValueOnce(listing([summary(CREATED)]));
  press('Create invalidation');
  expect(await heading(CREATED)).toBeInTheDocument();
  expect(app.router.state.location.pathname).toBe(invalidationPath(ID, CREATED));
  expect(flash()).toHaveTextContent(SUCCESS);
  await screen.findByText('/repeat');
  expect(batchPaths('/repeat')).toEqual(['/repeat']);
  const details = present(createWrapper().findKeyValuePairs(), 'batch details');
  const count = details.findItems().find((item) => item.findLabel()?.getElement().textContent === 'Path count');
  expect(count?.findValue()?.getElement()).toHaveTextContent('1');
  for (const queryKey of [
    DISTRIBUTIONS_KEY,
    distributionKey(ID),
    distributionConfigKey(ID),
    invalidationsKey(ID),
    invalidationKey(ID, CREATED),
  ]) {
    expect(invalidate).toHaveBeenCalledWith({ queryKey, refetchType: 'none' });
  }
  expect(getBatch.mock.lastCall?.[0]).toEqual({ DistributionId: ID, Id: CREATED });
  const crumbs = present(createWrapper().findBreadcrumbGroup(), 'batch breadcrumbs').getElement();
  fireEvent.click(within(crumbs).getByRole('link', { name: 'Invalidations' }));
  expect(await screen.findByRole('link', { name: CREATED })).toHaveAttribute('href', invalidationPath(ID, CREATED));
  expect(listBatches.mock.lastCall?.[0]).toStrictEqual({ DistributionId: ID, MaxItems: 20 });
});

it.each(['parent', 'batch'])('keeps the submission flash when the %s read settles first', async (first) => {
  const parentRead = hold();
  const batchRead = hold();
  await openCreate();
  enter('/read-back');
  getParent.mockReturnValueOnce(parentRead.promise);
  getBatch.mockReturnValueOnce(batchRead.promise);
  createBatch.mockResolvedValueOnce(batch(CREATED));
  press('Create invalidation');
  expect(await heading(CREATED)).toBeInTheDocument();
  expect(flash()).toHaveTextContent(SUCCESS);
  await waitFor(() => {
    expect(getParent).toHaveBeenCalledTimes(2);
    expect(getBatch).toHaveBeenCalledTimes(1);
  });
  if (first === 'parent') {
    await act(() => parentRead.resolve(parent()));
    expect(await screen.findByText('Loading invalidation…')).toBeInTheDocument();
  } else {
    await act(() => batchRead.resolve(batch(CREATED, ['/read-back'])));
    expect(screen.getByText('Loading distribution…')).toBeInTheDocument();
    expect(screen.queryByText('/read-back')).not.toBeInTheDocument();
  }
  expect(flash()).toHaveTextContent(SUCCESS);
  if (first === 'parent') await act(() => batchRead.resolve(batch(CREATED, ['/read-back'])));
  else await act(() => parentRead.resolve(parent()));
  expect(await screen.findByText('/read-back')).toBeInTheDocument();
  expect(flash()).toHaveTextContent(SUCCESS);
});

it('keeps submission success alongside a subsequent batch read failure', async () => {
  await openCreate();
  enter('/accepted');
  getBatch.mockRejectedValueOnce(refusal(400, 'InvalidArgument', 'Batch read failed'));
  createBatch.mockResolvedValueOnce(batch(CREATED));
  press('Create invalidation');
  expect(await screen.findByText('Could not load invalidation.')).toBeInTheDocument();
  expect(screen.getByText('InvalidArgument')).toBeInTheDocument();
  expect(flash()).toHaveTextContent(SUCCESS);
});
