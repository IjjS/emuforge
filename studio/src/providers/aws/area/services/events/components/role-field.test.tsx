import { IAMClient, ListRolesCommand, type ListRolesCommandOutput } from '@aws-sdk/client-iam';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';

import { createAwsClient } from '../../../../../../lib/aws/client-factory';
import { NOT_IN_LIST } from '../../../components/choice-select';
import { ROLE_PAGE_SIZE, type RoleChoice } from '../../../components/role-choices';
import { RoleField } from './role-field';

vi.mock('../../../../../../lib/aws/client-factory', () => ({ createAwsClient: vi.fn() }));

const endpoint = 'http://127.0.0.1:8308';
const noneDescription = 'The rule has no role.';
const arn = 'arn:aws:iam::111122223333:role/outside-studio';
const send =
  vi.fn<(command: ListRolesCommand, options: { abortSignal: AbortSignal }) => Promise<ListRolesCommandOutput>>();
const roles = { Roles: [{ RoleName: 'outside-studio', Arn: arn }], $metadata: {} } as ListRolesCommandOutput;

beforeEach(() => {
  send.mockReset();
  const client = Object.assign(Object.create(IAMClient.prototype) as IAMClient, { send });
  vi.mocked(createAwsClient).mockReturnValue(client);
});

function renderField(start?: RoleChoice) {
  const change = vi.fn();
  function Field() {
    const [value, setValue] = useState(start);
    return (
      <RoleField
        connection={{ engineOrigin: endpoint, result: undefined }}
        start={start}
        value={value}
        noneDescription={noneDescription}
        onChange={(role) => {
          change(role);
          setValue(role);
        }}
      />
    );
  }

  const { container } = render(
    <QueryClientProvider client={new QueryClient()}>
      <Field />
    </QueryClientProvider>,
  );
  const select = createWrapper(container).findSelect();
  if (!select) throw new Error('Expected the role select');
  return { select, change };
}

it('opens from None, reads roles on each opening, and returns the role or None when chosen', async () => {
  let answer: (output: ListRolesCommandOutput) => void = () => undefined;
  send
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    )
    .mockResolvedValueOnce(roles);
  const { select, change } = renderField();
  const trigger = select.findTrigger().getElement();
  expect(trigger).toHaveAccessibleName(`Role None ${noneDescription}`);
  expect(send).not.toHaveBeenCalled();
  select.openDropdown();
  const dropdown = select.findDropdown();
  await waitFor(() => {
    expect(send).toHaveBeenCalledExactlyOnceWith(expect.any(ListRolesCommand), {
      abortSignal: expect.any(AbortSignal),
    });
    expect(dropdown.getElement()).toHaveTextContent('Loading roles');
  });
  expect(send.mock.calls[0]?.[0].input).toStrictEqual({ MaxItems: ROLE_PAGE_SIZE });
  answer(roles);
  await waitFor(() => expect(dropdown.findOptionByValue(arn)?.getElement()).toHaveTextContent(`outside-studio${arn}`));
  act(() => select.selectOptionByValue(arn));
  expect(change).toHaveBeenLastCalledWith({ name: 'outside-studio', arn });

  select.openDropdown();
  await waitFor(() => {
    expect(send).toHaveBeenCalledTimes(2);
    expect(select.findDropdown().findOptionByValue(arn)).not.toBeNull();
  });
  act(() => select.selectOptionByValue(''));
  expect(change).toHaveBeenLastCalledWith(undefined);
  expect(trigger).toHaveAccessibleName(`Role None ${noneDescription}`);
});

it('keeps a role that the emulator does not list visible and selected', async () => {
  send.mockResolvedValueOnce(roles);
  const { select, change } = renderField({ name: 'not-an-arn', arn: 'not-an-arn' });
  const trigger = select.findTrigger().getElement();
  expect(trigger).toHaveTextContent('not-an-arn');
  select.openDropdown();
  await waitFor(() => expect(trigger).toHaveTextContent(NOT_IN_LIST));
  expect(trigger).toHaveTextContent('not-an-arn');
  expect(select.findDropdown().findOptionByValue('not-an-arn')).toBeNull();
  expect(change).not.toHaveBeenCalled();
});

it.each([
  [501, 'The emulator answered 501 Not Implemented for ListRoles.'],
  [403, 'ListRoles was refused: Cannot list roles.'],
])('shows the shared choice failure naming ListRoles for HTTP %s and retries', async (httpStatusCode, message) => {
  send
    .mockRejectedValueOnce({
      name: 'AccessDenied',
      $fault: 'client',
      $metadata: { httpStatusCode },
      message: 'Cannot list roles.',
    })
    .mockResolvedValueOnce(roles);
  const { select } = renderField();
  select.openDropdown();
  const dropdown = select.findDropdown();
  await waitFor(() => expect(dropdown.getElement()).toHaveTextContent(message));
  const retry = select.findErrorRecoveryButton();
  expect(retry?.getElement()).toHaveAccessibleName('Retry');
  retry?.click();
  await waitFor(() => expect(dropdown.findOptionByValue(arn)?.getElement()).toBeInTheDocument());
  expect(send).toHaveBeenCalledTimes(2);
});
