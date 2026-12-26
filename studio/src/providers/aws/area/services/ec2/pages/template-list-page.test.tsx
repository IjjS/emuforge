import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createContext, useContext, useState } from 'react';
import { createMemoryRouter, RouterProvider, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { RequestError, type RequestFailure } from '../../../../../../lib/aws/request';
import type { AreaConnection } from '../../../components/emulator-line';
import { creationDateText } from '../../../components/format-date';
import type { TokenPage } from '../../../components/use-token-listing';
import AwsArea from '../../../index';
import * as choices from '../choices-api';
import * as launch from '../template-launch-api';
import * as api from '../template-list-api';

vi.mock('../template-list-api', async (original) => ({
  ...(await original<typeof api>()),
  listLaunchTemplates: vi.fn(),
  deleteLaunchTemplate: vi.fn(),
}));

vi.mock('../template-launch-api', async (original) => ({
  ...(await original<typeof launch>()),
  getDefaultTemplateVersion: vi.fn(),
  launchFromTemplate: vi.fn(),
}));

vi.mock('../choices-api', async (original) => ({
  ...(await original<typeof choices>()),
  getDefaultVpc: vi.fn(),
}));

// The registration unit wires the production routes. These are the list, the launch form it feeds and the create path.
vi.mock('../screens', async () => {
  const [{ templateListScreens }, { LAUNCH_SCREENS }] = await Promise.all([
    import('../template-list-screens'),
    import('../launch-screens'),
  ]);
  return {
    SCREENS: [
      ...templateListScreens,
      ...LAUNCH_SCREENS,
      {
        ...templateListScreens[0],
        paths: ['/aws/ec2/launch-templates/create'],
        title: 'Create launch template',
        Page: () => <h1>Create form</h1>,
      },
    ],
  };
});

const ENDPOINT = 'http://127.0.0.1:8326';
const PATH = '/aws/ec2/launch-templates';
const connection: AreaConnection = {
  engineOrigin: ENDPOINT,
  result: { kind: 'connected', checkedAt: 0, emulator: { port: 9326, endpoint: 'https://127.0.0.1:9326' } },
};
const NOT_STARTED: AreaConnection = {
  engineOrigin: ENDPOINT,
  result: {
    kind: 'emulator-unreachable',
    reason: 'not_started',
    message: 'No emulator listens there',
    checkedAt: 0,
    emulator: { port: 9326, endpoint: 'https://127.0.0.1:9326' },
  },
};
const WEB: api.LaunchTemplate = {
  id: 'lt-web',
  name: 'web',
  defaultVersion: 1,
  latestVersion: 3,
  createdAt: new Date('2026-12-26T06:05:50Z'),
  tags: [
    { key: 'Team', value: '<b>Web</b>' },
    { key: 'Empty', value: '' },
  ],
};
const JOBS: api.LaunchTemplate = { id: 'lt-jobs', name: 'jobs', defaultVersion: 2, latestVersion: 2, tags: [] };

const page = createWrapper(document.body);
const text = (element: Element | null | undefined) => (element?.textContent ?? '').replace(/\s+/g, ' ').trim();

function present<T>(value: T | null | undefined, what: string): T {
  if (value === null || value === undefined) throw new Error(`Missing ${what}`);
  return value;
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

const Connection = createContext(connection);

function Area() {
  const { pathname } = useLocation();
  const [visit, setVisit] = useState({ path: pathname, count: 0 });
  if (pathname !== visit.path) setVisit({ path: pathname, count: visit.count + 1 });
  return (
    <AwsArea
      headerSelector="#top-bar"
      onPageTitle={() => undefined}
      onContentTarget={() => undefined}
      routeChanges={visit.count}
      connection={useContext(Connection)}
    />
  );
}

function open(at = connection) {
  const router = createMemoryRouter([{ path: '/aws/*', element: <Area /> }], { initialEntries: [PATH] });
  const client = new QueryClient();
  const tree = (now: AreaConnection) => (
    <Connection value={now}>
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </Connection>
  );
  const view = render(tree(at));
  return { router, connect: (now: AreaConnection) => view.rerender(tree(now)) };
}

const table = () => present(page.findTable(), 'launch template table');
const rowIds = () =>
  table()
    .findRows()
    .map((_, index) =>
      text(
        table()
          .findBodyCell(index + 1, 2)
          ?.getElement(),
      ),
    );
const emptyText = () => text(table().findEmptySlot()?.getElement());
/** The empty slot's one button: Retry after a failure, else the way to the create form. */
const emptyButton = () => present(table().findEmptySlot()?.findButton(), 'button of the empty list');

const ACTIONS = ['Refresh', 'Delete launch template', 'Create launch template'] as const;
function action(name: (typeof ACTIONS)[number]) {
  const buttons = table().findHeaderSlot()?.findHeader()?.findActions()?.findAllButtons() ?? [];
  const button = present(buttons[ACTIONS.indexOf(name)], name);
  expect(button.getElement()).toHaveAccessibleName(name);
  return button;
}

function pageButton(direction: 'next' | 'previous') {
  const pagination = present(table().findPagination(), 'pagination');
  return direction === 'next' ? pagination.findNextPageButton() : pagination.findPreviousPageButton();
}

const dialog = () => page.findAllModals().find((modal) => modal.isVisible());
const deleteButton = () => present(dialog()?.findFooter()?.findAllButtons()[1], 'confirm button');

async function openDelete(template: api.LaunchTemplate) {
  await waitFor(() => expect(rowIds()).toContain(template.id));
  fireEvent.click(present(table().findRowSelectionArea(rowIds().indexOf(template.id) + 1), 'row').getElement());
  act(() => action('Delete launch template').click());
  await waitFor(() => expect(dialog()).toBeDefined());
  return present(dialog(), 'delete dialog');
}

function confirmWith(value: string) {
  act(() => present(dialog()?.findContent().findInput(), 'confirmation').setInputValue(value));
}

function flashes() {
  return (page.findFlashbar()?.findItems() ?? []).map((item) => text(item.getElement()));
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal('matchMedia', (media: string) => ({
    media,
    matches: false,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  vi.mocked(api.listLaunchTemplates).mockResolvedValue({ items: [WEB, JOBS] });
  vi.mocked(api.deleteLaunchTemplate).mockResolvedValue(undefined);
  vi.mocked(launch.getDefaultTemplateVersion).mockResolvedValue({ number: 2, imageId: 'ami-jobs' });
  vi.mocked(choices.getDefaultVpc).mockResolvedValue(undefined);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const FAILURES: [string, RequestFailure, string[]][] = [
  [
    'an access refusal',
    { kind: 'access-denied', operation: 'Op', message: 'no <i>policy</i>' },
    ['Access denied', 'Op was refused: no <i>policy</i>'],
  ],
  ['an engine failure', { kind: 'engine-did-not-answer', operation: 'Op' }, [`engine at ${ENDPOINT} did not answer`]],
  [
    'an emulator failure',
    { kind: 'emulator-did-not-answer', operation: 'Op', message: 'refused connection' },
    ['The emulator did not answer', 'refused connection'],
  ],
  [
    'a service refusal',
    { kind: 'other', operation: 'Op', code: 'Broken', message: '<b>gone</b>' },
    ['Broken', '<b>gone</b>'],
  ],
];

describe('launch template list', () => {
  it('shows loading, then external templates with both versions, creation time and tags', async () => {
    const answer = deferred<TokenPage<api.LaunchTemplate>>();
    vi.mocked(api.listLaunchTemplates).mockReturnValue(answer.promise);
    open();
    await waitFor(() => expect(text(table().findLoadingText()?.getElement())).toBe('Loading launch templates…'));
    expect(page.findAlert()?.getElement()).toHaveTextContent('These launch templates are in your local emulator');
    await act(async () => answer.resolve({ items: [WEB] }));
    await waitFor(() => expect(rowIds()).toEqual(['lt-web']));

    const cells = [2, 3, 4, 5, 6, 7].map((column) => text(table().findBodyCell(1, column)?.getElement()));
    expect(cells).toEqual(['lt-web', 'web', '1', '3', creationDateText(WEB.createdAt), 'Team: <b>Web</b>Empty:']);
    expect(pageButton('next').getElement()).toHaveAttribute('aria-disabled', 'true');
    expect(api.listLaunchTemplates).toHaveBeenCalledExactlyOnceWith(ENDPOINT, undefined, expect.any(AbortSignal));
  });

  it('opens the create form from the header and from the empty list', async () => {
    vi.mocked(api.listLaunchTemplates).mockResolvedValue({ items: [] });
    const { router } = open();
    await waitFor(() => expect(emptyText()).toContain('No launch templates found.'));
    for (const link of [action('Create launch template'), emptyButton()]) {
      expect(link.getElement()).toHaveTextContent('Create launch template');
      expect(link.getElement()).toHaveAttribute('href', `${PATH}/create`);
    }
    act(() => action('Create launch template').click());
    expect(await screen.findByRole('heading', { name: 'Create form' })).toBeVisible();
    expect(router.state.location.pathname).toBe(`${PATH}/create`);
  });

  it('follows the token of a short page, clears the selection and goes back', async () => {
    vi.mocked(api.listLaunchTemplates).mockImplementation(async (_at, token) =>
      token === undefined ? { items: [WEB], next: 'page-two' } : { items: [JOBS] },
    );
    open();
    await waitFor(() => expect(rowIds()).toEqual(['lt-web']));
    fireEvent.click(present(table().findRowSelectionArea(1), 'row').getElement());
    expect(table().findSelectedRows()).toHaveLength(1);
    act(() => pageButton('next').click());
    await waitFor(() => expect(rowIds()).toEqual(['lt-jobs']));
    expect(table().findSelectedRows()).toHaveLength(0);
    expect(pageButton('next').getElement()).toHaveAttribute('aria-disabled', 'true');
    act(() => pageButton('previous').click());
    await waitFor(() => expect(rowIds()).toEqual(['lt-web']));
    expect(table().findSelectedRows()).toHaveLength(0);
    expect(vi.mocked(api.listLaunchTemplates).mock.calls).toEqual(
      [undefined, 'page-two', undefined].map((token) => [ENDPOINT, token, expect.any(AbortSignal)]),
    );
  });

  it('reads the shown page again on Refresh, with what changed outside', async () => {
    open();
    await waitFor(() => expect(rowIds()).toEqual(['lt-web', 'lt-jobs']));
    vi.mocked(api.listLaunchTemplates).mockResolvedValue({ items: [JOBS] });
    act(() => action('Refresh').click());
    await waitFor(() => expect(rowIds()).toEqual(['lt-jobs']));
  });

  it('ignores the answer of an earlier opening that arrives after the current one', async () => {
    const earlier = deferred<TokenPage<api.LaunchTemplate>>();
    vi.mocked(api.listLaunchTemplates)
      .mockReturnValueOnce(earlier.promise)
      .mockResolvedValue({ items: [JOBS] });
    const { router } = open();
    await waitFor(() => expect(api.listLaunchTemplates).toHaveBeenCalledTimes(1));
    await act(() => router.navigate(`${PATH}/create`));
    await screen.findByRole('heading', { name: 'Create form' });
    await act(() => router.navigate(PATH));
    await waitFor(() => expect(rowIds()).toEqual(['lt-jobs']));
    await act(async () => earlier.resolve({ items: [WEB] }));
    expect(rowIds()).toEqual(['lt-jobs']);
  });

  it.each(FAILURES)('presents %s as it came, then the templates on Retry', async (_name, failure, words) => {
    vi.mocked(api.listLaunchTemplates).mockRejectedValueOnce(new RequestError(failure));
    open();
    await waitFor(() => {
      for (const word of words) expect(emptyText()).toContain(word);
    });
    expect(emptyButton().getElement()).toHaveTextContent('Retry');
    act(() => emptyButton().click());
    await waitFor(() => expect(rowIds()).toEqual(['lt-web', 'lt-jobs']));
  });

  const lacking = new RequestError({ kind: 'not-implemented', operation: 'DescribeLaunchTemplates' });

  /** The 501 stays on the page with its operation, and no control of the list sends the read again. */
  function expectNoMoreReads() {
    const reads = vi.mocked(api.listLaunchTemplates).mock.calls.length;
    const words = '501 Not Implemented for DescribeLaunchTemplates';
    expect(emptyText()).toContain('Not implemented by the emulator');
    expect(emptyText()).toContain(`The emulator answered ${words}, so Studio cannot show the launch template list.`);
    expect(emptyButton().getElement()).toHaveTextContent('Retry');
    for (const button of [emptyButton(), action('Refresh')]) {
      expect(button.isDisabled()).toBe(true);
      act(() => button.focus());
      expect(button.findDisabledReason()?.getElement()).toHaveTextContent(words);
      act(() => button.click());
    }
    for (const direction of ['previous', 'next'] as const) {
      expect(pageButton(direction).getElement()).toHaveAttribute('aria-disabled', 'true');
      act(() => pageButton(direction).click());
    }
    expect(api.listLaunchTemplates).toHaveBeenCalledTimes(reads);
  }

  it('names DescribeLaunchTemplates answered 501 and makes Refresh, Retry and the pages unavailable', async () => {
    vi.mocked(api.listLaunchTemplates).mockRejectedValue(lacking);
    open();
    await waitFor(() => expect(emptyText()).toContain('Not implemented by the emulator'));
    expectNoMoreReads();
    expect(api.listLaunchTemplates).toHaveBeenCalledOnce();
    expect(action('Create launch template').isDisabled()).toBe(false);
  });

  it('does the same when a further page is answered 501', async () => {
    vi.mocked(api.listLaunchTemplates)
      .mockResolvedValueOnce({ items: [WEB], next: 'page-two' })
      .mockRejectedValue(lacking);
    open();
    await waitFor(() => expect(rowIds()).toEqual(['lt-web']));
    act(() => pageButton('next').click());
    await waitFor(() => expect(emptyText()).toContain('Not implemented by the emulator'));
    expectNoMoreReads();
    expect(api.listLaunchTemplates).toHaveBeenCalledTimes(2);
  });

  it('does not read a 501 again when the connection is first known, but does after a lost one', async () => {
    vi.mocked(api.listLaunchTemplates).mockRejectedValue(lacking);
    const { connect } = open({ engineOrigin: ENDPOINT, result: undefined });
    await waitFor(() => expect(emptyText()).toContain('Not implemented by the emulator'));
    connect(connection);
    expectNoMoreReads();
    expect(api.listLaunchTemplates).toHaveBeenCalledOnce();
    vi.mocked(api.listLaunchTemplates).mockResolvedValue({ items: [JOBS] });
    connect(NOT_STARTED);
    expect(api.listLaunchTemplates).toHaveBeenCalledOnce();
    connect(connection);
    await waitFor(() => expect(rowIds()).toEqual(['lt-jobs']));
    expect(action('Refresh').isDisabled()).toBe(false);
  });
});

describe('deleting a launch template', () => {
  it('warns about versions and instances and sends nothing when cancelled or partly confirmed', async () => {
    open();
    const opened = await openDelete(WEB);
    expect(text(opened.findHeader().getElement())).toBe('Delete launch template?');
    expect(text(opened.findContent().getElement())).toContain(
      'Deleting this launch template removes its versions. Instances already launched from it remain.',
    );
    expect(deleteButton().getElement()).toBeDisabled();
    for (const wrong of ['lt-we', 'web', 'lt-jobs']) {
      confirmWith(wrong);
      expect(deleteButton().getElement()).toBeDisabled();
    }
    act(() => present(opened.findFooter()?.findAllButtons()[0], 'cancel').click());
    expect(dialog()).toBeUndefined();
    expect(api.deleteLaunchTemplate).not.toHaveBeenCalled();
  });

  it.each(['with the row gone at once', 'with the list answering after the result'])(
    'deletes by ID alone and keeps the result, %s',
    async (timing) => {
      const deletion = deferred<undefined>();
      const refreshed = deferred<TokenPage<api.LaunchTemplate>>();
      vi.mocked(api.deleteLaunchTemplate).mockReturnValue(deletion.promise);
      open();
      await openDelete(WEB);
      confirmWith('lt-web');
      act(() => deleteButton().click());
      act(() => deleteButton().click());
      expect(deleteButton().getElement()).toBeDisabled();
      expect(api.deleteLaunchTemplate).toHaveBeenCalledExactlyOnceWith(ENDPOINT, 'lt-web', expect.any(AbortSignal));
      expect(flashes()).toEqual([]);

      const immediate = timing === 'with the row gone at once';
      vi.mocked(api.listLaunchTemplates).mockReturnValue(
        immediate ? Promise.resolve({ items: [JOBS] }) : refreshed.promise,
      );
      await act(async () => deletion.resolve(undefined));
      await waitFor(() => expect(flashes()).toEqual(['Deleted launch template lt-web.']));
      expect(dialog()).toBeUndefined();
      if (!immediate) await act(async () => refreshed.resolve({ items: [JOBS] }));
      await waitFor(() => expect(rowIds()).toEqual(['lt-jobs']));
      expect(flashes()).toEqual(['Deleted launch template lt-web.']);
    },
  );

  it.each(FAILURES)('keeps the dialog and the typed ID after %s', async (_name, failure, words) => {
    vi.mocked(api.deleteLaunchTemplate).mockRejectedValue(new RequestError(failure));
    open();
    await openDelete(WEB);
    // The refusal says the template is gone; the list read after it agrees.
    vi.mocked(api.listLaunchTemplates).mockResolvedValue({ items: [JOBS] });
    confirmWith('lt-web');
    act(() => deleteButton().click());
    await waitFor(() => {
      for (const word of words) expect(text(dialog()?.findContent().getElement())).toContain(word);
    });
    await waitFor(() => expect(rowIds()).toEqual(['lt-jobs']));
    expect(text(dialog()?.findContent().getElement())).toContain(words[0]);
    expect(dialog()?.findContent().findInput()?.getInputValue()).toBe('lt-web');
    expect(deleteButton().getElement()).toBeEnabled();
    expect(flashes()).toEqual([]);
  });

  it('makes deletion unavailable when the emulator does not implement it', async () => {
    vi.mocked(api.deleteLaunchTemplate).mockRejectedValue(
      new RequestError({ kind: 'not-implemented', operation: 'DeleteLaunchTemplate' }),
    );
    open();
    await openDelete(WEB);
    confirmWith('lt-web');
    act(() => deleteButton().click());
    await waitFor(() => expect(flashes().join()).toContain('Not implemented by the emulator'));
    expect(flashes().join()).toContain('DeleteLaunchTemplate');
    expect(dialog()).toBeUndefined();
    await waitFor(() => expect(rowIds()).toContain('lt-web'));
    expect(action('Delete launch template').isDisabled()).toBe(true);
    act(() => action('Delete launch template').click());
    expect(dialog()).toBeUndefined();
    expect(api.deleteLaunchTemplate).toHaveBeenCalledOnce();
  });

  it('leaves the deleted template out of the launch choices, with no preview of it', async () => {
    const { router } = open();
    await openDelete(WEB);
    vi.mocked(api.listLaunchTemplates).mockResolvedValue({ items: [JOBS] });
    confirmWith('lt-web');
    act(() => deleteButton().click());
    await waitFor(() => expect(rowIds()).toEqual(['lt-jobs']));

    await act(() => router.navigate('/aws/ec2/instances/launch'));
    const template = () => page.findTiles()?.findInputByValue('template')?.getElement();
    await waitFor(() => expect(template()).toBeDefined());
    fireEvent.click(present(template(), 'template mode'));
    expect(page.findForm()?.findContent()?.findKeyValuePairs()).toBeNull();
    const select = present(page.findSelect(), 'launch template choice');
    act(() => select.openDropdown());
    await waitFor(() => expect(select.findDropdown().findOptionByValue('lt-jobs')).not.toBeNull());
    expect(select.findDropdown().findOptionByValue('lt-web')).toBeNull();
    expect(launch.getDefaultTemplateVersion).not.toHaveBeenCalled();
  });
});
