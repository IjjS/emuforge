import {
  DeleteSigningConfigurationCommand,
  GetSigningConfigurationCommand,
  PutSigningConfigurationCommand,
  type ECRClient,
  type SigningRule,
} from '@aws-sdk/client-ecr';
import { ListSigningProfilesCommand, SignerClient } from '@aws-sdk/client-signer';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useRef } from 'react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { createAwsClient } from '../../../../../../lib/aws/client-factory';
import { RequestError, type RequestFailure } from '../../../../../../lib/aws/request';
import { AreaRootContext } from '../../../area-root';
import { AreaFlash } from '../../../components/area-flash';
import { PageFlashContext } from '../../../components/page-flash';
import { useAreaFlash } from '../../../components/use-area-flash';
import {
  DELETE_SIGNING,
  deleteSigning,
  GET_SIGNING,
  LIST_SIGNING_PROFILES,
  PUT_SIGNING,
} from '../registry-signing-api';
import { RegistrySigningSection } from './registry-signing';

vi.mock('../../../../../../lib/aws/client-factory', () => ({ createAwsClient: vi.fn() }));

const endpoint = 'http://127.0.0.1:8313';
const registryId = '012345678901';
const profileArn = (name: string) => `arn:aws:signer:us-east-1:${registryId}:/signing-profiles/${name}`;
const profile = (name: string) => ({
  profileName: name,
  arn: profileArn(name),
  profileVersionArn: `${profileArn(name)}/0000000001`,
  platformId: 'Notation-OCI-SHA384-ECDSA',
  platformDisplayName: 'Notation for container registries',
  status: 'Active',
});
const first = profile('ProfileOne');
const second = profile('ProfileTwo');
const third = profile('ProfileThree');
const unlisted = profileArn('ProfileExternal');
const wildcard = (filter: string) => ({ filter, filterType: 'WILDCARD_MATCH' as const });
const rule = (signingProfileArn: string, ...filters: string[]): SigningRule => ({
  signingProfileArn,
  ...(filters.length === 0 ? {} : { repositoryFilters: filters.map(wildcard) }),
});
const stored = (...rules: SigningRule[]) => ({ registryId, signingConfiguration: { rules } });
const absent = (operation = GET_SIGNING) =>
  new RequestError({
    kind: 'other',
    operation,
    code: 'SigningConfigurationNotFoundException',
    message: 'The signing configuration does not exist.',
  });
const notImplemented = (operation: string) => new RequestError({ kind: 'not-implemented', operation });
const refused = (name: string, message: string) =>
  Object.assign(new Error(message), { name, $fault: 'client', $metadata: { httpStatusCode: 400 } });

type Command =
  | GetSigningConfigurationCommand
  | PutSigningConfigurationCommand
  | DeleteSigningConfigurationCommand
  | ListSigningProfilesCommand;
const read =
  vi.fn<(command: GetSigningConfigurationCommand, options: { abortSignal: AbortSignal }) => Promise<unknown>>();
const put = vi.fn<(command: PutSigningConfigurationCommand) => Promise<unknown>>();
const remove = vi.fn<(command: DeleteSigningConfigurationCommand) => Promise<unknown>>();
const list = vi.fn<(command: ListSigningProfilesCommand, options: { abortSignal: AbortSignal }) => Promise<unknown>>();

beforeEach(() => {
  read.mockReset().mockResolvedValue(stored());
  put.mockReset().mockResolvedValue({});
  remove.mockReset().mockResolvedValue({});
  list.mockReset().mockResolvedValue({ profiles: [first, second, third] });
  vi.mocked(createAwsClient).mockImplementation(
    () =>
      ({
        send(command: Command, options: { abortSignal: AbortSignal }) {
          if (command instanceof GetSigningConfigurationCommand) return read(command, options);
          if (command instanceof PutSigningConfigurationCommand) return put(command);
          if (command instanceof DeleteSigningConfigurationCommand) return remove(command);
          return list(command, options);
        },
      }) as unknown as ECRClient,
  );
});

afterEach(() => vi.unstubAllGlobals());

function mount() {
  const queryClient = new QueryClient();

  function Area() {
    const root = useRef<HTMLDivElement>(null);
    const flash = useAreaFlash('/aws/ecr/registry-settings', 0, true);
    return (
      <AreaRootContext.Provider value={root}>
        <div ref={root}>
          {flash.shown !== null && (
            <AreaFlash result={flash.shown} onDismiss={flash.dismiss} onAnnounce={flash.announce} />
          )}
          <PageFlashContext.Provider value={flash.pageFlash}>
            <RegistrySigningSection connection={{ engineOrigin: endpoint, result: undefined }} />
          </PageFlashContext.Provider>
        </div>
      </AreaRootContext.Provider>
    );
  }

  return render(
    <MemoryRouter>
      <QueryClientProvider client={queryClient}>
        <Area />
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

function button(name: string, scope: HTMLElement = document.body) {
  return within(scope).getByRole('button', { name });
}

function address(value: string | RegExp) {
  return (_: string, node: Element | null) => {
    if (!node?.classList.contains('aws-area-value-address')) return false;
    const text = node.textContent ?? '';
    return typeof value === 'string' ? text === value : value.test(text);
  };
}

const refresh = () => fireEvent.click(button('Refresh signing configuration'));
const modal = (name: string) => screen.findByRole('dialog', { name });
const editName = 'Edit signing configuration';
const createName = 'Create signing configuration';
const deleteName = 'Delete signing configuration';
const clearName = 'Clear all signing rules?';

async function openSave(mode: 'edit' | 'create' = 'edit') {
  const name = mode === 'edit' ? editName : createName;
  fireEvent.click(await screen.findByRole('button', { name }));
  return waitFor(() => {
    const dialog = screen.getByRole('dialog', { name });
    expect(save(dialog)).toBeInTheDocument();
    return dialog;
  });
}

async function openDelete() {
  fireEvent.click(await screen.findByRole('button', { name: deleteName }));
  return modal(`${deleteName}?`);
}

const save = (dialog: HTMLElement) => button('Save changes', dialog);
const add = (dialog: HTMLElement) => fireEvent.click(button('Add rule', dialog));
const confirmText = (dialog: HTMLElement, word: string) =>
  within(dialog).getByRole('textbox', { name: `To confirm, type ${word}.` });
const filter = (dialog: HTMLElement, index = 1, ruleIndex = 1) =>
  within(dialog).getByRole('textbox', { name: `Repository filter ${index} for rule ${ruleIndex}` });
const enter = (input: HTMLElement, value: string) => fireEvent.change(input, { target: { value } });

function picker(dialog: HTMLElement, index = 1) {
  const trigger = within(dialog).getByRole('button', { name: new RegExp(`Signing profile for rule ${index}\\b`) });
  const select = createWrapper(dialog)
    .findAllSelects()
    .find((candidate) => candidate.findTrigger().getElement() === trigger);
  if (select === undefined) throw new Error(`Missing signing profile field for rule ${index}`);
  return select;
}

type Picker = ReturnType<typeof picker>;
const openPicker = (field: Picker) => act(() => field.openDropdown());
const closePicker = (field: Picker) => act(() => field.closeDropdown());
const option = (field: Picker, arn: string) => field.findDropdown().findOptionByValue(arn)?.getElement();
const dropdown = (field: Picker) => field.findDropdown().getElement();

function required<T>(value: T | undefined): T {
  if (value === undefined) throw new Error('Expected a matching control');
  return value;
}

async function choose(dialog: HTMLElement, arn: string, index = 1) {
  const field = picker(dialog, index);
  openPicker(field);
  await waitFor(() => expect(option(field, arn)).toBeInTheDocument());
  act(() => field.selectOptionByValue(arn));
}

function deferred<T = unknown>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((finish, fail) => {
    resolve = finish;
    reject = fail;
  });
  return { promise, resolve, reject };
}

function escape(element: HTMLElement) {
  fireEvent.keyDown(button('Close dialog', element), { key: 'Escape', code: 'Escape', keyCode: 27 });
}

it('reads without inputs and distinguishes absence, saved empty and ordered repeated rules', async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
  const pending = deferred();
  read
    .mockReturnValueOnce(pending.promise)
    .mockResolvedValueOnce(stored())
    .mockResolvedValueOnce(stored(rule(first.arn, 'prod/*', 'test/*', 'prod/*'), rule(unlisted), rule(first.arn)));
  const { container } = mount();

  expect(screen.getByText('Loading signing configuration…')).toBeVisible();
  expect(createWrapper(container).findStatusIndicator()?.getElement()).toHaveTextContent(
    /^Loading signing configuration…$/,
  );
  expect(screen.queryByRole('button', { name: createName })).not.toBeInTheDocument();
  await act(async () => pending.reject(absent()));
  expect(await screen.findByText('No signing configuration')).toBeVisible();
  expect(button(createName)).toBeEnabled();
  expect(screen.queryByRole('button', { name: editName })).not.toBeInTheDocument();

  refresh();
  expect(await screen.findByText('No signing rules')).toBeVisible();
  expect(button(editName)).toBeEnabled();
  expect(button(deleteName)).toBeEnabled();
  refresh();
  expect(await screen.findByText(address(unlisted))).toBeVisible();
  expect(screen.getByText(registryId)).toBeVisible();
  expect(screen.getAllByText('No repository filters')).toHaveLength(2);
  const details = screen.getAllByRole('button', { name: 'Copy Signing profile ARN' });
  expect(screen.getAllByText(address(/^arn:aws:signer:/)).map((entry) => entry.textContent)).toEqual([
    first.arn,
    unlisted,
    first.arn,
  ]);
  expect(screen.getAllByRole('listitem').map((entry) => entry.textContent)).toEqual([
    'prod/* (WILDCARD_MATCH)',
    'test/* (WILDCARD_MATCH)',
    'prod/* (WILDCARD_MATCH)',
  ]);
  fireEvent.click(required(details[1]));
  expect(writeText).toHaveBeenCalledExactlyOnceWith(unlisted);
  fireEvent.click(button('Copy Registry ID'));
  expect(writeText).toHaveBeenNthCalledWith(2, registryId);
  expect(read.mock.calls.map(([command]) => command.input)).toEqual([{}, {}, {}]);
});

it.each(['create', 'edit'] as const)(
  'refreshes on %s and exposes changed existence with current actions',
  async (mode) => {
    if (mode === 'create') {
      read.mockRejectedValueOnce(absent()).mockResolvedValueOnce(stored(rule(second.arn)));
    } else {
      read.mockResolvedValueOnce(stored(rule(first.arn))).mockRejectedValueOnce(absent());
    }
    mount();
    fireEvent.click(await screen.findByRole('button', { name: mode === 'create' ? createName : editName }));
    if (mode === 'create') {
      expect(await screen.findByText(address(second.arn))).toBeVisible();
      expect(button(editName)).toBeEnabled();
      expect(button(deleteName)).toBeEnabled();
    } else {
      expect(await screen.findByText('No signing configuration')).toBeVisible();
      expect(button(createName)).toBeEnabled();
    }
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(read).toHaveBeenCalledTimes(2);
    expect(put).not.toHaveBeenCalled();
  },
);

it('loads a current ordered draft, retains an unlisted ARN and omits filters from unfiltered repeated rules', async () => {
  const fresh = stored(rule(unlisted, 'prod/*', 'prod/*'), rule(first.arn), rule(unlisted));
  read
    .mockResolvedValueOnce(stored(rule(third.arn)))
    .mockResolvedValueOnce(fresh)
    .mockResolvedValueOnce(fresh);
  list
    .mockResolvedValueOnce({ profiles: [first], nextToken: 'profile/+ token' })
    .mockResolvedValueOnce({ profiles: [second] });
  mount();
  const dialog = await openSave();
  expect(within(dialog).queryByText(address(third.arn))).not.toBeInTheDocument();
  expect(within(dialog).getAllByText(address(unlisted))).toHaveLength(2);
  expect(filter(dialog, 2)).toHaveValue('prod/*');
  expect(save(dialog)).toBeDisabled();
  expect(list).not.toHaveBeenCalled();

  enter(filter(dialog), 'temp/*');
  expect(save(dialog)).toBeEnabled();
  enter(filter(dialog), 'prod/*');
  expect(save(dialog)).toBeDisabled();

  const field = picker(dialog);
  openPicker(field);
  await waitFor(() => expect(option(field, first.arn)).toHaveTextContent('ProfileOne'));
  expect(option(field, first.arn)).toHaveTextContent(first.arn);
  expect(option(field, first.arn)).toHaveTextContent(first.platformId);
  expect(option(field, first.arn)).toHaveTextContent(first.platformDisplayName);
  expect(option(field, first.arn)).toHaveTextContent(first.status);
  fireEvent.click(button('Load more', dropdown(field)));
  await waitFor(() => expect(option(field, second.arn)).toBeInTheDocument());
  expect(within(dialog).getByText("Not in the emulator's list")).toBeVisible();
  expect(within(dropdown(field)).queryByRole('button', { name: 'Load more' })).not.toBeInTheDocument();
  expect(list.mock.calls.map(([command]) => command.input)).toEqual([
    { maxResults: 25 },
    { maxResults: 25, nextToken: 'profile/+ token' },
  ]);
  expect(createAwsClient).toHaveBeenCalledWith(SignerClient, { endpoint });
  closePicker(field);

  enter(filter(dialog, 2), 'test/*');
  fireEvent.click(save(dialog));
  await screen.findByText('Signing configuration saved.');
  expect(put.mock.calls[0]?.[0].input).toEqual({
    signingConfiguration: { rules: [rule(unlisted, 'prod/*', 'test/*'), rule(first.arn), rule(unlisted)] },
  });
});

it('replaces an unlisted profile using the unversioned ARN and preserves the draft after a refused filter', async () => {
  read.mockResolvedValue(stored(rule(unlisted, 'prod/*')));
  put.mockRejectedValueOnce(refused('InvalidParameterException', 'The repository filter was refused.'));
  mount();
  const dialog = await openSave();
  const field = picker(dialog);
  openPicker(field);
  expect(await within(dialog).findByText("Not in the emulator's list")).toBeVisible();
  act(() => field.selectOptionByValue(second.arn));
  expect(within(dialog).queryByText("Not in the emulator's list")).not.toBeInTheDocument();
  enter(filter(dialog), 'UPPER/*');
  fireEvent.click(save(dialog));
  expect(await within(dialog).findByText('Could not save signing configuration.')).toBeVisible();
  expect(within(dialog).getByText('InvalidParameterException')).toBeVisible();
  expect(within(dialog).getByText(/The repository filter was refused/)).toBeVisible();
  expect(filter(dialog)).toHaveValue('UPPER/*');
  expect(within(dialog).getByText(address(second.arn))).toBeVisible();
  expect(put.mock.calls[0]?.[0].input).toEqual({ signingConfiguration: { rules: [rule(second.arn, 'UPPER/*')] } });

  enter(filter(dialog), 'fixed/*');
  fireEvent.click(save(dialog));
  await screen.findByText('Signing configuration saved.');
  expect(put.mock.calls[1]?.[0].input).toEqual({ signingConfiguration: { rules: [rule(second.arn, 'fixed/*')] } });
});

it('labels a profile without a returned name with the full ARN in the list and selection', async () => {
  list.mockResolvedValueOnce({ profiles: [{ arn: first.arn, platformId: first.platformId, status: first.status }] });
  mount();
  const dialog = await openSave();
  add(dialog);
  const field = picker(dialog);
  openPicker(field);
  await waitFor(() => {
    expect(field.findDropdown().findOptionByValue(first.arn)?.findLabel().getElement().textContent).toBe(first.arn);
  });
  act(() => field.selectOptionByValue(first.arn));
  expect(field.findTrigger().getElement().textContent).toBe(first.arn);
});

it('sends a whitespace-only filter unchanged and keeps it after the emulator refuses it', async () => {
  read.mockResolvedValue(stored(rule(first.arn)));
  put.mockRejectedValueOnce(refused('InvalidParameterException', 'The repository filter was refused.'));
  mount();
  const dialog = await openSave();
  fireEvent.click(button('Add filter to rule 1', dialog));
  expect(save(dialog)).toBeDisabled();
  enter(filter(dialog), '   ');
  expect(save(dialog)).toBeEnabled();
  fireEvent.click(save(dialog));

  expect(await within(dialog).findByText('Could not save signing configuration.')).toBeVisible();
  expect(put.mock.calls[0]?.[0].input).toEqual({ signingConfiguration: { rules: [rule(first.arn, '   ')] } });
  expect(filter(dialog)).toHaveValue('   ');
});

it('caps the draft at ten rules, retains selections on middle removal and requires a profile and added filter text', async () => {
  read.mockRejectedValueOnce(absent()).mockRejectedValueOnce(absent());
  mount();
  const dialog = await openSave('create');
  for (let count = 0; count < 10; count += 1) add(dialog);
  expect(button('Add rule', dialog)).toBeDisabled();
  add(dialog);
  expect(within(dialog).getAllByRole('button', { name: /^Remove rule \d+$/ })).toHaveLength(10);
  expect(save(dialog)).toBeDisabled();
  for (let current = 10; current > 3; current -= 1) fireEvent.click(button(`Remove rule ${current}`, dialog));

  await choose(dialog, first.arn, 1);
  await choose(dialog, second.arn, 2);
  await choose(dialog, third.arn, 3);
  fireEvent.click(button('Remove rule 2', dialog));
  expect(picker(dialog, 1).findTrigger().getElement()).toHaveTextContent(first.profileName);
  expect(picker(dialog, 2).findTrigger().getElement()).toHaveTextContent(third.profileName);
  expect(save(dialog)).toBeEnabled();
  fireEvent.click(button('Add filter to rule 1', dialog));
  expect(filter(dialog)).toHaveValue('');
  expect(save(dialog)).toBeDisabled();
  expect(button('Remove filter 1 from rule 1', dialog)).toBeEnabled();
  fireEvent.click(button('Remove filter 1 from rule 1', dialog));
  expect(save(dialog)).toBeEnabled();

  read.mockResolvedValueOnce(stored(rule(first.arn), rule(third.arn)));
  fireEvent.click(save(dialog));
  await screen.findByText('Signing configuration saved.');
  expect(put.mock.calls[0]?.[0].input).toEqual({ signingConfiguration: { rules: [rule(first.arn), rule(third.arn)] } });
});

it('creates a saved empty configuration and distinguishes clearing from deletion', async () => {
  read
    .mockRejectedValueOnce(absent())
    .mockRejectedValueOnce(absent())
    .mockResolvedValueOnce(stored())
    .mockResolvedValueOnce(stored(rule(first.arn), rule(second.arn)))
    .mockResolvedValueOnce(stored())
    .mockRejectedValueOnce(absent());
  mount();

  const create = await openSave('create');
  expect(save(create)).toBeEnabled();
  fireEvent.click(save(create));
  await screen.findByRole('button', { name: editName });
  expect(await screen.findByText('No signing rules')).toBeVisible();
  expect(put.mock.calls[0]?.[0].input).toEqual({ signingConfiguration: { rules: [] } });

  const edit = await openSave();
  fireEvent.click(button('Remove rule 2', edit));
  fireEvent.click(button('Remove rule 1', edit));
  fireEvent.click(save(edit));
  let clear = await modal(clearName);
  expect(within(clear).getByText(/The signing configuration will remain/)).toBeVisible();
  enter(confirmText(clear, 'clear'), 'delete');
  expect(button('Clear rules', clear)).toBeDisabled();
  fireEvent.click(button('Keep editing', clear));
  expect(await within(await modal(editName)).findByText('No signing rules')).toBeVisible();
  expect(put).toHaveBeenCalledTimes(1);
  fireEvent.click(save(edit));
  clear = await modal(clearName);
  expect(confirmText(clear, 'clear')).toHaveValue('');
  enter(confirmText(clear, 'clear'), 'clear');
  fireEvent.click(button('Clear rules', clear));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(await screen.findByText('No signing rules')).toBeVisible();
  expect(put.mock.calls[1]?.[0].input).toEqual({ signingConfiguration: { rules: [] } });
  expect(remove).not.toHaveBeenCalled();

  const deletion = await openDelete();
  enter(confirmText(deletion, 'delete'), 'Delete');
  expect(button('Delete', deletion)).toBeDisabled();
  enter(confirmText(deletion, 'delete'), 'delete');
  fireEvent.click(button('Delete', deletion));
  expect(await screen.findByText('Signing configuration deleted.')).toBeVisible();
  expect(await screen.findByText('No signing configuration')).toBeVisible();
  expect(remove.mock.calls[0]?.[0].input).toEqual({});
});

it('announces a missing deletion with the returned reason and reloads', async () => {
  read.mockResolvedValueOnce(stored()).mockRejectedValueOnce(absent());
  remove.mockRejectedValueOnce(absent(DELETE_SIGNING));
  mount();
  const dialog = await openDelete();
  enter(confirmText(dialog, 'delete'), 'delete');
  fireEvent.click(button('Delete', dialog));
  expect(await screen.findByText('Signing configuration was not found.')).toBeVisible();
  expect(screen.getByText('The signing configuration does not exist.')).toBeVisible();
  expect(await screen.findByText('No signing configuration')).toBeVisible();
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(read).toHaveBeenCalledTimes(2);
});

it('returns the original missing failure from the delete request and uses no operation inputs', async () => {
  const error = absent(DELETE_SIGNING);
  remove.mockRejectedValueOnce(error);
  const signal = new AbortController().signal;
  const deletion = await deleteSigning(endpoint, signal);
  expect(deletion).toEqual({ kind: 'missing', failure: error.failure });
  if (deletion.kind === 'missing') expect(deletion.failure).toBe(error.failure);
  await expect(deleteSigning(endpoint, signal)).resolves.toEqual({ kind: 'deleted' });
  expect(remove.mock.calls.map(([command]) => command.input)).toEqual([{}, {}]);
});

const readFailures: [string, RequestFailure, string][] = [
  [
    'denied',
    { kind: 'access-denied', operation: GET_SIGNING, message: 'Denied for this session' },
    'Denied for this session',
  ],
  ['failed', { kind: 'other', operation: GET_SIGNING, code: 'ServerException', message: 'Try later' }, 'Try later'],
  [
    'engine unavailable',
    { kind: 'engine-did-not-answer', operation: GET_SIGNING },
    'Check that the EmuForge engine is running.',
  ],
  [
    'emulator unavailable',
    { kind: 'emulator-did-not-answer', operation: GET_SIGNING, message: 'Emulator timed out.' },
    'Check that the emulator is running and reachable from the engine.',
  ],
  [
    'session refusal resembling absence',
    {
      kind: 'other',
      operation: GET_SIGNING,
      code: 'SigningConfigurationNotFoundException',
      sessionRefused: true,
      message: 'Session refused',
    },
    'Session refused',
  ],
];

it.each(readFailures)('shows the %s read instead of absence and retries it', async (_, failure, message) => {
  read.mockRejectedValueOnce(new RequestError(failure)).mockResolvedValueOnce(stored());
  mount();
  expect(await screen.findByText(new RegExp(message))).toBeVisible();
  expect(screen.queryByRole('button', { name: createName })).not.toBeInTheDocument();
  fireEvent.click(button('Retry'));
  expect(await screen.findByText('No signing rules')).toBeVisible();
  expect(read).toHaveBeenCalledTimes(2);
});

it('names an unimplemented read and leaves its refresh unavailable', async () => {
  read.mockRejectedValueOnce(notImplemented(GET_SIGNING));
  mount();
  expect(await screen.findByText('Not implemented by the emulator')).toBeVisible();
  expect(screen.getByText(/The emulator answered 501 Not Implemented for GetSigningConfiguration/)).toBeVisible();
  expect(button('Refresh signing configuration')).toHaveAttribute('aria-disabled', 'true');
  expect(screen.queryByRole('button', { name: createName })).not.toBeInTheDocument();
});

it('replaces entry and refresh results and ignores a read from an earlier visit', async () => {
  const firstVisit = deferred();
  const superseded = deferred();
  read
    .mockReturnValueOnce(firstVisit.promise)
    .mockReturnValueOnce(superseded.promise)
    .mockResolvedValueOnce(stored(rule(second.arn)));
  const previous = mount();
  await waitFor(() => expect(read).toHaveBeenCalledTimes(1));
  previous.unmount();
  mount();
  await waitFor(() => expect(read).toHaveBeenCalledTimes(2));
  refresh();
  expect(await screen.findByText(address(second.arn))).toBeVisible();
  await act(async () => {
    superseded.resolve(stored(rule(first.arn)));
    firstVisit.resolve(stored(rule(third.arn)));
  });
  expect(read.mock.calls.slice(0, 2).every(([, { abortSignal }]) => abortSignal.aborted)).toBe(true);
  expect(screen.queryByText(address(first.arn))).not.toBeInTheDocument();
  expect(screen.queryByText(address(third.arn))).not.toBeInTheDocument();
  expect(screen.getByText(address(second.arn))).toBeVisible();
});

it('shows an independent editor read failure and retries from its new answer', async () => {
  read
    .mockResolvedValueOnce(stored(rule(first.arn)))
    .mockRejectedValueOnce(refused('ServerException', 'The editor read failed.'))
    .mockResolvedValueOnce(stored(rule(second.arn)));
  mount();
  fireEvent.click(await screen.findByRole('button', { name: editName }));
  const failed = await modal(editName);
  expect(await within(failed).findByText(/The editor read failed/)).toBeVisible();
  fireEvent.click(button('Retry', failed));
  await waitFor(() =>
    expect(within(screen.getByRole('dialog', { name: editName })).getByText(address(second.arn))).toBeVisible(),
  );
  expect(put).not.toHaveBeenCalled();
});

it.each(['save', 'delete'] as const)(
  'dismisses %s through Cancel, Close and Escape without writing',
  async (action) => {
    mount();
    const open = action === 'save' ? openSave : openDelete;
    for (const method of ['Cancel', 'Close dialog', 'Escape']) {
      const dialog = await open();
      if (action === 'save') add(dialog);
      else enter(confirmText(dialog, 'delete'), 'delete');
      if (method === 'Escape') escape(dialog);
      else fireEvent.click(button(method, dialog));
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    }
    expect(put).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
  },
);

it('restores focus to Edit after dismissing the freshly loaded editor', async () => {
  const current = deferred();
  read.mockResolvedValueOnce(stored()).mockReturnValueOnce(current.promise);
  mount();
  const opener = await screen.findByRole('button', { name: editName });
  opener.focus();
  fireEvent.click(opener);
  expect(await within(await modal(editName)).findByText('Loading signing configuration…')).toBeVisible();
  await act(async () => current.resolve(stored()));
  const dialog = await waitFor(() => {
    const editor = screen.getByRole('dialog', { name: editName });
    expect(save(editor)).toBeInTheDocument();
    return editor;
  });
  fireEvent.click(button('Cancel', dialog));
  await waitFor(() => expect(opener).toHaveFocus());
});

it.each([
  ['save', 'before'],
  ['save', 'after'],
  ['delete', 'before'],
  ['delete', 'failure'],
] as const)('locks pending %s and retains the flash when the reread settles %s', async (action, ordering) => {
  const old = deferred();
  const write = deferred();
  const reread = deferred();
  read.mockReturnValueOnce(old.promise).mockResolvedValueOnce(stored());
  if (action === 'save') {
    read.mockResolvedValueOnce(stored());
    put.mockReturnValueOnce(write.promise);
  } else {
    remove.mockReturnValueOnce(write.promise);
  }
  read.mockReturnValueOnce(reread.promise);
  mount();
  await waitFor(() => expect(read).toHaveBeenCalledTimes(1));
  refresh();
  const dialog = action === 'save' ? await openSave() : await openDelete();
  if (action === 'save') {
    add(dialog);
    await choose(dialog, second.arn);
  } else {
    enter(confirmText(dialog, 'delete'), 'delete');
  }
  const submit = action === 'save' ? save(dialog) : button('Delete', dialog);
  fireEvent.click(submit);
  await waitFor(() => expect(submit).toBeDisabled());
  fireEvent.click(submit);
  fireEvent.click(button('Cancel', dialog));
  fireEvent.click(button('Close dialog', dialog));
  escape(dialog);
  expect(dialog).toBeInTheDocument();
  expect(action === 'save' ? put : remove).toHaveBeenCalledTimes(1);
  await act(async () => write.resolve({}));
  const notice = action === 'save' ? 'Signing configuration saved.' : 'Signing configuration deleted.';
  expect(await screen.findByText(notice)).toBeVisible();
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(await screen.findByText('Loading signing configuration…')).toBeVisible();

  if (ordering === 'before') await act(async () => old.resolve(stored(rule(first.arn))));
  if (ordering === 'failure') {
    await act(async () => reread.reject(refused('ServerException', 'Refresh failed after the change.')));
    expect(await screen.findByText(/Refresh failed after the change/)).toBeVisible();
  } else {
    await act(async () => {
      if (action === 'save') reread.resolve(stored(rule(second.arn)));
      else reread.reject(absent());
    });
    expect(await screen.findByText(action === 'save' ? address(second.arn) : 'No signing configuration')).toBeVisible();
  }
  if (ordering !== 'before') await act(async () => old.resolve(stored(rule(first.arn))));
  expect(screen.getByText(notice)).toBeVisible();
  expect(screen.queryByText(address(first.arn))).not.toBeInTheDocument();
});

it.each(['save', 'delete'] as const)(
  'keeps the %s input after denial and leaves the named operation unavailable after 501',
  async (action) => {
    const operation = action === 'save' ? PUT_SIGNING : DELETE_SIGNING;
    const send = action === 'save' ? put : remove;
    send.mockRejectedValueOnce(refused('AccessDeniedException', 'Changes to this registry are denied.'));
    send.mockRejectedValueOnce(notImplemented(operation));
    mount();
    const dialog = action === 'save' ? await openSave() : await openDelete();
    if (action === 'save') {
      add(dialog);
      await choose(dialog, first.arn);
    } else {
      enter(confirmText(dialog, 'delete'), 'delete');
    }
    const submit = action === 'save' ? save(dialog) : button('Delete', dialog);
    fireEvent.click(submit);
    expect(await within(dialog).findByText('AccessDeniedException')).toBeVisible();
    expect(within(dialog).getByText(/Changes to this registry are denied/)).toBeVisible();
    expect(
      within(dialog).getByRole('group', {
        name: /Could not .* signing configuration.*Changes to this registry are denied/,
      }),
    ).toHaveFocus();
    if (action === 'save') expect(within(dialog).getByText(address(first.arn))).toBeVisible();
    else expect(confirmText(dialog, 'delete')).toHaveValue('delete');
    fireEvent.click(submit);
    expect(await within(dialog).findByText('Not implemented by the emulator')).toBeVisible();
    expect(within(dialog).getByText(new RegExp(operation))).toBeVisible();
    expect(within(dialog).getByRole('group', { name: /Not implemented by the emulator/ })).toHaveFocus();
    expect(submit).toBeDisabled();
    fireEvent.click(button('Cancel', dialog));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    const trigger = button(action === 'save' ? editName : deleteName);
    expect(trigger).toHaveAttribute('aria-disabled', 'true');
    expect(trigger).toHaveAccessibleDescription(new RegExp(operation));
    expect(send).toHaveBeenCalledTimes(2);
  },
);

it('refreshes picker options on reopen, retries only the failed page and leaves the selection intact', async () => {
  const old = deferred();
  read.mockResolvedValue(stored(rule(first.arn)));
  list
    .mockReturnValueOnce(old.promise)
    .mockResolvedValueOnce({ profiles: [] })
    .mockResolvedValueOnce({ profiles: [second], nextToken: 'next/new' })
    .mockRejectedValueOnce(refused('ServerException', 'The profile page failed.'))
    .mockResolvedValueOnce({ profiles: [third] });
  mount();
  const dialog = await openSave();
  const field = picker(dialog);
  openPicker(field);
  await waitFor(() => expect(list).toHaveBeenCalledTimes(1));
  closePicker(field);
  openPicker(field);
  await waitFor(() => expect(dropdown(field)).toHaveTextContent('No signing profiles available'));
  expect(list.mock.calls[0]?.[1].abortSignal.aborted).toBe(true);
  await act(async () => old.resolve({ profiles: [first] }));
  expect(option(field, first.arn)).toBeUndefined();

  closePicker(field);
  openPicker(field);
  await waitFor(() => expect(option(field, second.arn)).toBeVisible());
  fireEvent.click(button('Load more', dropdown(field)));
  expect(await within(dropdown(field)).findByText(/The profile page failed/)).toBeVisible();
  expect(within(dialog).getByText(address(first.arn))).toBeVisible();
  expect(option(field, second.arn)).toBeVisible();
  fireEvent.click(button('Retry', dropdown(field)));
  await waitFor(() => expect(option(field, third.arn)).toBeVisible());
  expect(list.mock.calls.map(([command]) => command.input)).toEqual([
    { maxResults: 25 },
    { maxResults: 25 },
    { maxResults: 25 },
    { maxResults: 25, nextToken: 'next/new' },
    { maxResults: 25, nextToken: 'next/new' },
  ]);
});

it('names an unimplemented profile list while retaining the existing selection', async () => {
  read.mockResolvedValue(stored(rule(first.arn)));
  list.mockRejectedValueOnce(notImplemented(LIST_SIGNING_PROFILES));
  mount();
  const dialog = await openSave();
  openPicker(picker(dialog));
  expect(await within(dialog).findByText('ListSigningProfiles is not implemented by the emulator.')).toBeVisible();
  expect(within(dialog).getByText(address(first.arn))).toBeVisible();
  expect(picker(dialog).findTrigger().getElement()).toBeDisabled();
});
