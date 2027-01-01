import { DescribeKeyCommand, ListAliasesCommand, ListKeysCommand, type KMSClient } from '@aws-sdk/client-kms';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';

import { createAwsClient } from '../../../../../../lib/aws/client-factory';
import type { AreaConnection } from '../../../components/emulator-line';
import type { RepositoryEncryption } from '../repository-form';
import { EncryptionFields } from './encryption-fields';

vi.mock('../../../../../../lib/aws/client-factory', () => ({ createAwsClient: vi.fn() }));

const connection: AreaConnection = {
  engineOrigin: 'http://127.0.0.1:8306',
  result: { kind: 'connected', checkedAt: 0, emulator: { port: 9306, endpoint: 'https://127.0.0.1:9306' } },
};
const send = vi.fn();
const primaryArn = 'arn:aws:kms:us-east-1:000000000000:key/primary';
const otherArn = 'arn:aws:kms:us-east-1:000000000000:key/unaliased';

beforeEach(() => {
  send.mockReset();
  vi.mocked(createAwsClient).mockReturnValue({ send } as unknown as KMSClient);
});

function renderFields(type: RepositoryEncryption['encryptionType'] = 'AES256') {
  const onChange = vi.fn();
  function Form() {
    const [encryption, setEncryption] = useState<RepositoryEncryption>({ encryptionType: type, kmsKey: undefined });
    return (
      <EncryptionFields
        encryption={encryption}
        connection={connection}
        onChange={(next) => {
          onChange(next);
          setEncryption(next);
        }}
      />
    );
  }
  const client = new QueryClient();
  const { container } = render(<Form />, {
    wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
  });
  return {
    onChange,
    select() {
      const select = createWrapper(container).findSelect();
      if (select === null) throw new Error('Expected the KMS key choice');
      return select;
    },
  };
}

function encryptionOptions() {
  const group = createWrapper().findRadioGroup();
  if (group === null) throw new Error('Expected the encryption type choice');
  return { group, options: group.findButtons() };
}

it('offers exactly AES-256 and KMS in order and hides the key choice for AES-256', () => {
  renderFields();

  const { group, options } = encryptionOptions();
  expect(options.map((option) => option.findNativeInput().getElement().value)).toEqual(['AES256', 'KMS']);
  expect(group.findInputByValue('KMS_DSSE')).toBeNull();
  ['AES-256', 'KMS'].forEach((label, index) => {
    const option = options[index];
    if (option === undefined) throw new Error(`Expected the ${label} choice`);
    expect(within(option.findLabel().getElement()).getByText(label, { exact: true })).toBeInTheDocument();
  });
  expect(options[0]?.findDescription()?.getElement().textContent).toBe('The emulator stores the type as AES256.');
  expect(options[1]?.findDescription()?.getElement().textContent).toMatch(
    /^The emulator stores the type as KMS\. It reports the key/,
  );
  expect(group.findInputByValue('AES256')?.getElement()).toBeChecked();
  expect(screen.queryByText('KMS key')).not.toBeInTheDocument();
  expect(send).not.toHaveBeenCalled();
});

it('shows the key choice when KMS is selected, starting at Chosen by the emulator', () => {
  const { onChange } = renderFields();
  const kms = encryptionOptions().group.findInputByValue('KMS');
  if (kms === null) throw new Error('Expected the KMS choice');
  fireEvent.click(kms.getElement());

  expect(onChange).toHaveBeenLastCalledWith({ encryptionType: 'KMS', kmsKey: undefined });
  expect(screen.getByRole('button', { name: 'KMS key Chosen by the emulator No key is sent.' })).toBeInTheDocument();
  expect(send).not.toHaveBeenCalled();
});

it('reads on each opening, offers symmetric keys with their shared descriptions, and selects by ARN', async () => {
  send.mockImplementation(async (command: ListAliasesCommand | ListKeysCommand | DescribeKeyCommand) => {
    if (command instanceof ListAliasesCommand)
      return { Aliases: [{ AliasName: 'alias/team', TargetKeyId: 'primary' }] };
    if (command instanceof ListKeysCommand)
      return { Keys: ['primary', 'unaliased', 'asymmetric'].map((KeyId) => ({ KeyId })) };
    const id = command.input.KeyId;
    return {
      KeyMetadata: {
        Arn: `arn:aws:kms:us-east-1:000000000000:key/${id ?? ''}`,
        KeyState: 'Enabled',
        KeyUsage: 'ENCRYPT_DECRYPT',
        KeySpec: id === 'asymmetric' ? 'RSA_2048' : 'SYMMETRIC_DEFAULT',
        Description: id === 'primary' ? 'Team encryption' : undefined,
      },
    };
  });
  const { select, onChange } = renderFields('KMS');
  act(() => select().openDropdown());
  await waitFor(() => expect(select().findDropdown().findOptions()).toHaveLength(3));

  const dropdown = select().findDropdown();
  expect(dropdown.findOptions()?.[0]?.findLabel().getElement()).toHaveTextContent('Chosen by the emulator');
  expect(dropdown.findOptionByValue(primaryArn)?.findLabel().getElement()).toHaveTextContent('alias/team');
  expect(dropdown.findOptionByValue(primaryArn)?.getElement()).toHaveTextContent(
    'alias/team · ENCRYPT_DECRYPT · SYMMETRIC_DEFAULT · Team encryption',
  );
  expect(dropdown.findOptionByValue(primaryArn)?.getElement()).toHaveTextContent('primary');
  expect(dropdown.findOptionByValue(otherArn)?.findLabel().getElement()).toHaveTextContent('unaliased');
  expect(dropdown.findOptionByValue(otherArn)?.getElement()).toHaveTextContent('SYMMETRIC_DEFAULT');
  act(() => select().selectOptionByValue(primaryArn));
  expect(onChange).toHaveBeenLastCalledWith({
    encryptionType: 'KMS',
    kmsKey: expect.objectContaining({ arn: primaryArn }),
  });
  await waitFor(() => expect(select().findTrigger().getElement()).toHaveAttribute('aria-expanded', 'false'));

  act(() => select().openDropdown());
  await waitFor(() => expect(select().findDropdown().findOptions()).toHaveLength(3));
  expect(send.mock.calls.filter(([command]) => command instanceof ListAliasesCommand)).toHaveLength(2);
  expect(send.mock.calls.filter(([command]) => command instanceof ListKeysCommand)).toHaveLength(2);
  expect(send.mock.calls.filter(([command]) => command instanceof DescribeKeyCommand)).toHaveLength(6);
});

it('shows a failed key read with Retry while keeping the default selectable', async () => {
  send.mockRejectedValue({
    name: 'DependencyTimeoutException',
    message: 'Could not read aliases.',
    $fault: 'client',
    $metadata: { httpStatusCode: 400 },
  });
  const { select, onChange } = renderFields('KMS');
  act(() => select().openDropdown());
  expect(await screen.findByText(/DependencyTimeoutException: Could not read aliases\./)).toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  await waitFor(() => expect(send).toHaveBeenCalledTimes(2));
  act(() => select().selectOptionByValue(''));
  expect(onChange).toHaveBeenLastCalledWith({ encryptionType: 'KMS', kmsKey: undefined });
});
