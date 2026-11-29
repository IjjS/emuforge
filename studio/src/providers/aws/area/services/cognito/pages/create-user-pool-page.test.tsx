import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useRef } from 'react';
import { MemoryRouter, useLocation } from 'react-router';
import { beforeEach, expect, it, vi } from 'vitest';

import { RequestError } from '../../../../../../lib/aws/request';
import { AreaRootContext } from '../../../area-root';
import { PageFlashContext, type PageFlash } from '../../../components/page-flash';
import { PageResourcesContext } from '../../../components/page-resources';
import { createUserPool } from '../create-pool-api';
import { CreateUserPoolPage } from './create-user-pool-page';

vi.mock('../create-pool-api', async (load) => ({
  ...(await load<typeof import('../create-pool-api')>()),
  createUserPool: vi.fn(),
}));

const create = vi.mocked(createUserPool);
const ENGINE = 'http://127.0.0.1:8424';
const CREATE_PATH = '/aws/cognito/user-pools/create';

beforeEach(() => {
  create.mockReset();
});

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

it.each([
  ['a name the rule refuses', () => fireEvent.change(name(), { target: { value: 'a/b' } }), () => name()],
  [
    'a minimum length out of range',
    () => {
      fireEvent.change(name(), { target: { value: 'ok' } });
      fireEvent.change(minimumLength(), { target: { value: '100' } });
    },
    () => minimumLength(),
  ],
])("shows each field's message, focuses the first and sends nothing for %s", (_, fill, focused) => {
  renderPage();
  fill();
  fireEvent.click(submit());
  expect(focused()).toHaveFocus();
  expect(create).not.toHaveBeenCalled();
  expect(document.body).toHaveTextContent(/Use letters, digits|Enter a whole number from 6 to 99\./);
});

it('shows a tag row in error and focuses it, sending nothing', () => {
  const { container } = renderPage();
  fireEvent.change(name(), { target: { value: 'ok' } });
  createWrapper(container).findAttributeEditor()?.findAddButton().click();
  const key = createWrapper(container)
    .findAttributeEditor()
    ?.findRow(1)
    ?.findField(1)
    ?.findControl()
    ?.findInput()
    ?.findNativeInput()
    .getElement();
  if (key === undefined) throw new Error('No tag row');
  fireEvent.change(key, { target: { value: 'aws:x' } });
  fireEvent.click(submit());
  expect(screen.getByText('A tag key cannot start with aws:.')).toBeInTheDocument();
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
