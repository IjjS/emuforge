import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useRef } from 'react';
import { MemoryRouter, useLocation } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { RequestError } from '../../../../../../lib/aws/request';
import { AreaLayout } from '../../../area-layout';
import { AreaRootContext } from '../../../area-root';
import { PageFlashContext, type PageFlash } from '../../../components/page-flash';
import { PageResourcesContext } from '../../../components/page-resources';
import { createUserPool } from '../create-pool-api';
import { userPoolPath } from '../paths';
import { describeUserPool, type PoolRead } from '../pool-api';
import { CreateUserPoolPage } from './create-user-pool-page';

vi.mock('../create-pool-api', async (load) => ({
  ...(await load<typeof import('../create-pool-api')>()),
  createUserPool: vi.fn(),
}));

vi.mock('../pool-api', async (load) => ({
  ...(await load<typeof import('../pool-api')>()),
  describeUserPool: vi.fn(),
}));

const create = vi.mocked(createUserPool);
const describe_ = vi.mocked(describeUserPool);
const page = createWrapper();
const ENGINE = 'http://127.0.0.1:8424';
const CREATE_PATH = '/aws/cognito/user-pools/create';
const EMULATOR = { port: 9424, endpoint: 'https://127.0.0.1:9424' };

beforeEach(() => {
  vi.stubGlobal('matchMedia', (media: string) => ({
    media,
    matches: false,
    onchange: null,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  create.mockReset();
  describe_.mockReset();
});

afterEach(() => vi.unstubAllGlobals());

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

function renderPage() {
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
                <CreateUserPoolPage connection={{ engineOrigin: ENGINE, result: undefined }} params={{}} />
              )}
            </PageFlashContext.Provider>
          </PageResourcesContext.Provider>
        </div>
      </AreaRootContext.Provider>
    );
  }
  const { container } = render(
    <MemoryRouter initialEntries={[CREATE_PATH]}>
      <Area />
    </MemoryRouter>,
  );
  return { container, resources, handOver };
}

const name = () => screen.getByRole('textbox', { name: /User pool name/ });
const minimumLength = () => screen.getByRole('textbox', { name: /Minimum length/ });
const submit = () => screen.getByRole('button', { name: 'Create user pool' });
const cancel = () => screen.getByRole('button', { name: 'Cancel' });
const path = () => screen.getByTestId('path').textContent;

it('opens with the title, the notice word and the starting values', () => {
  const { resources } = renderPage();
  expect(screen.getByRole('heading', { level: 1, name: 'Create user pool' })).toBeInTheDocument();
  expect(resources).toHaveBeenCalledWith({ word: 'user pools' });
  expect(name()).toHaveValue('');
  expect(minimumLength()).toHaveValue('8');
  expect(screen.getByRole('textbox', { name: /Temporary password valid for/ })).toHaveValue('7');
  expect(screen.getByRole('checkbox', { name: 'Require symbols' })).toBeChecked();
  expect(screen.getByRole('checkbox', { name: /Deletion protection/ })).not.toBeChecked();
});

const errorOf = (container: HTMLElement, label: string) =>
  createWrapper(container)
    .findAllFormFields()
    .find((field) => field.findLabel()?.getElement().textContent?.includes(label))
    ?.findError()
    ?.getElement().textContent;

it.each([
  ['a name the rule refuses', 'a/b', '8', 'Use letters, digits, spaces and _ + = , . @ - only.', undefined],
  ['no name', '', '8', 'Enter a user pool name.', undefined],
  ['a minimum length out of range', 'ok', '100', undefined, 'Enter a whole number from 6 to 99.'],
])(
  "shows each field's message at its field, focuses it and sends nothing for %s",
  (_, nameText, length, nameMessage, lengthMessage) => {
    const { container } = renderPage();
    fireEvent.change(name(), { target: { value: nameText } });
    fireEvent.change(minimumLength(), { target: { value: length } });
    fireEvent.click(submit());
    expect(errorOf(container, 'User pool name')).toBe(nameMessage);
    expect(errorOf(container, 'Minimum length')).toBe(lengthMessage);
    expect(nameMessage === undefined ? minimumLength() : name()).toHaveFocus();
    expect(create).not.toHaveBeenCalled();
  },
);

it('with the name and the minimum length both wrong shows both messages and focuses the name', () => {
  const { container } = renderPage();
  fireEvent.change(name(), { target: { value: 'a/b' } });
  fireEvent.change(minimumLength(), { target: { value: '100' } });
  fireEvent.click(submit());
  expect(errorOf(container, 'User pool name')).toBe('Use letters, digits, spaces and _ + = , . @ - only.');
  expect(errorOf(container, 'Minimum length')).toBe('Enter a whole number from 6 to 99.');
  expect(name()).toHaveFocus();
  expect(create).not.toHaveBeenCalled();
});

it('with the temporary password days out of range shows the days message at its field', () => {
  const { container } = renderPage();
  fireEvent.change(name(), { target: { value: 'ok' } });
  fireEvent.change(screen.getByRole('textbox', { name: /Temporary password valid for/ }), { target: { value: '366' } });
  fireEvent.click(submit());
  expect(errorOf(container, 'Temporary password valid for')).toBe('Enter a whole number from 1 to 365.');
  expect(create).not.toHaveBeenCalled();
});

it('shows a tag row in error at its key and focuses it, sending nothing', () => {
  const { container } = renderPage();
  fireEvent.change(name(), { target: { value: 'ok' } });
  createWrapper(container).findAttributeEditor()?.findAddButton().click();
  const row = () => createWrapper(container).findAttributeEditor()?.findRow(1);
  const key = row()?.findField(1)?.findControl()?.findInput()?.findNativeInput().getElement();
  if (key === undefined) throw new Error('No tag row');
  fireEvent.change(key, { target: { value: 'aws:x' } });
  fireEvent.click(submit());
  expect(row()?.findField(1)?.findError()?.getElement().textContent).toBe('A tag key cannot start with aws:.');
  expect(row()?.findField(2)?.findError()).toBeNull();
  expect(key).toHaveFocus();
  expect(create).not.toHaveBeenCalled();
});

it('makes the pool once and hands S3 of the answer\'s id over with "User pool {name} created."', async () => {
  create.mockResolvedValue('us-east-1_new123');
  const { handOver } = renderPage();
  fireEvent.change(name(), { target: { value: ' Orders pool ' } });
  fireEvent.click(submit());
  fireEvent.click(submit());
  await waitFor(() => expect(handOver).toHaveBeenCalledOnce());
  expect(create).toHaveBeenCalledExactlyOnceWith(
    ENGINE,
    expect.objectContaining({ name: ' Orders pool ', minimumLength: '8' }),
    expect.any(AbortSignal),
  );
  const [to, items] = handOver.mock.calls[0] ?? [];
  expect(to).toBe('/aws/cognito/user-pools/us-east-1_new123');
  expect(items?.[0].type).toBe('success');
  const { container } = render(<>{items?.[0].content}</>);
  expect(container.textContent).toMatch(/^User pool .*Orders pool.* created\.$/);
});

it("keeps every field and shows CreateUserPool with the emulator's reason when refused", async () => {
  create.mockRejectedValue(
    new RequestError({
      kind: 'other',
      operation: 'CreateUserPool',
      code: 'InvalidParameterException',
      message: 'Bad pool.',
    }),
  );
  const { handOver } = renderPage();
  fireEvent.change(name(), { target: { value: 'Orders' } });
  fireEvent.change(minimumLength(), { target: { value: '12' } });
  fireEvent.click(submit());
  expect(await screen.findByText(/Bad pool\./)).toBeInTheDocument();
  expect(screen.getByText(/CreateUserPool failed/)).toBeInTheDocument();
  expect(name()).toHaveValue('Orders');
  expect(minimumLength()).toHaveValue('12');
  expect(handOver).not.toHaveBeenCalled();
  expect(submit()).toBeEnabled();
});

it('answers 501: stays open with what was entered, names CreateUserPool, disables the action', async () => {
  create.mockRejectedValue(new RequestError({ kind: 'not-implemented', operation: 'CreateUserPool' }));
  const { handOver } = renderPage();
  fireEvent.change(name(), { target: { value: 'Orders' } });
  fireEvent.click(submit());
  expect(await screen.findByText('Not implemented by the emulator')).toBeInTheDocument();
  expect(screen.getByText(/CreateUserPool/)).toBeInTheDocument();
  expect(name()).toHaveValue('Orders');
  expect(submit()).toBeDisabled();
  expect(handOver).not.toHaveBeenCalled();
});

it('leaves "Cancel" at once for S1 with nothing changed', async () => {
  renderPage();
  fireEvent.click(cancel());
  await waitFor(() => expect(path()).toBe('/aws/cognito/user-pools'));
});

it('asks before "Cancel" discards a change: "Keep editing" keeps the form, "Discard" goes to S1', async () => {
  renderPage();
  fireEvent.change(name(), { target: { value: 'Orders' } });
  fireEvent.click(cancel());
  expect(await screen.findByText('Discard what you entered?')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Keep editing' }));
  await waitFor(() => expect(screen.queryByText('Discard what you entered?')).not.toBeInTheDocument());
  expect(path()).toBe(CREATE_PATH);
  expect(name()).toHaveValue('Orders');
  fireEvent.click(cancel());
  fireEvent.click(await screen.findByRole('button', { name: 'Discard' }));
  await waitFor(() => expect(path()).toBe('/aws/cognito/user-pools'));
});

it.each(['answers', 'is not found', 'fails'])(
  'under the area, S3 of the new pool opens with its flash, which stays while its read %s',
  async (outcome) => {
    create.mockResolvedValue('us-east-1_new123');
    const reading = deferred<PoolRead>();
    describe_.mockReturnValueOnce(reading.promise);
    function Area() {
      const { pathname } = useLocation();
      const changes = useRef({ path: pathname, count: 0 });
      if (changes.current.path !== pathname) changes.current = { path: pathname, count: changes.current.count + 1 };
      return (
        <>
          <output aria-label="Address">{pathname}</output>
          <AreaLayout
            connection={{ engineOrigin: ENGINE, result: { kind: 'connected', checkedAt: 0, emulator: EMULATOR } }}
            headerSelector="#studio-header"
            onContentTarget={vi.fn()}
            onPageTitle={vi.fn()}
            routeChanges={changes.current.count}
          />
        </>
      );
    }
    render(
      <MemoryRouter initialEntries={[CREATE_PATH]}>
        <QueryClientProvider client={new QueryClient()}>
          <Area />
        </QueryClientProvider>
      </MemoryRouter>,
    );
    fireEvent.change(name(), { target: { value: 'Orders pool' } });
    fireEvent.click(submit());
    await waitFor(() => expect(screen.getByLabelText('Address').textContent).toBe(userPoolPath('us-east-1_new123')));
    const flash = () => page.findFlashbar()?.findItemsByType('success')[0]?.findContent()?.getElement().textContent;
    await waitFor(() => expect(screen.getByText('Loading user pool')).toBeInTheDocument());
    expect(flash()).toBe('User pool Orders pool created.');
    if (outcome === 'answers') {
      await act(async () =>
        reading.resolve({
          kind: 'found',
          pool: {
            id: 'us-east-1_new123',
            name: 'Orders pool',
            mfa: 'OFF',
            passwordPolicy: {},
            usernameAttributes: [],
            aliasAttributes: [],
            autoVerifiedAttributes: [],
            tags: {},
            schema: [],
          },
        }),
      );
      await waitFor(() =>
        expect(page.findContentLayout()?.findHeader()?.findHeader()?.findHeadingText()?.getElement()).toHaveTextContent(
          'Orders pool',
        ),
      );
    } else if (outcome === 'is not found') {
      await act(async () => reading.resolve({ kind: 'not-found' }));
      await waitFor(() => expect(screen.getAllByText('User pool not found')[0]).toBeInTheDocument());
    } else {
      await act(async () =>
        reading.reject(new RequestError({ kind: 'access-denied', operation: 'DescribeUserPool', message: 'No.' })),
      );
      await waitFor(() => expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument());
    }
    expect(flash()).toBe('User pool Orders pool created.');
  },
);
