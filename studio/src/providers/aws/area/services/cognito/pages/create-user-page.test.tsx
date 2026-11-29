import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useRef } from 'react';
import { MemoryRouter, useLocation } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { RequestError } from '../../../../../../lib/aws/request';
import { AreaRootContext } from '../../../area-root';
import { PageFlashContext, type PageFlash } from '../../../components/page-flash';
import { PageResourcesContext } from '../../../components/page-resources';
import { describeUserPool, type PoolRead, type UserPool } from '../pool-api';
import { createUser } from '../users-api';
import { CreateUserPage, NO_PASSWORD_SENTENCE, USERNAME_EXISTS_MESSAGE } from './create-user-page';

vi.mock('../pool-api', async (load) => ({
  ...(await load<typeof import('../pool-api')>()),
  describeUserPool: vi.fn(),
}));
vi.mock('../users-api', async (load) => ({
  ...(await load<typeof import('../users-api')>()),
  createUser: vi.fn(),
}));

const ENGINE = 'http://127.0.0.1:8417';
const POOL = 'us-east-1_abc123';
const CREATE_PATH = `/aws/cognito/user-pools/${POOL}/users/create`;
const describe_ = vi.mocked(describeUserPool);
const create = vi.mocked(createUser);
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

const username = (label = 'Username') => screen.getByRole('textbox', { name: new RegExp(label) });
const password = () => screen.getByLabelText(/Temporary password/);
const submit = () => screen.getByRole('button', { name: 'Create user' });
const cancel = () => screen.getByRole('button', { name: 'Cancel' });
const path = () => screen.getByTestId('path').textContent;
const ready = () => screen.findByRole('heading', { level: 1, name: 'Create user' });

async function addAttribute(name: string, value: string) {
  fireEvent.click(screen.getByRole('button', { name: 'Add attribute' }));
  const select = createWrapper(document.body).findAllSelects().at(-1);
  select?.openDropdown();
  select?.selectOptionByValue(name);
  const inputs = screen.getAllByRole('textbox', { name: /^Value/ });
  const input = inputs[inputs.length - 1];
  if (input === undefined) throw new Error('No value field');
  fireEvent.change(input, { target: { value } });
}

describe('under the pool gate', () => {
  it('shows "Loading user pool", then the form; "User pool not found" for a pool gone or an id of no form, nothing else', async () => {
    await renderPage();
    expect(screen.getByText('Loading user pool')).toBeInTheDocument();
    await ready();
    describe_.mockResolvedValue({ kind: 'not-found' });
    const gone = await renderPage();
    expect((await screen.findAllByText('User pool not found')).length).toBeGreaterThan(0);
    gone.unmount();
    describe_.mockClear();
    await renderPage('nope');
    expect((await screen.findAllByText('User pool not found')).length).toBeGreaterThan(0);
    expect(describe_).not.toHaveBeenCalled();
  });
});

describe('opened', () => {
  it('has the title, the notice word, the username field of a username pool, the policy and a masked password with a show control', async () => {
    const { resources } = await renderPage();
    await ready();
    expect(resources).toHaveBeenCalledWith({ word: 'users' });
    expect(username()).toBeInTheDocument();
    expect(screen.getByText('1 to 128 characters. No spaces.')).toBeInTheDocument();
    expect(
      screen.getByText('Minimum length 8. Requires upper case letters, lower case letters, numbers, symbols.'),
    ).toBeInTheDocument();
    expect(screen.getByText(NO_PASSWORD_SENTENCE)).toBe(
      screen.getByText('Without a password the user cannot sign in until you set one.'),
    );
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
    expect(screen.getByRole('textbox', { name: new RegExp(`^${label}`) })).toBeInTheDocument();
    expect(screen.getByText(sentence)).toBeInTheDocument();
  });

  it('adds the lower case sentence for a pool that is not case sensitive', async () => {
    describe_.mockResolvedValue(found({ caseSensitive: false }));
    await renderPage();
    await ready();
    expect(screen.getByText('This pool stores usernames in lower case.')).toBeInTheDocument();
  });
});

describe("the form's own rules", () => {
  it.each([
    ['an empty username', async () => undefined, 'Enter a username.'],
    [
      'a username with a space',
      async () => fireEvent.change(username(), { target: { value: 'a b' } }),
      /cannot hold a space/,
    ],
    [
      'an attribute row without a value',
      async () => {
        fireEvent.change(username(), { target: { value: 'carol' } });
        await addAttribute('name', '');
      },
      'Enter a value for name.',
    ],
  ])('shows the message and sends nothing for %s', async (_, prepare, message) => {
    await renderPage();
    await ready();
    await prepare();
    fireEvent.click(submit());
    expect(await screen.findByText(message)).toBeInTheDocument();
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
    await addAttribute('email', 'c@example.com');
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

  it('sends no password and no rows when there are none', async () => {
    await renderPage();
    await ready();
    fireEvent.change(username(), { target: { value: 'carol' } });
    fireEvent.click(submit());
    await waitFor(() => expect(create).toHaveBeenCalledOnce());
    expect(create).toHaveBeenCalledWith(ENGINE, POOL, { username: 'carol', attributes: [] }, expect.any(AbortSignal));
  });
});

describe('a refusal', () => {
  const refuse = (code: string, message: string, operation = 'AdminCreateUser') =>
    create.mockRejectedValue(new RequestError({ kind: 'other', operation, code, message }));

  async function fillAndSubmit(label = 'Username') {
    await renderPage();
    await ready();
    fireEvent.change(username(label), { target: { value: 'carol' } });
    fireEvent.change(password(), { target: { value: 'secret' } });
    await addAttribute('name', 'Carol');
    fireEvent.click(submit());
  }

  function keptEverything(label = 'Username') {
    expect(username(label)).toHaveValue('carol');
    expect(password()).toHaveValue('secret');
    expect(screen.getByRole('textbox', { name: 'Value of name' })).toHaveValue('Carol');
  }

  it('says at the username field that the username exists, every field kept', async () => {
    refuse('UsernameExistsException', 'User account already exists');
    await fillAndSubmit();
    expect(await screen.findByText(USERNAME_EXISTS_MESSAGE)).toBeInTheDocument();
    keptEverything();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it("shows the emulator's reason at the password field when the password is refused", async () => {
    refuse('InvalidPasswordException', 'Password not long enough');
    await fillAndSubmit();
    expect(await screen.findByText('Password not long enough')).toBeInTheDocument();
    keptEverything();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it("shows another refusal as the form's error with the operation and the reason", async () => {
    refuse('InternalErrorException', 'Could not create.');
    await fillAndSubmit();
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('AdminCreateUser failed');
    expect(alert).toHaveTextContent('InternalErrorException: Could not create.');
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
      expect(await screen.findByText(message)).toBeInTheDocument();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      keptEverything(label);
    },
  );

  it("shows a refused attribute as the form's error, not at the username field", async () => {
    describe_.mockResolvedValue(found({ usernameAttributes: ['phone_number'] }));
    refuse('InvalidParameterException', 'Invalid phone number format.');
    await fillAndSubmit('Phone number');
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Invalid phone number format.');
    keptEverything('Phone number');
  });
});

it('(501) keeps the form with AdminCreateUser named and its action disabled, nothing sent again', async () => {
  create.mockRejectedValue(new RequestError({ kind: 'not-implemented', operation: 'AdminCreateUser' }));
  const { handOver } = await renderPage();
  await ready();
  fireEvent.change(username(), { target: { value: 'carol' } });
  fireEvent.click(submit());
  const alert = await screen.findByRole('alert');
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
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('Discard');
    fireEvent.click(screen.getByRole('button', { name: 'Keep editing' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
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
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
