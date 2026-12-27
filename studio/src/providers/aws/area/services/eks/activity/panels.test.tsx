import { EKSClient, ResourceNotFoundException, type Insight, type Update } from '@aws-sdk/client-eks';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useRef, useState } from 'react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { RequestError, type RequestFailure } from '../../../../../../lib/aws/request';
import type { CheckResult } from '../../../../../../lib/engine/engine-client';
import { AreaRootContext } from '../../../area-root';
import type { FlashResult } from '../../../components/page-flash';
import { useCluster } from '../queries';
import type { ClusterRecord } from '../requests/clusters';
import { ActivitySection } from './section';

const ENGINE = 'http://127.0.0.1:9961';
const NAME = 'orders';

type Request = (input: Record<string, unknown>, signal: AbortSignal) => Promise<unknown>;
const requests = {
  DescribeCluster: vi.fn<Request>(),
  ListUpdates: vi.fn<Request>(),
  DescribeUpdate: vi.fn<Request>(),
  CancelUpdate: vi.fn<Request>(),
  UpdateClusterVersion: vi.fn<Request>(),
  DescribeClusterVersions: vi.fn<Request>(),
  ListInsights: vi.fn<Request>(),
  DescribeInsight: vi.fn<Request>(),
  DescribeInsightsRefresh: vi.fn<Request>(),
  StartInsightsRefresh: vi.fn<Request>(),
};
type Operation = keyof typeof requests;

const AUTO_MODE = {
  computeConfig: { enabled: true },
  kubernetesNetworkConfig: { elasticLoadBalancing: { enabled: true } },
  storageConfig: { blockStorage: { enabled: true } },
};

function clusterOf(overrides: Partial<ClusterRecord> = {}) {
  return { cluster: { name: NAME, status: 'ACTIVE', version: '1.35', ...overrides } };
}

function missing(message: string, clusterName?: string) {
  return new ResourceNotFoundException({
    message,
    $metadata: { httpStatusCode: 404 },
    ...(clusterName && { clusterName }),
  });
}

const rollback: Update = {
  id: 'u-roll',
  type: 'VersionRollback',
  status: 'InProgress',
  params: [{ type: 'Version', value: '1.34' }],
  errors: [],
};

beforeEach(() => {
  for (const [operation, request] of Object.entries(requests)) {
    request.mockReset().mockRejectedValue(new Error(`Unexpected ${operation}`));
  }
  requests.DescribeCluster.mockResolvedValue(clusterOf());
  requests.ListUpdates.mockResolvedValue({ updateIds: [] });
  requests.ListInsights.mockResolvedValue({ insights: [] });
  requests.DescribeInsightsRefresh.mockRejectedValue(missing('No insights refresh found.'));
  vi.spyOn(
    EKSClient.prototype as unknown as {
      send: (command: { input: Record<string, unknown> }, options: { abortSignal: AbortSignal }) => Promise<unknown>;
    },
    'send',
  ).mockImplementation((command, { abortSignal }) =>
    requests[command.constructor.name.replace(/Command$/, '') as Operation](command.input, abortSignal),
  );
});

afterEach(() => {
  vi.restoreAllMocks();
});

/** What the detail page does around the section: it reads the cluster, counts refreshes and owns the flash. */
function Page({
  name,
  submitted,
  connection,
}: {
  name: string;
  submitted: string | undefined;
  connection: CheckResult | undefined;
}) {
  const root = useRef<HTMLDivElement>(null);
  const cluster = useCluster(ENGINE, name);
  const [refreshes, setRefreshes] = useState(0);
  const [flash, setFlash] = useState<FlashResult>();
  return (
    <div ref={root}>
      <AreaRootContext value={root}>
        <output aria-label="Flash">{flash?.[0].content}</output>
        <button onClick={() => setRefreshes((count) => count + 1)}>Refresh page</button>
        {cluster.value?.found && (
          <ActivitySection
            connection={{ result: connection, engineOrigin: ENGINE }}
            cluster={cluster.value.value}
            refreshes={refreshes}
            onRefreshCluster={cluster.refresh}
            onResult={setFlash}
            submittedUpdateId={submitted}
          />
        )}
      </AreaRootContext>
    </div>
  );
}

async function renderPage(submitted?: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const tree = (id: string | undefined, name = NAME, connection?: CheckResult) => (
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <Page name={name} submitted={id} connection={connection} />
      </MemoryRouter>
    </QueryClientProvider>
  );
  const view = render(tree(submitted));
  await screen.findByRole('heading', { name: 'Updates' });
  return {
    submit: (id: string) => view.rerender(tree(id)),
    showCluster: (name: string) => view.rerender(tree(undefined, name)),
    connect: (connection: CheckResult) => view.rerender(tree(submitted, NAME, connection)),
  };
}

function hold(request: (typeof requests)[Operation]) {
  let resolve!: (value: unknown) => void;
  let reject!: (error: unknown) => void;
  const pending = new Promise<unknown>((settle, fail) => {
    resolve = settle;
    reject = fail;
  });
  request.mockReturnValueOnce(pending);
  return {
    answer: (value: unknown) => act(async () => resolve(value)),
    refuse: (error: unknown) => act(async () => reject(error)),
  };
}

const inputs = (operation: Operation) => requests[operation].mock.calls.map(([input]) => input);
const button = (name: string) => screen.getByRole('button', { name });
const press = (name: string) => fireEvent.click(button(name));
const flash = () => screen.getByLabelText('Flash');
const isInactive = (element: HTMLElement) =>
  element.hasAttribute('disabled') || element.getAttribute('aria-disabled') === 'true';

function refused(operation: Operation, failure: 'denied' | 'unimplemented' | { code: string; message: string }) {
  const mapped: RequestFailure =
    failure === 'denied'
      ? { kind: 'access-denied', operation, message: 'No policy allows it.' }
      : failure === 'unimplemented'
        ? { kind: 'not-implemented', operation }
        : { kind: 'other', operation, ...failure };
  return new RequestError(mapped);
}

/** The table Cloudscape names `label`, as its test utils see it. */
function tableOf(label: string) {
  const table = createWrapper()
    .findAllTables()
    .find((each) => each.getElement().querySelector(`table[aria-label="${label}"]`) !== null);
  if (table === undefined) throw new Error(`No table ${label}`);
  return table;
}

const rowsOf = (label: string) =>
  tableOf(label)
    .findRows()
    .map((row) =>
      row
        .findAll('td, th')
        .map((cell) => cell.getElement().textContent.trim())
        // The selection control's cell has no text.
        .filter((text) => text !== ''),
    );

/** The value beside `label` among the key-value pairs inside `within`. */
function valueOf(label: string, inside: HTMLElement = document.body) {
  return createWrapper(inside)
    .findAllKeyValuePairs()
    .flatMap((pairs) => pairs.findItems() ?? [])
    .find((item) => item.findLabel()?.getElement().textContent === label)
    ?.findValue()
    ?.getElement();
}

/** The radio that chooses the row named `label`, of whichever table holds it. */
function rowRadio(label: string) {
  const radio = createWrapper()
    .findAllTables()
    .flatMap((table) => table.findRows().map((_row, index) => table.findRowSelectionArea(index + 1)))
    .map((area) => area?.find('input')?.getElement())
    .find((input) => input?.getAttribute('aria-label') === label);
  if (radio === undefined) throw new Error(`No row ${label}`);
  return radio;
}
const findRow = (label: string) => waitFor(() => rowRadio(label));
const choose = (label: string) => fireEvent.click(rowRadio(label));

/** What the status indicators inside `inside` say. */
const statusesIn = (inside: HTMLElement = document.body) =>
  createWrapper(inside)
    .findAllStatusIndicators()
    .map((indicator) => indicator.getElement().textContent);

/** The Retry of a failed read, its only button. */
function retryIn(alert: HTMLElement) {
  const [retry, ...others] = createWrapper(alert).findAllButtons();
  expect(others).toEqual([]);
  if (retry?.getElement().textContent !== 'Retry') throw new Error('No Retry');
  return retry.getElement();
}

/** Each place that says an operation is not implemented, with what it says there. */
const missingReads = () =>
  createWrapper()
    .findAllStatusIndicators()
    .map((indicator) => indicator.getElement())
    .filter(({ textContent }) => textContent === 'Not implemented by the emulator')
    .map(({ parentElement }) => parentElement?.textContent ?? '');
const notImplemented = (operation: Operation) => `The emulator answered 501 Not Implemented for ${operation}`;
const saysMissing = (operation: Operation) => expect(missingReads().join()).toContain(notImplemented(operation));
const updateDetail = (id: string) => screen.findByRole('group', { name: `Update ${id}` });
const insightDetail = (id: string) => screen.findByRole('group', { name: `Insight ${id}` });
const dialog = () => screen.findByRole('dialog');

/** The button of the open dialog's footer that says `text`. */
function modalButton(text: string) {
  const found = createWrapper()
    .findModal()
    ?.findFooter()
    ?.findAllButtons()
    .find((each) => each.getElement().textContent === text);
  if (found === undefined) throw new Error(`No button ${text}`);
  return found.getElement();
}
/** The refusal the open dialog shows. */
const modalRefusal = () => createWrapper().findModal()?.findContent().findAlert()?.getElement();

const FIRST_UPDATES = { name: NAME, maxResults: 25 };
const FIRST_INSIGHTS = { clusterName: NAME, maxResults: 25 };
const describing = (...ids: string[]) => ids.map((updateId) => ({ name: NAME, updateId }));

const listOf = (things: 'updates' | 'insights') => tableOf(things === 'updates' ? 'Updates' : 'Insights');

function preferencesOf(things: 'updates' | 'insights') {
  const preferences = listOf(things).findCollectionPreferences();
  if (preferences === null) throw new Error(`No preferences of ${things}`);
  return preferences;
}

/** What the table of one list says in place of rows. */
const emptyTextOf = (things: 'updates' | 'insights') => listOf(things).findEmptySlot()?.getElement();

const nextPageOf = (things: 'updates' | 'insights') =>
  listOf(things).findPagination()?.findNextPageButton().getElement();

function openNextPage(things: 'updates' | 'insights') {
  const next = nextPageOf(things);
  if (next === undefined) throw new Error(`No next page of ${things}`);
  fireEvent.click(next);
}

/** Opens the preferences of one list, chooses `size` and returns the sizes offered. */
async function choosePageSize(things: 'updates' | 'insights', size: number) {
  const preferences = preferencesOf(things);
  preferences.findTriggerButton().click();
  await waitFor(() => expect(preferences.findModal()).not.toBeNull());
  const modal = preferences.findModal();
  const options = modal?.findPageSizePreference()?.findOptions() ?? [];
  const radios = options.map((option) => option.findNativeInput().getElement());
  const chosen = radios.find(({ value }) => value === String(size));
  if (chosen === undefined) throw new Error(`No page size ${String(size)}`);
  fireEvent.click(chosen);
  modal?.findConfirmButton()?.click();
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  return radios.map(({ value }) => value);
}

describe('lists and selections', () => {
  it('says both lists are empty and that no refresh is recorded', async () => {
    const updates = hold(requests.ListUpdates);
    const insights = hold(requests.ListInsights);
    await renderPage();
    expect(listOf('updates').findLoadingText()?.getElement()).toHaveTextContent('Loading updates');
    expect(listOf('insights').findLoadingText()?.getElement()).toHaveTextContent('Loading insights');
    await updates.answer({ updateIds: [] });
    await insights.answer({ insights: [] });
    await waitFor(() => expect(emptyTextOf('updates')).toHaveTextContent('No cluster updates'));
    await waitFor(() => expect(emptyTextOf('insights')).toHaveTextContent('No insights'));
    await waitFor(() => expect(valueOf('Insight refresh record')).toHaveTextContent(/^No refresh recorded$/));
    expect(inputs('ListUpdates')).toEqual([FIRST_UPDATES]);
    expect(inputs('ListInsights')).toEqual([FIRST_INSIGHTS]);
    expect(inputs('DescribeInsightsRefresh')).toEqual([{ clusterName: NAME }]);
    expect(requests.DescribeUpdate).not.toHaveBeenCalled();
    expect(requests.DescribeInsight).not.toHaveBeenCalled();
  });

  it('gives each list a page size of its own, and offers no page of updates above 25', async () => {
    await renderPage();
    await waitFor(() => expect(emptyTextOf('updates')).toHaveTextContent('No cluster updates'));
    await waitFor(() => expect(emptyTextOf('insights')).toHaveTextContent('No insights'));
    expect(await choosePageSize('updates', 2)).toEqual(['2', '10', '25']);
    await waitFor(() => expect(inputs('ListUpdates')).toEqual([FIRST_UPDATES, { name: NAME, maxResults: 2 }]));
    expect(inputs('ListInsights')).toEqual([FIRST_INSIGHTS]);

    await choosePageSize('insights', 10);
    await waitFor(() =>
      expect(inputs('ListInsights')).toEqual([FIRST_INSIGHTS, { clusterName: NAME, maxResults: 10 }]),
    );
    expect(requests.ListUpdates).toHaveBeenCalledTimes(2);
  });

  it('pages updates of the cluster alone, in the returned order, and shows each chosen one', async () => {
    requests.ListUpdates.mockImplementation(async ({ nextToken }) =>
      nextToken === undefined ? { updateIds: ['u-z', 'u-a'], nextToken: 'n1' } : { updateIds: ['u-m'] },
    );
    const answers: Record<string, Update> = {
      'u-z': {
        id: 'u-z',
        type: 'VersionUpdate',
        status: 'Failed',
        createdAt: new Date('2026-12-01T10:00:00Z'),
        params: [
          { type: 'Version', value: '1.35' },
          { type: 'PlatformVersion', value: 'eks.4' },
        ],
        errors: [
          { errorCode: 'NodeCreationFailure', errorMessage: 'Nodes did not join.', resourceIds: ['ng-1', 'ng-2'] },
        ],
        cancellation: { status: 'Failed', reason: 'Too late.' },
      },
      'u-a': { id: 'u-a', type: 'LoggingUpdate', status: 'Successful', params: [], errors: [] },
    };
    requests.DescribeUpdate.mockImplementation(async ({ updateId }) => {
      const update = answers[String(updateId)];
      if (update === undefined) throw missing('No update found.');
      return { update };
    });
    await renderPage();
    await findRow('Update u-z');
    await choosePageSize('updates', 2);
    await waitFor(() =>
      expect(rowsOf('Updates')).toEqual([
        ['u-z', 'Failed', 'VersionUpdate', expect.stringContaining('2026')],
        ['u-a', 'Successful', 'LoggingUpdate', '–'],
      ]),
    );

    choose('Update u-z');
    const failed = await updateDetail('u-z');
    await waitFor(() => expect(valueOf('Type', failed)).toHaveTextContent('VersionUpdate'));
    expect(valueOf('Update ID', failed)).toHaveTextContent('u-z');
    expect(valueOf('Status', failed)).toHaveTextContent('Failed');
    expect(valueOf('Created', failed)).toHaveTextContent('2026');
    expect(rowsOf('Update parameters')).toEqual([
      ['Version', '1.35'],
      ['PlatformVersion', 'eks.4'],
    ]);
    expect(rowsOf('Update errors')).toEqual([['NodeCreationFailure', 'Nodes did not join.', 'ng-1ng-2']]);
    expect(valueOf('Cancellation status', failed)).toHaveTextContent('Failed');
    expect(valueOf('Cancellation reason', failed)).toHaveTextContent('Too late.');

    choose('Update u-a');
    const logged = await updateDetail('u-a');
    await waitFor(() => expect(valueOf('Type', logged)).toHaveTextContent('LoggingUpdate'));
    expect(within(logged).getByText('No errors')).toBeInTheDocument();
    expect(within(logged).getByText('No parameters')).toBeInTheDocument();
    expect(within(logged).queryByRole('table')).not.toBeInTheDocument();
    expect(valueOf('Created', logged)).toHaveTextContent('–');
    expect(screen.queryByText('Nodes did not join.')).not.toBeInTheDocument();
    expect(valueOf('Cancellation status')).toBeUndefined();

    openNextPage('updates');
    await findRow('Update u-m');
    expect(await updateDetail('u-a')).toBeInTheDocument();
    choose('Update u-m');
    expect(await screen.findByText('Update u-m was not found.')).toBeInTheDocument();
    expect(rowRadio('Update u-m')).toBeInTheDocument();
    expect(rowsOf('Updates')).toEqual([['u-m', 'Not found']]);

    expect(inputs('ListUpdates')).toEqual([
      FIRST_UPDATES,
      { name: NAME, maxResults: 2 },
      { name: NAME, maxResults: 2, nextToken: 'n1' },
    ]);
    // Both sizes read their two rows. Choosing one reads nothing again, and the chosen one stays on the next page.
    expect(inputs('DescribeUpdate')).toEqual(describing('u-z', 'u-a', 'u-z', 'u-a', 'u-m'));
  });

  it('reads each listed update once, keeps the order of the list and a failure in its row', async () => {
    requests.ListUpdates.mockResolvedValue({ updateIds: ['u-c', 'u-a', 'u-b'] });
    const [third, first, second] = [1, 2, 3].map(() => hold(requests.DescribeUpdate));
    await renderPage();
    await waitFor(() => expect(inputs('DescribeUpdate')).toEqual(describing('u-c', 'u-a', 'u-b')));

    await second?.answer({ update: { id: 'u-b', type: 'LoggingUpdate', status: 'Successful' } });
    await first?.refuse(refused('DescribeUpdate', { code: 'ServerException', message: 'It broke.' }));
    // Chosen while it is still read: the row and the detail wait for the same answer.
    choose('Update u-c');
    const detail = await updateDetail('u-c');
    expect(statusesIn(detail)).toEqual(['Loading update']);
    await third?.answer({ update: { id: 'u-c', type: 'VersionUpdate', status: 'InProgress' } });
    await waitFor(() => expect(valueOf('Type', detail)).toHaveTextContent('VersionUpdate'));
    await waitFor(() =>
      expect(rowsOf('Updates')).toEqual([
        ['u-c', 'InProgress', 'VersionUpdate', '–'],
        ['u-a', expect.stringMatching(/DescribeUpdate failed\..*ServerException.*It broke\./)],
        ['u-b', 'Successful', 'LoggingUpdate', '–'],
      ]),
    );
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    choose('Update u-b');
    expect(valueOf('Type', await updateDetail('u-b'))).toHaveTextContent('LoggingUpdate');
    choose('Update u-a');
    expect(within(await updateDetail('u-a')).getByRole('alert')).toHaveTextContent('It broke.');
    expect(requests.DescribeUpdate).toHaveBeenCalledTimes(3);

    requests.DescribeUpdate.mockResolvedValueOnce({ update: { id: 'u-a', type: 'ConfigUpdate', status: 'Failed' } });
    press('Retry update u-a');
    await waitFor(() => expect(rowsOf('Updates')[1]).toEqual(['u-a', 'Failed', 'ConfigUpdate', '–']));
    expect(valueOf('Type', await updateDetail('u-a'))).toHaveTextContent('ConfigUpdate');
    expect(inputs('DescribeUpdate')).toEqual(describing('u-c', 'u-a', 'u-b', 'u-a'));
  });

  it('pages insights of the cluster and shows each chosen one with its affected resources', async () => {
    const skew: Insight = {
      id: 'i-skew',
      name: 'Version skew',
      category: 'UPGRADE_READINESS',
      kubernetesVersion: '1.36',
      lastRefreshTime: new Date('2026-12-02T10:00:00Z'),
      lastTransitionTime: new Date('2025-12-01T10:00:00Z'),
      insightStatus: { status: 'ERROR', reason: 'A group is behind.' },
    };
    const addon: Insight = { id: 'i-addon', name: 'Add-on versions', insightStatus: { status: 'PASSING' } };
    requests.ListInsights.mockImplementation(async ({ nextToken }) =>
      nextToken === undefined ? { insights: [skew, addon], nextToken: 'n1' } : { insights: [{ id: 'i-gone' }] },
    );
    requests.DescribeInsight.mockImplementation(async ({ id }) => {
      if (id === 'i-skew') {
        return {
          insight: {
            ...skew,
            description: 'Compares the versions.',
            recommendation: 'Update the group.',
            resources: [
              { arn: 'arn:aws:eks:x', insightStatus: { status: 'ERROR', reason: 'Runs 1.34.' } },
              { kubernetesResourceUri: '/api/v1/nodes/a', insightStatus: { status: 'WARNING' } },
            ],
          },
        };
      }
      if (id === 'i-addon') return { insight: addon };
      throw missing('No insight found.');
    });
    await renderPage();
    await findRow('Insight Version skew');
    await choosePageSize('insights', 2);
    await findRow('Insight Version skew');
    const [first, second] = rowsOf('Insights');
    expect(first).toEqual([
      'Version skew',
      'ERROR',
      'UPGRADE_READINESS',
      '1.36',
      expect.stringContaining('2026'),
      'i-skew',
    ]);
    expect(second).toEqual(['Add-on versions', 'PASSING', '–', '–', '–', 'i-addon']);

    choose('Insight Version skew');
    const detail = await insightDetail('i-skew');
    await within(detail).findByText('Compares the versions.');
    for (const [label, text] of [
      ['Name', 'Version skew'],
      ['Insight ID', 'i-skew'],
      ['Category', 'UPGRADE_READINESS'],
      ['Kubernetes version', '1.36'],
      ['Status', 'ERROR'],
      ['Last refresh', '2026'],
      ['Last transition', '2025'],
      ['Reason', 'A group is behind.'],
      ['Recommendation', 'Update the group.'],
    ] as const) {
      expect(valueOf(label, detail)).toHaveTextContent(text);
    }
    expect(rowsOf('Affected resources')).toEqual([
      ['arn:aws:eks:x', '–', 'ERROR', 'Runs 1.34.'],
      ['–', '/api/v1/nodes/a', 'WARNING', '–'],
    ]);

    choose('Insight Add-on versions');
    const other = await insightDetail('i-addon');
    await waitFor(() => expect(valueOf('Status', other)).toHaveTextContent('PASSING'));
    expect(screen.queryByText('Compares the versions.')).not.toBeInTheDocument();
    expect(within(other).queryByText('Affected resources')).not.toBeInTheDocument();

    openNextPage('insights');
    await findRow('Insight i-gone');
    choose('Insight i-gone');
    expect(await screen.findByText('Insight i-gone was not found.')).toBeInTheDocument();
    expect(rowsOf('Insights')).toHaveLength(1);
    expect(inputs('ListInsights')).toEqual([
      FIRST_INSIGHTS,
      { clusterName: NAME, maxResults: 2 },
      { clusterName: NAME, maxResults: 2, nextToken: 'n1' },
    ]);
    expect(inputs('DescribeInsight')).toEqual(['i-skew', 'i-addon', 'i-gone'].map((id) => ({ clusterName: NAME, id })));
  });

  it('says an insight affects no resources without the columns of an empty table', async () => {
    requests.ListInsights.mockResolvedValue({ insights: [{ id: 'i-1', name: 'Skew' }] });
    requests.DescribeInsight.mockResolvedValue({ insight: { id: 'i-1', name: 'Skew', resources: [] } });
    await renderPage();
    await findRow('Insight Skew');
    choose('Insight Skew');
    const detail = await insightDetail('i-1');
    expect(await within(detail).findByText('No affected resources')).toBeInTheDocument();
    expect(within(detail).getByText('Affected resources')).toBeInTheDocument();
    expect(within(detail).queryByRole('table')).not.toBeInTheDocument();
  });

  describe('the detail of a choice', () => {
    const scrolled: string[] = [];
    beforeEach(() => {
      scrolled.length = 0;
      // jsdom has no scrollIntoView.
      Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
        configurable: true,
        value(this: HTMLElement) {
          scrolled.push(this.getAttribute('aria-label') ?? '');
        },
      });
      requests.ListUpdates.mockResolvedValue({ updateIds: ['u-1', 'u-2'] });
      requests.DescribeUpdate.mockImplementation(async ({ updateId }) => ({
        update: { id: updateId, type: 'LoggingUpdate', status: 'Successful' },
      }));
      requests.ListInsights.mockResolvedValue({ insights: [{ id: 'i-1', name: 'Skew' }] });
    });
    afterEach(() => {
      Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView');
    });

    it.each(['Refresh updates', 'Refresh page'])(
      'takes focus and comes into view for an update, and not on %s',
      async (name) => {
        await renderPage('u-1');
        await waitFor(() => expect(rowsOf('Updates')[1]).toEqual(['u-2', 'Successful', 'LoggingUpdate', '–']));
        expect(await updateDetail('u-1')).not.toHaveFocus();
        expect(scrolled).toEqual([]);

        choose('Update u-2');
        expect(await updateDetail('u-2')).toHaveFocus();
        expect(scrolled).toEqual(['Update u-2']);

        button(name).focus();
        press(name);
        // The submitted ID and both rows, then the list's rows once more.
        await waitFor(() => expect(requests.DescribeUpdate).toHaveBeenCalledTimes(4));
        await waitFor(() => expect(rowsOf('Updates')[1]).toEqual(['u-2', 'Successful', 'LoggingUpdate', '–']));
        expect(button(name)).toHaveFocus();
        expect(scrolled).toEqual(['Update u-2']);
      },
    );

    it('takes focus for an insight, is placed again when it is read, and not on Reload', async () => {
      const read = hold(requests.DescribeInsight);
      await renderPage();
      await findRow('Insight Skew');
      choose('Insight Skew');
      expect(await insightDetail('i-1')).toHaveFocus();
      expect(scrolled).toEqual(['Insight i-1']);
      await read.answer({ insight: { id: 'i-1', description: 'About skew.' } });
      await screen.findByText('About skew.');
      expect(scrolled).toEqual(['Insight i-1', 'Insight i-1']);

      requests.DescribeInsight.mockResolvedValue({ insight: { id: 'i-1', description: 'Read again.' } });
      button('Reload').focus();
      press('Reload');
      await screen.findByText('Read again.');
      expect(button('Reload')).toHaveFocus();
      expect(scrolled).toHaveLength(2);
    });

    describe.each([
      { list: 'updates', of: 'Update' },
      { list: 'insights', of: 'Insight' },
    ] as const)('in the list of $list', ({ list, of }) => {
      const radio = (row: string) => screen.getByRole('radio', { name: `${of} id-${row}` });
      const detail = (row: string) => screen.findByRole('group', { name: `${of} id-${row}` });

      beforeEach(async () => {
        requests.ListUpdates.mockResolvedValue({ updateIds: ['id-1', 'id-2', 'id-3'] });
        requests.ListInsights.mockResolvedValue({
          insights: ['1', '2', '3'].map((row) => ({ id: `id-${row}`, name: `id-${row}` })),
        });
        requests.DescribeInsight.mockImplementation(async ({ id }) => ({
          insight: { id: String(id), description: `About ${String(id)}.` },
        }));
        await renderPage();
        await screen.findByRole('radio', { name: `${of} id-1` });
      });

      it('follows consecutive arrow keys with focus and view left in the list', async () => {
        const user = userEvent.setup();
        act(() => radio('1').focus());
        for (const [key, row] of [
          ['{ArrowDown}', '2'],
          ['{ArrowDown}', '3'],
          ['{ArrowUp}', '2'],
        ] as const) {
          await user.keyboard(key);
          expect(radio(row)).toBeChecked();
          expect(radio(row)).toHaveFocus();
          const shown = await detail(row);
          await waitFor(() => expect(valueOf(`${of} ID`, shown)).toHaveTextContent(`id-${row}`));
          expect(radio(row)).toHaveFocus();
        }
        expect(scrolled).toEqual([]);
      });

      it.each([
        { page: 'narrow', bars: 96 },
        { page: 'wide', bars: 56 },
      ])('brings a focused row out from under the bars of a $page page, and leaves a clear one', async ({ bars }) => {
        const user = userEvent.setup();
        const toolbar = document.createElement('div');
        if (bars === 96) toolbar.style.position = 'sticky';
        toolbar.innerHTML = '<nav aria-label="Breadcrumbs"></nav>';
        vi.spyOn(toolbar, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 56, 390, 40));
        document.body.append(toolbar);
        document.documentElement.style.scrollPaddingTop = '56px';
        const tops: Record<string, number> = { '1': bars - 20, '2': bars + 7, '3': bars + 8 };
        vi.spyOn(HTMLInputElement.prototype, 'getBoundingClientRect').mockImplementation(function (
          this: HTMLInputElement,
        ) {
          return new DOMRect(20, tops[this.getAttribute('aria-label')?.slice(-1) ?? ''], 16, 16);
        });
        try {
          act(() => radio('3').focus());
          expect(scrolled).toEqual([]);
          for (const [row, moves] of [
            ['2', [`${of} id-2`]],
            ['1', [`${of} id-2`, `${of} id-1`]],
            ['3', [`${of} id-2`, `${of} id-1`]],
          ] as const) {
            await user.keyboard('{ArrowUp}');
            expect(radio(row)).toBeChecked();
            expect(radio(row)).toHaveFocus();
            expect(scrolled).toEqual(moves);
          }
          for (const row of ['1', '2', '3']) expect(radio(row).style.scrollMarginTop).toBe('');
          // A pressed row stays under the pointer until its click opens the detail.
          await user.pointer({ keys: '[MouseLeft>]', target: radio('1') });
          expect(radio('1')).toHaveFocus();
          expect(scrolled).toHaveLength(2);
          await user.pointer({ keys: '[/MouseLeft]', target: radio('1') });
          expect(await detail('1')).toHaveFocus();
          expect(scrolled[2]).toBe(`${of} id-1`);
        } finally {
          toolbar.remove();
          document.documentElement.style.scrollPaddingTop = '';
        }
      });

      it.each(['Space', 'a click'])('opens the row the arrow keys chose with %s', async (how) => {
        const user = userEvent.setup();
        act(() => radio('1').focus());
        await user.keyboard('{ArrowDown}');
        expect(valueOf(`${of} ID`, await detail('2'))).toBeDefined();
        expect(radio('2')).toHaveFocus();
        if (how === 'Space') await user.keyboard(' ');
        else await user.click(radio('2'));
        expect(await detail('2')).toHaveFocus();
        expect(scrolled).toEqual([`${of} id-2`]);
      });

      it('opens a row not chosen yet with Space', async () => {
        const user = userEvent.setup();
        act(() => radio('1').focus());
        await user.keyboard(' ');
        expect(radio('1')).toBeChecked();
        expect(await detail('1')).toHaveFocus();
        expect(new Set(scrolled)).toEqual(new Set([`${of} id-1`]));
      });

      it('keeps the view when a page size is chosen', async () => {
        const user = userEvent.setup();
        act(() => radio('1').focus());
        await user.keyboard('{ArrowDown}');
        await detail('2');
        await choosePageSize(list, 10);
        expect(await detail('2')).not.toHaveFocus();
        expect(scrolled).toEqual([]);
      });
    });

    it('leaves the view alone when focus moved on before the insight was read', async () => {
      const read = hold(requests.DescribeInsight);
      await renderPage();
      await findRow('Insight Skew');
      choose('Insight Skew');
      await insightDetail('i-1');
      button('Change version').focus();
      await read.answer({ insight: { id: 'i-1', description: 'About skew.' } });
      await screen.findByText('About skew.');
      expect(button('Change version')).toHaveFocus();
      expect(scrolled).toEqual(['Insight i-1']);
    });
  });

  it('starts another cluster with nothing chosen and drops what was submitted for the one before', async () => {
    requests.DescribeCluster.mockImplementation(async ({ name }) => clusterOf({ name: String(name) }));
    requests.ListUpdates.mockResolvedValue({ updateIds: ['u-1'] });
    requests.DescribeUpdate.mockResolvedValue({ update: { id: 'u-1', type: 'LoggingUpdate' } });
    const start = hold(requests.StartInsightsRefresh);
    const { showCluster } = await renderPage();
    await findRow('Update u-1');
    choose('Update u-1');
    await updateDetail('u-1');
    press('Refresh insights');
    showCluster('billing');
    await waitFor(() => expect(inputs('ListUpdates')).toContainEqual({ name: 'billing', maxResults: 25 }));
    await start.answer({ status: 'IN_PROGRESS' });
    expect(screen.queryByRole('group', { name: 'Update u-1' })).not.toBeInTheDocument();
    expect(flash()).toBeEmptyDOMElement();
  });
});

describe('insight refresh', () => {
  const COMPLETED = {
    status: 'COMPLETED',
    message: 'The refresh completed.',
    startedAt: new Date('2025-06-01T00:00:00Z'),
    endedAt: new Date('2026-06-01T00:00:00Z'),
  };
  const finding: Insight = { id: 'i-1', name: 'Skew', insightStatus: { status: 'WARNING' } };

  it('keeps the findings usable when the status is denied, and shows a recorded one after Retry', async () => {
    requests.ListInsights.mockResolvedValue({ insights: [finding] });
    requests.DescribeInsightsRefresh.mockRejectedValueOnce(
      refused('DescribeInsightsRefresh', 'denied'),
    ).mockResolvedValue(COMPLETED);
    await renderPage();
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('No policy allows it.');
    expect(await findRow('Insight Skew')).toBeInTheDocument();
    fireEvent.click(retryIn(alert));
    await waitFor(() => expect(valueOf('Refresh status')).toHaveTextContent('COMPLETED'));
    expect(valueOf('Refresh message')).toHaveTextContent('The refresh completed.');
    expect(valueOf('Refresh started')).toHaveTextContent('2025');
    expect(valueOf('Refresh ended')).toHaveTextContent('2026');
    expect(valueOf('Insight refresh record')).toBeUndefined();
    expect(requests.ListInsights).toHaveBeenCalledTimes(1);
  });

  it.each(['Reload', 'Refresh page'])('%s reads the status, the list and the chosen insight again', async (name) => {
    requests.ListInsights.mockResolvedValue({ insights: [finding] });
    requests.DescribeInsight.mockResolvedValue({ insight: finding });
    await renderPage();
    await findRow('Insight Skew');
    choose('Insight Skew');
    await waitFor(() => expect(requests.DescribeInsight).toHaveBeenCalledTimes(1));
    requests.DescribeInsight.mockResolvedValue({ insight: { ...finding, description: 'Read again.' } });
    requests.DescribeInsightsRefresh.mockResolvedValue(COMPLETED);
    press(name);
    expect(await screen.findByText('Read again.')).toBeInTheDocument();
    await waitFor(() => expect(valueOf('Refresh status')).toHaveTextContent('COMPLETED'));
    expect(requests.ListInsights).toHaveBeenCalledTimes(2);
    expect(requests.DescribeInsight).toHaveBeenCalledTimes(2);
    expect(requests.StartInsightsRefresh).not.toHaveBeenCalled();
  });

  it.each(['status first', 'list first'])(
    'shows the accepted refresh, then fresh results with the %s',
    async (order) => {
      requests.ListInsights.mockResolvedValue({ insights: [finding] });
      requests.DescribeInsightsRefresh.mockResolvedValue(COMPLETED);
      await renderPage();
      await waitFor(() => expect(valueOf('Refresh status')).toHaveTextContent('COMPLETED'));
      await findRow('Insight Skew');

      requests.StartInsightsRefresh.mockResolvedValueOnce({ status: 'IN_PROGRESS', message: 'It is running.' });
      const status = hold(requests.DescribeInsightsRefresh);
      const list = hold(requests.ListInsights);
      press('Refresh insights');
      await waitFor(() => expect(valueOf('Refresh status')).toHaveTextContent('IN_PROGRESS'));
      expect(valueOf('Refresh message')).toHaveTextContent('It is running.');
      expect(flash()).toHaveTextContent('Insight refresh requested for orders.');

      const answers = [
        () => status.answer({ ...COMPLETED, message: 'Done again.' }),
        () => list.answer({ insights: [{ ...finding, name: 'Fresh skew' }] }),
      ];
      for (const answer of order === 'status first' ? answers : answers.reverse()) await answer();
      await waitFor(() => expect(valueOf('Refresh message')).toHaveTextContent('Done again.'));
      expect(await findRow('Insight Fresh skew')).toBeInTheDocument();
      expect(flash()).toHaveTextContent('Insight refresh requested for orders.');
      expect(inputs('StartInsightsRefresh')).toEqual([{ clusterName: NAME }]);
    },
  );

  describe.each(['while the refresh is pending', 'after the refresh was accepted'])(
    'a status read from before the refresh that answers %s',
    (when) => {
      it.each(['status first', 'list first'])('never replaces the accepted one, with the %s after', async (order) => {
        requests.ListInsights.mockResolvedValue({ insights: [finding] });
        const before = hold(requests.DescribeInsightsRefresh);
        const start = hold(requests.StartInsightsRefresh);
        await renderPage();
        await findRow('Insight Skew');
        press('Refresh insights');
        if (when === 'while the refresh is pending') {
          await before.answer(COMPLETED);
          await waitFor(() => expect(valueOf('Refresh status')).toHaveTextContent('COMPLETED'));
        }

        const status = hold(requests.DescribeInsightsRefresh);
        const list = hold(requests.ListInsights);
        await start.answer({ status: 'IN_PROGRESS', message: 'It is running.' });
        const expectAccepted = () => {
          expect(valueOf('Refresh status')).toHaveTextContent('IN_PROGRESS');
          expect(valueOf('Refresh message')).toHaveTextContent('It is running.');
        };
        await waitFor(expectAccepted);
        await waitFor(() => expect(requests.DescribeInsightsRefresh).toHaveBeenCalledTimes(2));
        if (when === 'after the refresh was accepted') await before.answer(COMPLETED);
        expectAccepted();

        const answerList = async () => {
          await list.answer({ insights: [{ ...finding, name: 'Fresh skew' }] });
          await findRow('Insight Fresh skew');
        };
        if (order === 'list first') {
          await answerList();
          expectAccepted();
        }
        await status.answer({ ...COMPLETED, message: 'Done again.' });
        await waitFor(() => expect(valueOf('Refresh message')).toHaveTextContent('Done again.'));
        expect(valueOf('Refresh status')).toHaveTextContent('COMPLETED');
        if (order === 'status first') await answerList();
        expect(valueOf('Refresh message')).toHaveTextContent('Done again.');
        expect(inputs('StartInsightsRefresh')).toEqual([{ clusterName: NAME }]);
        expect(requests.DescribeInsightsRefresh).toHaveBeenCalledTimes(2);
      });
    },
  );

  it('does not bring the accepted status back once a fresh one was read', async () => {
    await renderPage();
    await waitFor(() => expect(valueOf('Insight refresh record')).toHaveTextContent('No refresh recorded'));
    requests.StartInsightsRefresh.mockResolvedValueOnce({ status: 'IN_PROGRESS' });
    requests.DescribeInsightsRefresh.mockResolvedValueOnce(COMPLETED);
    press('Refresh insights');
    await waitFor(() => expect(valueOf('Refresh status')).toHaveTextContent('COMPLETED'));
    requests.DescribeInsightsRefresh.mockRejectedValueOnce(refused('DescribeInsightsRefresh', 'denied'));
    press('Reload');
    const alert = await screen.findByRole('alert');
    const again = hold(requests.DescribeInsightsRefresh);
    fireEvent.click(retryIn(alert));
    await waitFor(() => expect(statusesIn()).toContain('Loading refresh status'));
    expect(statusesIn()).not.toContain('IN_PROGRESS');
    await again.answer(COMPLETED);
    await waitFor(() => expect(valueOf('Refresh status')).toHaveTextContent('COMPLETED'));
  });

  describe('the accepted status', () => {
    const accept = () =>
      requests.StartInsightsRefresh.mockResolvedValueOnce({ status: 'IN_PROGRESS', message: 'It is running.' });
    const expectAccepted = () => {
      expect(valueOf('Refresh status')).toHaveTextContent('IN_PROGRESS');
      expect(valueOf('Refresh message')).toHaveTextContent('It is running.');
    };

    it.each(['before the refresh', 'after it'])(
      'stays beside the 501 of the status read that came %s, until another refresh is accepted',
      async (when) => {
        requests.ListInsights.mockResolvedValue({ insights: [finding] });
        const unimplemented = refused('DescribeInsightsRefresh', 'unimplemented');
        if (when === 'before the refresh') requests.DescribeInsightsRefresh.mockRejectedValue(unimplemented);
        else requests.DescribeInsightsRefresh.mockResolvedValueOnce(COMPLETED);
        await renderPage();
        await findRow('Insight Skew');
        if (when === 'before the refresh') await waitFor(() => saysMissing('DescribeInsightsRefresh'));
        else await waitFor(() => expect(valueOf('Refresh status')).toHaveTextContent('COMPLETED'));

        accept();
        const after = when === 'after it' ? hold(requests.DescribeInsightsRefresh) : undefined;
        press('Refresh insights');
        await waitFor(expectAccepted);
        await after?.refuse(unimplemented);
        await waitFor(() => saysMissing('DescribeInsightsRefresh'));
        expectAccepted();
        expect(flash()).toHaveTextContent('Insight refresh requested for orders.');

        await waitFor(() => expect(requests.ListInsights).toHaveBeenCalledTimes(2));
        press('Reload');
        await waitFor(() => expect(requests.ListInsights).toHaveBeenCalledTimes(3));
        await findRow('Insight Skew');
        expectAccepted();
        saysMissing('DescribeInsightsRefresh');

        requests.StartInsightsRefresh.mockResolvedValueOnce({ status: 'FAILED', message: 'It stopped.' });
        press('Refresh insights');
        await waitFor(() => expect(valueOf('Refresh status')).toHaveTextContent('FAILED'));
        expect(valueOf('Refresh message')).toHaveTextContent('It stopped.');
        expect(statusesIn()).not.toContain('IN_PROGRESS');
        saysMissing('DescribeInsightsRefresh');
        expect(requests.DescribeInsightsRefresh).toHaveBeenCalledTimes(when === 'after it' ? 2 : 1);
      },
    );

    it.each(['status first', 'list first'])(
      'is gone once the read after it failed, also on Retry, with the %s',
      async (order) => {
        requests.ListInsights.mockResolvedValue({ insights: [finding] });
        requests.DescribeInsightsRefresh.mockResolvedValueOnce(COMPLETED);
        await renderPage();
        await waitFor(() => expect(valueOf('Refresh status')).toHaveTextContent('COMPLETED'));
        await findRow('Insight Skew');

        accept();
        const status = hold(requests.DescribeInsightsRefresh);
        const list = hold(requests.ListInsights);
        press('Refresh insights');
        await waitFor(expectAccepted);
        const answers = [
          async () => {
            await status.refuse(refused('DescribeInsightsRefresh', 'denied'));
            expect(await screen.findByRole('alert')).toHaveTextContent('No policy allows it.');
            expect(valueOf('Refresh status')).toBeUndefined();
          },
          async () => {
            await list.answer({ insights: [{ ...finding, name: 'Fresh skew' }] });
            await findRow('Insight Fresh skew');
          },
        ];
        for (const answer of order === 'status first' ? answers : answers.reverse()) await answer();
        expect(statusesIn()).not.toContain('IN_PROGRESS');

        const again = hold(requests.DescribeInsightsRefresh);
        fireEvent.click(retryIn(screen.getByRole('alert')));
        await waitFor(() => expect(statusesIn()).toContain('Loading refresh status'));
        expect(valueOf('Refresh status')).toBeUndefined();
        await again.answer({ ...COMPLETED, message: 'Done again.' });
        await waitFor(() => expect(valueOf('Refresh message')).toHaveTextContent('Done again.'));
        expect(valueOf('Refresh status')).toHaveTextContent('COMPLETED');
      },
    );

    it('replaces a failure from before it, also while that is read again', async () => {
      requests.DescribeInsightsRefresh.mockRejectedValueOnce(refused('DescribeInsightsRefresh', 'denied'));
      await renderPage();
      const retry = retryIn(await screen.findByRole('alert'));
      hold(requests.DescribeInsightsRefresh);
      fireEvent.click(retry);
      await waitFor(() => expect(statusesIn()).toContain('Loading refresh status'));

      accept();
      const status = hold(requests.DescribeInsightsRefresh);
      press('Refresh insights');
      await waitFor(expectAccepted);
      await waitFor(() => expect(requests.DescribeInsightsRefresh).toHaveBeenCalledTimes(3));
      expectAccepted();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      await status.answer(COMPLETED);
      await waitFor(() => expect(valueOf('Refresh status')).toHaveTextContent('COMPLETED'));
    });
  });

  it.each(['denied', 'unimplemented'] as const)(
    'sends one refresh and keeps the findings when it is %s',
    async (why) => {
      requests.ListInsights.mockResolvedValue({ insights: [finding] });
      await renderPage();
      await findRow('Insight Skew');
      const start = hold(requests.StartInsightsRefresh);
      const control = button('Refresh insights');
      control.focus();
      fireEvent.click(control);
      fireEvent.click(control);
      expect(control).toHaveFocus();
      await start.refuse(refused('StartInsightsRefresh', why));
      const alert = await screen.findByRole('alert');
      expect(alert).toHaveTextContent(why === 'denied' ? 'No policy allows it.' : 'Not implemented by the emulator');
      expect(alert).toHaveTextContent('StartInsightsRefresh');
      expect(requests.StartInsightsRefresh).toHaveBeenCalledTimes(1);
      expect(control).toHaveFocus();
      expect(isInactive(control)).toBe(why === 'unimplemented');
      expect(rowRadio('Insight Skew')).toBeInTheDocument();
      expect(valueOf('Insight refresh record')).toHaveTextContent('No refresh recorded');
      expect(flash()).toBeEmptyDOMElement();
    },
  );

  describe.each(['Reload', 'Refresh page'])('a refused refresh and %s', (control) => {
    const refusals = () =>
      createWrapper()
        .findAllAlerts()
        .map((alert) => alert.getElement().textContent);
    const reasonOf = (name: string) =>
      createWrapper()
        .findAllButtons()
        .find((each) => each.getElement() === button(name))
        ?.findDisabledReason()
        ?.getElement();

    beforeEach(() => requests.ListInsights.mockResolvedValue({ insights: [finding] }));

    async function readAgain() {
      const before = requests.DescribeInsightsRefresh.mock.calls.length;
      press(control);
      await waitFor(() => expect(requests.DescribeInsightsRefresh).toHaveBeenCalledTimes(before + 1));
      await waitFor(() => expect(valueOf('Refresh status')).toHaveTextContent('COMPLETED'));
      await findRow('Insight Skew');
    }

    it('drops the refusal, keeps the findings and lets another refresh be sent', async () => {
      await renderPage();
      await findRow('Insight Skew');
      requests.StartInsightsRefresh.mockRejectedValueOnce(
        refused('StartInsightsRefresh', { code: 'ResourceInUseException', message: 'Another refresh is running.' }),
      );
      press('Refresh insights');
      await waitFor(() => expect(refusals().join()).toContain('Another refresh is running.'));
      expect(refusals().join()).toContain('Could not refresh the insights.');
      expect(rowRadio('Insight Skew')).toBeInTheDocument();

      requests.DescribeInsightsRefresh.mockResolvedValue(COMPLETED);
      await readAgain();
      expect(refusals()).toEqual([]);
      expect(requests.StartInsightsRefresh).toHaveBeenCalledTimes(1);

      requests.StartInsightsRefresh.mockResolvedValueOnce({ status: 'IN_PROGRESS' });
      press('Refresh insights');
      await waitFor(() => expect(flash()).toHaveTextContent('Insight refresh requested for orders.'));
      expect(requests.StartInsightsRefresh).toHaveBeenCalledTimes(2);
    });

    it('drops the message of a 501 and keeps the action unavailable with its reason', async () => {
      await renderPage();
      await findRow('Insight Skew');
      requests.StartInsightsRefresh.mockRejectedValueOnce(refused('StartInsightsRefresh', 'unimplemented'));
      press('Refresh insights');
      await waitFor(() => expect(refusals().join()).toContain(notImplemented('StartInsightsRefresh')));

      requests.DescribeInsightsRefresh.mockResolvedValue(COMPLETED);
      await readAgain();
      expect(refusals()).toEqual([]);
      const action = button('Refresh insights');
      expect(isInactive(action)).toBe(true);
      act(() => action.focus());
      await waitFor(() =>
        expect(reasonOf('Refresh insights')).toHaveTextContent(
          'StartInsightsRefresh is not implemented by the emulator.',
        ),
      );
      press('Refresh insights');
      expect(requests.StartInsightsRefresh).toHaveBeenCalledTimes(1);
    });

    it('leaves a pending refresh pending and shows its refusal when that comes', async () => {
      await renderPage();
      await findRow('Insight Skew');
      const start = hold(requests.StartInsightsRefresh);
      press('Refresh insights');
      requests.DescribeInsightsRefresh.mockResolvedValue(COMPLETED);
      await readAgain();
      press('Refresh insights');
      expect(requests.StartInsightsRefresh).toHaveBeenCalledTimes(1);
      await start.refuse(refused('StartInsightsRefresh', 'denied'));
      await waitFor(() => expect(refusals().join()).toContain('No policy allows it.'));
      expect(valueOf('Refresh status')).toHaveTextContent('COMPLETED');
      expect(rowRadio('Insight Skew')).toBeInTheDocument();
    });
  });
});

describe('a submitted update and its cancellation', () => {
  beforeEach(() => {
    requests.DescribeCluster.mockResolvedValue(clusterOf(AUTO_MODE));
    requests.ListUpdates.mockResolvedValue({ updateIds: ['u-1'], nextToken: 'n1' });
    requests.DescribeUpdate.mockImplementation(async ({ updateId }) => ({
      update: updateId === 'u-roll' ? rollback : { id: updateId, type: 'LoggingUpdate', status: 'InProgress' },
    }));
  });

  it('shows an ID the page of updates lacks, on arrival and when another is submitted', async () => {
    const { submit } = await renderPage('u-roll');
    expect(
      createWrapper(await updateDetail('u-roll'))
        .findHeader()
        ?.findHeadingText()
        .getElement(),
    ).toHaveTextContent('Selected update');
    await waitFor(() => expect(valueOf('Type')).toHaveTextContent('VersionRollback'));
    expect(await findRow('Update u-1')).not.toBeChecked();
    submit('u-key');
    const later = await updateDetail('u-key');
    await waitFor(() => expect(valueOf('Type', later)).toHaveTextContent('LoggingUpdate'));
    expect(inputs('DescribeUpdate')).toEqual(describing('u-roll', 'u-1', 'u-key'));
  });

  it('Refresh updates reads the cluster, the list and the chosen update again', async () => {
    await renderPage('u-roll');
    expect(await screen.findByRole('button', { name: 'Cancel rollback' })).toBeInTheDocument();
    await findRow('Update u-1');
    requests.DescribeUpdate.mockResolvedValue({ update: { ...rollback, status: 'Successful' } });
    press('Refresh updates');
    await waitFor(() => expect(valueOf('Status')).toHaveTextContent('Successful'));
    await waitFor(() => expect(requests.ListUpdates).toHaveBeenCalledTimes(2));
    expect(requests.DescribeCluster).toHaveBeenCalledTimes(2);
    await waitFor(() => expect(inputs('DescribeUpdate')).toEqual(describing('u-roll', 'u-1', 'u-roll', 'u-1')));
    expect(screen.queryByRole('button', { name: 'Cancel rollback' })).not.toBeInTheDocument();
  });

  it.each([
    ['another type', AUTO_MODE, { type: 'VersionUpdate' }],
    ['a settled rollback', AUTO_MODE, { status: 'Successful' }],
    ['a cluster without Auto Mode', { computeConfig: { enabled: false } }, {}],
  ] as const)('offers no cancellation for %s', async (_case, settings, overrides) => {
    requests.DescribeCluster.mockResolvedValue(clusterOf(settings));
    requests.DescribeUpdate.mockResolvedValue({ update: { ...rollback, ...overrides } });
    await renderPage('u-roll');
    await waitFor(() => expect(valueOf('Update ID')).toHaveTextContent('u-roll'));
    expect(screen.queryByRole('button', { name: 'Cancel rollback' })).not.toBeInTheDocument();
  });

  async function openCancellation() {
    await renderPage('u-roll');
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel rollback' }));
    const opened = await dialog();
    expect(opened).toHaveTextContent('Request cancellation of rollback u-roll for orders in your local emulator?');
    return { opened, confirm: modalButton('Cancel rollback') };
  }

  it('dismissing the dialog sends nothing', async () => {
    await openCancellation();
    fireEvent.click(modalButton('Close'));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(requests.CancelUpdate).not.toHaveBeenCalled();
  });

  it.each(['cluster first', 'update first'])('keeps the answer and the flash with the %s', async (order) => {
    const { confirm } = await openCancellation();
    requests.CancelUpdate.mockResolvedValueOnce({
      update: { ...rollback, status: 'Cancelled', cancellation: { status: 'Successful', reason: 'On request.' } },
    });
    const cluster = hold(requests.DescribeCluster);
    const update = hold(requests.DescribeUpdate);
    fireEvent.click(confirm);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    const expectResult = () => {
      expect(flash()).toHaveTextContent('Cancellation requested for u-roll.');
      expect(valueOf('Status')).toHaveTextContent('Cancelled');
      expect(valueOf('Cancellation status')).toHaveTextContent('Successful');
      expect(valueOf('Cancellation reason')).toHaveTextContent('On request.');
      expect(screen.queryByRole('button', { name: 'Cancel rollback' })).not.toBeInTheDocument();
    };
    expectResult();
    expect(await updateDetail('u-roll')).toHaveFocus();
    // This read leaves the cancellation out: the answer already given stays.
    const answers = [
      () => cluster.answer(clusterOf(AUTO_MODE)),
      () => update.answer({ update: { ...rollback, status: 'Cancelled' } }),
    ];
    for (const answer of order === 'cluster first' ? answers : answers.reverse()) {
      await answer();
      expectResult();
    }
    expect(inputs('CancelUpdate')).toEqual([{ name: NAME, updateId: 'u-roll' }]);
    await waitFor(() => expect(requests.ListUpdates).toHaveBeenCalledTimes(2));
  });

  it('keeps the answer over a read from before it that came while the cancellation was pending', async () => {
    await renderPage('u-roll');
    await screen.findByRole('button', { name: 'Cancel rollback' });
    const before = hold(requests.DescribeUpdate);
    press('Refresh updates');
    press('Cancel rollback');
    const cancel = hold(requests.CancelUpdate);
    await dialog();
    fireEvent.click(modalButton('Cancel rollback'));
    await before.answer({ update: { ...rollback, params: [{ type: 'Version', value: '1.33' }] } });
    await waitFor(() => expect(rowsOf('Update parameters')).toEqual([['Version', '1.33']]));

    const after = hold(requests.DescribeUpdate);
    await cancel.answer({ update: { ...rollback, status: 'Cancelled' } });
    await waitFor(() => expect(valueOf('Status')).toHaveTextContent('Cancelled'));
    await after.answer({ update: { ...rollback, status: 'Successful' } });
    await waitFor(() => expect(valueOf('Status')).toHaveTextContent('Successful'));
  });

  it('shows the answer in the row of the rollback too', async () => {
    requests.ListUpdates.mockResolvedValue({ updateIds: ['u-roll'] });
    const { confirm } = await openCancellation();
    await waitFor(() => expect(rowsOf('Updates')).toEqual([['u-roll', 'InProgress', 'VersionRollback', '–']]));
    requests.CancelUpdate.mockResolvedValueOnce({ update: { ...rollback, status: 'Cancelled' } });
    const update = hold(requests.DescribeUpdate);
    fireEvent.click(confirm);
    await waitFor(() => expect(rowsOf('Updates')).toEqual([['u-roll', 'Cancelled', 'VersionRollback', '–']]));
    await update.answer({ update: { ...rollback, status: 'Successful' } });
    await waitFor(() => expect(rowsOf('Updates')).toEqual([['u-roll', 'Successful', 'VersionRollback', '–']]));
    expect(inputs('DescribeUpdate')).toEqual(describing('u-roll', 'u-roll'));
  });

  it('keeps the refusal in view when the rollback settled first', async () => {
    const { opened, confirm } = await openCancellation();
    const cancel = hold(requests.CancelUpdate);
    requests.DescribeUpdate.mockResolvedValue({ update: { ...rollback, status: 'Successful' } });
    fireEvent.click(confirm);
    await cancel.refuse(
      refused('CancelUpdate', { code: 'InvalidRequestException', message: 'It is no longer in progress.' }),
    );
    await waitFor(() => expect(valueOf('Status')).toHaveTextContent('Successful'));
    expect(opened).toHaveTextContent('It is no longer in progress.');
    expect(isInactive(confirm)).toBe(true);
    expect(requests.DescribeCluster).toHaveBeenCalledTimes(2);
    expect(flash()).toBeEmptyDOMElement();
  });

  it.each(['denied', 'unimplemented'] as const)('sends one cancellation and says why it is %s', async (why) => {
    const { opened, confirm } = await openCancellation();
    const cancel = hold(requests.CancelUpdate);
    confirm.focus();
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    expect(confirm).toHaveFocus();
    createWrapper().findModal()?.findDismissButton().click();
    expect(opened).toBeInTheDocument();
    await cancel.refuse(refused('CancelUpdate', why));
    expect(opened).toHaveTextContent(why === 'denied' ? 'No policy allows it.' : 'Not implemented by the emulator');
    expect(opened).toHaveTextContent('CancelUpdate');
    expect(opened.contains(document.activeElement)).toBe(true);
    expect(requests.CancelUpdate).toHaveBeenCalledTimes(1);
    fireEvent.click(modalButton('Close'));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(isInactive(button('Cancel rollback'))).toBe(why === 'unimplemented');
  });
});

describe('version change', () => {
  const VERSIONS = [
    { clusterVersion: '1.37', versionStatus: 'STANDARD_SUPPORT' },
    { clusterVersion: '1.36', versionStatus: 'STANDARD_SUPPORT', defaultVersion: true },
    { clusterVersion: '1.35', versionStatus: 'STANDARD_SUPPORT' },
    { clusterVersion: '1.34', versionStatus: 'EXTENDED_SUPPORT' },
    { clusterVersion: '1.33', versionStatus: 'EXTENDED_SUPPORT' },
  ];

  beforeEach(() => {
    requests.DescribeClusterVersions.mockImplementation(async ({ nextToken }) =>
      nextToken === undefined
        ? { clusterVersions: VERSIONS.slice(0, 3), nextToken: 'n1' }
        : { clusterVersions: VERSIONS.slice(3) },
    );
  });

  const versionSelect = () => {
    const select = createWrapper().findModal()?.findContent().findSelect();
    if (!select) throw new Error('No version field');
    return select;
  };
  /** The error of the field that holds the version choice. */
  const versionError = () =>
    createWrapper()
      .findModal()
      ?.findContent()
      .findAllFormFields()
      .find((field) => field.findControl()?.findSelect() != null)
      ?.findError()
      ?.getElement();
  /** The choice of Force with `value`. */
  function forceChoice(value: 'true' | 'false') {
    const input = createWrapper().findModal()?.findContent().findRadioGroup()?.findInputByValue(value);
    if (!input) throw new Error(`No Force choice ${value}`);
    return input.getElement();
  }
  const offered = () =>
    versionSelect()
      .findDropdown()
      .findOptions()
      .map((option) => option.getElement().getAttribute('data-value') ?? option.findLabel().getElement().textContent);

  async function openDialog() {
    press('Change version');
    return { opened: await dialog() };
  }

  async function chooseVersion(version: string) {
    act(() => versionSelect().openDropdown());
    await waitFor(() => expect(offered()).toContain('1.36'));
    if (version === '1.34') {
      fireEvent.click(await screen.findByRole('button', { name: 'Load more' }));
      await waitFor(() => expect(offered()).toContain('1.34'));
    }
    act(() => versionSelect().selectOptionByValue(version));
  }

  it('offers only the supported neighbours, page by page, and sends nothing without a choice', async () => {
    await renderPage();
    const { opened } = await openDialog();
    expect(valueOf('Current version', opened)).toHaveTextContent('1.35');
    fireEvent.click(modalButton('Change version'));
    await waitFor(() => expect(versionError()).toHaveTextContent('Choose a new version.'));
    act(() => versionSelect().openDropdown());
    await waitFor(() => expect(offered()).toEqual(['1.36']));
    fireEvent.click(await screen.findByRole('button', { name: 'Load more' }));
    await waitFor(() => expect(offered()).toEqual(['1.36', '1.34']));
    expect(inputs('DescribeClusterVersions')).toEqual([{}, { nextToken: 'n1' }]);
    expect(requests.UpdateClusterVersion).not.toHaveBeenCalled();
  });

  it.each([
    ['omitted', undefined, {}],
    ['off', 'false', { force: false }],
  ] as const)('sends an upgrade with force %s at once', async (_case, option, expected) => {
    requests.UpdateClusterVersion.mockResolvedValueOnce({ update: { id: 'u-new' } });
    requests.DescribeUpdate.mockResolvedValue({ update: { id: 'u-new', type: 'VersionUpdate' } });
    await renderPage();
    await openDialog();
    await chooseVersion('1.36');
    if (option !== undefined) fireEvent.click(forceChoice(option));
    fireEvent.click(modalButton('Change version'));
    await updateDetail('u-new');
    expect(inputs('UpdateClusterVersion')).toEqual([{ name: NAME, version: '1.36', ...expected }]);
  });

  it.each([
    [
      'a forced upgrade',
      '1.36',
      true,
      'Force the upgrade of orders from version 1.35 to version 1.36',
      { force: true },
    ],
    ['a rollback', '1.34', false, 'Roll back orders from version 1.35 to version 1.34', {}],
    [
      'a forced rollback',
      '1.34',
      true,
      'Force the rollback of orders from version 1.35 to version 1.34',
      { force: true },
    ],
  ] as const)('confirms %s with both versions first', async (_case, version, forced, text, expected) => {
    requests.UpdateClusterVersion.mockResolvedValueOnce({ update: { id: 'u-new' } });
    requests.DescribeUpdate.mockResolvedValue({ update: { id: 'u-new', type: 'VersionUpdate' } });
    await renderPage();
    const { opened } = await openDialog();
    await chooseVersion(version);
    if (forced) fireEvent.click(forceChoice('true'));
    fireEvent.click(modalButton('Continue'));
    expect(opened).toHaveTextContent(text);

    fireEvent.click(modalButton('Back'));
    expect(versionSelect().findTrigger().getElement()).toHaveTextContent(version);
    fireEvent.click(modalButton('Continue'));
    expect(requests.UpdateClusterVersion).not.toHaveBeenCalled();
    fireEvent.click(modalButton('Change version'));
    await updateDetail('u-new');
    expect(inputs('UpdateClusterVersion')).toEqual([{ name: NAME, version, ...expected }]);
  });

  it('dismissing a confirmation sends nothing', async () => {
    await renderPage();
    await openDialog();
    await chooseVersion('1.34');
    fireEvent.click(modalButton('Continue'));
    fireEvent.click(modalButton('Cancel'));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(requests.UpdateClusterVersion).not.toHaveBeenCalled();
  });

  it('keeps the choices and the reason when a node group lags, then forces the change', async () => {
    await renderPage();
    const { opened } = await openDialog();
    await chooseVersion('1.36');
    requests.UpdateClusterVersion.mockRejectedValueOnce(
      refused('UpdateClusterVersion', { code: 'InvalidStateException', message: 'Node group ng runs 1.34.' }),
    );
    fireEvent.click(modalButton('Change version'));
    await waitFor(() => expect(modalRefusal()).toHaveTextContent(/Node group ng runs 1\.34\./));
    expect(versionSelect().findTrigger().getElement()).toHaveTextContent('1.36');
    expect(opened).toHaveTextContent('Force can bypass a node group version check. It does not update the node group.');

    requests.UpdateClusterVersion.mockRejectedValueOnce(
      refused('UpdateClusterVersion', { code: 'ClientException', message: 'Refused again.' }),
    );
    fireEvent.click(forceChoice('true'));
    fireEvent.click(modalButton('Continue'));
    expect(opened).toHaveTextContent('Force the upgrade of orders');
    fireEvent.click(modalButton('Change version'));
    await waitFor(() => expect(modalRefusal()).toHaveTextContent(/Refused again\./));
    expect(forceChoice('true')).toBeChecked();
    expect(versionSelect().findTrigger().getElement()).toHaveTextContent('1.36');
    expect(inputs('UpdateClusterVersion')).toEqual([
      { name: NAME, version: '1.36' },
      { name: NAME, version: '1.36', force: true },
    ]);
  });

  it.each(['cluster first', 'update first'])(
    'selects the new update and keeps the flash with the %s',
    async (order) => {
      await renderPage();
      await openDialog();
      await chooseVersion('1.36');
      requests.UpdateClusterVersion.mockResolvedValueOnce({ update: { id: 'u-new' } });
      const cluster = hold(requests.DescribeCluster);
      const update = hold(requests.DescribeUpdate);
      fireEvent.click(modalButton('Change version'));
      const detail = await updateDetail('u-new');
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      const answers = [
        () => cluster.answer(clusterOf({ version: '1.36' })),
        () => update.answer({ update: { id: 'u-new', type: 'VersionUpdate', status: 'InProgress' } }),
      ];
      for (const answer of order === 'cluster first' ? answers : answers.reverse()) {
        await answer();
        expect(flash()).toHaveTextContent('Update u-new requested for orders.');
      }
      await waitFor(() => expect(valueOf('Type', detail)).toHaveTextContent('VersionUpdate'));
      press('Change version');
      expect(valueOf('Current version', await dialog())).toHaveTextContent('1.36');
    },
  );

  it.each(['denied', 'unimplemented'] as const)('sends one change and keeps the choices when it is %s', async (why) => {
    await renderPage();
    const { opened } = await openDialog();
    await chooseVersion('1.36');
    const change = hold(requests.UpdateClusterVersion);
    const confirm = modalButton('Change version');
    confirm.focus();
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    expect(confirm).toHaveFocus();
    await change.refuse(refused('UpdateClusterVersion', why));
    expect(opened).toHaveTextContent(why === 'denied' ? 'No policy allows it.' : 'Not implemented by the emulator');
    expect(opened).toHaveTextContent('UpdateClusterVersion');
    expect(versionSelect().findTrigger().getElement()).toHaveTextContent('1.36');
    expect(requests.UpdateClusterVersion).toHaveBeenCalledTimes(1);
    fireEvent.click(modalButton('Cancel'));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(isInactive(button('Change version'))).toBe(why === 'unimplemented');
  });
});

describe('a failed read', () => {
  const finding: Insight = { id: 'i-1', name: 'Skew', description: 'About skew.' };
  const REFRESHED = { status: 'COMPLETED' };

  it.each(['ListUpdates', 'DescribeUpdate', 'ListInsights', 'DescribeInsight', 'DescribeInsightsRefresh'] as const)(
    '%s says why in its place, leaves the others usable and is read again on Retry',
    async (operation) => {
      requests.ListUpdates.mockResolvedValue({ updateIds: ['u-1'] });
      requests.DescribeUpdate.mockResolvedValue({ update: { id: 'u-1', type: 'LoggingUpdate' } });
      requests.ListInsights.mockResolvedValue({ insights: [finding] });
      requests.DescribeInsight.mockResolvedValue({ insight: finding });
      requests.DescribeInsightsRefresh.mockResolvedValue(REFRESHED);
      const shown: Record<string, () => unknown> = {
        ListUpdates: () => rowRadio('Update u-1'),
        DescribeUpdate: () => expect(valueOf('Type')).toHaveTextContent('LoggingUpdate'),
        ListInsights: () => rowRadio('Insight Skew'),
        DescribeInsight: () => screen.getByText('About skew.'),
        DescribeInsightsRefresh: () => expect(valueOf('Refresh status')).toHaveTextContent('COMPLETED'),
      };
      if (operation !== 'DescribeInsight') delete shown.DescribeInsight;
      requests[operation].mockRejectedValueOnce(refused(operation, { code: 'ServerException', message: 'It broke.' }));

      await renderPage('u-1');
      if (operation === 'DescribeInsight') {
        await findRow('Insight Skew');
        choose('Insight Skew');
      }
      const alert = await screen.findByRole('alert');
      expect(alert).toHaveTextContent(`${operation} failed.`);
      expect(alert).toHaveTextContent('It broke.');
      for (const [other, check] of Object.entries(shown)) {
        if (other !== operation) await waitFor(check);
      }
      fireEvent.click(retryIn(alert));
      await waitFor(() => shown[operation]?.());
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      expect(requests[operation]).toHaveBeenCalledTimes(2);
      expect(inputs(operation)[1]).toEqual(inputs(operation)[0]);
    },
  );

  describe('of an update, in its row and with the list', () => {
    const IDS = ['u-a', 'u-b'];
    const silent = (operation: Operation) =>
      new RequestError({ kind: 'emulator-did-not-answer', operation, message: 'https://127.0.0.1:9 did not answer.' });
    const broken = (operation: Operation) => refused(operation, { code: 'ServerException', message: 'It broke.' });
    const answered = async ({ updateId }: Record<string, unknown>) => ({
      update: { id: updateId, type: 'LoggingUpdate', status: 'Successful' },
    });

    /** The status cell of a row: the selection, the ID and then the status. */
    function statusCell(id: string) {
      const cell = listOf('updates').findBodyCell(rowsOf('Updates').findIndex(([first]) => first === id) + 1, 3);
      if (cell === null) throw new Error(`No status of ${id}`);
      return cell;
    }
    function listRetry() {
      const empty = emptyTextOf('updates');
      if (empty === undefined) throw new Error('No failed list');
      return retryIn(empty);
    }
    /** Presses a button as a keyboard user does, from the focus it has. */
    function pressFocused(control: HTMLElement) {
      control.focus();
      expect(control).toHaveFocus();
      fireEvent.click(control);
    }

    beforeEach(() => {
      requests.ListUpdates.mockResolvedValue({ updateIds: IDS });
      requests.DescribeUpdate.mockImplementation(answered);
    });

    it.each<{ failure: RequestFailure; row: string; detail: string[] }>([
      {
        failure: { kind: 'emulator-did-not-answer', operation: 'DescribeUpdate', message: 'No answer in 2 s.' },
        row: 'The emulator did not answer',
        detail: ['The emulator is not answering. Check the emulator and retry.', 'No answer in 2 s.'],
      },
      {
        failure: { kind: 'engine-did-not-answer', operation: 'DescribeUpdate' },
        row: 'The engine did not answer',
        detail: ['The engine is not answering. Start the engine and retry.'],
      },
    ])('says only who did not answer in the row, and all of it in the detail: $failure.kind', async (each) => {
      requests.DescribeUpdate.mockImplementation(async (input) => {
        if (input.updateId === 'u-a') throw new RequestError(each.failure);
        return answered(input);
      });
      const { connect } = await renderPage('u-a');
      const expectRow = () => {
        expect(rowsOf('Updates')[0]).toEqual(['u-a', `${each.row}Retry`]);
        expect(statusCell('u-a').findStatusIndicator()?.getElement()).toHaveTextContent(each.row);
      };
      await waitFor(expectRow);
      const alert = within(await updateDetail('u-a')).getByRole('alert');
      for (const text of [...each.detail, 'DescribeUpdate failed.']) expect(alert).toHaveTextContent(text);
      // The address the connection line names stays out of the row too.
      connect({ kind: 'engine-unreachable', checkedAt: 0, lastEmulatorPort: undefined });
      await waitFor(() => expect(createWrapper(alert).findLink()?.getElement()).toHaveTextContent('Connection status'));
      expectRow();
    });

    it('keeps the code and message of a refusal in the row, character for character', async () => {
      const code = 'InvalidParameterException';
      requests.DescribeUpdate.mockRejectedValue(refused('DescribeUpdate', { code, message: 'Not that one.' }));
      await renderPage();
      await waitFor(() =>
        expect(rowsOf('Updates')[0]).toEqual(['u-a', `DescribeUpdate failed.${code}: Not that one.Retry`]),
      );
    });

    it('Retry in a row keeps focus on its status while the update is read and after', async () => {
      requests.DescribeUpdate.mockRejectedValueOnce(broken('DescribeUpdate'));
      await renderPage();
      await waitFor(() => expect(rowsOf('Updates')[0]?.[1]).toContain('It broke.'));
      const read = hold(requests.DescribeUpdate);
      const retry = statusCell('u-a').findButton()?.getElement();
      if (retry === undefined) throw new Error('No Retry in the row');
      pressFocused(retry);
      const status = screen.getByRole('group', { name: 'Status of update u-a' });
      await waitFor(() => expect(status).toHaveTextContent('Loading update'));
      expect(status).toHaveFocus();
      await read.answer(await answered({ updateId: 'u-a' }));
      await waitFor(() => expect(status).toHaveTextContent('Successful'));
      expect(status).toHaveFocus();
      expect(statusCell('u-a').getElement()).toContainElement(status);
      expect(inputs('DescribeUpdate')).toEqual(describing('u-a', 'u-b', 'u-a'));
    });

    it('Retry of the list reads a failed selected update again, once, and keeps focus on the list', async () => {
      requests.ListUpdates.mockRejectedValueOnce(silent('ListUpdates'));
      requests.DescribeUpdate.mockRejectedValueOnce(silent('DescribeUpdate'));
      await renderPage('u-a');
      await waitFor(() => expect(screen.getAllByRole('alert')).toHaveLength(2));
      expect(inputs('DescribeUpdate')).toEqual(describing('u-a'));

      const list = hold(requests.ListUpdates);
      pressFocused(listRetry());
      const place = screen.getByRole('group', { name: 'List of updates' });
      await waitFor(() => expect(listOf('updates').findLoadingText()).not.toBeNull());
      expect(place).toHaveFocus();
      await list.answer({ updateIds: IDS });
      await waitFor(() => expect(rowsOf('Updates').map(([, status]) => status)).toEqual(['Successful', 'Successful']));
      expect(valueOf('Type', await updateDetail('u-a'))).toHaveTextContent('LoggingUpdate');
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      expect(place).toHaveFocus();
      expect(place).toContainElement(listOf('updates').getElement());
      expect(requests.ListUpdates).toHaveBeenCalledTimes(2);
      expect(inputs('DescribeUpdate')).toEqual(describing('u-a', 'u-a', 'u-b'));
    });

    it('Retry of the list does not read a selected update again that has its answer', async () => {
      requests.ListUpdates.mockRejectedValueOnce(broken('ListUpdates'));
      await renderPage('u-a');
      await waitFor(() => expect(valueOf('Type')).toHaveTextContent('LoggingUpdate'));
      await waitFor(() => expect(emptyTextOf('updates')).toHaveTextContent('It broke.'));
      fireEvent.click(listRetry());
      await waitFor(() => expect(rowsOf('Updates').map(([, status]) => status)).toEqual(['Successful', 'Successful']));
      expect(inputs('DescribeUpdate')).toEqual(describing('u-a', 'u-b'));
    });

    it.each([
      ['its own 501', 'u-b', 'Not implemented by the emulator', describing('u-b')],
      ['a refusal beside the 501 of another', 'u-a', 'It broke.', describing('u-a', 'u-b')],
    ])('Retry of the list sends no DescribeUpdate after %s', async (_case, chosen, says, sent) => {
      requests.DescribeUpdate.mockImplementation(async ({ updateId }) => {
        throw updateId === 'u-a' ? broken('DescribeUpdate') : refused('DescribeUpdate', 'unimplemented');
      });
      // The selected update is answered before the list, so the updates asked for do not depend on which came first.
      const list = hold(requests.ListUpdates);
      await renderPage(chosen);
      const detail = await updateDetail(chosen);
      await waitFor(() => expect(detail).toHaveTextContent(says));
      await list.answer({ updateIds: IDS });
      await findRow('Update u-a');
      const expectStopped = () => {
        expect(detail).toHaveTextContent(says);
        expect(detail).toHaveTextContent(notImplemented('DescribeUpdate'));
        expect(createWrapper(detail).findAllButtons()).toEqual([]);
        expect(
          listOf('updates')
            .findRows()
            .flatMap((row) => row.findAllButtons()),
        ).toEqual([]);
        expect(inputs('DescribeUpdate')).toEqual(sent);
      };
      await waitFor(expectStopped);

      requests.ListUpdates.mockRejectedValueOnce(broken('ListUpdates'));
      press('Refresh updates');
      await waitFor(() => expect(emptyTextOf('updates')).toHaveTextContent('ListUpdates failed.'));
      expectStopped();
      fireEvent.click(listRetry());
      await findRow('Update u-a');
      expectStopped();
    });
  });
});

describe('a read the emulator does not implement', () => {
  const finding: Insight = { id: 'i-1', name: 'Skew', description: 'About skew.' };
  const READS = [
    'ListUpdates',
    'DescribeUpdate',
    'ListInsights',
    'DescribeInsight',
    'DescribeInsightsRefresh',
  ] as const;
  const calls = (operation: Operation) => requests[operation].mock.calls.length;

  beforeEach(() => {
    requests.DescribeCluster.mockResolvedValue(clusterOf(AUTO_MODE));
    requests.ListUpdates.mockResolvedValue({ updateIds: ['u-roll'] });
    requests.DescribeUpdate.mockResolvedValue({ update: rollback });
    requests.ListInsights.mockResolvedValue({ insights: [finding] });
    requests.DescribeInsight.mockResolvedValue({ insight: finding });
    requests.DescribeInsightsRefresh.mockResolvedValue({ status: 'COMPLETED' });
    requests.StartInsightsRefresh.mockResolvedValue({ status: 'IN_PROGRESS' });
    requests.CancelUpdate.mockResolvedValue({ update: { ...rollback, status: 'Cancelled' } });
  });

  /** Renders the page with an insight chosen where the list has one, and waits until `operation` says it is missing. */
  async function renderWithout(operation: (typeof READS)[number]) {
    requests[operation].mockRejectedValue(refused(operation, 'unimplemented'));
    const page = await renderPage('u-roll');
    if (operation !== 'ListInsights') {
      await findRow('Insight Skew');
      choose('Insight Skew');
      await waitFor(() => expect(requests.DescribeInsight).toHaveBeenCalled());
    }
    await waitFor(() => saysMissing(operation));
    return page;
  }

  it.each(READS)('%s is not sent again by any refresh or write, and the other reads are', async (operation) => {
    await renderWithout(operation);
    const sent = calls(operation);
    const others = READS.filter((each) => each !== operation && calls(each) > 0);

    const readAgain = async (control: string, reads: readonly Operation[]) => {
      const before = new Map(reads.map((each) => [each, calls(each)]));
      press(control);
      await waitFor(() => {
        for (const [each, count] of before) expect(calls(each)).toBeGreaterThan(count);
      });
      saysMissing(operation);
      expect(calls(operation)).toBe(sent);
    };
    const ofUpdates = others.filter((each) => each.includes('Update'));
    const ofInsights = others.filter((each) => each.includes('Insight'));
    await readAgain('Refresh updates', ['DescribeCluster', ...ofUpdates]);
    await readAgain('Reload', ofInsights);
    await readAgain('Refresh page', others);
    await readAgain('Refresh insights', ['StartInsightsRefresh', ...ofInsights]);

    if (operation !== 'DescribeUpdate') {
      press('Cancel rollback');
      const before = calls('DescribeUpdate');
      await dialog();
      fireEvent.click(modalButton('Cancel rollback'));
      await waitFor(() => expect(flash()).toHaveTextContent('Cancellation requested for u-roll.'));
      await waitFor(() => expect(calls('DescribeUpdate')).toBeGreaterThan(before));
      expect(calls(operation)).toBe(sent);
    }
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it.each([
    { things: 'updates', operation: 'ListUpdates', refresh: 'Refresh updates', first: { updateIds: ['u-roll'] } },
    { things: 'insights', operation: 'ListInsights', refresh: 'Reload', first: { insights: [finding] } },
  ] as const)(
    'offers no page and no page size of $things once a further page is not implemented',
    async ({ things, operation, refresh, first }) => {
      requests[operation].mockResolvedValueOnce({ ...first, nextToken: 'n1' });
      requests[operation].mockRejectedValue(refused(operation, 'unimplemented'));
      await renderPage();
      await waitFor(() => expect(nextPageOf(things)).toBeDefined());
      expect(isInactive(preferencesOf(things).findTriggerButton().getElement())).toBe(false);
      openNextPage(things);
      await waitFor(() => expect(emptyTextOf(things)).toHaveTextContent(notImplemented(operation)));

      expect(listOf(things).findPagination()?.getElement()).toBeEmptyDOMElement();
      const preferences = preferencesOf(things);
      expect(isInactive(preferences.findTriggerButton().getElement())).toBe(true);
      preferences.findTriggerButton().click();
      expect(preferences.findModal()).toBeNull();
      const other = things === 'updates' ? 'insights' : 'updates';
      expect(isInactive(preferencesOf(other).findTriggerButton().getElement())).toBe(false);

      const sibling = things === 'updates' ? 'DescribeCluster' : 'DescribeInsightsRefresh';
      const before = calls(sibling);
      press(refresh);
      await waitFor(() => expect(calls(sibling)).toBeGreaterThan(before));
      expect(emptyTextOf(things)).toHaveTextContent(notImplemented(operation));
      expect(calls(operation)).toBe(2);
    },
  );

  it('says so for an update submitted or listed later without asking for it', async () => {
    const { submit } = await renderWithout('DescribeUpdate');
    const sent = calls('DescribeUpdate');
    requests.ListUpdates.mockResolvedValue({ updateIds: ['u-later'] });
    submit('u-new');
    expect(await updateDetail('u-new')).toHaveTextContent(notImplemented('DescribeUpdate'));
    press('Refresh updates');
    await waitFor(() =>
      expect(rowsOf('Updates')).toEqual([['u-later', expect.stringContaining(notImplemented('DescribeUpdate'))]]),
    );
    expect(calls('DescribeUpdate')).toBe(sent);
  });

  it.each(['refusal first', '501 first'])(
    'keeps the reason of a refused update beside the 501 of another, without Retry, with the %s',
    async (order) => {
      requests.ListUpdates.mockResolvedValue({ updateIds: ['u-a', 'u-b', 'u-c'] });
      const [first, second, third] = [1, 2, 3].map(() => hold(requests.DescribeUpdate));
      await renderPage();
      await waitFor(() => expect(calls('DescribeUpdate')).toBe(3));
      await third?.answer({ update: { id: 'u-c', type: 'LoggingUpdate', status: 'Successful' } });
      choose('Update u-a');
      const detail = await updateDetail('u-a');
      const buttonsOf = (inside: HTMLElement) =>
        createWrapper(inside)
          .findAllButtons()
          .map((each) => each.getElement().textContent);
      const refusedRow = () => {
        const row = listOf('updates').findRows()[0];
        if (row === undefined) throw new Error('No row u-a');
        return row.getElement();
      };

      const answers = [
        async () => {
          await first?.refuse(refused('DescribeUpdate', { code: 'ServerException', message: 'It broke.' }));
          await waitFor(() => expect(refusedRow()).toHaveTextContent('It broke.'));
          if (order === 'refusal first') {
            expect(buttonsOf(refusedRow())).toEqual(['Retry']);
            expect(buttonsOf(detail)).toEqual(['Retry']);
          }
        },
        async () => {
          await second?.refuse(refused('DescribeUpdate', 'unimplemented'));
          await waitFor(() => saysMissing('DescribeUpdate'));
        },
      ];
      for (const answer of order === 'refusal first' ? answers : answers.reverse()) await answer();

      const expectStopped = (place: HTMLElement) => {
        expect(place).toHaveTextContent(/DescribeUpdate failed\..*ServerException.*It broke\./);
        expect(place).toHaveTextContent(notImplemented('DescribeUpdate'));
        expect(buttonsOf(place)).toEqual([]);
      };
      await waitFor(() => expectStopped(refusedRow()));
      expectStopped(detail);
      expect(within(detail).getByRole('alert')).toHaveTextContent('It broke.');
      expect(rowsOf('Updates').slice(1)).toEqual([
        ['u-b', expect.stringContaining(notImplemented('DescribeUpdate'))],
        ['u-c', 'Successful', 'LoggingUpdate', '–'],
      ]);

      choose('Update u-c');
      expect(valueOf('Type', await updateDetail('u-c'))).toHaveTextContent('LoggingUpdate');
      choose('Update u-a');
      expectStopped(await updateDetail('u-a'));
      press('Refresh updates');
      await waitFor(() => expect(calls('ListUpdates')).toBe(2));
      await findRow('Update u-a');
      expectStopped(refusedRow());
      expectStopped(await updateDetail('u-a'));
      expect(isInactive(button('Change version'))).toBe(false);
      expect(isInactive(button('Reload'))).toBe(false);
      expect(calls('DescribeUpdate')).toBe(3);
    },
  );

  /** The row of an update, and the buttons inside a row or a detail. */
  const updateRow = (id: string) => {
    const index = rowsOf('Updates').findIndex(([first]) => first === id);
    const row = listOf('updates').findRows()[index];
    if (row === undefined) throw new Error(`No row ${id}`);
    return row.getElement();
  };
  const buttonsIn = (inside: HTMLElement) =>
    createWrapper(inside)
      .findAllButtons()
      .map((each) => each.getElement().textContent);

  /** Lists u-a, u-b and u-c. The first fails as `failure` says, the second is answered 501 and the third is read. */
  async function renderStopped(failure: Error) {
    requests.ListUpdates.mockResolvedValue({ updateIds: ['u-a', 'u-b', 'u-c'] });
    requests.DescribeUpdate.mockImplementation(async ({ updateId }) => {
      if (updateId === 'u-a') throw failure;
      if (updateId === 'u-b') throw refused('DescribeUpdate', 'unimplemented');
      return { update: { id: 'u-c', type: 'LoggingUpdate', status: 'Successful' } };
    });
    const page = await renderPage();
    await waitFor(() => expect(updateRow('u-a')).toHaveTextContent('Studio cannot read this update again.'));
    expect(calls('DescribeUpdate')).toBe(3);
    return page;
  }

  it('keeps the reason of a refused update that left the list while another was selected', async () => {
    await renderStopped(refused('DescribeUpdate', { code: 'ServerException', message: 'It broke.' }));
    choose('Update u-c');
    await updateDetail('u-c');
    const list = hold(requests.ListUpdates);
    press('Refresh updates');
    await waitFor(() => expect(listOf('updates').findLoadingText()).not.toBeNull());
    expect(listOf('updates').findRows()).toEqual([]);
    await list.answer({ updateIds: ['u-a', 'u-b', 'u-c'] });
    await findRow('Update u-a');

    const expectStopped = (place: HTMLElement) => {
      expect(place).toHaveTextContent(/DescribeUpdate failed\..*ServerException.*It broke\./);
      expect(place).toHaveTextContent(notImplemented('DescribeUpdate'));
      expect(buttonsIn(place)).toEqual([]);
    };
    expectStopped(updateRow('u-a'));
    choose('Update u-a');
    expectStopped(await updateDetail('u-a'));
    expect(updateRow('u-b')).toHaveTextContent(notImplemented('DescribeUpdate'));
    expect(updateRow('u-b')).not.toHaveTextContent('It broke.');
    expect(calls('DescribeUpdate')).toBe(3);
  });

  it.each<{ failure: RequestFailure; says: string[]; later: CheckResult }>([
    {
      failure: { kind: 'emulator-did-not-answer', operation: 'DescribeUpdate', message: 'Connection refused.' },
      says: [
        'The emulator is not answering. Check the emulator and retry.',
        'DescribeUpdate failed. Connection refused.',
      ],
      later: { kind: 'engine-unreachable', checkedAt: 0, lastEmulatorPort: undefined },
    },
    {
      failure: { kind: 'engine-did-not-answer', operation: 'DescribeUpdate' },
      says: ['The engine is not answering. Start the engine and retry.', 'DescribeUpdate failed.'],
      later: { kind: 'engine-error', checkedAt: 0, status: 500, code: undefined, message: undefined },
    },
  ])(
    'keeps what the selected read failed with beside the 501 of another, whatever the connection is: $failure.kind',
    async ({ failure, says, later }) => {
      const { connect } = await renderStopped(new RequestError(failure));
      choose('Update u-a');
      const detail = await updateDetail('u-a');
      const expectDiagnosis = () => {
        const alert = within(detail).getByRole('alert');
        expect(statusesIn(alert)).toEqual([says[0]]);
        for (const text of [...says, notImplemented('DescribeUpdate')]) expect(alert).toHaveTextContent(text);
        expect(buttonsIn(detail)).toEqual([]);
      };
      expectDiagnosis();
      expect(createWrapper(detail).findLink()).toBeNull();

      connect(later);
      expectDiagnosis();
      const link = createWrapper(detail).findLink()?.getElement();
      expect(link).toHaveTextContent('Connection status');
      expect(link).toHaveAttribute('href', '/');
      expect(calls('DescribeUpdate')).toBe(3);
    },
  );

  it('offers no Reload when none of the insight reads is implemented', async () => {
    requests.DescribeInsightsRefresh.mockRejectedValue(refused('DescribeInsightsRefresh', 'unimplemented'));
    await renderWithout('ListInsights');
    await waitFor(() => expect(isInactive(button('Reload'))).toBe(true));
    press('Reload');
    press('Refresh page');
    await waitFor(() => expect(calls('ListUpdates')).toBe(2));
    expect(calls('ListInsights')).toBe(1);
    expect(calls('DescribeInsightsRefresh')).toBe(1);
  });
});
