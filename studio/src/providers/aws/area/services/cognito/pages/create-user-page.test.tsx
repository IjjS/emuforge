import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useRef } from 'react';
import { MemoryRouter, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { RequestError } from '../../../../../../lib/aws/request';
import { AreaLayout } from '../../../area-layout';
import { AreaRootContext } from '../../../area-root';
import { PageFlashContext, type PageFlash } from '../../../components/page-flash';
import { PageResourcesContext } from '../../../components/page-resources';
import { describeUserPool, type PoolRead, type UserPool } from '../pool-api';
import { getUser, type UserRead } from '../user-api';
import { createUser } from '../users-api';
import { CreateUserPage, NO_PASSWORD_SENTENCE, USERNAME_EXISTS_MESSAGE } from './create-user-page';

vi.mock('../pool-api', async (load) => ({
  ...(await load<typeof import('../pool-api')>()),
  describeUserPool: vi.fn(),
}));
vi.mock('../user-api', async (load) => ({
  ...(await load<typeof import('../user-api')>()),
  getUser: vi.fn(),
}));
vi.mock('../users-api', async (load) => ({
  ...(await load<typeof import('../users-api')>()),
  createUser: vi.fn(),
}));

const ENGINE = 'http://127.0.0.1:8417';
const CONNECTED = {
  kind: 'connected',
  checkedAt: 0,
  emulator: { port: 9417, endpoint: 'https://127.0.0.1:9417' },
} as const;
const POOL = 'us-east-1_abc123';
const CREATE_PATH = `/aws/cognito/user-pools/${POOL}/users/create`;
const describe_ = vi.mocked(describeUserPool);
const create = vi.mocked(createUser);
const get = vi.mocked(getUser);
const basePool: UserPool = {
  id: POOL,
  name: 'Orders pool',
  passwordPolicy: {
    minimumLength: 8,
    requireUppercase: true,
    requireLowercase: true,
    requireNumbers: true,
    requireSymbols: true,
  },
  usernameAttributes: [],
  aliasAttributes: [],
  autoVerifiedAttributes: [],
  caseSensitive: true,
  tags: {},
  schema: [
    { name: 'sub', type: 'String', required: true, mutable: false },
    { name: 'email', type: 'String', required: true, mutable: true },
    { name: 'name', type: 'String', required: false, mutable: true },
  ],
};
const found = (patch: Partial<UserPool> = {}): PoolRead => ({ kind: 'found', pool: { ...basePool, ...patch } });

beforeEach(() => {
  describe_.mockReset().mockResolvedValue(found());
  create.mockReset().mockResolvedValue('carol');
});

async function renderPage(poolId = POOL) {
  const resources = vi.fn();
  const handOver = vi.fn<PageFlash['handOver']>();
  function Area() {
    const root = useRef<HTMLDivElement>(null);
    const { pathname } = useLocation();
    return (
      <AreaRootContext.Provider value={root}>
        <div ref={root}>
          <div data-testid="path">{pathname}</div>
          <PageResourcesContext.Provider value={resources}>
            <PageFlashContext.Provider value={{ show: vi.fn(), handOver }}>
              {pathname === CREATE_PATH && (
                <CreateUserPage connection={{ engineOrigin: ENGINE, result: undefined }} params={{ pool_id: poolId }} />
              )}
            </PageFlashContext.Provider>
          </PageResourcesContext.Provider>
        </div>
      </AreaRootContext.Provider>
    );
  }
  const view = render(
    <MemoryRouter initialEntries={[CREATE_PATH]}>
      <QueryClientProvider client={new QueryClient()}>
        <Area />
      </QueryClientProvider>
    </MemoryRouter>,
  );
  return { ...view, resources, handOver };
}

const body = () => createWrapper(document.body);
function fieldOf(label: string) {
  const found = body()
    .findAllFormFields()
    .find((candidate) => candidate.findLabel()?.getElement().textContent === label);
  if (!found) throw new Error(`No field ${label}`);
  return found;
}
const inputOf = (label: string) => {
  const found = fieldOf(label).findControl()?.findInput()?.findNativeInput();
  if (!found) throw new Error(`No input ${label}`);
  return found;
};
const username = (label = 'Username') => inputOf(label).getElement();
const password = () => inputOf('Temporary password').getElement();
const usernameError = (label = 'Username') => fieldOf(label).findError()?.getElement().textContent;
const passwordError = () => fieldOf('Temporary password').findError()?.getElement().textContent;
const submit = () => screen.getByRole('button', { name: 'Create user' });
const cancel = () => screen.getByRole('button', { name: 'Cancel' });
const path = () => screen.getByTestId('path').textContent;
const ready = () => waitFor(() => expect(body().findForm()).not.toBeNull());
const editor = () => {
  const found = body().findAttributeEditor();
  if (!found) throw new Error('No attribute editor');
  return found;
};
const rowField = (row: number, column: number) => {
  const found = editor().findRow(row)?.findField(column);
  if (!found) throw new Error(`No field ${String(column)} in row ${String(row)}`);
  return found;
};
const rowValue = (row: number) => {
  const found = rowField(row, 2).findControl()?.findInput()?.findNativeInput();
  if (!found) throw new Error(`No value in row ${String(row)}`);
  return found.getElement();
};

function addAttribute(name: string, value: string) {
  fireEvent.click(editor().findAddButton().getElement());
  const row = editor().findRows().length;
  const select = rowField(row, 1).findControl()?.findSelect();
  if (!select) throw new Error('No attribute choice');
  select.openDropdown();
  select.selectOptionByValue(name);
  fireEvent.change(rowValue(row), { target: { value } });
}

describe('under the pool gate', () => {
  it('shows "Loading user pool", then the form', async () => {
    await renderPage();
    expect(screen.getByText('Loading user pool')).toBeInTheDocument();
    await ready();
    expect(username()).toBeInTheDocument();
  });

  it('shows "User pool not found" for a pool the emulator does not hold, and no form', async () => {
    describe_.mockResolvedValue({ kind: 'not-found' });
    await renderPage();
    expect((await screen.findAllByText('User pool not found')).length).toBeGreaterThan(0);
    expect(body().findForm()).toBeNull();
  });

  it('shows "User pool not found" for an id of no form and sends nothing', async () => {
    await renderPage('nope');
    expect((await screen.findAllByText('User pool not found')).length).toBeGreaterThan(0);
    expect(describe_).not.toHaveBeenCalled();
  });

  it('shows the pool read\'s failure with the operation, and "Retry" reads it again', async () => {
    describe_
      .mockRejectedValueOnce(new RequestError({ kind: 'not-implemented', operation: 'DescribeUserPool' }))
      .mockResolvedValue(found());
    await renderPage();
    expect(await screen.findByText('Not implemented by the emulator')).toBeInTheDocument();
    expect(body().findForm()).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await ready();
    expect(describe_).toHaveBeenCalledTimes(2);
  });
});

describe('opened', () => {
  it('has the title, the notice word, the username field of a username pool, the policy and a masked password with a show control', async () => {
    const { resources } = await renderPage();
    await ready();
    expect(resources).toHaveBeenCalledWith({ word: 'users' });
    expect(username()).toBeInTheDocument();
    expect(fieldOf('Username').findConstraint()?.getElement()).toHaveTextContent('1 to 128 characters. No spaces.');
    expect(fieldOf('Temporary password').findConstraint()?.getElement()).toHaveTextContent(
      'Minimum length 8. Requires upper case letters, lower case letters, numbers, symbols.',
    );
    expect(fieldOf('Temporary password').findDescription()?.getElement().textContent).toBe(NO_PASSWORD_SENTENCE);
    expect(NO_PASSWORD_SENTENCE).toBe('Without a password the user cannot sign in until you set one.');
    expect(password()).toHaveAttribute('type', 'password');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Show password' }));
    expect(password()).toHaveAttribute('type', 'text');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Show password' }));
    expect(password()).toHaveAttribute('type', 'password');
  });

  it.each([
    [['email'], 'Email address', /sign in with an email address\./],
    [['phone_number'], 'Phone number', /sign in with a phone number\./],
    [['email', 'phone_number'], 'Email address or phone number', /an email address or a phone number\./],
  ])('follows a pool that signs in by %j', async (attributes, label, sentence) => {
    describe_.mockResolvedValue(found({ usernameAttributes: attributes }));
    await renderPage();
    await ready();
    expect(username(label)).toBeInTheDocument();
    expect(fieldOf(label).findConstraint()?.getElement().textContent).toMatch(sentence);
  });

  it('adds the lower case sentence for a pool that is not case sensitive', async () => {
    describe_.mockResolvedValue(found({ caseSensitive: false }));
    await renderPage();
    await ready();
    expect(fieldOf('Username').findConstraint()?.getElement()).toHaveTextContent(
      'This pool stores usernames in lower case.',
    );
  });
});

describe("the form's own rules", () => {
  it.each([
    ['an empty username', async () => undefined, () => expect(usernameError()).toBe('Enter a username.')],
    [
      'a username with a space',
      async () => fireEvent.change(username(), { target: { value: 'a b' } }),
      () => expect(usernameError()).toMatch(/cannot hold a space/),
    ],
    [
      'an attribute row without a value',
      async () => {
        fireEvent.change(username(), { target: { value: 'carol' } });
        addAttribute('name', '');
      },
      () => {
        expect(rowField(1, 2).findError()?.getElement().textContent).toBe('Enter a value for name.');
        expect(rowField(1, 1).findError()).toBeNull();
        expect(usernameError()).toBeUndefined();
      },
    ],
  ])('shows the message at its field and sends nothing for %s', async (_, prepare, expectMessage) => {
    await renderPage();
    await ready();
    await prepare();
    fireEvent.click(submit());
    await waitFor(expectMessage);
    expect(create).not.toHaveBeenCalled();
  });
});

describe('creating', () => {
  it('sends the username as typed, the password and the rows, and hands over to the user the answer names, with the flash', async () => {
    create.mockResolvedValue('Carol-sub-1');
    const { handOver } = await renderPage();
    await ready();
    fireEvent.change(username(), { target: { value: 'Carol' } });
    fireEvent.change(password(), { target: { value: 'Aa1!aaaa' } });
    addAttribute('email', 'c@example.com');
    fireEvent.click(submit());
    await waitFor(() => expect(handOver).toHaveBeenCalledOnce());
    expect(create).toHaveBeenCalledExactlyOnceWith(
      ENGINE,
      POOL,
      {
        username: 'Carol',
        temporaryPassword: 'Aa1!aaaa',
        attributes: [{ name: 'email', value: 'c@example.com' }],
      },
      expect.any(AbortSignal),
    );
    const [to, items] = handOver.mock.calls[0] ?? [];
    expect(to).toBe(`/aws/cognito/user-pools/${POOL}/users/user?username=Carol-sub-1`);
    const { container } = render(<>{items?.[0].content}</>);
    expect(items?.[0].type).toBe('success');
    expect(container).toHaveTextContent('User Carol-sub-1 created.');
  });

  it('in a pool that signs in by email asks for an "Email address" and opens the page of the user name the answer gave, not of the email typed', async () => {
    describe_.mockResolvedValue(found({ usernameAttributes: ['email'] }));
    create.mockResolvedValue('0a1b2c3d-sub');
    const { handOver } = await renderPage();
    await ready();
    expect(fieldOf('Email address')).toBeDefined();
    fireEvent.change(username('Email address'), { target: { value: 'e@example.com' } });
    fireEvent.click(submit());
    await waitFor(() => expect(handOver).toHaveBeenCalledOnce());
    expect(create).toHaveBeenCalledExactlyOnceWith(
      ENGINE,
      POOL,
      { username: 'e@example.com', attributes: [] },
      expect.any(AbortSignal),
    );
    const [to, items] = handOver.mock.calls[0] ?? [];
    expect(to).toBe(`/aws/cognito/user-pools/${POOL}/users/user?username=0a1b2c3d-sub`);
    expect(to).not.toContain('example.com');
    const { container } = render(<>{items?.[0].content}</>);
    expect(container).toHaveTextContent('User 0a1b2c3d-sub created.');
    expect(container).not.toHaveTextContent('e@example.com');
  });

  it('sends no password and no rows when there are none', async () => {
    await renderPage();
    await ready();
    fireEvent.change(username(), { target: { value: 'carol' } });
    fireEvent.click(submit());
    await waitFor(() => expect(create).toHaveBeenCalledOnce());
    expect(create).toHaveBeenCalledWith(ENGINE, POOL, { username: 'carol', attributes: [] }, expect.any(AbortSignal));
  });
});

describe('the hand-over, through the area', () => {
  const area = createWrapper();
  const carol = {
    username: 'Carol-sub-1',
    sub: 'abc-1',
    status: 'FORCE_CHANGE_PASSWORD',
    enabled: true,
    attributes: [{ name: 'sub', value: 'abc-1' }],
  };

  function deferred<T>() {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>((done) => {
      resolve = done;
    });
    return { promise, resolve };
  }

  beforeEach(() => {
    vi.stubGlobal('matchMedia', (media: string) => ({
      media,
      matches: false,
      onchange: null,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
  });

  afterEach(() => vi.unstubAllGlobals());

  const flash = () => area.findFlashbar()?.findItemsByType('success')[0]?.findContent()?.getElement().textContent;

  // The new user's page reads the user only once the pool has answered (the pool gate), so the two reads can only
  // answer in that order; the flash must hold while each is out and after the user's read answers either way.
  it.each([
    ['found', { kind: 'found', user: carol } as UserRead, 'Set password'],
    ['not found', { kind: 'not-found' } as UserRead, 'User not found'],
  ] as const)(
    'keeps "User {username} created." in the area flash while the new user page reads the pool and the user, and the user is %s',
    async (_, answer, shown) => {
      const pool = deferred<PoolRead>();
      const user = deferred<UserRead>();
      create.mockResolvedValue('Carol-sub-1');
      describe_.mockReset().mockResolvedValueOnce(found()).mockReturnValueOnce(pool.promise);
      get.mockReset().mockReturnValue(user.promise);
      // Studio counts the route changes the area's flash is kept by: one when the path has changed to the user's.
      function Frame() {
        const { pathname } = useLocation();
        return (
          <AreaLayout
            connection={{ engineOrigin: ENGINE, result: CONNECTED }}
            headerSelector="#studio-header"
            onContentTarget={vi.fn()}
            onPageTitle={vi.fn()}
            routeChanges={pathname === CREATE_PATH ? 0 : 1}
          />
        );
      }
      render(
        <MemoryRouter initialEntries={[CREATE_PATH]}>
          <QueryClientProvider client={new QueryClient()}>
            <Frame />
          </QueryClientProvider>
        </MemoryRouter>,
      );
      await ready();
      fireEvent.change(username(), { target: { value: 'Carol' } });
      fireEvent.click(submit());
      await waitFor(() => expect(describe_).toHaveBeenCalledTimes(2));
      expect(get).not.toHaveBeenCalled();
      await waitFor(() => expect(flash()).toBe('User Carol-sub-1 created.'));
      await act(async () => pool.resolve(found()));
      await waitFor(() => expect(get).toHaveBeenCalledOnce());
      expect(get).toHaveBeenCalledWith(ENGINE, POOL, 'Carol-sub-1', expect.any(AbortSignal));
      expect(flash()).toBe('User Carol-sub-1 created.');
      await act(async () => user.resolve(answer));
      await screen.findAllByText(shown, { exact: false });
      expect(flash()).toBe('User Carol-sub-1 created.');
    },
  );
});

describe('a refusal', () => {
  const refuse = (code: string, message: string, operation = 'AdminCreateUser') =>
    create.mockRejectedValue(new RequestError({ kind: 'other', operation, code, message }));

  /** The refusal has been answered and drawn: the call was made and the page has had a turn since. */
  async function answered() {
    await waitFor(() => expect(create).toHaveBeenCalledOnce());
    await act(async () => {
      await new Promise((done) => setTimeout(done, 0));
    });
  }

  async function fillAndSubmit(label = 'Username') {
    await renderPage();
    await ready();
    fireEvent.change(username(label), { target: { value: 'carol' } });
    fireEvent.change(password(), { target: { value: 'secret' } });
    addAttribute('name', 'Carol');
    fireEvent.click(submit());
    await answered();
  }

  function keptEverything(label = 'Username') {
    expect(username(label)).toHaveValue('carol');
    expect(password()).toHaveValue('secret');
    expect(rowValue(1)).toHaveValue('Carol');
  }

  it('says at the username field that the username exists, every field kept', async () => {
    refuse('UsernameExistsException', 'User account already exists');
    await fillAndSubmit();
    expect(usernameError()).toBe(USERNAME_EXISTS_MESSAGE);
    expect(passwordError()).toBeUndefined();
    keptEverything();
    expect(body().findAlert()).toBeNull();
  });

  it("shows the emulator's reason at the password field when the password is refused, no error at the username", async () => {
    refuse('InvalidPasswordException', 'Password not long enough');
    await fillAndSubmit();
    expect(passwordError()).toBe('Password not long enough');
    expect(usernameError()).toBeUndefined();
    keptEverything();
    expect(body().findAlert()).toBeNull();
  });

  it("shows another refusal as the form's error with the operation and the reason, at no field", async () => {
    refuse('InternalErrorException', 'Could not create.');
    await fillAndSubmit();
    expect(body().findAlert()).not.toBeNull();
    const alert = body().findAlert()?.getElement();
    expect(alert).toHaveTextContent('AdminCreateUser failed');
    expect(alert).toHaveTextContent('InternalErrorException: Could not create.');
    expect(usernameError()).toBeUndefined();
    expect(passwordError()).toBeUndefined();
    keptEverything();
  });

  it.each([
    [['email'], 'Email address', 'Username should be an email.'],
    [['phone_number'], 'Phone number', 'Username should be a phone number.'],
    [
      ['email', 'phone_number'],
      'Email address or phone number',
      'Username should be either an email or a phone number.',
    ],
  ])(
    "shows the username's refusal of a pool that signs in by %j at the username field only",
    async (attributes, label, message) => {
      describe_.mockResolvedValue(found({ usernameAttributes: attributes }));
      refuse('InvalidParameterException', message);
      await fillAndSubmit(label);
      expect(usernameError(label)).toBe(message);
      expect(passwordError()).toBeUndefined();
      expect(body().findAlert()).toBeNull();
      keptEverything(label);
    },
  );

  it("shows a refused attribute as the form's error, not at the username field", async () => {
    describe_.mockResolvedValue(found({ usernameAttributes: ['phone_number'] }));
    refuse('InvalidParameterException', 'Invalid phone number format.');
    await fillAndSubmit('Phone number');
    expect(body().findAlert()).not.toBeNull();
    expect(body().findAlert()?.getElement()).toHaveTextContent('Invalid phone number format.');
    expect(usernameError('Phone number')).toBeUndefined();
    expect(passwordError()).toBeUndefined();
    keptEverything('Phone number');
  });
});

it('(501) keeps the form with AdminCreateUser named and its action disabled, nothing sent again', async () => {
  create.mockRejectedValue(new RequestError({ kind: 'not-implemented', operation: 'AdminCreateUser' }));
  const { handOver } = await renderPage();
  await ready();
  fireEvent.change(username(), { target: { value: 'carol' } });
  fireEvent.click(submit());
  await waitFor(() => expect(body().findAlert()).not.toBeNull());
  const alert = body().findAlert()?.getElement();
  expect(alert).toHaveTextContent('Not implemented by the emulator');
  expect(alert).toHaveTextContent('AdminCreateUser');
  expect(username()).toHaveValue('carol');
  expect(submit()).toBeDisabled();
  fireEvent.submit(username());
  expect(create).toHaveBeenCalledOnce();
  expect(handOver).not.toHaveBeenCalled();
});

describe('"Cancel"', () => {
  it('asks to discard what was entered, and leaves for S5 on "Discard"', async () => {
    await renderPage();
    await ready();
    fireEvent.change(username(), { target: { value: 'carol' } });
    fireEvent.click(cancel());
    await waitFor(() => expect(body().findModal()?.isVisible()).toBe(true));
    expect(body().findModal()?.getElement()).toHaveTextContent('Discard');
    fireEvent.click(screen.getByRole('button', { name: 'Keep editing' }));
    await waitFor(() => expect(body().findModal()).toBeNull());
    expect(username()).toHaveValue('carol');
    fireEvent.click(cancel());
    fireEvent.click(await screen.findByRole('button', { name: 'Discard' }));
    await waitFor(() => expect(path()).toBe(`/aws/cognito/user-pools/${POOL}/users`));
  });

  it('goes to S5 at once when nothing was entered', async () => {
    await renderPage();
    await ready();
    fireEvent.click(cancel());
    await waitFor(() => expect(path()).toBe(`/aws/cognito/user-pools/${POOL}/users`));
    expect(body().findModal()).toBeNull();
  });
});
