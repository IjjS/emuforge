import { ListRolesCommand } from '@aws-sdk/client-iam';
import { DescribeKeyCommand, ListAliasesCommand, ListKeysCommand } from '@aws-sdk/client-kms';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { expect, it } from 'vitest';

import {
  HELD,
  KEY,
  KEY_ARN,
  OTHER_KEY,
  OTHER_KEY_ARN,
  OTHER_ROLE,
  OTHER_ROLE_ARN,
  PREFIX,
  ROLE,
  ROLE_ARN,
  defer,
  enter,
  expectWrite,
  failed,
  keyMetadata,
  openForm,
  required,
  reply,
  send,
  sendChoices,
  submitEdit,
  text,
} from './template-form-support.test';

type Choice = ReturnType<ReturnType<typeof openForm>['select']>;
const openChoice = (choice: Choice) => act(() => choice.openDropdown());
const closeChoice = (choice: Choice) => act(() => choice.closeDropdown());
const option = (choice: Choice, value: string) => choice.findDropdown().findOptionByValue(value)?.getElement();
const loadMore = (choice: Choice) =>
  fireEvent.click(within(choice.findDropdown().getElement()).getByRole('button', { name: 'Load more' }));

it('reads a fresh first role page on opening and uses the opaque marker for continuation, regardless of trust', async () => {
  const older = defer<unknown>();
  sendChoices
    .mockResolvedValueOnce({ Roles: [ROLE], IsTruncated: true, Marker: 'role/+ marker' })
    .mockReturnValueOnce(older.pending)
    .mockResolvedValueOnce({ Roles: [OTHER_ROLE], IsTruncated: true, Marker: 'second' })
    .mockResolvedValueOnce({ Roles: [ROLE] });
  const app = openForm();
  const role = app.select('Custom role');
  expect(sendChoices).not.toHaveBeenCalled();
  openChoice(role);
  await waitFor(() => expect(option(role, ROLE_ARN)).toHaveTextContent(ROLE_ARN));
  expect(option(role, ROLE_ARN)).toHaveTextContent('held');
  loadMore(role);
  await waitFor(() => expect(sendChoices).toHaveBeenCalledTimes(2));
  closeChoice(role);
  openChoice(role);
  await waitFor(() => expect(option(role, OTHER_ROLE_ARN)).toBeInTheDocument());
  expect(sendChoices.mock.calls[1]?.[1].abortSignal.aborted).toBe(true);
  await act(async () => older.resolve({ Roles: [{ RoleName: 'old', Arn: 'old-arn' }] }));
  expect(option(role, 'old-arn')).toBeUndefined();
  expect(option(role, ROLE_ARN)).toBeUndefined();
  loadMore(role);
  await waitFor(() => expect(option(role, ROLE_ARN)).toBeInTheDocument());
  expect(sendChoices.mock.calls.map(([command]) => command.input)).toEqual([
    { MaxItems: 50 },
    { MaxItems: 50, Marker: 'role/+ marker' },
    { MaxItems: 50 },
    { MaxItems: 50, Marker: 'second' },
  ]);
  for (const [command, { abortSignal }] of sendChoices.mock.calls) {
    expect(command).toBeInstanceOf(ListRolesCommand);
    expect(abortSignal).toBeInstanceOf(AbortSignal);
  }
});

it('loads aliases and enabled symmetric keys on every opening and follows key continuations', async () => {
  const older = defer<unknown>();
  const asymmetric = { KeyId: 'rsa' };
  const disabled = { KeyId: 'disabled' };
  let opened = 0;
  sendChoices.mockImplementation((command) => {
    if (command instanceof ListAliasesCommand) {
      if (command.input.Marker) {
        return Promise.resolve({ Aliases: [{ AliasName: 'alias/second-alias', TargetKeyId: 'held' }] });
      }
      opened += 1;
      return Promise.resolve({ Aliases: [{ AliasName: 'alias/held', TargetKeyId: 'held' }], NextMarker: 'alias-page' });
    }
    if (command instanceof ListKeysCommand) {
      if (command.input.Marker === 'keys/+ marker' && opened === 1) return older.pending;
      if (command.input.Marker === 'keys/+ marker') return Promise.resolve({ Keys: [OTHER_KEY] });
      return Promise.resolve({ Keys: [KEY, asymmetric, disabled], NextMarker: 'keys/+ marker' });
    }
    if (command instanceof DescribeKeyCommand) {
      if (command.input.KeyId === 'other') return Promise.resolve(keyMetadata(OTHER_KEY));
      if (command.input.KeyId === 'rsa')
        return Promise.resolve({ KeyMetadata: { Arn: 'rsa-arn', KeyState: 'Enabled', KeySpec: 'RSA_2048' } });
      if (command.input.KeyId === 'disabled')
        return Promise.resolve({
          KeyMetadata: { Arn: 'disabled-arn', KeyState: 'Disabled', KeySpec: 'SYMMETRIC_DEFAULT' },
        });
      return Promise.resolve({
        KeyMetadata: { ...keyMetadata().KeyMetadata, KeyUsage: 'ENCRYPT_DECRYPT', Description: 'Template key' },
      });
    }
    return Promise.reject(new Error('Unexpected command'));
  });
  const app = openForm();
  expect(app.select('KMS key').isDisabled()).toBe(true);
  expect(screen.getByText('Choose KMS first.')).toBeVisible();
  expect(sendChoices).not.toHaveBeenCalled();
  fireEvent.click(app.radio('Encryption', 'KMS'));
  const key = app.select('KMS key');
  openChoice(key);
  await waitFor(() => expect(option(key, KEY_ARN)).toBeInTheDocument());
  expect(option(key, KEY_ARN)).toHaveTextContent('alias/held');
  expect(option(key, KEY_ARN)).toHaveTextContent('alias/second-alias');
  expect(option(key, KEY_ARN)).toHaveTextContent('held');
  expect(option(key, KEY_ARN)).toHaveTextContent('ENCRYPT_DECRYPT');
  expect(option(key, KEY_ARN)).toHaveTextContent('SYMMETRIC_DEFAULT');
  expect(option(key, KEY_ARN)).toHaveTextContent('Template key');
  expect(option(key, 'rsa-arn')).toBeUndefined();
  expect(option(key, 'disabled-arn')).toBeUndefined();
  loadMore(key);
  await waitFor(() =>
    expect(
      sendChoices.mock.calls.some(
        ([command]) => command instanceof ListKeysCommand && command.input.Marker !== undefined,
      ),
    ).toBe(true),
  );
  closeChoice(key);
  openChoice(key);
  await waitFor(() => expect(opened).toBe(2));
  await act(async () => older.resolve({ Keys: [{ KeyId: 'obsolete' }] }));
  await waitFor(() => expect(option(key, KEY_ARN)).toBeInTheDocument());
  expect(option(key, OTHER_KEY_ARN)).toBeUndefined();
  loadMore(key);
  await waitFor(() => expect(option(key, OTHER_KEY_ARN)).toBeInTheDocument());
  expect(option(key, OTHER_KEY_ARN)).toHaveTextContent('other');
  expect(option(key, OTHER_KEY_ARN)).not.toHaveTextContent('ENCRYPT_DECRYPT');
  expect(option(key, OTHER_KEY_ARN)).not.toHaveTextContent('Template key');
  const markers = sendChoices.mock.calls
    .filter(([command]) => command instanceof ListKeysCommand)
    .map(([command]) => (command as ListKeysCommand).input.Marker);
  expect(markers).toEqual([undefined, 'keys/+ marker', undefined, 'keys/+ marker']);
  const aliasMarkers = sendChoices.mock.calls
    .filter(([command]) => command instanceof ListAliasesCommand)
    .map(([command]) => (command as ListAliasesCommand).input.Marker);
  expect(aliasMarkers).toEqual([undefined, 'alias-page', undefined, 'alias-page']);
});

it('shows the fixed options and empty-list wording while AES256 performs no key read', async () => {
  sendChoices.mockResolvedValue({});
  const app = openForm();
  const locked = app.select('KMS key');
  openChoice(locked);
  expect(locked.isDisabled()).toBe(true);
  expect(sendChoices).not.toHaveBeenCalled();
  const role = app.select('Custom role');
  openChoice(role);
  expect(await screen.findByText('No roles found.')).toBeVisible();
  expect(option(role, '')).toHaveTextContent('Omit the role on create or send an empty string to clear it.');
  closeChoice(role);
  fireEvent.click(app.radio('Encryption', 'KMS'));
  const key = app.select('KMS key');
  openChoice(key);
  expect(await screen.findByText('No enabled symmetric keys found.')).toBeVisible();
  expect(option(key, '')).toHaveTextContent('Send KMS without a key ARN.');
});

it('restores the original key after switching to AES256 and back to starting KMS', async () => {
  const app = openForm({ edit: true });
  await screen.findByRole('button', { name: 'Save changes' });
  await app.choose('KMS key', OTHER_KEY_ARN);
  fireEvent.click(app.radio('Encryption', 'AES256'));
  expect(app.select('KMS key').isDisabled()).toBe(true);
  fireEvent.click(app.radio('Encryption', 'KMS'));
  expect(app.select('KMS key').findTrigger().getElement()).toHaveAccessibleDescription(KEY_ARN);
  expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
  fireEvent.click(app.radio('Encryption', 'AES256'));
  submitEdit();
  await screen.findByRole('status', { name: 'Action result' });
  expectWrite({ prefix: PREFIX, encryptionConfiguration: { encryptionType: 'AES256' } });
});

it.each([false, true])(
  'keeps both held ARNs across later pages, including exhausted lists (found %s)',
  async (found) => {
    sendChoices.mockImplementation((command) => {
      if (command instanceof ListRolesCommand) {
        return Promise.resolve(
          command.input.Marker === 'roles-2'
            ? { Roles: found ? [ROLE] : [] }
            : { Roles: [OTHER_ROLE], IsTruncated: true, Marker: 'roles-2' },
        );
      }
      if (command instanceof ListAliasesCommand) return Promise.resolve({});
      if (command instanceof ListKeysCommand) {
        return Promise.resolve(
          command.input.Marker === 'keys-2'
            ? { Keys: found ? [KEY] : [] }
            : { Keys: [OTHER_KEY], NextMarker: 'keys-2' },
        );
      }
      if (command instanceof DescribeKeyCommand)
        return Promise.resolve(keyMetadata(command.input.KeyId === 'held' ? KEY : OTHER_KEY));
      return Promise.reject(new Error('Unexpected command'));
    });
    const app = openForm({ edit: true });
    await screen.findByRole('button', { name: 'Save changes' });
    for (const [label, arn, available] of [
      ['Custom role', ROLE_ARN, OTHER_ROLE_ARN],
      ['KMS key', KEY_ARN, OTHER_KEY_ARN],
    ] as const) {
      const choice = app.select(label);
      expect(choice.findTrigger().getElement()).toHaveTextContent(arn);
      openChoice(choice);
      await waitFor(() => expect(option(choice, available)).toBeInTheDocument());
      expect(screen.queryByText("Not in the emulator's list")).not.toBeInTheDocument();
      loadMore(choice);
      if (found) await waitFor(() => expect(option(choice, arn)).toBeInTheDocument());
      else expect(await screen.findByText("Not in the emulator's list")).toBeVisible();
      expect(choice.findTrigger().getElement()).toHaveAccessibleDescription(expect.stringContaining(arn));
      act(() => choice.selectOptionByValue(available));
      expect(choice.findTrigger().getElement()).toHaveAccessibleDescription(expect.stringContaining(available));
      await app.choose(label, '');
      expect(choice.findTrigger().getElement()).not.toHaveTextContent(arn);
      expect(screen.queryByText("Not in the emulator's list")).not.toBeInTheDocument();
    }
  },
);

const failures = [
  {
    operation: 'ListRoles',
    failure: failed('AccessDeniedException', 'Role lookup denied.'),
    message: 'Role lookup denied.',
  },
  { operation: 'ListAliases', failure: new TypeError('failed to fetch'), message: 'Check the engine connection.' },
  {
    operation: 'ListKeys',
    failure: failed('EmulatorUnavailable', 'No emulator answer.', 502),
    message: 'Check the emulator in Connection status.',
  },
  {
    operation: 'DescribeKey',
    failure: failed('InvalidParameterException', 'Key lookup refused.'),
    message: 'Key lookup refused.',
  },
];

it.each(failures)(
  'reports a failed $operation with the reason and retries without changing other fields',
  async ({ operation, failure, message }) => {
    const original = required(sendChoices.getMockImplementation());
    let refused = false;
    sendChoices.mockImplementation((command, options) => {
      if (!refused && command.constructor.name === `${operation}Command`) {
        refused = true;
        return Promise.reject(failure);
      }
      return original(command, options);
    });
    send.mockResolvedValueOnce(reply(HELD));
    const app = openForm({ edit: true });
    await screen.findByRole('button', { name: 'Save changes' });
    enter('Description', 'left as entered');
    const choice = app.select(operation === 'ListRoles' ? 'Custom role' : 'KMS key');
    openChoice(choice);
    await waitFor(() => expect(choice.findErrorRecoveryButton()).not.toBeNull());
    expect(screen.getByText((content) => content.includes(message))).toBeVisible();
    expect(screen.getByText((content) => content.includes(operation))).toBeVisible();
    expect(screen.queryByText("Not in the emulator's list")).not.toBeInTheDocument();
    expect(choice.findTrigger().getElement()).toHaveAccessibleDescription(
      expect.stringContaining(operation === 'ListRoles' ? ROLE_ARN : KEY_ARN),
    );
    act(() => choice.findErrorRecoveryButton()?.click());
    await waitFor(() => expect(option(choice, operation === 'ListRoles' ? ROLE_ARN : KEY_ARN)).toBeInTheDocument());
    expect(text('Description')).toHaveValue('left as entered');
  },
);

it.each(['ListRoles', 'ListAliases', 'ListKeys', 'DescribeKey'])(
  'visibly disables the action after a 501 from %s',
  async (operation) => {
    const original = required(sendChoices.getMockImplementation());
    sendChoices.mockImplementation((command, options) =>
      command.constructor.name === `${operation}Command`
        ? Promise.reject(failed('NotImplemented', 'Operation unavailable.', 501))
        : original(command, options),
    );
    const app = openForm();
    const label = operation === 'ListRoles' ? 'Custom role' : 'KMS key';
    if (label === 'KMS key') fireEvent.click(app.radio('Encryption', 'KMS'));
    openChoice(app.select(label));
    expect(await screen.findByRole('alert')).toHaveTextContent('Not implemented by the emulator');
    expect(screen.getByRole('alert')).toHaveTextContent(operation);
    expect(app.select(label).findTrigger().getElement()).toBeDisabled();
  },
);
