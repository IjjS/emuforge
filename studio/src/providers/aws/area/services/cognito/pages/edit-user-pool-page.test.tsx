import type { UserPoolType } from '@aws-sdk/client-cognito-identity-provider';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useRef } from 'react';
import { MemoryRouter, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { RequestError } from '../../../../../../lib/aws/request';
import { AreaLayout } from '../../../area-layout';
import { AreaRootContext } from '../../../area-root';
import type { AreaConnection } from '../../../components/emulator-line';
import { PageFlashContext, type PageFlash } from '../../../components/page-flash';
import { PageResourcesContext } from '../../../components/page-resources';
import { describeUserPool, poolOf, type PoolRead } from '../pool-api';
import { readPoolForSave, updateUserPool, type SaveRead } from '../update-pool-api';
import { EditUserPoolPage } from './edit-user-pool-page';

vi.mock('../pool-api', async (load) => ({
  ...(await load<typeof import('../pool-api')>()),
  describeUserPool: vi.fn(),
}));
vi.mock('../update-pool-api', async (load) => ({
  ...(await load<typeof import('../update-pool-api')>()),
  readPoolForSave: vi.fn(),
  updateUserPool: vi.fn(),
}));

const ENGINE = 'http://127.0.0.1:8425';
const CONNECTED: AreaConnection['result'] = {
  kind: 'connected',
  checkedAt: 0,
  emulator: { port: 9425, endpoint: 'https://127.0.0.1:9425' },
};
const ID = 'us-east-1_abc123';
const EDIT_PATH = `/aws/cognito/user-pools/${ID}/edit`;
const describe_ = vi.mocked(describeUserPool);
const saveRead = vi.mocked(readPoolForSave);
const update = vi.mocked(updateUserPool);

function source(patch: Partial<UserPoolType> = {}): UserPoolType {
  return {
    Id: ID,
    Name: 'Orders pool',
    UsernameAttributes: ['email'],
    UsernameConfiguration: { CaseSensitive: false },
    Policies: {
      PasswordPolicy: {
        MinimumLength: 12,
        RequireUppercase: true,
        RequireLowercase: true,
        RequireNumbers: true,
        RequireSymbols: true,
        TemporaryPasswordValidityDays: 7,
        PasswordHistorySize: 3,
      },
    },
    DeletionProtection: 'INACTIVE',
    MfaConfiguration: 'OFF',
    AutoVerifiedAttributes: ['email'],
    DeviceConfiguration: { ChallengeRequiredOnNewDevice: true },
    UserPoolTags: { a: '1' },
    UserPoolTier: 'ESSENTIALS',
    ...patch,
  };
}

const found = (patch: Partial<UserPoolType> = {}): PoolRead => ({ kind: 'found', pool: poolOf(source(patch), ID) });
const atSave = (patch: Partial<UserPoolType> = {}): SaveRead => ({ kind: 'found', source: source(patch) });

beforeEach(() => {
  vi.stubGlobal('matchMedia', (media: string) => ({
    media,
    matches: false,
    onchange: null,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  describe_.mockReset().mockResolvedValue(found());
  saveRead.mockReset().mockResolvedValue(atSave());
  update.mockReset().mockResolvedValue(undefined);
});

afterEach(() => vi.unstubAllGlobals());

function openPage(poolId = ID) {
  const resources = vi.fn();
  const handOver = vi.fn<PageFlash['handOver']>();
  const path = `/aws/cognito/user-pools/${poolId}/edit`;
  function Area() {
    const root = useRef<HTMLDivElement>(null);
    const { pathname } = useLocation();
    return (
      <AreaRootContext.Provider value={root}>
        <div ref={root}>
          <div data-testid="path">{pathname}</div>
          <PageResourcesContext.Provider value={resources}>
            <PageFlashContext.Provider value={{ show: vi.fn(), handOver }}>
              {pathname === path && (
                <EditUserPoolPage
                  connection={{ engineOrigin: ENGINE, result: CONNECTED }}
                  params={{ pool_id: poolId }}
                />
              )}
            </PageFlashContext.Provider>
          </PageResourcesContext.Provider>
        </div>
      </AreaRootContext.Provider>
    );
  }
  const { container } = render(
    <MemoryRouter initialEntries={[path]}>
      <QueryClientProvider client={new QueryClient()}>
        <Area />
      </QueryClientProvider>
    </MemoryRouter>,
  );
  return { container, resources, handOver };
}

const onPageTitle = vi.fn();
const onContentTarget = vi.fn();

/** The page below the area's own layout, as the hand-over to S3 and the crumbs need it. */
function openInLayout() {
  function Area() {
    const { pathname } = useLocation();
    return (
      <>
        <output aria-label="Address">{pathname}</output>
        <AreaLayout
          connection={{ engineOrigin: ENGINE, result: CONNECTED }}
          headerSelector="#studio-header"
          onContentTarget={onContentTarget}
          onPageTitle={onPageTitle}
          routeChanges={pathname === EDIT_PATH ? 0 : 1}
        />
      </>
    );
  }
  render(
    <MemoryRouter initialEntries={[EDIT_PATH]}>
      <QueryClientProvider client={new QueryClient()}>
        <Area />
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

const wrapper = () => createWrapper();

async function theAlert() {
  return waitFor(() => {
    const alert = wrapper().findAlert();
    if (!alert) throw new Error('No alert is shown');
    return alert;
  });
}

function fieldOf(label: string) {
  const field = wrapper()
    .findAllFormFields()
    .find((item) => item.findLabel()?.getElement().textContent === label);
  if (!field) throw new Error(`No form field ${label}`);
  return field;
}

const errorOf = (label: string) => fieldOf(label).findError()?.getElement().textContent;

const name = () => screen.getByRole('textbox', { name: /User pool name/ });
const minimumLength = () => screen.getByRole('textbox', { name: /Minimum length/ });
const save = () => screen.getByRole('button', { name: 'Save changes' });
const cancel = () => screen.getByRole('button', { name: 'Cancel' });
const path = () => screen.getByTestId('path').textContent;
const opened = () => screen.findByRole('button', { name: 'Save changes' });

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

function tagInput(container: HTMLElement, row: number, field: 1 | 2) {
  const input = createWrapper(container)
    .findAttributeEditor()
    ?.findRow(row)
    ?.findField(field)
    ?.findControl()
    ?.findInput()
    ?.findNativeInput()
    .getElement();
  if (input === undefined) throw new Error('No tag row');
  return input;
}

describe('under the pool gate', () => {
  it('shows "Loading user pool" while the pool is read', () => {
    describe_.mockReturnValue(new Promise(() => undefined));
    openPage();
    expect(screen.getByText('Loading user pool')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Edit user pool' })).toBeInTheDocument();
  });

  it('shows "User pool not found" for a pool the emulator does not hold', async () => {
    describe_.mockResolvedValue({ kind: 'not-found' });
    openPage();
    expect(await screen.findByText('User pool not found')).toBeInTheDocument();
    expect(describe_).toHaveBeenCalledOnce();
    expect(screen.queryByRole('button', { name: 'Save changes' })).not.toBeInTheDocument();
  });

  it('shows "User pool not found" for an id of no form, with nothing sent', async () => {
    openPage('nope');
    expect((await screen.findAllByText('User pool not found')).length).toBeGreaterThan(0);
    expect(describe_).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Save changes' })).not.toBeInTheDocument();
  });

  it('shows the reason of a read the emulator refuses, with Retry', async () => {
    describe_.mockRejectedValueOnce(
      new RequestError({ kind: 'access-denied', operation: 'DescribeUserPool', message: 'Read refused' }),
    );
    openPage();
    expect(await screen.findByText(/Read refused/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save changes' })).not.toBeInTheDocument();
  });

  it('puts the pool id in the crumbs, which the area builds from the address', async () => {
    openInLayout();
    await opened();
    const crumbs = wrapper().findBreadcrumbGroup()?.findBreadcrumbLinks() ?? [];
    expect(crumbs.map((crumb) => crumb.getElement().textContent)).toEqual(expect.arrayContaining(['User pools', ID]));
    expect(wrapper().findBreadcrumbGroup()?.getElement()).toHaveTextContent(/Edit$/);
  });

  it("shows the read's failure with Retry, which reads again", async () => {
    describe_.mockRejectedValueOnce(new RequestError({ kind: 'not-implemented', operation: 'DescribeUserPool' }));
    openPage();
    expect(await screen.findByText('Not implemented by the emulator')).toBeInTheDocument();
    expect(screen.getByText(/DescribeUserPool/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await opened()).toBeInTheDocument();
    expect(describe_).toHaveBeenCalledTimes(2);
  });
});

it('opens titled "Edit user pool" with the notice word, the fields from the pool, sign-in shown as text and the sentence of what a save sends', async () => {
  const { resources, container } = openPage();
  await opened();
  expect(resources).toHaveBeenCalledWith({ word: 'user pools' });
  expect(screen.getByRole('heading', { level: 1, name: 'Edit user pool' })).toBeInTheDocument();
  expect(
    screen.getByText('Saving sends every setting of the user pool, the ones not on this form as they are now.'),
  ).toBeInTheDocument();
  expect(name()).toHaveValue('Orders pool');
  expect(minimumLength()).toHaveValue('12');
  expect(screen.getByRole('checkbox', { name: /Deletion protection/ })).not.toBeChecked();
  expect(tagInput(container, 1, 1)).toHaveValue('a');
  expect(tagInput(container, 1, 2)).toHaveValue('1');
  expect(screen.getByText('Email')).toBeInTheDocument();
  expect(screen.getByText('Not case sensitive')).toBeInTheDocument();
  expect(createWrapper(container).findAllSelects()).toHaveLength(1);
});

it.each(['ON', 'OPTIONAL'] as const)(
  'says "Studio cannot edit this user pool yet" with its sentence and a link to S3, and no form, for MFA %s',
  async (mfa) => {
    describe_.mockResolvedValue(found({ MfaConfiguration: mfa }));
    openPage();
    expect(await screen.findByText('Studio cannot edit this user pool yet')).toBeInTheDocument();
    expect(screen.getByText(/Multi-factor authentication is on for this user pool\./)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Orders pool/ })).toHaveAttribute('href', `/aws/cognito/user-pools/${ID}`);
    expect(screen.queryByRole('button', { name: 'Save changes' })).not.toBeInTheDocument();
  },
);

it('reads the pool at the save, then sends UpdateUserPool with what pool-save gives, nothing written before the read answers', async () => {
  const read = deferred<SaveRead>();
  saveRead.mockReturnValue(read.promise);
  openPage();
  await opened();
  fireEvent.change(minimumLength(), { target: { value: '14' } });
  fireEvent.click(save());
  await waitFor(() => expect(saveRead).toHaveBeenCalledExactlyOnceWith(ENGINE, ID, expect.any(AbortSignal)));
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(update).not.toHaveBeenCalled();
  read.resolve(atSave({ UserPoolTier: 'PLUS' }));
  await waitFor(() => expect(update).toHaveBeenCalledOnce());
  const [endpoint, poolId, input] = update.mock.calls[0] ?? [];
  expect([endpoint, poolId]).toEqual([ENGINE, ID]);
  expect(input).toMatchObject({
    PoolName: 'Orders pool',
    UserPoolTier: 'PLUS',
    AutoVerifiedAttributes: ['email'],
    DeviceConfiguration: { ChallengeRequiredOnNewDevice: true },
    MfaConfiguration: 'OFF',
    Policies: { PasswordPolicy: { MinimumLength: 14, PasswordHistorySize: 3 } },
  });
});

it('hands S3 over with "User pool {name} saved.", the new name when it changed', async () => {
  const { handOver } = openPage();
  await opened();
  fireEvent.change(name(), { target: { value: 'Orders renamed' } });
  fireEvent.click(save());
  await waitFor(() => expect(handOver).toHaveBeenCalledOnce());
  const [to, items] = handOver.mock.calls[0] ?? [];
  expect(to).toBe(`/aws/cognito/user-pools/${ID}`);
  expect(items?.[0].type).toBe('success');
  const { container } = render(<>{items?.[0].content}</>);
  expect(container).toHaveTextContent('User pool Orders renamed saved.');
});

it('shows a conflict with each field and "now {value}", keeps the entries, sends nothing, shows an untouched field as the pool has it now, and saving again sends the developer\'s values', async () => {
  saveRead.mockResolvedValueOnce(atSave({ Name: 'Renamed outside', DeletionProtection: 'ACTIVE' }));
  const { handOver } = openPage();
  await opened();
  fireEvent.change(name(), { target: { value: 'Mine' } });
  fireEvent.click(save());
  const alert = await theAlert();
  expect(alert.findHeader()?.getElement().textContent).toBe('This user pool changed while you were editing it');
  expect(alert.findContent().getElement()).toHaveTextContent('User pool name (now Renamed outside)');
  expect(update).not.toHaveBeenCalled();
  expect(handOver).not.toHaveBeenCalled();
  expect(name()).toHaveValue('Mine');
  expect(screen.getByRole('checkbox', { name: /Deletion protection/ })).toBeChecked();
  saveRead.mockResolvedValueOnce(atSave({ Name: 'Renamed outside', DeletionProtection: 'ACTIVE' }));
  fireEvent.click(save());
  await waitFor(() => expect(update).toHaveBeenCalledOnce());
  expect(update.mock.calls[0]?.[2]).toMatchObject({ PoolName: 'Mine', DeletionProtection: 'ACTIVE' });
});

it('names two fields in conflict', async () => {
  saveRead.mockResolvedValueOnce(atSave({ Name: 'Renamed outside', UserPoolTier: 'LITE' }));
  openPage();
  await opened();
  fireEvent.change(name(), { target: { value: 'Mine' } });
  const tier = createWrapper(document.body).findSelect();
  tier?.openDropdown();
  tier?.selectOptionByValue('PLUS');
  fireEvent.click(save());
  const alert = await theAlert();
  expect(alert.findHeader()?.getElement().textContent).toBe('This user pool changed while you were editing it');
  expect(alert.findContent().getElement()).toHaveTextContent('User pool name (now Renamed outside)');
  expect(alert.findContent().getElement()).toHaveTextContent('Tier (now Lite)');
});

it.each(['answers', 'fails'] as const)(
  'keeps "User pool {name} saved." in the area flash while the read of S3 loads and %s',
  async (outcome) => {
    const destination = deferred<PoolRead>();
    openInLayout();
    await opened();
    describe_.mockReturnValueOnce(destination.promise);
    fireEvent.change(name(), { target: { value: 'Orders renamed' } });
    fireEvent.click(save());
    await waitFor(() => expect(screen.getByLabelText('Address').textContent).toBe(`/aws/cognito/user-pools/${ID}`));
    expect(await screen.findByText('Loading user pool')).toBeInTheDocument();

    function expectSaved() {
      const item = wrapper().findFlashbar()?.findItemsByType('success')[0];
      expect(item?.findContent()?.getElement().textContent).toBe('User pool Orders renamed saved.');
    }

    expectSaved();
    if (outcome === 'answers') {
      await act(async () => destination.resolve(found({ Name: 'Orders renamed' })));
      await waitFor(() => expect(screen.queryByText('Loading user pool')).not.toBeInTheDocument());
      expect(screen.getByRole('link', { name: 'Edit' })).toBeInTheDocument();
    } else {
      await act(async () =>
        destination.reject(
          new RequestError({ kind: 'access-denied', operation: 'DescribeUserPool', message: 'Read refused' }),
        ),
      );
      expect(await screen.findByText(/Read refused/)).toBeInTheDocument();
    }
    expectSaved();
  },
);

describe("the save's read", () => {
  async function saveWith(read: () => void) {
    read();
    openPage();
    await opened();
    fireEvent.change(name(), { target: { value: 'Mine' } });
    fireEvent.click(save());
  }

  async function staysWithTheEntries() {
    expect(update).not.toHaveBeenCalled();
    expect(name()).toHaveValue('Mine');
    expect(save()).toBeInTheDocument();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(describe_).toHaveBeenCalledTimes(1);
  }

  it('finds the pool gone → "User pool not found" in the form, nothing sent', async () => {
    await saveWith(() => saveRead.mockResolvedValue({ kind: 'not-found' }));
    const alert = await theAlert();
    expect(alert.findHeader()?.getElement().textContent).toBe('User pool not found');
    await staysWithTheEntries();
  });

  it('finds MFA on → "Studio cannot edit this user pool yet", nothing sent', async () => {
    await saveWith(() => saveRead.mockResolvedValue(atSave({ MfaConfiguration: 'ON' })));
    const alert = await theAlert();
    expect(alert.findHeader()?.getElement().textContent).toBe('Studio cannot edit this user pool yet');
    await staysWithTheEntries();
  });

  it('fails → the failure with DescribeUserPool, nothing sent', async () => {
    await saveWith(() =>
      saveRead.mockRejectedValue(
        new RequestError({
          kind: 'other',
          operation: 'DescribeUserPool',
          code: 'InternalErrorException',
          message: 'Broken.',
        }),
      ),
    );
    const alert = await theAlert();
    expect(alert.findHeader()?.getElement().textContent).toBe('DescribeUserPool failed');
    expect(alert.findContent().getElement()).toHaveTextContent('Broken.');
    await staysWithTheEntries();
  });

  it('answers 501 → "Not implemented by the emulator" with DescribeUserPool in the form\'s error, UpdateUserPool not sent', async () => {
    await saveWith(() =>
      saveRead.mockRejectedValue(new RequestError({ kind: 'not-implemented', operation: 'DescribeUserPool' })),
    );
    const alert = await theAlert();
    expect(alert.findHeader()?.getElement().textContent).toBe('Not implemented by the emulator');
    expect(alert.findContent().getElement()).toHaveTextContent('DescribeUserPool');
    await staysWithTheEntries();
  });
});

const NAME_MESSAGE = 'Use letters, digits, spaces and _ + = , . @ - only.';
const LENGTH_MESSAGE = 'Enter a whole number from 6 to 99.';

it.each([
  [
    'a name the rule refuses',
    () => fireEvent.change(name(), { target: { value: 'a/b' } }),
    () => name(),
    'User pool name',
    NAME_MESSAGE,
    'Minimum length',
  ],
  [
    'a minimum length out of range',
    () => fireEvent.change(minimumLength(), { target: { value: '5' } }),
    () => minimumLength(),
    'Minimum length',
    LENGTH_MESSAGE,
    'User pool name',
  ],
])(
  'shows the message of %s at its field, focuses it, and neither reads nor sends',
  async (_, fill, focused, label, message, other) => {
    openPage();
    await opened();
    fill();
    fireEvent.click(save());
    expect(errorOf(label)).toBe(message);
    expect(errorOf(other)).toBeUndefined();
    expect(focused()).toHaveFocus();
    expect(saveRead).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
  },
);

it('shows each field its own message when the name and the minimum length are both wrong, and focuses the name', async () => {
  openPage();
  await opened();
  fireEvent.change(minimumLength(), { target: { value: '5' } });
  fireEvent.change(name(), { target: { value: 'a/b' } });
  fireEvent.click(save());
  expect(errorOf('User pool name')).toBe(NAME_MESSAGE);
  expect(errorOf('Minimum length')).toBe(LENGTH_MESSAGE);
  expect(name()).toHaveFocus();
  expect(saveRead).not.toHaveBeenCalled();
  expect(update).not.toHaveBeenCalled();
});

it('shows the message of a changed tag row at its key and neither reads nor sends', async () => {
  const { container } = openPage();
  await opened();
  fireEvent.change(tagInput(container, 1, 1), { target: { value: 'aws:x' } });
  fireEvent.click(save());
  const row = createWrapper(container).findAttributeEditor()?.findRow(1);
  expect(row?.findField(1)?.findError()?.getElement().textContent).toBe('A tag key cannot start with aws:.');
  expect(row?.findField(2)?.findError()).toBeNull();
  expect(tagInput(container, 1, 1)).toHaveFocus();
  expect(saveRead).not.toHaveBeenCalled();
  expect(update).not.toHaveBeenCalled();
});

it("shows no message for untouched tags that break the form's rules, and saves them as read", async () => {
  describe_.mockResolvedValue(found({ UserPoolTags: { 'aws:x': '1' } }));
  saveRead.mockResolvedValue(atSave({ UserPoolTags: { 'aws:x': '1' } }));
  const { container } = openPage();
  await opened();
  fireEvent.change(minimumLength(), { target: { value: '14' } });
  fireEvent.click(save());
  await waitFor(() => expect(update).toHaveBeenCalledOnce());
  expect(createWrapper(container).findAttributeEditor()?.findRow(1)?.findField(1)?.findError()).toBeNull();
  expect(update.mock.calls[0]?.[2]).toMatchObject({ UserPoolTags: { 'aws:x': '1' } });
});

it("keeps every field and shows UpdateUserPool with the emulator's reason when refused", async () => {
  update.mockRejectedValue(
    new RequestError({
      kind: 'other',
      operation: 'UpdateUserPool',
      code: 'InvalidParameterException',
      message: 'Bad pool.',
    }),
  );
  const { handOver } = openPage();
  await opened();
  fireEvent.change(name(), { target: { value: 'Mine' } });
  fireEvent.change(minimumLength(), { target: { value: '14' } });
  fireEvent.click(save());
  const alert = await theAlert();
  expect(alert.findHeader()?.getElement().textContent).toBe('UpdateUserPool failed');
  expect(alert.findContent().getElement()).toHaveTextContent('Bad pool.');
  expect(name()).toHaveValue('Mine');
  expect(minimumLength()).toHaveValue('14');
  expect(save()).toBeEnabled();
  expect(handOver).not.toHaveBeenCalled();
});

it('answers 501 for UpdateUserPool: stays with what was entered, names it, disables the action, shows no success', async () => {
  update.mockRejectedValue(new RequestError({ kind: 'not-implemented', operation: 'UpdateUserPool' }));
  const { handOver } = openPage();
  await opened();
  fireEvent.change(name(), { target: { value: 'Mine' } });
  fireEvent.click(save());
  const alert = await theAlert();
  expect(alert.findHeader()?.getElement().textContent).toBe('Not implemented by the emulator');
  expect(alert.findContent().getElement()).toHaveTextContent('UpdateUserPool');
  expect(name()).toHaveValue('Mine');
  expect(save()).toBeDisabled();
  fireEvent.click(save());
  expect(update).toHaveBeenCalledTimes(1);
  expect(handOver).not.toHaveBeenCalled();
});

it('leaves "Cancel" at once for S3 with nothing changed', async () => {
  openPage();
  await opened();
  fireEvent.click(cancel());
  await waitFor(() => expect(path()).toBe(`/aws/cognito/user-pools/${ID}`));
});

it('asks before "Cancel" discards a change', async () => {
  openPage();
  await opened();
  fireEvent.change(name(), { target: { value: 'Mine' } });
  fireEvent.click(cancel());
  expect(await screen.findByText('Discard what you entered?')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Keep editing' }));
  await waitFor(() => expect(screen.queryByText('Discard what you entered?')).not.toBeInTheDocument());
  expect(path()).toBe(EDIT_PATH);
  expect(name()).toHaveValue('Mine');
  fireEvent.click(cancel());
  fireEvent.click(await screen.findByRole('button', { name: 'Discard' }));
  await waitFor(() => expect(path()).toBe(`/aws/cognito/user-pools/${ID}`));
});
