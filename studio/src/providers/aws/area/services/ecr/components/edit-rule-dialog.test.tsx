import { DescribePullThroughCacheRulesCommand, UpdatePullThroughCacheRuleCommand } from '@aws-sdk/client-ecr';
import { ListRolesCommand } from '@aws-sdk/client-iam';
import { ListSecretsCommand } from '@aws-sdk/client-secrets-manager';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useRef, useState } from 'react';
import { MemoryRouter } from 'react-router';
import { beforeEach, expect, it, vi } from 'vitest';

import { createAwsClient } from '../../../../../../lib/aws/client-factory';
import { RequestError } from '../../../../../../lib/aws/request';
import { AreaRootContext } from '../../../area-root';
import { DESCRIBE_RULES, UPDATE_RULE } from '../rules-api';
import { EditRuleDialog } from './edit-rule-dialog';

vi.mock('../../../../../../lib/aws/client-factory', () => ({ createAwsClient: vi.fn() }));

const endpoint = 'http://127.0.0.1:8309';
const prefix = 'team/app/';
const connection = { engineOrigin: endpoint, result: undefined };
const firstSecret = {
  Name: 'ecr-pullthroughcache/first',
  ARN: 'arn:aws:secretsmanager:us-east-1:000000000000:secret:ecr-pullthroughcache/first-Aa1Bb2',
};
const secondSecret = {
  Name: 'ecr-pullthroughcache/second',
  ARN: 'arn:aws:secretsmanager:us-east-1:000000000000:secret:ecr-pullthroughcache/second',
};
const firstRole = { RoleName: 'first', Arn: 'arn:aws:iam::000000000000:role/first' };
const secondRole = { RoleName: 'second', Arn: 'arn:aws:iam::000000000000:role/second' };
const rule = {
  ecrRepositoryPrefix: prefix,
  upstreamRegistryUrl: 'fresh.example',
  credentialArn: firstSecret.ARN,
  customRoleArn: firstRole.Arn,
};
const found = { pullThroughCacheRules: [rule] };
const read =
  vi.fn<(command: DescribePullThroughCacheRulesCommand, options: { abortSignal: AbortSignal }) => Promise<unknown>>();
const save = vi.fn<(command: UpdatePullThroughCacheRuleCommand) => Promise<unknown>>();

beforeEach(() => {
  read.mockReset();
  read.mockResolvedValue(found);
  save.mockReset();
  save.mockResolvedValue({});
  vi.mocked(createAwsClient).mockImplementation(
    () =>
      ({
        send: (
          command:
            | ListSecretsCommand
            | ListRolesCommand
            | DescribePullThroughCacheRulesCommand
            | UpdatePullThroughCacheRuleCommand,
          options: { abortSignal: AbortSignal },
        ) => {
          if (command instanceof DescribePullThroughCacheRulesCommand) return read(command, options);
          if (command instanceof UpdatePullThroughCacheRuleCommand) return save(command);
          if (command instanceof ListSecretsCommand)
            return Promise.resolve({ SecretList: [firstSecret, secondSecret] });
          return Promise.resolve({ Roles: [firstRole, secondRole] });
        },
      }) as unknown as ReturnType<typeof createAwsClient>,
  );
});

const modalName = 'Edit pull through cache rule';
const modal = () => screen.findByRole('dialog', { name: modalName });
const withinModal = () => within(screen.getByRole('dialog', { name: modalName }));
const action = () => withinModal().getByRole('button', { name: 'Save changes' });
const cancel = () => withinModal().getByRole('button', { name: 'Cancel' });

function expectUnchangedSave() {
  expect(action()).toHaveAttribute('aria-disabled', 'true');
  expect(action()).toHaveAccessibleDescription('Change the credential or role to save.');
}

function open(onSubmitting?: () => void) {
  const client = new QueryClient();
  const updated = vi.fn();
  const dismissed = vi.fn();
  const unavailable = vi.fn();
  function Area() {
    const root = useRef<HTMLDivElement>(null);
    const [visible, setVisible] = useState(true);
    return (
      <AreaRootContext.Provider value={root}>
        <div ref={root}>
          <button onClick={() => setVisible(true)}>Open edit</button>
          {visible && (
            <EditRuleDialog
              prefix={prefix}
              connection={connection}
              {...(onSubmitting ? { onSubmitting } : {})}
              onUpdated={(name) => {
                updated(name);
                setVisible(false);
              }}
              onDismiss={() => {
                dismissed();
                setVisible(false);
              }}
              onUnavailable={unavailable}
            />
          )}
        </div>
      </AreaRootContext.Provider>
    );
  }
  render(
    <MemoryRouter>
      <QueryClientProvider client={client}>
        <Area />
      </QueryClientProvider>
    </MemoryRouter>,
  );
  return { client, updated, dismissed, unavailable };
}

const choice = (index: number) => {
  const element = screen.getByRole('dialog', { name: modalName });
  const select = createWrapper(element).findAllSelects()[index];
  if (!select) throw new Error('Expected an authentication choice in the edit dialog');
  return select;
};

async function choose(index: number, arn: string) {
  await within(await modal()).findByText('fresh.example');
  const select = choice(index);
  select.openDropdown();
  await waitFor(() => expect(select.findDropdown().findOptionByValue(arn)).not.toBeNull());
  act(() => select.selectOptionByValue(arn));
}

it('reads exactly the selected prefix and initializes from the matching fresh answer', async () => {
  let resolve = () => {};
  read.mockImplementationOnce(
    () =>
      new Promise((finish) => {
        resolve = () => finish({ pullThroughCacheRules: [{ ...rule, ecrRepositoryPrefix: 'other' }, rule] });
      }),
  );
  open();
  await modal();
  expect(await withinModal().findByText('Loading pull through cache rule…')).toBeInTheDocument();
  expect(action()).toBeDisabled();
  expect(withinModal().queryByRole('button', { name: /Credential ARN/ })).not.toBeInTheDocument();
  expect(read.mock.calls[0]?.[0].input).toStrictEqual({ ecrRepositoryPrefixes: [prefix] });
  resolve();
  expect(await withinModal().findByText('fresh.example')).toBeInTheDocument();
  expect(withinModal().getByText(prefix)).toBeInTheDocument();
  const credential = choice(0).findTrigger().getElement();
  const role = choice(1).findTrigger().getElement();
  expect(credential.textContent).toBe('Stored credential');
  expect(role.textContent).toBe('Stored role');
  expect(credential).toHaveAccessibleDescription(expect.stringContaining(firstSecret.ARN));
  expect(credential).toHaveAccessibleDescription(
    expect.stringContaining('Lists secrets whose names start with ecr-pullthroughcache/.'),
  );
  expect(credential).toHaveAccessibleDescription(expect.stringContaining('A stored credential can only be replaced.'));
  expect(role).toHaveAccessibleDescription(firstRole.Arn);
  choice(1).openDropdown();
  await waitFor(() => expect(role.textContent).toBe(firstRole.RoleName));
  expect(role).toHaveAccessibleDescription(firstRole.Arn);
  expectUnchangedSave();
  expect(save).not.toHaveBeenCalled();
});

it('explains why both absent members make a rule ineligible for editing', async () => {
  read.mockResolvedValueOnce({
    pullThroughCacheRules: [{ ecrRepositoryPrefix: prefix, upstreamRegistryUrl: 'fresh.example' }],
  });
  open();
  const body = within(await modal());
  expect(await body.findByText(/This rule was created without a credential or role/)).toBeInTheDocument();
  expect(body.queryByRole('button', { name: 'Save changes' })).not.toBeInTheDocument();
  fireEvent.click(cancel());
  await waitFor(() => expect(screen.queryByRole('dialog', { name: modalName })).not.toBeInTheDocument());
  expect(save).not.toHaveBeenCalled();
});

const changes = [
  { name: 'add credential to an empty role', start: { customRoleArn: '' }, secret: secondSecret.ARN },
  { name: 'add role', start: { credentialArn: firstSecret.ARN }, role: secondRole.Arn },
  { name: 'replace credential', start: rule, secret: secondSecret.ARN },
  { name: 'replace role', start: rule, role: secondRole.Arn },
  { name: 'replace both', start: rule, secret: secondSecret.ARN, role: secondRole.Arn },
  { name: 'clear role', start: rule, role: '' },
  { name: 'clear role and replace credential', start: rule, secret: secondSecret.ARN, role: '' },
];

it.each(changes)('sends only the differences to $name', async ({ start, secret, role }) => {
  read.mockResolvedValueOnce({
    pullThroughCacheRules: [{ ecrRepositoryPrefix: prefix, upstreamRegistryUrl: 'fresh.example', ...start }],
  });
  const { updated } = open();
  await within(await modal()).findByText('fresh.example');
  expectUnchangedSave();
  if (start.customRoleArn === '') {
    expect(withinModal().getByText('Lists secrets whose names start with ecr-pullthroughcache/.')).toBeVisible();
    expect(withinModal().queryByText('A stored credential can only be replaced.')).not.toBeInTheDocument();
    expect(choice(1).findTrigger().getElement()).toHaveTextContent('No role');
    await choose(1, '');
    expectUnchangedSave();
  }
  if (secret !== undefined) await choose(0, secret);
  if (role !== undefined) await choose(1, role);
  fireEvent.click(action());
  await waitFor(() => expect(updated).toHaveBeenCalledExactlyOnceWith(prefix));
  expect(save).toHaveBeenCalledTimes(1);
  expect(save.mock.calls[0]?.[0].input).toStrictEqual({
    ecrRepositoryPrefix: prefix,
    ...(secret === undefined ? {} : { credentialArn: secret }),
    ...(role === undefined ? {} : { customRoleArn: role }),
  });
});

it('cannot submit a change that has been reverted to the starting values', async () => {
  open();
  await choose(0, secondSecret.ARN);
  await choose(1, '');
  expect(action()).toBeEnabled();
  expect(action()).not.toHaveAttribute('aria-disabled');
  expect(action()).not.toHaveAccessibleDescription();
  await choose(0, firstSecret.ARN);
  await choose(1, firstRole.Arn);
  expectUnchangedSave();
  fireEvent.click(action());
  expect(save).not.toHaveBeenCalled();
});

it('retries a refused read and shows only the fresh answer', async () => {
  read.mockRejectedValueOnce(
    new RequestError({ kind: 'access-denied', operation: DESCRIBE_RULES, message: '<inspect denied>' }),
  );
  open();
  expect(await within(await modal()).findByText(/DescribePullThroughCacheRules was refused/)).toHaveTextContent(
    '<inspect denied>',
  );
  expect(action()).toBeDisabled();
  fireEvent.click(withinModal().getByRole('button', { name: 'Retry' }));
  expect(await withinModal().findByText('fresh.example')).toBeInTheDocument();
  expect(read.mock.calls.map(([command]) => command.input)).toStrictEqual([
    { ecrRepositoryPrefixes: [prefix] },
    { ecrRepositoryPrefixes: [prefix] },
  ]);
});

const missingFailure = (operation: string) =>
  new RequestError({
    kind: 'other',
    operation,
    code: 'PullThroughCacheRuleNotFoundException',
    message: 'Rule is gone.',
  });

it.each(['reported missing', 'empty', 'unrelated'])(
  'shows a named missing rule when the exact read is %s',
  async (answer) => {
    if (answer === 'reported missing') read.mockRejectedValueOnce(missingFailure(DESCRIBE_RULES));
    else
      read.mockResolvedValueOnce({
        pullThroughCacheRules: answer === 'empty' ? [] : [{ ...rule, ecrRepositoryPrefix: 'other' }],
      });
    const { dismissed } = open();
    expect(await within(await modal()).findByRole('alert')).toHaveTextContent(`Rule ${prefix} not found`);
    expect(withinModal().getByText('Close this dialog, then refresh the list.')).toBeInTheDocument();
    expect(action()).toBeDisabled();
    fireEvent.click(cancel());
    expect(dismissed).toHaveBeenCalledTimes(1);
    expect(save).not.toHaveBeenCalled();
  },
);

it('keeps changed choices across a generic refusal and puts a missing secret beside its field', async () => {
  save
    .mockRejectedValueOnce(
      new RequestError({
        kind: 'other',
        operation: UPDATE_RULE,
        code: 'InvalidParameterException',
        message: '<bad combination>',
      }),
    )
    .mockRejectedValueOnce(
      new RequestError({
        kind: 'other',
        operation: UPDATE_RULE,
        code: 'SecretNotFoundException',
        message: '<missing credential>',
      }),
    );
  open();
  await choose(0, secondSecret.ARN);
  await choose(1, secondRole.Arn);
  fireEvent.click(action());
  expect(await withinModal().findByRole('group', { name: (name) => name.includes(UPDATE_RULE) })).toHaveTextContent(
    `${UPDATE_RULE} failed`,
  );
  expect(withinModal().getByRole('group', { name: /<bad combination>/ })).toHaveTextContent('<bad combination>');
  fireEvent.click(action());
  const field = await withinModal().findByRole('button', { name: /Credential ARN/ });
  await waitFor(() => expect(field).toHaveAccessibleDescription(expect.stringContaining('<missing credential>')));
  expect(field).toHaveAccessibleDescription(expect.stringContaining(UPDATE_RULE));
  expect(field).toHaveAccessibleDescription(expect.stringContaining(secondSecret.ARN));
  expect(choice(1).findTrigger().getElement()).toHaveAccessibleDescription(secondRole.Arn);
  expect(action()).toBeEnabled();
});

it('keeps a missing rule on save distinct from a missing credential', async () => {
  save.mockRejectedValueOnce(missingFailure(UPDATE_RULE));
  open();
  await choose(0, secondSecret.ARN);
  fireEvent.click(action());
  expect(
    await withinModal().findByRole('group', { name: (name) => name.includes(`Rule ${prefix} not found`) }),
  ).toHaveTextContent(`Rule ${prefix} not found`);
  expect(action()).toBeDisabled();
  expect(cancel()).toBeEnabled();
});

it.each([DESCRIBE_RULES, UPDATE_RULE])('reports %s when the emulator returns 501', async (operation) => {
  const failure = new RequestError({ kind: 'not-implemented', operation });
  if (operation === DESCRIBE_RULES) read.mockRejectedValueOnce(failure);
  else save.mockRejectedValueOnce(failure);
  const { unavailable } = open();
  await modal();
  if (operation === UPDATE_RULE) {
    await choose(0, secondSecret.ARN);
    fireEvent.click(action());
  }
  expect(
    await (operation === DESCRIBE_RULES
      ? withinModal().findByRole('alert')
      : withinModal().findByRole('group', { name: /Not implemented by the emulator/ })),
  ).toHaveTextContent(`The emulator answered 501 Not Implemented for ${operation}`);
  expect(action()).toBeDisabled();
  expect(cancel()).toBeEnabled();
  expect(unavailable).toHaveBeenCalledExactlyOnceWith(operation);
});

it.each(['Cancel', 'Escape', 'Close'])(
  'dismisses an edited idle dialog via %s without sending an update',
  async (method) => {
    const { dismissed } = open();
    await choose(0, secondSecret.ARN);
    if (method === 'Escape') fireEvent.keyDown(cancel(), { key: 'Escape', code: 'Escape', keyCode: 27 });
    else fireEvent.click(withinModal().getByRole('button', { name: method }));
    expect(dismissed).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog', { name: /Discard/ })).not.toBeInTheDocument();
    expect(save).not.toHaveBeenCalled();
  },
);

it('keeps a pending save single and invalidates the reads without refetching before reporting success', async () => {
  let finish = () => {};
  save.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = () => resolve({});
      }),
  );
  const { client, dismissed, updated } = open();
  await choose(0, secondSecret.ARN);
  const invalidate = vi.spyOn(client, 'invalidateQueries');
  const submit = action();
  fireEvent.click(submit);
  fireEvent.click(submit);
  fireEvent.click(withinModal().getByRole('button', { name: 'Close' }));
  expect(save).toHaveBeenCalledTimes(1);
  expect(dismissed).not.toHaveBeenCalled();
  expect(updated).not.toHaveBeenCalled();
  finish();
  await waitFor(() => expect(updated).toHaveBeenCalledExactlyOnceWith(prefix));
  expect(screen.queryByRole('dialog', { name: modalName })).not.toBeInTheDocument();
  expect(read).toHaveBeenCalledTimes(1);
  expect(invalidate.mock.calls.map(([options]) => options)).toEqual(
    expect.arrayContaining([
      { queryKey: ['ecr', DESCRIBE_RULES, 'list', endpoint, 25], refetchType: 'none' },
      { queryKey: ['ecr', DESCRIBE_RULES, 'rule', endpoint, prefix], refetchType: 'none' },
    ]),
  );
  expect(invalidate.mock.invocationCallOrder.at(-1)).toBeLessThan(updated.mock.invocationCallOrder[0] ?? 0);
});

it('cannot initialize a new opening from a read that was pending when the previous dialog closed', async () => {
  let oldAnswer = () => {};
  read.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        oldAnswer = () => resolve({ pullThroughCacheRules: [{ ...rule, upstreamRegistryUrl: 'old.example' }] });
      }),
  );
  open();
  await modal();
  await waitFor(() => expect(read).toHaveBeenCalledTimes(1));
  fireEvent.click(cancel());
  expect(read.mock.calls[0]?.[1].abortSignal.aborted).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'Open edit' }));
  const body = within(await modal());
  expect(await body.findByText('fresh.example')).toBeInTheDocument();
  await act(async () => {
    oldAnswer();
  });
  expect(read).toHaveBeenCalledTimes(2);
  expect(body.getByText('fresh.example')).toBeInTheDocument();
  expect(body.queryByText('old.example')).not.toBeInTheDocument();
});

it('reports only a real submit before dispatch, even when the write is refused', async () => {
  const submitted = vi.fn();
  save.mockRejectedValueOnce(missingFailure(UPDATE_RULE));
  const { updated } = open(submitted);
  await within(await modal()).findByText('fresh.example');
  fireEvent.click(action());
  expect(submitted).not.toHaveBeenCalled();
  await choose(0, secondSecret.ARN);
  fireEvent.click(action());
  fireEvent.click(action());
  expect(submitted).toHaveBeenCalledTimes(1);
  expect(submitted.mock.invocationCallOrder[0]).toBeLessThan(save.mock.invocationCallOrder[0] ?? 0);
  expect(
    await withinModal().findByRole('group', { name: (name) => name.includes(`Rule ${prefix} not found`) }),
  ).toHaveTextContent(`Rule ${prefix} not found`);
  expect(updated).not.toHaveBeenCalled();
});

it('announces each identical credential refusal through the field live region', async () => {
  const failure = new RequestError({
    kind: 'other',
    operation: UPDATE_RULE,
    code: 'SecretNotFoundException',
    message: 'The selected credential no longer exists.',
  });
  save.mockRejectedValue(failure);
  open();
  await choose(0, secondSecret.ARN);
  const dialog = await modal();
  const field = choice(0).findTrigger().getElement();
  const submit = action();
  const refusal =
    /UpdatePullThroughCacheRule failed.*SecretNotFoundException.*The selected credential no longer exists/;
  const liveRegions = () => Array.from(document.querySelectorAll('[aria-live="assertive"]'));
  const initialRegions = liveRegions();

  vi.useFakeTimers();
  try {
    for (const submission of [1, 2]) {
      await act(async () => {
        submit.focus();
        fireEvent.click(submit);
      });
      const region = liveRegions().find((element) => !initialRegions.includes(element));
      expect(region).toBeDefined();
      if (!region) throw new Error('Missing the field announcement region.');
      expect(region).toBeEmptyDOMElement();
      expect(region.closest('[aria-hidden="true"], [inert]')).toBeNull();
      expect(dialog.closest('[aria-modal="true"]') === null || dialog.contains(region)).toBe(true);
      await act(async () => vi.runOnlyPendingTimersAsync());
      expect(liveRegions().filter((element) => refusal.test(element.textContent ?? ''))).toEqual([region]);
      expect(submit).toHaveFocus();
      expect(save).toHaveBeenCalledTimes(submission);
      expect(field).toHaveAccessibleDescription(expect.stringMatching(refusal));
      expect(field).toHaveAccessibleDescription(expect.stringContaining(secondSecret.ARN));
    }
    const previous = liveRegions().find((element) => refusal.test(element.textContent ?? ''));
    const updates = vi.fn();
    const observer = new MutationObserver(updates);
    if (!previous) throw new Error('Missing the last field announcement.');
    observer.observe(previous, { subtree: true, childList: true, characterData: true });
    try {
      act(() => choice(1).openDropdown());
      act(() => choice(1).closeDropdown());
      await act(async () => vi.runOnlyPendingTimersAsync());
      expect(updates).not.toHaveBeenCalled();
      expect(liveRegions().filter((element) => refusal.test(element.textContent ?? ''))).toEqual([previous]);
    } finally {
      observer.disconnect();
    }
  } finally {
    vi.useRealTimers();
  }
});
