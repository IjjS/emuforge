import { CreateRepositoryCreationTemplateCommand } from '@aws-sdk/client-ecr';
import { act, fireEvent, renderHook, screen, waitFor, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

import { creationDateText } from '../../../components/format-date';
import { CREATE_TEMPLATE_PATH, TEMPLATES_PATH, templatePath } from '../template-paths';
import { useTemplatesListing } from '../template-queries';
import {
  announced,
  defer,
  ENDPOINT,
  LIST_TITLE,
  notice,
  openTemplates,
  page,
  PREFIX,
  refused,
  required,
  send,
  sendOther,
} from './template-page-support.test';

vi.mock('../../../../../../lib/aws/client-factory', () => ({ createAwsClient: vi.fn() }));

const tableName = { name: LIST_TITLE };
const readInputs = () => send.mock.calls.map(([command]) => command.input);

it('opens the first page without a cursor and offers Create when it is empty', async () => {
  const initial = defer();
  send.mockReturnValueOnce(initial.pending);
  const app = openTemplates();
  const table = required(app.wrapper.findTable());
  expect(screen.getByRole('heading', tableName)).toBeVisible();
  expect(table.findLoadingText()?.getElement()).toHaveTextContent('Loading repository creation templates');
  await notice();
  expect(readInputs()).toEqual([{ maxResults: 25 }]);
  await act(async () => initial.resolve(page()));
  expect(await screen.findByText('No repository creation templates')).toBeVisible();
  const create = within(required(table.findEmptySlot()).getElement()).getByRole('link', { name: 'Create template' });
  expect(create).toHaveAttribute('href', CREATE_TEMPLATE_PATH);
  fireEvent.click(create);
  expect(app.router.state.location.pathname).toBe(CREATE_TEMPLATE_PATH);
});

it('shows the four columns in response order, nested links, exact values and empty markers', async () => {
  const updatedAt = new Date('2026-12-12T08:01:02Z');
  send.mockResolvedValueOnce(
    page([
      {
        prefix: PREFIX,
        description: 'Edited ',
        appliedFor: ['CREATE_ON_PUSH', 'REPLICATION', 'REPLICATION'],
        updatedAt,
      },
      { prefix: 'alpha', description: '', appliedFor: [] },
      { prefix: 'ROOT' },
    ]),
  );
  const app = openTemplates();
  const table = required(app.wrapper.findTable());
  const nested = await within(screen.getByRole('table', tableName)).findByRole('link', { name: PREFIX });
  expect(nested).toHaveAttribute('href', templatePath(PREFIX));
  expect(nested).toHaveAttribute('href', `${TEMPLATES_PATH}/view/team%2Fcache`);
  expect(
    within(screen.getByRole('table', tableName))
      .getAllByRole('columnheader')
      .map((cell) => cell.textContent),
  ).toEqual(['Prefix', 'Description', 'Applied for', 'Updated at']);
  expect(
    [1, 2, 3].map((row) => [1, 2, 3, 4].map((column) => table.findBodyCell(row, column)?.getElement().textContent)),
  ).toEqual([
    [PREFIX, 'Edited ', 'CREATE_ON_PUSH, REPLICATION, REPLICATION', creationDateText(updatedAt)],
    ['alpha', 'Empty string', 'None', 'Not set'],
    ['ROOT', 'Not set', 'Not set', 'Not set'],
  ]);
});

it('replaces the continuation on Refresh, goes back from the empty last page and rereads on revisit and retarget', async () => {
  send
    .mockResolvedValueOnce(page([{ prefix: 'first' }], 'next'))
    .mockResolvedValueOnce(page([{ prefix: 'second' }], 'old-third'))
    .mockResolvedValueOnce(page([{ prefix: 'updated-second' }], 'new-third'))
    .mockResolvedValueOnce(page())
    .mockResolvedValueOnce(page([{ prefix: 'previous-second' }]))
    .mockResolvedValueOnce(page([{ prefix: 'previous-first' }], 'revisit-next'))
    .mockResolvedValueOnce(page([{ prefix: 'revisited' }], 'target-next'))
    .mockResolvedValueOnce(page([{ prefix: 'before-retarget' }]));
  sendOther.mockResolvedValueOnce(page([{ prefix: 'other-target' }]));
  const app = openTemplates();
  const pagination = () => required(app.wrapper.findTable()?.findPagination());
  const next = () => pagination().findNextPageButton().getElement();
  const previous = () => pagination().findPreviousPageButton().getElement();
  const row = (name: string) => within(screen.getByRole('table', tableName)).findByRole('link', { name });

  await row('first');
  fireEvent.click(next());
  await row('second');
  fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
  await row('updated-second');
  fireEvent.click(next());
  expect(await screen.findByText('No more repository creation templates')).toBeVisible();
  expect(next()).toHaveAttribute('aria-disabled', 'true');
  expect(previous()).not.toHaveAttribute('aria-disabled');
  fireEvent.click(next());
  expect(send).toHaveBeenCalledTimes(4);
  fireEvent.click(previous());
  await row('previous-second');
  expect(next()).toHaveAttribute('aria-disabled', 'true');
  fireEvent.click(previous());
  await row('previous-first');

  await app.navigate(CREATE_TEMPLATE_PATH);
  await app.navigate(TEMPLATES_PATH);
  await row('revisited');
  fireEvent.click(next());
  await row('before-retarget');
  app.retarget();
  await row('other-target');
  expect(app.wrapper.findTable()?.findPagination()).toBeNull();

  expect(readInputs()).toEqual([
    { maxResults: 25 },
    { maxResults: 25, nextToken: 'next' },
    { maxResults: 25, nextToken: 'next' },
    { maxResults: 25, nextToken: 'new-third' },
    { maxResults: 25, nextToken: 'next' },
    { maxResults: 25 },
    { maxResults: 25 },
    { maxResults: 25, nextToken: 'target-next' },
  ]);
  expect(sendOther.mock.calls.map(([command]) => command.input)).toEqual([{ maxResults: 25 }]);
});

it.each([
  ['cursor', refused('InvalidParameterException', 'The cursor expired.'), 'The cursor expired.'],
  ['denial', refused('AccessDeniedException', 'Reading is denied.'), 'Reading is denied.'],
  ['engine', new TypeError('failed to fetch'), 'Check the engine connection.'],
  [
    'emulator',
    refused('EmulatorUnavailable', 'The target is offline.', 502),
    'Check the emulator in Connection status.',
  ],
  ['unavailable', refused('NotImplemented', 'Read unavailable.', 501), 'Not implemented by the emulator'],
] as const)('shows the %s refusal and retries the intended page', async (kind, failure, reason) => {
  if (kind === 'cursor') send.mockResolvedValueOnce(page([{ prefix: PREFIX }], 'cursor'));
  send.mockRejectedValueOnce(failure).mockResolvedValueOnce(page([{ prefix: 'recovered' }]));
  const app = openTemplates();
  const table = required(app.wrapper.findTable());
  const active = within(screen.getByRole('table', tableName));
  if (kind === 'cursor') {
    await active.findByRole('link', { name: PREFIX });
    fireEvent.click(required(table.findPagination()).findNextPageButton().getElement());
  }
  expect(await active.findByRole('button', { name: 'Retry' })).toBeVisible();
  const empty = required(table.findEmptySlot()).getElement();
  expect(empty).toHaveTextContent(reason);
  expect(empty).toHaveTextContent('DescribeRepositoryCreationTemplates');
  if (kind === 'engine') expect(empty).toHaveTextContent('The engine is not answering');
  if (kind === 'emulator') {
    expect(empty).toHaveTextContent('The emulator is not answering');
    expect(empty).toHaveTextContent('The target is offline.');
    expect(within(empty).getByRole('link', { name: 'Connection status' })).toHaveAttribute('href', '/');
  }
  fireEvent.click(active.getByRole('button', { name: 'Retry' }));
  await active.findByRole('link', { name: 'recovered' });
  const retried = kind === 'cursor' ? { maxResults: 25, nextToken: 'cursor' } : { maxResults: 25 };
  expect(readInputs().slice(-2)).toEqual([retried, retried]);
});

it('drops a list answer that finishes after a newer Refresh', async () => {
  const old = defer();
  send.mockReturnValueOnce(old.pending).mockResolvedValueOnce(page([{ prefix: 'fresh' }]));
  openTemplates();
  await waitFor(() => expect(send).toHaveBeenCalledTimes(1));
  fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
  const table = within(screen.getByRole('table', tableName));
  await table.findByRole('link', { name: 'fresh' });
  expect(send.mock.calls[0]?.[1].abortSignal.aborted).toBe(true);
  await act(async () => old.resolve(page([{ prefix: 'obsolete' }], 'obsolete-token')));
  expect(table.getByRole('link', { name: 'fresh' })).toBeVisible();
  expect(table.queryByRole('link', { name: 'obsolete' })).not.toBeInTheDocument();
});

it.each(['old first', 'fresh first', 'fresh fails'])(
  'keeps one created announcement and displays only the destination answer when %s',
  async (order) => {
    const old = defer();
    const fresh = defer();
    send
      .mockReturnValueOnce(old.pending)
      .mockResolvedValueOnce({ repositoryCreationTemplate: { prefix: PREFIX } })
      .mockReturnValueOnce(fresh.pending);
    const app = openTemplates(CREATE_TEMPLATE_PATH);
    renderHook(() => useTemplatesListing(ENDPOINT), { wrapper: app.queryScope });
    await waitFor(() => expect(send).toHaveBeenCalledTimes(1));
    fireEvent.change(screen.getByRole('textbox', { name: 'Prefix' }), { target: { value: `${PREFIX}/` } });
    fireEvent.click(screen.getByRole('button', { name: 'Create template' }));
    await waitFor(() => expect(send).toHaveBeenCalledTimes(3));
    expect(send.mock.calls[1]?.[0]).toBeInstanceOf(CreateRepositoryCreationTemplateCommand);
    expect(send.mock.calls[0]?.[1].abortSignal.aborted).toBe(true);
    expect(app.router.state.location.pathname).toBe(TEMPLATES_PATH);
    const flash = await announced(`Created template ${PREFIX}.`);
    const table = within(screen.getByRole('table', tableName));
    const finishOld = () => act(async () => old.resolve(page([{ prefix: 'obsolete' }])));
    if (order === 'old first') {
      await finishOld();
      expect(table.getByText('Loading repository creation templates')).toBeVisible();
      expect(table.queryByRole('link', { name: 'obsolete' })).not.toBeInTheDocument();
    }
    await act(async () => {
      if (order === 'fresh fails') fresh.reject(refused('AccessDeniedException', 'Fresh list denied.'));
      else fresh.resolve(page([{ prefix: PREFIX }]));
    });
    if (order !== 'old first') await finishOld();
    if (order === 'fresh fails') expect(await table.findByText(/Fresh list denied/)).toBeVisible();
    else expect(await table.findByRole('link', { name: PREFIX })).toBeVisible();
    expect(table.queryByRole('link', { name: 'obsolete' })).not.toBeInTheDocument();
    expect(await announced(`Created template ${PREFIX}.`)).toBe(flash);
  },
);
