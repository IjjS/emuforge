import type { UserPoolType } from '@aws-sdk/client-cognito-identity-provider';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useRef } from 'react';
import { MemoryRouter, useLocation } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { RequestError } from '../../../../../../lib/aws/request';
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
  describe_.mockReset().mockResolvedValue(found());
  saveRead.mockReset().mockResolvedValue(atSave());
  update.mockReset().mockResolvedValue(undefined);
});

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

const name = () => screen.getByRole('textbox', { name: /User pool name/ });
const minimumLength = () => screen.getByRole('textbox', { name: /Minimum length/ });
const save = () => screen.getByRole('button', { name: 'Save changes' });
const cancel = () => screen.getByRole('button', { name: 'Cancel' });
const path = () => screen.getByTestId('path').textContent;
const opened = () => screen.findByRole('button', { name: 'Save changes' });

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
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

  it('shows "User pool not found" for a pool the emulator does not hold, and for an id of no form with nothing sent', async () => {
    describe_.mockResolvedValue({ kind: 'not-found' });
    openPage();
    expect(await screen.findByText('User pool not found')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save changes' })).not.toBeInTheDocument();
    describe_.mockClear();
    openPage('nope');
    expect(describe_).not.toHaveBeenCalled();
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
  expect(await screen.findByText('This user pool changed while you were editing it')).toBeInTheDocument();
  expect(document.body).toHaveTextContent('User pool name (now Renamed outside)');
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
  expect(await screen.findByText('This user pool changed while you were editing it')).toBeInTheDocument();
  expect(document.body).toHaveTextContent('User pool name (now Renamed outside)');
  expect(document.body).toHaveTextContent('Tier (now Lite)');
});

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
    expect(await screen.findByText('User pool not found')).toBeInTheDocument();
    await staysWithTheEntries();
  });

  it('finds MFA on → "Studio cannot edit this user pool yet", nothing sent', async () => {
    await saveWith(() => saveRead.mockResolvedValue(atSave({ MfaConfiguration: 'ON' })));
    expect(await screen.findByText('Studio cannot edit this user pool yet')).toBeInTheDocument();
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
    expect(await screen.findByText(/Broken\./)).toBeInTheDocument();
    expect(screen.getByText('DescribeUserPool failed')).toBeInTheDocument();
    await staysWithTheEntries();
  });

  it('answers 501 → "Not implemented by the emulator" with DescribeUserPool in the form\'s error, UpdateUserPool not sent', async () => {
    await saveWith(() =>
      saveRead.mockRejectedValue(new RequestError({ kind: 'not-implemented', operation: 'DescribeUserPool' })),
    );
    expect(await screen.findByText('Not implemented by the emulator')).toBeInTheDocument();
    expect(screen.getByText(/DescribeUserPool/)).toBeInTheDocument();
    await staysWithTheEntries();
  });
});

it.each([
  ['a name the rule refuses', () => fireEvent.change(name(), { target: { value: 'a/b' } }), () => name()],
  [
    'a minimum length out of range',
    () => fireEvent.change(minimumLength(), { target: { value: '5' } }),
    () => minimumLength(),
  ],
])('shows the message of %s, focuses it, and neither reads nor sends', async (_, fill, focused) => {
  openPage();
  await opened();
  fill();
  fireEvent.click(save());
  expect(focused()).toHaveFocus();
  expect(document.body).toHaveTextContent(/Use letters, digits|Enter a whole number from 6 to 99\./);
  expect(saveRead).not.toHaveBeenCalled();
  expect(update).not.toHaveBeenCalled();
});

it('shows the message of a changed tag row and neither reads nor sends', async () => {
  const { container } = openPage();
  await opened();
  fireEvent.change(tagInput(container, 1, 1), { target: { value: 'aws:x' } });
  fireEvent.click(save());
  expect(screen.getByText('A tag key cannot start with aws:.')).toBeInTheDocument();
  expect(tagInput(container, 1, 1)).toHaveFocus();
  expect(saveRead).not.toHaveBeenCalled();
});

it("shows no message for untouched tags that break the form's rules, and saves them as read", async () => {
  describe_.mockResolvedValue(found({ UserPoolTags: { 'aws:x': '1' } }));
  saveRead.mockResolvedValue(atSave({ UserPoolTags: { 'aws:x': '1' } }));
  openPage();
  await opened();
  fireEvent.change(minimumLength(), { target: { value: '14' } });
  fireEvent.click(save());
  await waitFor(() => expect(update).toHaveBeenCalledOnce());
  expect(screen.queryByText('A tag key cannot start with aws:.')).not.toBeInTheDocument();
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
  expect(await screen.findByText(/Bad pool\./)).toBeInTheDocument();
  expect(screen.getByText('UpdateUserPool failed')).toBeInTheDocument();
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
  expect(await screen.findByText('Not implemented by the emulator')).toBeInTheDocument();
  expect(screen.getByText(/UpdateUserPool/)).toBeInTheDocument();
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
