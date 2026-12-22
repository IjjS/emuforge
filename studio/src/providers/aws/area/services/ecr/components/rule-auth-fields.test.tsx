import { ListRolesCommand } from '@aws-sdk/client-iam';
import { ListSecretsCommand } from '@aws-sdk/client-secrets-manager';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';

import { createAwsClient } from '../../../../../../lib/aws/client-factory';
import { RequestError, type RequestFailure } from '../../../../../../lib/aws/request';
import { NOT_IN_LIST } from '../../../components/choice-select';
import { startingRuleAuthentication, type StoredAuthentication } from '../rule-form';
import { RuleAuthFields } from './rule-auth-fields';

vi.mock('../../../../../../lib/aws/client-factory', () => ({ createAwsClient: vi.fn() }));

const endpoint = 'http://127.0.0.1:8309';
const sendSecrets = vi.fn<(command: ListSecretsCommand) => Promise<unknown>>();
const sendRoles = vi.fn<(command: ListRolesCommand) => Promise<unknown>>();
const secret = {
  Name: 'ecr-pullthroughcache/one',
  ARN: 'arn:aws:secretsmanager:us-east-1:000000000000:secret:ecr-pullthroughcache/one',
};
const anotherSecret = { Name: secret.Name, ARN: `${secret.ARN}-altA12` };
const role = { RoleName: 'outside', Arn: 'arn:aws:iam::000000000000:role/outside', AssumeRolePolicyDocument: '{}' };
const anotherRole = { RoleName: 'second', Arn: 'arn:aws:iam::000000000000:role/second' };
const secretInput = { MaxResults: 50, Filters: [{ Key: 'name', Values: ['ecr-pullthroughcache/'] }] };
const roleInput = { MaxItems: 50 };

beforeEach(() => {
  sendSecrets.mockReset();
  sendRoles.mockReset();
  vi.mocked(createAwsClient).mockImplementation(
    () =>
      ({
        send: (command: ListSecretsCommand | ListRolesCommand) =>
          command instanceof ListSecretsCommand ? sendSecrets(command) : sendRoles(command),
      }) as unknown as ReturnType<typeof createAwsClient>,
  );
});

function open(stored: StoredAuthentication = {}) {
  function Form() {
    const [value, setValue] = useState(() => startingRuleAuthentication(stored));
    return (
      <RuleAuthFields
        connection={{ engineOrigin: endpoint, result: undefined }}
        stored={stored}
        value={value}
        onChange={setValue}
      />
    );
  }
  const { container } = render(
    <QueryClientProvider client={new QueryClient()}>
      <Form />
    </QueryClientProvider>,
  );
  function choice(index: number) {
    const select = createWrapper(container).findAllSelects()[index];
    if (!select) throw new Error('Expected the authentication choice');
    return select;
  }
  const details = (index: number) =>
    createWrapper(container).findAllFormFields()[index]?.findConstraint()?.getElement();
  const selectedArn = (index: number) => details(index)?.querySelector('.aws-area-value-address')?.textContent;
  return { secrets: () => choice(0), roles: () => choice(1), details, selectedArn };
}

type Select = ReturnType<ReturnType<typeof open>['secrets']>;
const trigger = (select: Select) => select.findTrigger().getElement();
const option = (select: Select, arn: string) => select.findDropdown().findOptionByValue(arn)?.getElement();

async function selectValue(select: Select, arn: string) {
  await waitFor(() => expect(option(select, arn)).toBeInTheDocument());
  act(() => select.selectOptionByValue(arn));
}

it('reads each opening fresh and follows the exact secret token and role marker on demand', async () => {
  sendSecrets
    .mockResolvedValueOnce({ SecretList: [secret], NextToken: 'secrets+next' })
    .mockResolvedValueOnce({ SecretList: [anotherSecret] })
    .mockResolvedValueOnce({ SecretList: [anotherSecret] });
  sendRoles
    .mockResolvedValueOnce({ Roles: [role], IsTruncated: true, Marker: 'roles+next' })
    .mockResolvedValueOnce({ Roles: [anotherRole] })
    .mockResolvedValueOnce({ Roles: [anotherRole] });
  const { secrets, roles, selectedArn } = open();
  expect(sendSecrets).not.toHaveBeenCalled();
  expect(sendRoles).not.toHaveBeenCalled();

  secrets().openDropdown();
  await waitFor(() => expect(option(secrets(), secret.ARN)).toHaveTextContent(secret.Name + secret.ARN));
  expect(secrets().findFilteringInput()).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
  await selectValue(secrets(), anotherSecret.ARN);
  expect(trigger(secrets())).toHaveTextContent(anotherSecret.Name);
  expect(selectedArn(0)).toBe(anotherSecret.ARN);
  secrets().openDropdown();
  await waitFor(() => {
    expect(sendSecrets).toHaveBeenCalledTimes(3);
    expect(option(secrets(), anotherSecret.ARN)).toBeInTheDocument();
    expect(option(secrets(), secret.ARN)).toBeUndefined();
  });
  await selectValue(secrets(), anotherSecret.ARN);
  expect(sendSecrets.mock.calls.map(([command]) => command.input)).toStrictEqual([
    secretInput,
    { ...secretInput, NextToken: 'secrets+next' },
    secretInput,
  ]);

  roles().openDropdown();
  await waitFor(() => expect(option(roles(), role.Arn)).toHaveTextContent(role.RoleName + role.Arn));
  expect(roles().findFilteringInput()).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
  await selectValue(roles(), role.Arn);
  roles().openDropdown();
  await selectValue(roles(), anotherRole.Arn);
  expect(trigger(roles())).toHaveTextContent(anotherRole.RoleName);
  expect(selectedArn(1)).toBe(anotherRole.Arn);
  expect(selectedArn(0)).toBe(anotherSecret.ARN);
  expect(sendRoles.mock.calls.map(([command]) => command.input)).toStrictEqual([
    roleInput,
    { ...roleInput, Marker: 'roles+next' },
    roleInput,
  ]);
});

it('distinguishes loading from empty and keeps the omission choices usable', async () => {
  let finish = () => {};
  sendSecrets.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = () => resolve({ SecretList: [] });
      }),
  );
  sendRoles.mockResolvedValueOnce({ Roles: [] });
  const { secrets, roles } = open();
  secrets().openDropdown();
  await waitFor(() => {
    expect(sendSecrets).toHaveBeenCalledTimes(1);
    expect(secrets().findDropdown().getElement()).toHaveTextContent('Loading secrets');
  });
  expect(option(secrets(), '')).toHaveTextContent('NoneOmit the credential ARN.');
  finish();
  await waitFor(() => expect(secrets().findDropdown().getElement()).toHaveTextContent('No matching secrets'));
  expect(trigger(secrets())).toHaveAccessibleDescription('Lists secrets whose names start with ecr-pullthroughcache/.');
  await selectValue(secrets(), '');
  roles().openDropdown();
  await waitFor(() => expect(roles().findDropdown().getElement()).toHaveTextContent('No roles'));
  expect(option(roles(), '')).toHaveTextContent('NoneOmit the custom role ARN.');
  await selectValue(roles(), '');
});

it('retries the failed first and further secret page and retains the chosen ARN', async () => {
  const refusal = new RequestError({
    kind: 'access-denied',
    operation: 'ListSecrets',
    message: 'Session cannot list secrets.',
  });
  const badPage = new RequestError({
    kind: 'other',
    operation: 'ListSecrets',
    code: 'InvalidParameter',
    message: '<token rejected>',
  });
  sendSecrets
    .mockRejectedValueOnce(refusal)
    .mockResolvedValueOnce({ SecretList: [secret] })
    .mockResolvedValueOnce({ SecretList: [secret], NextToken: 'next-page' })
    .mockRejectedValueOnce(badPage)
    .mockResolvedValueOnce({ SecretList: [anotherSecret] });
  const { secrets, selectedArn } = open();
  secrets().openDropdown();
  await screen.findByText(/ListSecrets was refused: Session cannot list secrets/);
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  await selectValue(secrets(), secret.ARN);

  secrets().openDropdown();
  fireEvent.click(await screen.findByRole('button', { name: 'Load more' }));
  await screen.findByText(/InvalidParameter: <token rejected>/);
  expect(trigger(secrets())).toHaveTextContent(secret.Name);
  expect(selectedArn(0)).toBe(secret.ARN);
  expect(screen.getByText('ListSecrets failed.')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  await waitFor(() => expect(option(secrets(), anotherSecret.ARN)).toBeInTheDocument());
  expect(selectedArn(0)).toBe(secret.ARN);
  expect(sendSecrets.mock.calls.map(([command]) => command.input)).toStrictEqual([
    secretInput,
    secretInput,
    secretInput,
    { ...secretInput, NextToken: 'next-page' },
    { ...secretInput, NextToken: 'next-page' },
  ]);
});

it.each([
  [{ kind: 'engine-did-not-answer', operation: 'ListRoles' }, /Check the engine/],
  [
    { kind: 'emulator-did-not-answer', operation: 'ListRoles', message: 'Emulator timed out.' },
    /Check the emulator. Emulator timed out/,
  ],
] satisfies [RequestFailure, RegExp][])('shows connection guidance for %j and can retry', async (failure, guidance) => {
  sendRoles.mockRejectedValueOnce(new RequestError(failure)).mockResolvedValueOnce({ Roles: [role] });
  const { roles } = open();
  roles().openDropdown();
  expect(await screen.findByText(guidance)).toHaveTextContent('ListRoles failed.');
  fireEvent.click(await screen.findByRole('button', { name: 'Retry' }));
  await selectValue(roles(), role.Arn);
});

it('keeps an unimplemented choice operation visible and unavailable while the other remains usable', async () => {
  sendSecrets.mockRejectedValueOnce(new RequestError({ kind: 'not-implemented', operation: 'ListSecrets' }));
  sendRoles.mockResolvedValueOnce({ Roles: [role] });
  const { secrets, roles } = open();
  secrets().openDropdown();
  expect(await screen.findByText(/The emulator answered 501 Not Implemented for ListSecrets/)).toBeInTheDocument();
  expect(trigger(secrets())).toBeDisabled();
  expect(trigger(roles())).toBeEnabled();
  roles().openDropdown();
  await selectValue(roles(), role.Arn);
  expect(sendSecrets).toHaveBeenCalledTimes(1);
});

it('keeps both starting values through later pages and only marks an unlisted value at exhaustion', async () => {
  const missingRole = 'arn:aws:iam::000000000000:role/team/nested/not-listed';
  sendSecrets
    .mockResolvedValueOnce({ SecretList: [secret], NextToken: 'next' })
    .mockResolvedValueOnce({ SecretList: [anotherSecret] });
  sendRoles
    .mockResolvedValueOnce({ Roles: [role], IsTruncated: true, Marker: 'next' })
    .mockResolvedValueOnce({ Roles: [anotherRole] });
  const { secrets, roles, details, selectedArn } = open({
    credentialArn: anotherSecret.ARN,
    customRoleArn: missingRole,
  });
  expect(trigger(secrets()).textContent).toBe('Stored credential');
  expect(trigger(secrets())).not.toHaveTextContent(anotherSecret.ARN);
  expect(selectedArn(0)).toBe(anotherSecret.ARN);
  expect(trigger(roles()).textContent).toBe('Stored role');
  expect(trigger(roles())).not.toHaveTextContent(missingRole);
  expect(selectedArn(1)).toBe(missingRole);
  expect(details(1)?.querySelector('wbr')).toBeInTheDocument();
  expect(sendSecrets).not.toHaveBeenCalled();
  expect(sendRoles).not.toHaveBeenCalled();

  secrets().openDropdown();
  const moreSecrets = await screen.findByRole('button', { name: 'Load more' });
  expect(trigger(secrets()).textContent).toBe('Stored credential');
  expect(details(0)).not.toHaveTextContent(NOT_IN_LIST);
  fireEvent.click(moreSecrets);
  expect(selectedArn(0)).toBe(anotherSecret.ARN);
  expect(option(secrets(), '')).toBeUndefined();
  await waitFor(() => expect(option(secrets(), anotherSecret.ARN)).toBeInTheDocument());
  await waitFor(() => expect(trigger(secrets()).textContent).toBe(anotherSecret.Name));
  expect(selectedArn(0)).toBe(anotherSecret.ARN);
  await selectValue(secrets(), anotherSecret.ARN);
  expect(selectedArn(0)).toBe(anotherSecret.ARN);

  roles().openDropdown();
  const more = await screen.findByRole('button', { name: 'Load more' });
  expect(selectedArn(1)).toBe(missingRole);
  expect(option(roles(), '')).toHaveTextContent('No roleSend an empty custom role ARN.');
  fireEvent.click(more);
  const unlisted = await screen.findByText(NOT_IN_LIST);
  expect(details(1)).toContainElement(unlisted);
  expect(selectedArn(1)).toBe(missingRole);
  expect(trigger(roles()).textContent).toBe('Stored role');
  await selectValue(roles(), anotherRole.Arn);
  expect(selectedArn(1)).toBe(anotherRole.Arn);
  expect(details(1)).not.toHaveTextContent(NOT_IN_LIST);
});

it('keeps the literal ARN and a neutral label for an unheld credential ending in my-secret', async () => {
  const arn = 'arn:aws:secretsmanager:us-east-1:000000000000:secret:ecr-pullthroughcache/my-secret';
  sendSecrets.mockResolvedValueOnce({ SecretList: [secret], NextToken: 'next' }).mockResolvedValueOnce({
    SecretList: [anotherSecret],
  });
  const { secrets, details, selectedArn } = open({ credentialArn: arn });
  expect(trigger(secrets()).textContent).toBe('Stored credential');
  expect(selectedArn(0)).toBe(arn);

  secrets().openDropdown();
  const more = await screen.findByRole('button', { name: 'Load more' });
  expect(details(0)).not.toHaveTextContent(NOT_IN_LIST);
  fireEvent.click(more);
  const unlisted = await screen.findByText(NOT_IN_LIST);
  expect(details(0)).toContainElement(unlisted);
  expect(details(0)?.querySelector('wbr')).toBeInTheDocument();
  expect(trigger(secrets()).textContent).toBe('Stored credential');
  expect(selectedArn(0)).toBe(arn);
});
