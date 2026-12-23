import {
  AppSyncClient,
  DeleteGraphqlApiCommand,
  GetGraphqlApiCommand,
  ListGraphqlApisCommand,
  ListTagsForResourceCommand,
  TagResourceCommand,
  UntagResourceCommand,
  type GraphqlApi,
} from '@aws-sdk/client-appsync';
import { QueryClient } from '@tanstack/react-query';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { RequestError, type RequestFailure } from '../../../../../../lib/aws/request';
import { preloadArea } from '../../../../../../test/area-preload';
import { advance, connectedTo, FakeEngine, present, renderApp } from '../../../../../../test/home-test-kit';
import { GRAPHQL_APIS_PATH, graphqlApiPath } from '../paths';

await preloadArea(() => import('../../../index'));

const ID = 'graph';
const ARN = 'arn:aws:appsync:us-east-1:000000000000:apis/graph';
const API: GraphqlApi = { apiId: ID, name: 'Catalog', arn: ARN, tags: { embedded: 'different' } };
const DETAIL = graphqlApiPath(ID);
const TAGS_KEY = ['aws', 'appsync', 'ListTagsForResource', ARN];
const GET_KEY = ['aws', 'appsync', 'GetGraphqlApi', ID];
const EMPTY = { $metadata: {} };

const get = vi.fn<(input: GetGraphqlApiCommand['input'], signal: AbortSignal) => Promise<unknown>>();
const list = vi.fn<(input: ListGraphqlApisCommand['input'], signal: AbortSignal) => Promise<unknown>>();
const tags = vi.fn<(input: ListTagsForResourceCommand['input'], signal: AbortSignal) => Promise<unknown>>();
const save = vi.fn<(input: TagResourceCommand['input'], signal: AbortSignal) => Promise<unknown>>();
const remove = vi.fn<(input: UntagResourceCommand['input'], signal: AbortSignal) => Promise<unknown>>();
const removeApi = vi.fn<(input: DeleteGraphqlApiCommand['input'], signal: AbortSignal) => Promise<unknown>>();

type Command =
  | GetGraphqlApiCommand
  | ListGraphqlApisCommand
  | ListTagsForResourceCommand
  | TagResourceCommand
  | UntagResourceCommand
  | DeleteGraphqlApiCommand;

let engine: FakeEngine;

function detail(graphqlApi = API) {
  return { ...EMPTY, graphqlApi };
}

function tagReply(tagMap: Record<string, string>) {
  return { ...EMPTY, tags: tagMap };
}

function hold() {
  let resolve!: (value: unknown) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<unknown>((settle, fail) => {
    resolve = settle;
    reject = fail;
  });
  return { promise, resolve, reject };
}

function missing() {
  return { name: 'NotFoundException', $fault: 'client', $metadata: { httpStatusCode: 404 } };
}

function refused(operation: string, message: string) {
  return new RequestError({ kind: 'other', operation, code: 'BadRequestException', message });
}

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
  get.mockReset().mockResolvedValue(detail());
  list.mockReset().mockResolvedValue({ ...EMPTY, graphqlApis: [] });
  tags.mockReset().mockResolvedValue(tagReply({ stage: 'before' }));
  save.mockReset().mockResolvedValue(EMPTY);
  remove.mockReset().mockResolvedValue(EMPTY);
  removeApi.mockReset().mockResolvedValue(EMPTY);
  vi.spyOn(
    AppSyncClient.prototype as {
      send: (command: Command, options: { abortSignal: AbortSignal }) => Promise<unknown>;
    },
    'send',
  ).mockImplementation((command, { abortSignal }) => {
    if (command instanceof GetGraphqlApiCommand) return get(command.input, abortSignal);
    if (command instanceof ListGraphqlApisCommand) return list(command.input, abortSignal);
    if (command instanceof ListTagsForResourceCommand) return tags(command.input, abortSignal);
    if (command instanceof TagResourceCommand) return save(command.input, abortSignal);
    if (command instanceof UntagResourceCommand) return remove(command.input, abortSignal);
    if (command instanceof DeleteGraphqlApiCommand) return removeApi(command.input, abortSignal);
    throw new Error('Unexpected AppSync command');
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function renderDetailWithQueries() {
  const mount = vi.spyOn(QueryClient.prototype, 'mount');
  renderApp(DETAIL);
  await screen.findByText('before');
  const clients = mount.mock.contexts as QueryClient[];
  return present(
    clients.find((client) => client.getQueryCache().find({ queryKey: GET_KEY, exact: false })),
    'the AppSync query client',
  );
}

function button(name: string, scope = document.body) {
  return within(scope).getByRole('button', { name });
}

function press(name: string, scope = document.body) {
  fireEvent.click(button(name, scope));
}

function field(name: string, dialog: HTMLElement) {
  return within(dialog).getByRole('textbox', { name });
}

function type(name: string, value: string, dialog: HTMLElement) {
  fireEvent.change(field(name, dialog), { target: { value } });
}

const DELETE = 'Delete GraphQL API?';
const ADD = 'Add tag';
const EDIT = 'Edit tag';
const REMOVE = 'Remove tag?';
const VALUE = 'Value - optional';
const CONFIRM = 'Type delete to confirm.';

async function open(opener: string, title: string) {
  const control = await screen.findByRole('button', { name: opener });
  control.focus();
  fireEvent.click(control);
  const dialog = await screen.findByRole('dialog', { name: title });
  return { dialog, control };
}

async function openDelete() {
  const { dialog } = await open('Delete', DELETE);
  type(CONFIRM, 'delete', dialog);
  return dialog;
}

async function openAdd() {
  const { dialog } = await open(ADD, ADD);
  type('Key', 'owner', dialog);
  return dialog;
}

function expectNoWrites() {
  expect(save).not.toHaveBeenCalled();
  expect(remove).not.toHaveBeenCalled();
  expect(removeApi).not.toHaveBeenCalled();
}

function expectUnavailable(control: HTMLElement) {
  expect(control).toHaveAttribute('aria-disabled', 'true');
  expect(control).toHaveAccessibleDescription(/Not implemented by the emulator/);
}

it.each(['empty', 'rows'] as const)('loads tags by fetched ARN and displays %s independently', async (result) => {
  const apiRead = hold();
  const tagRead = hold();
  get.mockReturnValueOnce(apiRead.promise);
  tags.mockReturnValueOnce(tagRead.promise);
  renderApp(DETAIL);
  await screen.findByText('Loading GraphQL API');
  expect(tags).not.toHaveBeenCalled();
  await act(() => apiRead.resolve(detail()));
  await screen.findByText('Loading tags');
  expect(tags).toHaveBeenCalledExactlyOnceWith({ resourceArn: ARN }, expect.any(AbortSignal));
  const key = ' team\t ';
  const value = '  kept  ';
  await act(() => tagRead.resolve(tagReply(result === 'rows' ? { [key]: value, empty: '' } : {})));
  if (result === 'empty') {
    expect(await screen.findByText('No tags')).toBeInTheDocument();
  } else {
    const identity = '\\u0020team\\t\\u0020';
    const keyCell = await screen.findByRole('rowheader', { name: identity });
    expect(keyCell.querySelector('.aws-area-value-name')?.textContent).toBe(key);
    expect(screen.getByText('kept').textContent).toBe(value);
    expect(screen.getByText('Empty')).toBeInTheDocument();
  }
  expect(screen.queryByText('embedded')).not.toBeInTheDocument();
});

it('refreshes tags alone to show an outside change', async () => {
  tags.mockResolvedValueOnce(tagReply({ stage: 'before' })).mockResolvedValueOnce(tagReply({ stage: 'outside' }));
  renderApp(DETAIL);
  await screen.findByText('before');
  press('Refresh tags');
  expect(await screen.findByText('outside')).toBeInTheDocument();
  expect(get).toHaveBeenCalledTimes(1);
  expect(tags).toHaveBeenCalledTimes(2);
});

it('starts both reads on overall refresh and keeps actions off until the new API loads', async () => {
  const newDetail = hold();
  const newTags = hold();
  get.mockResolvedValueOnce(detail()).mockReturnValueOnce(newDetail.promise);
  tags.mockResolvedValueOnce(tagReply({ stage: 'before' })).mockReturnValueOnce(newTags.promise);
  renderApp(DETAIL);
  await screen.findByText('before');
  press('Refresh');
  await waitFor(() => expect(tags).toHaveBeenCalledTimes(2));
  expect(get).toHaveBeenCalledTimes(2);
  expect(screen.queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument();
  await act(() => newTags.resolve(tagReply({ stage: 'new tag' })));
  expect(screen.queryByRole('button', { name: ADD })).not.toBeInTheDocument();
  await act(() => newDetail.resolve(detail({ ...API, name: 'New name' })));
  expect(await screen.findByRole('heading', { name: 'New name', level: 1 })).toBeInTheDocument();
  expect(screen.getByText('new tag')).toBeInTheDocument();
});

it.each(['failed', 'missing'] as const)('removes stale actions when a refreshed API is %s', async (result) => {
  const refresh = hold();
  get.mockResolvedValueOnce(detail()).mockReturnValueOnce(refresh.promise);
  renderApp(DETAIL);
  await screen.findByText('before');
  press('Refresh');
  await screen.findByText('Loading GraphQL API');
  expect(screen.queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument();
  await act(() => refresh.reject(result === 'missing' ? missing() : new Error('read failed')));
  if (result === 'missing') await screen.findByText(/was not found/);
  else await screen.findByRole('alert');
  expect(screen.queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: ADD })).not.toBeInTheDocument();
  expectNoWrites();
});

it('switches target while a delete is pending and discards its late result', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
  engine.healthAnswers = [connectedTo('local'), connectedTo('second')];
  const pending = hold();
  removeApi.mockReturnValueOnce(pending.promise);
  get.mockResolvedValueOnce(detail()).mockResolvedValueOnce(detail({ ...API, name: 'Second target API' }));
  const { router } = renderApp(DETAIL);
  await advance();
  press('Delete');
  await advance();
  const dialog = screen.getByRole('dialog', { name: DELETE });
  type(CONFIRM, 'delete', dialog);
  press('Delete', dialog);
  await advance();
  expect(removeApi).toHaveBeenCalledTimes(1);
  await advance(5_000);
  expect(screen.getByRole('heading', { name: 'Second target API', level: 1 })).toBeInTheDocument();
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  await act(() => pending.resolve(EMPTY));
  expect(removeApi.mock.calls[0]?.[1].aborted).toBe(true);
  expect(router.state.location.pathname).toBe(DETAIL);
  expect(screen.queryByText(/GraphQL API.*deleted/)).not.toBeInTheDocument();
});

it('does not request or write tags when the API has no ARN', async () => {
  get.mockResolvedValueOnce(detail({ ...API, arn: undefined }));
  renderApp(DETAIL);
  expect(await screen.findByText('Tags unavailable without an API ARN.')).toBeInTheDocument();
  expect(tags).not.toHaveBeenCalled();
  expect(button(ADD)).toBeDisabled();
  expect(button('Refresh tags')).toBeDisabled();
  press(ADD);
  expectNoWrites();
});

it('keeps Delete usable during a pending and failed tag read, and retries tags in place', async () => {
  const pending = hold();
  tags.mockReturnValueOnce(pending.promise).mockResolvedValueOnce(tagReply({ stage: 'recovered' }));
  renderApp(DETAIL);
  await screen.findByText('Loading tags');
  expect(button(ADD)).toBeDisabled();
  expect(button('Delete')).toBeEnabled();
  await act(() => pending.reject(new Error('tag refusal')));
  const failed = await screen.findByRole('alert');
  expect(button(ADD)).toBeDisabled();
  expect(button('Delete')).toBeEnabled();
  expect(screen.getByRole('heading', { name: 'Catalog', level: 1 })).toBeInTheDocument();
  press(ADD);
  expectNoWrites();
  press('Retry', failed);
  expect(await screen.findByText('recovered')).toBeInTheDocument();
  expect(button(ADD)).toBeEnabled();
  expect(get).toHaveBeenCalledTimes(1);
});

it('identifies the API and requires the exact deletion word', async () => {
  renderApp(DETAIL);
  const { dialog } = await open('Delete', DELETE);
  const scope = within(dialog);
  expect(scope.getByText('Catalog')).toBeInTheDocument();
  expect(scope.getByText(ID)).toBeInTheDocument();
  expect(
    scope.getByText(
      'This removes the API from your local emulator. You can no longer read its resources through this API.',
    ),
  ).toBeInTheDocument();
  const submit = button('Delete', dialog);
  expect(field(CONFIRM, dialog)).toHaveValue('');
  expect(submit).toBeDisabled();
  for (const invalid of [' delete', 'delete ', 'Delete', 'remove']) {
    type(CONFIRM, invalid, dialog);
    expect(submit).toBeDisabled();
    press('Delete', dialog);
  }
  expectNoWrites();
  type(CONFIRM, 'delete', dialog);
  expect(submit).toBeEnabled();
});

it('deletes exactly once by ID and starts a new first list page', async () => {
  const sibling = { ...API, apiId: 'sibling', name: 'Sibling' };
  list.mockResolvedValueOnce({ ...EMPTY, graphqlApis: [API, sibling] }).mockResolvedValueOnce({
    ...EMPTY,
    graphqlApis: [sibling],
  });
  const { router } = renderApp(GRAPHQL_APIS_PATH);
  fireEvent.click(await screen.findByRole('link', { name: 'Catalog' }));
  const dialog = await openDelete();
  press('Delete', dialog);
  expect(await screen.findByRole('link', { name: 'Sibling' })).toBeInTheDocument();
  expect(screen.queryByRole('link', { name: 'Catalog' })).not.toBeInTheDocument();
  expect(removeApi).toHaveBeenCalledExactlyOnceWith({ apiId: ID }, expect.any(AbortSignal));
  expect(list.mock.calls.map(([input]) => input)).toEqual([{ maxResults: 10 }, { maxResults: 10 }]);
  expect(router.state.location.pathname).toBe(GRAPHQL_APIS_PATH);
  await notification('GraphQL API graph deleted.');
});

it('keeps the deletion result when an older detail returns missing before the list settles', async () => {
  const client = await renderDetailWithQueries();
  const deletion = hold();
  const oldRead = hold();
  const newList = hold();
  removeApi.mockReturnValueOnce(deletion.promise);
  list.mockReturnValueOnce(newList.promise);
  const dialog = await openDelete();
  press('Delete', dialog);
  await waitFor(() => expect(removeApi).toHaveBeenCalledTimes(1));
  get.mockReturnValueOnce(oldRead.promise);
  await act(() => {
    void client.refetchQueries({ queryKey: GET_KEY });
  });
  await waitFor(() => expect(get).toHaveBeenCalledTimes(2));
  await act(() => deletion.resolve(EMPTY));
  await screen.findByText('Loading GraphQL APIs');
  await act(() => oldRead.reject(missing()));
  await notification('GraphQL API graph deleted.');
  expect(screen.queryByText(/was not found/)).not.toBeInTheDocument();
  await act(() => newList.resolve({ ...EMPTY, graphqlApis: [] }));
  await screen.findByText('No GraphQL APIs');
});

it('keeps the deletion result when the new list fails', async () => {
  list.mockRejectedValueOnce(refused('ListGraphqlApis', 'list refused'));
  renderApp(DETAIL);
  const dialog = await openDelete();
  press('Delete', dialog);
  expect(await screen.findByRole('alert')).toHaveTextContent('list refused');
  await notification('GraphQL API graph deleted.');
});

it('adds one new pair with an empty value and shows it after the reread', async () => {
  tags
    .mockResolvedValueOnce(tagReply({ stage: 'before' }))
    .mockResolvedValueOnce(tagReply({ stage: 'before', owner: '' }));
  renderApp(DETAIL);
  const dialog = await openAdd();
  expect(field(VALUE, dialog)).toHaveValue('');
  press('Save tag', dialog);
  await notification('Tag owner saved.');
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(await screen.findByRole('rowheader', { name: 'owner' })).toBeInTheDocument();
  expect(screen.getByRole('rowheader', { name: 'stage' })).toBeInTheDocument();
  expect(save).toHaveBeenCalledExactlyOnceWith({ resourceArn: ARN, tags: { owner: '' } }, expect.any(AbortSignal));
  expect(get).toHaveBeenCalledTimes(2);
  expect(tags).toHaveBeenCalledTimes(2);
});

it('fixes the key on edit, disables unchanged save and writes only the changed pair', async () => {
  tags
    .mockResolvedValueOnce(tagReply({ stage: 'before', sibling: 'untouched' }))
    .mockResolvedValueOnce(tagReply({ stage: 'changed', sibling: 'untouched' }));
  renderApp(DETAIL);
  const { dialog } = await open('Edit tag stage', EDIT);
  expect(within(dialog).getByText('stage')).toBeInTheDocument();
  expect(within(dialog).queryByRole('textbox', { name: 'Key' })).not.toBeInTheDocument();
  expect(field(VALUE, dialog)).toHaveValue('before');
  expect(button('Save tag', dialog)).toBeDisabled();
  type(VALUE, 'changed', dialog);
  press('Save tag', dialog);
  await notification('Tag stage saved.');
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(await screen.findByText('changed')).toBeInTheDocument();
  expect(screen.getByText('untouched')).toBeInTheDocument();
  expect(save).toHaveBeenCalledExactlyOnceWith(
    { resourceArn: ARN, tags: { stage: 'changed' } },
    expect.any(AbortSignal),
  );
});

it('confirms the exact tag identity and removes just that key from the resource ARN', async () => {
  const key = ' stage ';
  tags
    .mockResolvedValueOnce(tagReply({ [key]: 'before', sibling: 'untouched' }))
    .mockResolvedValueOnce(tagReply({ sibling: 'untouched' }));
  renderApp(DETAIL);
  const { dialog } = await open('Remove tag \\u0020stage\\u0020', REMOVE);
  expect(within(dialog).getByText('\\u0020stage\\u0020', { exact: true })).toBeInTheDocument();
  expect(within(dialog).getByText(ID)).toBeInTheDocument();
  expect(within(dialog).getByText('This removes the tag from the API in your local emulator.')).toBeInTheDocument();
  expectNoWrites();
  press('Remove', dialog);
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(await screen.findByText('untouched')).toBeInTheDocument();
  expect(screen.queryByRole('rowheader', { name: '\\u0020stage\\u0020' })).not.toBeInTheDocument();
  await notification(/Tag .*removed\./);
  expect(remove).toHaveBeenCalledExactlyOnceWith({ resourceArn: ARN, tagKeys: [key] }, expect.any(AbortSignal));
  expect(get).toHaveBeenCalledTimes(2);
  expect(tags).toHaveBeenCalledTimes(2);
});

it.each([
  ['blank key', '', '', 'Enter a key.', 'Key'],
  ['existing key', 'stage', '', 'This key is already used.', 'Key'],
  ['reserved key', 'aws:example', '', 'A key cannot begin with “aws:”.', 'Key'],
  ['overlength key', '1'.repeat(129), '', 'A key can have up to 128 characters.', 'Key'],
  ['overlength value', 'owner', '1'.repeat(257), 'A value can have up to 256 characters.', VALUE],
])('shows the shared error for a %s and sends no write', async (_case, key, value, message, focused) => {
  renderApp(DETAIL);
  const { dialog } = await open(ADD, ADD);
  type('Key', key, dialog);
  type(VALUE, value, dialog);
  press('Save tag', dialog);
  expect(within(dialog).getByText(message)).toBeInTheDocument();
  expect(field(focused, dialog)).toHaveFocus();
  expectNoWrites();
});

it('allows exact length boundaries and digit-only keys', async () => {
  const key = '1'.repeat(128);
  const value = '2'.repeat(256);
  renderApp(DETAIL);
  const { dialog } = await open(ADD, ADD);
  type('Key', key, dialog);
  type(VALUE, value, dialog);
  press('Save tag', dialog);
  await waitFor(() =>
    expect(save).toHaveBeenCalledExactlyOnceWith({ resourceArn: ARN, tags: { [key]: value } }, expect.any(AbortSignal)),
  );
});

it('disables adding at 50 tags with a reason while allowing editing and removing', async () => {
  tags.mockResolvedValueOnce(
    tagReply(Object.fromEntries(Array.from({ length: 50 }, (_, index) => [`key-${index}`, 'used']))),
  );
  renderApp(DETAIL);
  await screen.findByRole('rowheader', { name: 'key-49' });
  expect(button(ADD)).toHaveAttribute('aria-disabled', 'true');
  expect(button(ADD)).toHaveAccessibleDescription('This API already has 50 tags.');
  expect(button('Edit tag key-49')).toBeEnabled();
  expect(button('Remove tag key-49')).toBeEnabled();
  press(ADD);
  expectNoWrites();
});

async function notification(message: string | RegExp) {
  expect(await screen.findByRole('list', { name: 'Notifications' })).toHaveTextContent(message);
}

it.each(['API first', 'tags first', 'tags fail', 'API fails'] as const)(
  'keeps the tag result when the follow-up reads settle with %s',
  async (order) => {
    const apiRead = hold();
    const tagRead = hold();
    renderApp(DETAIL);
    const dialog = await openAdd();
    get.mockReturnValueOnce(apiRead.promise);
    tags.mockReturnValueOnce(tagRead.promise);
    press('Save tag', dialog);
    await notification('Tag owner saved.');
    await waitFor(() => expect(tags).toHaveBeenCalledTimes(2));
    expect(get).toHaveBeenCalledTimes(2);
    const finishApi = () => apiRead.resolve(detail({ ...API, name: 'Renewed API' }));
    const finishTags = () => tagRead.resolve(tagReply({ owner: 'new value' }));

    if (order === 'tags first' || order === 'API fails') {
      await act(finishTags);
      expect(screen.queryByRole('button', { name: ADD })).not.toBeInTheDocument();
      if (order === 'API fails') await act(() => apiRead.reject(refused('GetGraphqlApi', 'new API read refused')));
      else await act(finishApi);
    } else {
      await act(finishApi);
      expect(await screen.findByText('Loading tags')).toBeInTheDocument();
      expect(button(ADD)).toBeDisabled();
      if (order === 'tags fail')
        await act(() => tagRead.reject(refused('ListTagsForResource', 'new tags read refused')));
      else await act(finishTags);
    }
    if (order === 'API fails' || order === 'tags fail') {
      expect(await screen.findByRole('alert')).toHaveTextContent(
        order === 'API fails' ? 'new API read refused' : 'new tags read refused',
      );
    } else {
      expect(await screen.findByText('new value')).toBeInTheDocument();
    }
    await notification('Tag owner saved.');
  },
);

it('does not restore a late older tag read after an accepted write', async () => {
  const client = await renderDetailWithQueries();
  const writing = hold();
  const old = hold();
  save.mockReturnValueOnce(writing.promise);
  const dialog = await openAdd();
  press('Save tag', dialog);
  await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
  tags.mockReturnValueOnce(old.promise).mockResolvedValueOnce(tagReply({ owner: 'renewed' }));
  await act(() => {
    void client.refetchQueries({ queryKey: TAGS_KEY });
  });
  await waitFor(() => expect(tags).toHaveBeenCalledTimes(2));
  await act(() => writing.resolve(EMPTY));
  expect(await screen.findByText('renewed')).toBeInTheDocument();
  await act(() => old.resolve(tagReply({ owner: 'obsolete' })));
  expect(tags.mock.calls[1]?.[1].aborted).toBe(true);
  expect(screen.queryByText('obsolete')).not.toBeInTheDocument();
  expect(screen.getByText('renewed')).toBeInTheDocument();
  await notification('Tag owner saved.');
});

const dialogs = [
  { opener: 'Delete', title: DELETE, confirmation: 'Delete', input: CONFIRM, write: removeApi },
  { opener: ADD, title: ADD, confirmation: 'Save tag', input: 'Key', write: save },
  { opener: 'Edit tag stage', title: EDIT, confirmation: 'Save tag', input: VALUE, write: save },
  { opener: 'Remove tag stage', title: REMOVE, confirmation: 'Remove', input: undefined, write: remove },
] as const;

const dismissals = ['Cancel', 'Close dialog', 'Escape'] as const;
it.each(dialogs.flatMap((entry) => dismissals.map((via) => ({ ...entry, via }))))(
  'dismisses $title via $via and restores focus without writing',
  async ({ opener, title, input, via }) => {
    renderApp(DETAIL);
    await screen.findByText('before');
    const { control, dialog } = await open(opener, title);
    if (input !== undefined) type(input, title === DELETE ? 'delete' : 'changed', dialog);
    if (via === 'Escape') {
      fireEvent.keyDown(button('Close dialog', dialog), { key: 'Escape', code: 'Escape', keyCode: 27 });
    } else {
      press(via, dialog);
    }
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(control).toHaveFocus();
    expect(screen.getByText('before')).toBeInTheDocument();
    expectNoWrites();
  },
);

it('resets the deletion word on reopening', async () => {
  renderApp(DETAIL);
  const dialog = await openDelete();
  press('Cancel', dialog);
  const reopened = await open('Delete', DELETE);
  expect(field(CONFIRM, reopened.dialog)).toHaveValue('');
  expect(button('Delete', reopened.dialog)).toBeDisabled();
});

it.each(dialogs)(
  'prevents a duplicate $title submission and keeps focus while pending',
  async ({ opener, title, input, confirmation, write }) => {
    const pending = hold();
    write.mockReturnValueOnce(pending.promise);
    renderApp(DETAIL);
    await screen.findByText('before');
    const { dialog } = await open(opener, title);
    if (input !== undefined) type(input, title === DELETE ? 'delete' : 'changed', dialog);
    const submit = button(confirmation, dialog);
    submit.focus();
    fireEvent.click(submit);
    fireEvent.click(submit);
    await waitFor(() => expect(submit).toHaveAttribute('aria-disabled', 'true'));
    expect(write).toHaveBeenCalledTimes(1);
    expect(submit).toHaveFocus();
    expect(button('Cancel', dialog)).toBeDisabled();
    fireEvent.click(submit);
    expect(write).toHaveBeenCalledTimes(1);
    await act(() => pending.resolve(EMPTY));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  },
);

const refusalCases = [
  {
    kind: 'access-denied',
    message: 'Policy denied this request.',
    text: 'Access denied',
    detail: 'Policy denied this request.',
  },
  {
    kind: 'other',
    code: 'BadRequestException',
    message: 'The supplied value was rejected.',
    text: 'BadRequestException: The supplied value was rejected.',
    detail: undefined,
  },
  {
    kind: 'engine-did-not-answer',
    text: 'The EmuForge engine is not answering. Check the engine connection.',
    detail: undefined,
  },
  {
    kind: 'emulator-did-not-answer',
    message: 'The upstream timed out.',
    text: 'The emulator is not answering. Check the emulator connection.',
    detail: 'The upstream timed out.',
  },
  {
    kind: 'not-implemented',
    text: 'Not implemented by the emulator',
    detail: undefined,
  },
] as const;

it.each(refusalCases)('distinguishes $kind for ListTagsForResource', async ({ text, detail: reason, ...failure }) => {
  tags.mockRejectedValueOnce(new RequestError({ ...failure, operation: 'ListTagsForResource' }));
  renderApp(DETAIL);
  const unavailable = failure.kind === 'not-implemented';
  if (unavailable) await screen.findByText(text);
  else await screen.findByRole('alert');
  const state = unavailable ? screen.getByText(text) : screen.getByRole('alert');
  expect(state).toHaveTextContent(text);
  if (unavailable) expect(screen.getByText(/ListTagsForResource/)).toBeInTheDocument();
  else expect(state).toHaveTextContent('ListTagsForResource');
  if (reason) expect(state).toHaveTextContent(reason);
  expect(screen.queryByText('No tags')).not.toBeInTheDocument();
  expect(button('Delete')).toBeEnabled();
  expect(button(ADD)).toBeDisabled();
  if (unavailable) {
    expect(button('Refresh tags')).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
  } else {
    expect(button('Retry')).toBeEnabled();
  }
  expect(tags).toHaveBeenCalledTimes(1);
});

const writeCases = [
  { ...dialogs[0], operation: 'DeleteGraphqlApi' },
  { ...dialogs[1], operation: 'TagResource' },
  { ...dialogs[2], operation: 'TagResource' },
  { ...dialogs[3], operation: 'UntagResource' },
] as const;

it.each(writeCases.flatMap((action) => refusalCases.map((refusal) => ({ ...action, refusal, kind: refusal.kind }))))(
  'keeps the $operation dialog and input on $kind',
  async ({ opener, title, input, confirmation, operation, write, refusal }) => {
    const { text, detail: reason, ...failure } = refusal;
    write.mockRejectedValueOnce(new RequestError({ ...failure, operation } satisfies RequestFailure));
    const { router } = renderApp(DETAIL);
    await screen.findByText('before');
    const { dialog, control } = await open(opener, title);
    const entry = title === DELETE ? 'delete' : 'attempt';
    if (input !== undefined) type(input, entry, dialog);
    const focused = vi.fn((event: FocusEvent) => event.target);
    dialog.addEventListener('focusin', focused);
    press(confirmation, dialog);
    const alert = await within(dialog).findByRole('group', { name: new RegExp(operation) });
    expect(alert).toHaveTextContent(text);
    expect(alert).toHaveTextContent(operation);
    if (reason) expect(alert).toHaveTextContent(reason);
    expect(alert).toHaveFocus();
    expect(focused.mock.results.filter(({ value }) => value === alert)).toHaveLength(1);
    expect(within(dialog).queryByRole('alert')).not.toBeInTheDocument();
    expect(dialog).toBeVisible();
    if (input !== undefined) expect(field(input, dialog)).toHaveValue(entry);
    expect(screen.getByText('before')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe(DETAIL);
    expect(screen.queryByRole('list', { name: 'Notifications' })).not.toBeInTheDocument();
    if (refusal.kind === 'not-implemented') {
      expect(button(confirmation, dialog)).toBeDisabled();
      press('Cancel', dialog);
      expectUnavailable(control);
    } else {
      expect(button(confirmation, dialog)).toBeEnabled();
    }
    expect(write).toHaveBeenCalledTimes(1);
  },
);

it('announces each identical tag refusal once and keeps the draft available for correction', async () => {
  const reason = refused('TagResource', 'The supplied value was rejected.');
  save.mockRejectedValue(reason);
  renderApp(DETAIL);
  const dialog = await openAdd();
  const scope = within(dialog);
  type(VALUE, 'draft', dialog);
  const input = field(VALUE, dialog);
  const name = /TagResource failed.*BadRequestException: The supplied value was rejected/;
  const focused = vi.fn((event: FocusEvent) => event.target);
  dialog.addEventListener('focusin', focused);

  press('Save tag', dialog);
  const first = await scope.findByRole('group', { name });
  expect(first).toHaveFocus();

  input.focus();
  type(VALUE, 'corrected', dialog);
  expect(input).toHaveFocus();
  expect(scope.getByRole('group', { name })).toBe(first);
  expect(save).toHaveBeenCalledTimes(1);

  press('Save tag', dialog);
  await waitFor(() => expect(save).toHaveBeenCalledTimes(2));
  const second = await scope.findByRole('group', { name });
  expect(second).toHaveFocus();
  expect(focused.mock.results.map(({ value }) => value)).toEqual([first, input, second]);
  expect(second.querySelector('[role="alert"], [role="status"], [aria-live]')).toBeNull();
  expect(field('Key', dialog)).toHaveValue('owner');
  expect(input).toHaveValue('corrected');
  press('Cancel', dialog);
  expect(dialog).not.toBeInTheDocument();
});

it('retries an API detail read failure through the page alert', async () => {
  get.mockRejectedValueOnce(refused('GetGraphqlApi', 'The API detail could not be read.'));
  renderApp(DETAIL);
  const alert = await screen.findByRole('alert');
  expect(alert).toHaveTextContent('The API detail could not be read.');
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  press('Retry');
  expect(await screen.findByRole('heading', { name: 'Catalog', level: 1 })).toBeVisible();
});

it('retains the tag key after refusal and sends only the corrected value on retry', async () => {
  save.mockRejectedValueOnce(
    new RequestError({
      operation: 'TagResource',
      kind: 'other',
      code: 'BadRequestException',
      message: 'invalid value',
    }),
  );
  renderApp(DETAIL);
  const dialog = await openAdd();
  type(VALUE, 'rejected', dialog);
  press('Save tag', dialog);
  expect(await within(dialog).findByRole('group', { name: /TagResource failed.*invalid value/ })).toHaveTextContent(
    'invalid value',
  );
  expect(field('Key', dialog)).toHaveValue('owner');
  expect(field(VALUE, dialog)).toHaveValue('rejected');
  type(VALUE, 'corrected', dialog);
  press('Save tag', dialog);
  await notification('Tag owner saved.');
  expect(save.mock.calls.map(([input]) => input)).toEqual([
    { resourceArn: ARN, tags: { owner: 'rejected' } },
    { resourceArn: ARN, tags: { owner: 'corrected' } },
  ]);
});
