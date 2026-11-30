import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { RequestError, untilAborted, type RequestFailure } from '../../../../../../lib/aws/request';
import { AreaLayout } from '../../../area-layout';
import type { TokenPage } from '../../../components/use-token-listing';
import type { AreaConnection } from '../../../components/emulator-line';
import { creationDateText } from '../../../components/format-date';
import { describeUserPool, type PoolRead, type UserPool } from '../pool-api';
import {
  confirmUser,
  deleteUserAttributes,
  disableUser,
  enableUser,
  getUser,
  setUserPassword,
  updateUserAttributes,
  type User,
  type UserRead,
} from '../user-api';
import { deleteUser, listUsers, type UserRow } from '../users-api';

vi.mock('../pool-api', async (load) => ({
  ...(await load<typeof import('../pool-api')>()),
  describeUserPool: vi.fn(),
}));
vi.mock('../user-api', async (load) => ({
  ...(await load<typeof import('../user-api')>()),
  getUser: vi.fn(),
  setUserPassword: vi.fn(),
  confirmUser: vi.fn(),
  disableUser: vi.fn(),
  enableUser: vi.fn(),
  deleteUserAttributes: vi.fn(),
  updateUserAttributes: vi.fn(),
}));
vi.mock('../users-api', async (load) => ({
  ...(await load<typeof import('../users-api')>()),
  deleteUser: vi.fn(),
  listUsers: vi.fn(),
}));

const ENGINE = 'http://127.0.0.1:8419';
const EMULATOR = { port: 9419, endpoint: 'https://127.0.0.1:9419' };
const CONNECTED = { kind: 'connected', checkedAt: 0, emulator: EMULATOR } as const;
const POOL = 'us-east-1_abc123';
const describe_ = vi.mocked(describeUserPool);
const get = vi.mocked(getUser);
const setPassword = vi.mocked(setUserPassword);
const confirm = vi.mocked(confirmUser);
const disable = vi.mocked(disableUser);
const enable = vi.mocked(enableUser);
const removeAttributes = vi.mocked(deleteUserAttributes);
const updateAttributes = vi.mocked(updateUserAttributes);
const removeUser = vi.mocked(deleteUser);
const page = createWrapper();
const created = new Date('2026-11-29T01:02:03.000Z');
const changed = new Date('2026-11-29T04:05:06.000Z');
const pool: UserPool = {
  id: POOL,
  name: 'Orders pool',
  passwordPolicy: { minimumLength: 8 },
  usernameAttributes: [],
  aliasAttributes: [],
  autoVerifiedAttributes: [],
  tags: {},
  schema: [
    { name: 'sub', type: 'String', mutable: false, required: true },
    { name: 'email', type: 'String', mutable: true },
    { name: 'name', type: 'String', mutable: true },
    { name: 'nickname', type: 'String', mutable: true },
    { name: 'birthdate', type: 'String', mutable: false },
  ],
};
const carol: User = {
  username: 'carol',
  sub: 'abc-1',
  status: 'CONFIRMED',
  enabled: true,
  created,
  lastModified: changed,
  attributes: [
    { name: 'sub', value: 'abc-1' },
    { name: 'email', value: 'carol@example.com' },
    { name: 'name', value: 'Carol' },
    { name: 'nickname', value: 'cc' },
  ],
};
const found = (patch: Partial<User> = {}): UserRead => ({ kind: 'found', user: { ...carol, ...patch } });
const notFound: UserRead = { kind: 'not-found' };

beforeEach(() => {
  vi.stubGlobal('matchMedia', (media: string) => ({
    media,
    matches: false,
    onchange: null,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  describe_.mockReset().mockResolvedValue({ kind: 'found', pool } satisfies PoolRead);
  get.mockReset();
  for (const mock of [setPassword, confirm, disable, enable, removeAttributes, updateAttributes, removeUser]) {
    mock.mockReset().mockResolvedValue(undefined);
  }
  vi.mocked(listUsers).mockReset().mockResolvedValue({ items: [] });
});

afterEach(() => vi.unstubAllGlobals());

/** The area's layout counts a change of path as a route change, as Studio's router gives it. */
function CountedLayout({
  origin,
  result,
  onPageTitle,
}: {
  origin: string;
  result: AreaConnection['result'];
  onPageTitle: (title: string) => void;
}) {
  const { pathname } = useLocation();
  return (
    <AreaLayout
      connection={{ engineOrigin: ENGINE, result }}
      headerSelector="#studio-header"
      onContentTarget={vi.fn()}
      onPageTitle={onPageTitle}
      routeChanges={pathname === origin ? 0 : 1}
    />
  );
}

function openArea(username: string | null = 'carol', result: AreaConnection['result'] = CONNECTED, poolId = POOL) {
  const titles = vi.fn();
  const query = username === null ? '' : `?${new URLSearchParams({ username })}`;
  const origin = `/aws/cognito/user-pools/${poolId}/users/user`;
  const view = render(
    <MemoryRouter initialEntries={[`${origin}${query}`]}>
      <QueryClientProvider client={new QueryClient()}>
        <CountedLayout origin={origin} result={result} onPageTitle={titles} />
      </QueryClientProvider>
    </MemoryRouter>,
  );
  return { titles, view };
}

const heading = (name: string) =>
  waitFor(() => expect(page.findHeader()?.findHeadingText().getElement()).toHaveTextContent(name));
/** The user's page is drawn: its heading is also the loading state's, so its controls are waited for. */
async function loaded() {
  await heading('carol');
  await screen.findByRole('button', { name: 'Set password', hidden: true });
}
const flash = (type: 'success' | 'error' = 'success') =>
  page.findFlashbar()?.findItemsByType(type)[0]?.findContent()?.getElement().textContent;

/** A button of the page, not one in a dialog. */
function pageButton(name: string) {
  const found_ = screen
    .getAllByRole('button', { name, hidden: true })
    .find((candidate) => candidate.closest('[role="dialog"]') === null);
  if (!found_) throw new Error(`No page button ${name}`);
  return found_;
}
const hasButton = (name: string) =>
  screen
    .queryAllByRole('button', { name, hidden: true })
    .some((candidate) => candidate.closest('[role="dialog"]') === null);
const buttonWrapper = (name: string) => {
  const wrapper = page.findAllButtons().find((button) => {
    const label = button.getElement().getAttribute('aria-label') ?? button.findTextRegion()?.getElement().textContent;
    return label === name && button.getElement().closest('[role="dialog"]') === null;
  });
  if (!wrapper) throw new Error(`No page button ${name}`);
  return wrapper;
};

async function modal() {
  return waitFor(() => {
    const dialog = page.findModal();
    if (!dialog?.isVisible()) throw new Error('Dialog is missing');
    return dialog;
  });
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

describe("under the pool gate and the user's read", () => {
  it('shows "Loading user", then the user titled by its username with the notice word, its crumbs and its details', async () => {
    const pending = deferred<UserRead>();
    get.mockReturnValue(pending.promise);
    const { titles } = openArea();
    expect(await screen.findByText('Loading user')).toBeInTheDocument();
    await act(async () => pending.resolve(found()));
    await loaded();
    expect(titles).toHaveBeenCalledWith('carol');
    expect(get).toHaveBeenCalledExactlyOnceWith(ENGINE, POOL, 'carol', expect.any(AbortSignal));
    const crumbs = page.findBreadcrumbGroup()?.getElement();
    expect(crumbs).toHaveTextContent(`User pools${POOL}Userscarol`);
    expect(document.body).toHaveTextContent('StatusConfirmed');
    expect(document.body).toHaveTextContent(creationDateText(created));
    expect(document.body).toHaveTextContent(creationDateText(changed));
    expect(document.body).toHaveTextContent('abc-1');
    expect(screen.getByRole('button', { name: 'Copy Username' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Copy Sub' })).toBeInTheDocument();
    const table = page.findTable();
    expect(table?.findRows()).toHaveLength(4);
    [
      ['sub', 'abc-1'],
      ['email', 'carol@example.com'],
      ['name', 'Carol'],
      ['nickname', 'cc'],
    ].forEach(([name, value], index) => {
      expect(table?.findBodyCell(index + 1, 1)?.getElement()).toHaveTextContent(name ?? '');
      expect(table?.findBodyCell(index + 1, 2)?.getElement()).toHaveTextContent(value ?? '');
    });
  });

  it('describes the user by its email under the heading, and shows the status and enabled as indicators in the same words', async () => {
    get.mockResolvedValue(found({ status: 'CONFIRMED', enabled: false }));
    openArea();
    await loaded();
    const header = page.findHeader();
    expect(header?.findDescription()?.getElement()).toHaveTextContent('carol@example.com');
    expect(header?.findHeadingText().getElement()).toHaveTextContent('carol');
    const indicators = page.findAllStatusIndicators().map((indicator) => indicator.getElement().textContent);
    expect(indicators).toEqual(expect.arrayContaining(['Confirmed', 'Disabled']));
  });

  it('shows Force change password with the same indicator as the list: pending', async () => {
    get.mockResolvedValue(found({ status: 'FORCE_CHANGE_PASSWORD' }));
    openArea();
    await loaded();
    const indicator = page
      .findAllStatusIndicators()
      .find((candidate) => candidate.getElement().textContent === 'Force change password');
    expect(indicator?.getElement().className).toMatch(/status-pending/);
  });

  it('has no description for a user without an email', async () => {
    get.mockResolvedValue(found({ attributes: [{ name: 'name', value: 'Carol' }] }));
    openArea();
    await loaded();
    expect(page.findHeader()?.findDescription()).toBeNull();
  });

  it('is "User not found" with nothing sent for the user when the address has no username', async () => {
    openArea(null);
    expect((await screen.findAllByText('User not found')).length).toBeGreaterThan(0);
    expect(get).not.toHaveBeenCalled();
  });

  it('is "User not found" when the emulator does not hold the user', async () => {
    get.mockResolvedValue(notFound);
    openArea('nobody');
    expect((await screen.findAllByText('User not found')).length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: 'Set password' })).not.toBeInTheDocument();
  });

  it('is "User pool not found" for an id of no form, and reads neither the pool nor a user', async () => {
    openArea('carol', CONNECTED, 'not-an-id');
    expect((await screen.findAllByText('User pool not found')).length).toBeGreaterThan(0);
    expect(describe_).not.toHaveBeenCalled();
    expect(get).not.toHaveBeenCalled();
  });

  it('is "User pool not found" for a pool the emulator does not hold, and reads no user', async () => {
    describe_.mockResolvedValue({ kind: 'not-found' });
    openArea();
    expect((await screen.findAllByText('User pool not found')).length).toBeGreaterThan(0);
    expect(get).not.toHaveBeenCalled();
  });

  const unreachable = (reason: string): AreaConnection['result'] => ({
    kind: 'emulator-unreachable',
    checkedAt: 0,
    emulator: EMULATOR,
    reason,
    message: '',
  });

  const failures: [string, RequestFailure, AreaConnection['result'], string][] = [
    ['501', { kind: 'not-implemented', operation: 'AdminGetUser' }, CONNECTED, 'Not implemented by the emulator'],
    [
      'access denied',
      { kind: 'access-denied', operation: 'AdminGetUser', message: 'No.' },
      CONNECTED,
      'AdminGetUser was refused: No.',
    ],
    [
      'emulator not started',
      { kind: 'emulator-did-not-answer', operation: 'AdminGetUser', message: 'down' },
      unreachable('not_started'),
      'Not started on port 9419',
    ],
    [
      'emulator not answering',
      { kind: 'emulator-did-not-answer', operation: 'AdminGetUser', message: 'slow' },
      unreachable('timeout'),
      'Not answering at https://127.0.0.1:9419',
    ],
    [
      'engine not answering',
      { kind: 'engine-did-not-answer', operation: 'AdminGetUser' },
      { kind: 'engine-unreachable', checkedAt: 0, lastEmulatorPort: EMULATOR.port },
      `The EmuForge engine at ${ENGINE} is not answering`,
    ],
    [
      'another refusal',
      { kind: 'other', operation: 'AdminGetUser', code: 'InternalErrorException', message: 'boom' },
      CONNECTED,
      'InternalErrorException',
    ],
  ];

  it('names AdminGetUser when the emulator answers 501 to the read of the user', async () => {
    get.mockRejectedValueOnce(new RequestError({ kind: 'not-implemented', operation: 'AdminGetUser' }));
    openArea();
    await waitFor(() => expect(document.body).toHaveTextContent('Not implemented by the emulator'));
    expect(document.body).toHaveTextContent('AdminGetUser');
  });

  it.each(failures)('shows %s in the page\'s place, and "Retry" reads again', async (_, failure, connection, text) => {
    get.mockRejectedValueOnce(new RequestError(failure)).mockResolvedValueOnce(found());
    openArea('carol', connection);
    await waitFor(() => expect(document.body).toHaveTextContent(text));
    fireEvent.click(await screen.findByRole('button', { name: 'Retry' }));
    await loaded();
    expect(get).toHaveBeenCalledTimes(2);
  });
});

describe('"Confirm", "Disable" and "Enable"', () => {
  it('offers "Confirm" for an UNCONFIRMED user and sends AdminConfirmSignUp, says "User carol confirmed." and reads the user again', async () => {
    get.mockResolvedValueOnce(found({ status: 'UNCONFIRMED' })).mockResolvedValueOnce(found({ status: 'CONFIRMED' }));
    openArea();
    await loaded();
    expect(document.body).toHaveTextContent('Unconfirmed');
    expect(buttonWrapper('Confirm').isDisabled()).toBe(false);
    fireEvent.click(pageButton('Confirm'));
    await waitFor(() => expect(flash()).toBe('User carol confirmed.'));
    expect(confirm).toHaveBeenCalledExactlyOnceWith(ENGINE, POOL, 'carol', expect.any(AbortSignal));
    await waitFor(() => expect(document.body).toHaveTextContent('StatusConfirmed'));
    expect(get).toHaveBeenCalledTimes(2);
  });

  it.each(['CONFIRMED', 'FORCE_CHANGE_PASSWORD', 'RESET_REQUIRED'])(
    'has "Confirm" unavailable with its reason for %s',
    async (status) => {
      get.mockResolvedValue(found({ status }));
      openArea();
      await loaded();
      const confirmButton = buttonWrapper('Confirm');
      expect(confirmButton.isDisabled()).toBe(true);
      fireEvent.focus(confirmButton.getElement());
      await waitFor(() =>
        expect(document.body).toHaveTextContent(
          'Only a user that signed up and is not confirmed yet can be confirmed.',
        ),
      );
    },
  );

  it('has "Disable" for an enabled user and "Enable" for a disabled one, each followed by a read of the user', async () => {
    get
      .mockResolvedValueOnce(found())
      .mockResolvedValueOnce(found({ enabled: false }))
      .mockResolvedValueOnce(found());
    openArea();
    await loaded();
    expect(hasButton('Enable')).toBe(false);
    fireEvent.click(pageButton('Disable'));
    await waitFor(() => expect(flash()).toBe('User carol disabled.'));
    expect(disable).toHaveBeenCalledExactlyOnceWith(ENGINE, POOL, 'carol', expect.any(AbortSignal));
    await waitFor(() => expect(hasButton('Enable')).toBe(true));
    expect(hasButton('Disable')).toBe(false);
    expect(document.body).toHaveTextContent('Disabled');
    fireEvent.click(pageButton('Enable'));
    await waitFor(() => expect(flash()).toBe('User carol enabled.'));
    expect(enable).toHaveBeenCalledExactlyOnceWith(ENGINE, POOL, 'carol', expect.any(AbortSignal));
    await waitFor(() => expect(hasButton('Disable')).toBe(true));
  });

  it.each([
    ['AdminConfirmSignUp', 'Confirm', confirm, { status: 'UNCONFIRMED' }],
    ['AdminDisableUser', 'Disable', disable, {}],
    ['AdminEnableUser', 'Enable', enable, { enabled: false }],
  ] as const)(
    'shows a refusal of %s with the operation and the code, the page as it was',
    async (operation, name, mock, patch) => {
      get.mockResolvedValue(found(patch));
      mock.mockRejectedValueOnce(
        new RequestError({ kind: 'other', operation, code: 'InvalidParameterException', message: 'Refused.' }),
      );
      openArea();
      await loaded();
      fireEvent.click(pageButton(name));
      await waitFor(() => expect(document.body).toHaveTextContent(`${operation} failed`));
      expect(document.body).toHaveTextContent('InvalidParameterException');
      expect(flash()).toBeUndefined();
      expect(get).toHaveBeenCalledOnce();
      expect(buttonWrapper(name).isDisabled()).toBe(false);
    },
  );

  it.each([
    ['AdminConfirmSignUp', 'Confirm', confirm, { status: 'UNCONFIRMED' }],
    ['AdminDisableUser', 'Disable', disable, {}],
    ['AdminEnableUser', 'Enable', enable, { enabled: false }],
  ] as const)(
    '(501) %s: shows "Not implemented by the emulator" with it named, the control stays unavailable, no success shown',
    async (operation, name, mock, patch) => {
      get.mockResolvedValue(found(patch));
      mock.mockRejectedValueOnce(new RequestError({ kind: 'not-implemented', operation }));
      openArea();
      await loaded();
      fireEvent.click(pageButton(name));
      await waitFor(() => expect(document.body).toHaveTextContent('Not implemented by the emulator'));
      expect(document.body).toHaveTextContent(operation);
      expect(hasButton(name)).toBe(true);
      expect(buttonWrapper(name).isDisabled()).toBe(true);
      expect(flash()).toBeUndefined();
      expect(get).toHaveBeenCalledOnce();
    },
  );
});

describe('"Set password"', () => {
  it('sets the password, closes the dialog, says "Password of carol set." and shows the status the next read gives', async () => {
    get
      .mockResolvedValueOnce(found({ status: 'FORCE_CHANGE_PASSWORD' }))
      .mockResolvedValueOnce(found({ status: 'CONFIRMED' }));
    openArea();
    await loaded();
    fireEvent.click(pageButton('Set password'));
    const dialog = await modal();
    const field = dialog.findContent().findInput()?.findNativeInput().getElement() as HTMLElement;
    fireEvent.change(field, { target: { value: 'Correct-Horse-1' } });
    const action = dialog
      .findFooter()
      ?.findAllButtons()
      .find((button) => button.findTextRegion()?.getElement().textContent === 'Set password');
    fireEvent.click(action?.getElement() as HTMLElement);
    await waitFor(() => expect(page.findModal()).toBeNull());
    expect(setPassword).toHaveBeenCalledExactlyOnceWith(
      ENGINE,
      POOL,
      'carol',
      'Correct-Horse-1',
      true,
      expect.any(AbortSignal),
    );
    expect(flash()).toBe('Password of carol set.');
    await waitFor(() => expect(document.body).toHaveTextContent('StatusConfirmed'));
    expect(get).toHaveBeenCalledTimes(2);
  });

  it('(501) keeps the dialog open with the operation, and opened again it has its action disabled', async () => {
    get.mockResolvedValue(found());
    setPassword.mockRejectedValueOnce(new RequestError({ kind: 'not-implemented', operation: 'AdminSetUserPassword' }));
    openArea();
    await loaded();
    fireEvent.click(pageButton('Set password'));
    const dialog = await modal();
    fireEvent.change(dialog.findContent().findInput()?.findNativeInput().getElement() as HTMLElement, {
      target: { value: 'Correct-Horse-1' },
    });
    const buttons = () => page.findModal()?.findFooter()?.findAllButtons() ?? [];
    fireEvent.click(
      buttons()
        .find((button) => button.findTextRegion()?.getElement().textContent === 'Set password')
        ?.getElement() as HTMLElement,
    );
    await waitFor(() => expect(page.findModal()?.findContent().getElement()).toHaveTextContent('AdminSetUserPassword'));
    expect(flash()).toBeUndefined();
    expect(hasButton('Set password')).toBe(true);
    fireEvent.click(
      buttons()
        .find((button) => button.findTextRegion()?.getElement().textContent === 'Cancel')
        ?.getElement() as HTMLElement,
    );
    await waitFor(() => expect(page.findModal()).toBeNull());
    fireEvent.click(pageButton('Set password'));
    await modal();
    expect(
      buttons()
        .find((button) => button.findTextRegion()?.getElement().textContent === 'Set password')
        ?.isDisabled(),
    ).toBe(true);
    expect(page.findModal()?.findContent().getElement()).toHaveTextContent('AdminSetUserPassword');
  });
});

describe('"Edit attributes"', () => {
  async function openEdit() {
    fireEvent.click(pageButton('Edit attributes'));
    return modal();
  }
  const saveButton = () =>
    page
      .findModal()
      ?.findFooter()
      ?.findAllButtons()
      .find((button) => button.findTextRegion()?.getElement().textContent === 'Save');
  const valueOf = (attribute: string) =>
    page
      .findModal()
      ?.findContent()
      .findAllInputs()
      .find((input) => input.findNativeInput().getElement().getAttribute('aria-label') === `Value of ${attribute}`)
      ?.findNativeInput()
      .getElement() as HTMLElement;

  it('saves, closes the dialog, says "Attributes of carol saved." and shows what the next read gives', async () => {
    get.mockResolvedValueOnce(found()).mockResolvedValueOnce(
      found({
        attributes: [
          { name: 'sub', value: 'abc-1' },
          { name: 'email', value: 'carol@example.com' },
          { name: 'name', value: 'Caroline' },
        ],
      }),
    );
    openArea();
    await loaded();
    await openEdit();
    fireEvent.change(valueOf('name'), { target: { value: 'Caroline' } });
    fireEvent.click(
      document.querySelector<HTMLElement>('button[aria-label="Remove attribute nickname"]') as HTMLElement,
    );
    fireEvent.click(saveButton()?.getElement() as HTMLElement);
    await waitFor(() => expect(page.findModal()).toBeNull());
    expect(removeAttributes).toHaveBeenCalledExactlyOnceWith(
      ENGINE,
      POOL,
      'carol',
      ['nickname'],
      expect.any(AbortSignal),
    );
    expect(updateAttributes).toHaveBeenCalledExactlyOnceWith(
      ENGINE,
      POOL,
      'carol',
      [{ name: 'name', value: 'Caroline' }],
      expect.any(AbortSignal),
    );
    expect(flash()).toBe('Attributes of carol saved.');
    await waitFor(() => expect(document.body).toHaveTextContent('Caroline'));
    expect(document.body).not.toHaveTextContent('nickname');
  });

  it("keeps a half-way save in the area's flash as an error and the dialog open, and the page shows the read after it (the removed attribute gone)", async () => {
    updateAttributes.mockRejectedValueOnce(
      new RequestError({
        kind: 'other',
        operation: 'AdminUpdateUserAttributes',
        code: 'InvalidParameterException',
        message: 'Too long.',
      }),
    );
    get.mockResolvedValueOnce(found()).mockResolvedValueOnce(
      found({
        attributes: [
          { name: 'sub', value: 'abc-1' },
          { name: 'email', value: 'carol@example.com' },
          { name: 'name', value: 'Carol' },
        ],
      }),
    );
    openArea();
    await loaded();
    await openEdit();
    fireEvent.change(valueOf('name'), { target: { value: 'Caroline' } });
    fireEvent.click(
      document.querySelector<HTMLElement>('button[aria-label="Remove attribute nickname"]') as HTMLElement,
    );
    fireEvent.click(saveButton()?.getElement() as HTMLElement);
    const sentence =
      'The removals were saved. The added and changed attributes were not: AdminUpdateUserAttributes: Too long.';
    await waitFor(() => expect(flash('error')).toBe(sentence));
    expect(page.findModal()?.findContent().getElement()).toHaveTextContent(sentence);
    await waitFor(() => expect(get).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(page.findTable()?.getElement()).not.toHaveTextContent('nickname'));
    expect(page.findModal()?.isVisible()).toBe(true);
  });

  it.each(['before', 'after'] as const)(
    '(order) a half-way save whose read answers %s the flash is put, a read out before the save answering last, keeps the flash and shows the newest read; "User not found" keeps the flash too',
    async (when) => {
      const earlier = deferred<UserRead>();
      const later = deferred<UserRead>();
      updateAttributes.mockRejectedValueOnce(
        new RequestError({ kind: 'other', operation: 'AdminUpdateUserAttributes', code: 'X', message: 'Too long.' }),
      );
      const trimmed = found({
        attributes: [
          { name: 'sub', value: 'abc-1' },
          { name: 'name', value: 'Carol' },
        ],
      });
      get
        .mockResolvedValueOnce(found())
        .mockImplementationOnce((_endpoint, _pool, _name, signal) => untilAborted(earlier.promise, signal));
      if (when === 'before') get.mockResolvedValueOnce(trimmed);
      else get.mockImplementationOnce((_endpoint, _pool, _name, signal) => untilAborted(later.promise, signal));
      openArea();
      await loaded();
      fireEvent.click(buttonWrapper('Refresh').getElement());
      await waitFor(() => expect(get).toHaveBeenCalledTimes(2));
      await openEdit();
      fireEvent.change(valueOf('name'), { target: { value: 'Caroline' } });
      fireEvent.click(
        document.querySelector<HTMLElement>('button[aria-label="Remove attribute nickname"]') as HTMLElement,
      );
      fireEvent.click(saveButton()?.getElement() as HTMLElement);
      await waitFor(() => expect(get).toHaveBeenCalledTimes(3));
      if (when === 'after') await act(async () => later.resolve(trimmed));
      await waitFor(() => expect(page.findTable()?.getElement()).not.toHaveTextContent('nickname'));
      await act(async () => earlier.resolve(found()));
      expect(page.findTable()?.getElement()).not.toHaveTextContent('nickname');
      expect(flash('error')).toContain('The removals were saved.');
      expect(get).toHaveBeenCalledTimes(3);
    },
  );

  it('(order) a half-way save whose read answers "User not found" replaces the page and keeps the flash', async () => {
    updateAttributes.mockRejectedValueOnce(
      new RequestError({ kind: 'other', operation: 'AdminUpdateUserAttributes', code: 'X', message: 'Too long.' }),
    );
    get.mockResolvedValueOnce(found()).mockResolvedValueOnce(notFound);
    openArea();
    await loaded();
    await openEdit();
    fireEvent.change(valueOf('name'), { target: { value: 'Caroline' } });
    fireEvent.click(
      document.querySelector<HTMLElement>('button[aria-label="Remove attribute nickname"]') as HTMLElement,
    );
    fireEvent.click(saveButton()?.getElement() as HTMLElement);
    expect((await screen.findAllByText('User not found')).length).toBeGreaterThan(0);
    expect(page.findModal()).toBeNull();
    expect(flash('error')).toContain('The removals were saved.');
  });

  it('(501) AdminUpdateUserAttributes leaves the control on the page and shows no success', async () => {
    get.mockResolvedValue(found());
    updateAttributes.mockRejectedValueOnce(
      new RequestError({ kind: 'not-implemented', operation: 'AdminUpdateUserAttributes' }),
    );
    openArea();
    await loaded();
    await openEdit();
    fireEvent.change(valueOf('name'), { target: { value: 'Caroline' } });
    fireEvent.click(saveButton()?.getElement() as HTMLElement);
    await waitFor(() =>
      expect(page.findModal()?.findContent().getElement()).toHaveTextContent('Not implemented by the emulator'),
    );
    expect(flash()).toBeUndefined();
    expect(hasButton('Edit attributes')).toBe(true);
    expect(saveButton()?.isDisabled()).toBe(true);
  });
});

describe('after a change', () => {
  const changes: [string, () => Promise<void>, string, boolean][] = [
    [
      'confirm',
      async () => {
        fireEvent.click(pageButton('Confirm'));
      },
      'User carol confirmed.',
      true,
    ],
    [
      'disable',
      async () => {
        fireEvent.click(pageButton('Disable'));
      },
      'User carol disabled.',
      true,
    ],
    [
      'enable',
      async () => {
        fireEvent.click(pageButton('Enable'));
      },
      'User carol enabled.',
      false,
    ],
    [
      'set password',
      async () => {
        fireEvent.click(pageButton('Set password'));
        const dialog = await modal();
        fireEvent.change(dialog.findContent().findInput()?.findNativeInput().getElement() as HTMLElement, {
          target: { value: 'Correct-Horse-1' },
        });
        fireEvent.click(
          dialog
            .findFooter()
            ?.findAllButtons()
            .find((button) => button.findTextRegion()?.getElement().textContent === 'Set password')
            ?.getElement() as HTMLElement,
        );
      },
      'Password of carol set.',
      true,
    ],
    [
      'attributes',
      async () => {
        fireEvent.click(pageButton('Edit attributes'));
        const dialog = await modal();
        fireEvent.change(
          dialog
            .findContent()
            .findAllInputs()
            .find((input) => input.findNativeInput().getElement().getAttribute('aria-label') === 'Value of name')
            ?.findNativeInput()
            .getElement() as HTMLElement,
          { target: { value: 'Caroline' } },
        );
        fireEvent.click(
          dialog
            .findFooter()
            ?.findAllButtons()
            .find((button) => button.findTextRegion()?.getElement().textContent === 'Save')
            ?.getElement() as HTMLElement,
        );
      },
      'Attributes of carol saved.',
      true,
    ],
  ];

  it.each(changes)(
    '(order) %s: the read after it answering before or after the flash is put, with a read out before it answering last, keeps the flash and shows the newest read',
    async (_, change, message, enabled) => {
      for (const when of ['before', 'after'] as const) {
        get.mockReset();
        const earlier = deferred<UserRead>();
        const later = deferred<UserRead>();
        get
          .mockResolvedValueOnce(found({ status: 'UNCONFIRMED', enabled }))
          .mockImplementationOnce((_endpoint, _pool, _name, signal) => untilAborted(earlier.promise, signal));
        if (when === 'before') get.mockResolvedValueOnce(found({ status: 'CONFIRMED', enabled: true }));
        else get.mockImplementationOnce((_endpoint, _pool, _name, signal) => untilAborted(later.promise, signal));
        const { view } = openArea();
        await loaded();
        fireEvent.click(buttonWrapper('Refresh').getElement());
        await waitFor(() => expect(get).toHaveBeenCalledTimes(2));
        await change();
        await waitFor(() => expect(get).toHaveBeenCalledTimes(3));
        if (when === 'after') await act(async () => later.resolve(found({ status: 'CONFIRMED' })));
        await waitFor(() => expect(document.body).toHaveTextContent('StatusConfirmed'));
        await act(async () => earlier.resolve(found({ status: 'UNCONFIRMED', enabled })));
        expect(document.body).toHaveTextContent('StatusConfirmed');
        expect(flash()).toBe(message);
        expect(get).toHaveBeenCalledTimes(3);
        view.unmount();
      }
    },
  );

  it('shows "User not found" when the read after a change says so, and the change\'s flash stays', async () => {
    get.mockResolvedValueOnce(found({ status: 'UNCONFIRMED' })).mockResolvedValueOnce(notFound);
    openArea();
    await loaded();
    fireEvent.click(pageButton('Confirm'));
    expect((await screen.findAllByText('User not found')).length).toBeGreaterThan(0);
    expect(flash()).toBe('User carol confirmed.');
  });
});

describe('"Delete"', () => {
  async function confirmDelete() {
    fireEvent.click(pageButton('Delete'));
    const dialog = await modal();
    fireEvent.change(dialog.findContent().findInput()?.findNativeInput().getElement() as HTMLElement, {
      target: { value: 'delete' },
    });
    fireEvent.click(
      dialog
        .findFooter()
        ?.findAllButtons()
        .find((button) => button.findTextRegion()?.getElement().textContent === 'Delete')
        ?.getElement() as HTMLElement,
    );
  }

  it('names the user by its email in the dialog, as the list does', async () => {
    get.mockResolvedValue(found());
    openArea();
    await loaded();
    fireEvent.click(pageButton('Delete'));
    const dialog = await modal();
    expect(dialog.findContent().getElement()).toHaveTextContent('Email carol@example.com');
  });

  it.each(['answers', 'fails', 'not held'] as const)(
    'deletes the user and opens the pool\'s Users with "User carol deleted." in the area\'s flash, kept while the pool and the list read and the list %s',
    async (outcome) => {
      get.mockResolvedValue(found());
      const poolRead = deferred<PoolRead>();
      const listing = deferred<TokenPage<UserRow>>();
      openArea();
      await loaded();
      describe_.mockImplementationOnce((_endpoint, _pool, signal) => untilAborted(poolRead.promise, signal));
      vi.mocked(listUsers).mockImplementationOnce((_endpoint, _pool, _filter, _token, signal) =>
        untilAborted(listing.promise, signal),
      );
      await confirmDelete();
      expect(await screen.findByText('Loading user pool')).toBeInTheDocument();
      expect(removeUser).toHaveBeenCalledExactlyOnceWith(ENGINE, POOL, 'carol', expect.any(AbortSignal));
      expect(flash()).toBe('User carol deleted.');
      expect(get).toHaveBeenCalledOnce();
      if (outcome === 'not held') {
        await act(async () => poolRead.resolve({ kind: 'not-found' }));
        expect((await screen.findAllByText('User pool not found')).length).toBeGreaterThan(0);
        expect(flash()).toBe('User carol deleted.');
        return;
      }
      await act(async () => poolRead.resolve({ kind: 'found', pool }));
      await waitFor(() => expect(page.findTable()?.findLoadingText()?.getElement()).toHaveTextContent('Loading users'));
      expect(flash()).toBe('User carol deleted.');
      if (outcome === 'answers') {
        await act(async () => listing.resolve({ items: [] }));
        await waitFor(() => expect(page.findTable()?.findLoadingText()).toBeNull());
      } else {
        await act(async () =>
          listing.reject(new RequestError({ kind: 'access-denied', operation: 'ListUsers', message: 'No.' })),
        );
        await waitFor(() => expect(page.findTable()?.findEmptySlot()?.findButton()).not.toBeNull());
      }
      expect(flash()).toBe('User carol deleted.');
      expect(page.findHeader()?.findHeadingText().getElement()).toHaveTextContent('Users');
      expect(get).toHaveBeenCalledOnce();
    },
  );

  it('names the user by its user name, not its email, in the result of the pool\'s Users, which then shows "No users"', async () => {
    const sub = '0a1b2c3d-sub';
    get.mockResolvedValue(found({ username: sub }));
    openArea(sub);
    await screen.findByRole('button', { name: 'Set password', hidden: true });
    await confirmDelete();
    await waitFor(() => expect(page.findTable()?.findEmptySlot()?.getElement()).toHaveTextContent(/^No users/));
    expect(removeUser).toHaveBeenCalledExactlyOnceWith(ENGINE, POOL, sub, expect.any(AbortSignal));
    expect(page.findHeader()?.findHeadingText().getElement()).toHaveTextContent('Users');
    expect(flash()).toBe(`User ${sub} deleted.`);
    expect(flash()).not.toContain('carol@example.com');
  });

  it('(501) AdminDeleteUser keeps the dialog with it named and its action disabled, and so when opened again, sending nothing more', async () => {
    get.mockResolvedValue(found());
    removeUser.mockRejectedValueOnce(new RequestError({ kind: 'not-implemented', operation: 'AdminDeleteUser' }));
    openArea();
    await loaded();
    await confirmDelete();
    await waitFor(() =>
      expect(page.findModal()?.findContent().findAlert()?.getElement()).toHaveTextContent('AdminDeleteUser'),
    );
    expect(page.findModal()?.findContent().findAlert()?.findHeader()?.getElement()).toHaveTextContent(
      'Not implemented by the emulator',
    );
    const footer = () => page.findModal()?.findFooter()?.findAllButtons() ?? [];
    const named = (label: string) =>
      footer().find((button) => button.findTextRegion()?.getElement().textContent === label);
    expect(named('Delete')?.isDisabled()).toBe(true);
    expect(hasButton('Delete')).toBe(true);
    expect(flash()).toBeUndefined();
    fireEvent.click(named('Cancel')?.getElement() as HTMLElement);
    await waitFor(() => expect(page.findModal()).toBeNull());
    fireEvent.click(pageButton('Delete'));
    const again = await modal();
    expect(again.findContent().findAlert()?.getElement()).toHaveTextContent('AdminDeleteUser');
    fireEvent.change(again.findContent().findInput()?.findNativeInput().getElement() as HTMLElement, {
      target: { value: 'delete' },
    });
    expect(named('Delete')?.isDisabled()).toBe(true);
    fireEvent.click(named('Delete')?.getElement() as HTMLElement);
    await act(async () => undefined);
    expect(removeUser).toHaveBeenCalledOnce();
    expect(flash()).toBeUndefined();
  });
});
