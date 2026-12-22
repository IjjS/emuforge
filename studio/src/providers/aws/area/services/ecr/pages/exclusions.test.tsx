import {
  DeregisterPullTimeUpdateExclusionCommand,
  ListPullTimeUpdateExclusionsCommand,
  RegisterPullTimeUpdateExclusionCommand,
  type ListPullTimeUpdateExclusionsResponse,
} from '@aws-sdk/client-ecr';
import { ListRolesCommand, ListUsersCommand } from '@aws-sdk/client-iam';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useRef } from 'react';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createAwsClient } from '../../../../../../lib/aws/client-factory';
import { AreaRootContext } from '../../../area-root';
import { AreaFlash, FlashAnnouncer } from '../../../components/area-flash';
import type { AreaConnection } from '../../../components/emulator-line';
import { PageFlashContext } from '../../../components/page-flash';
import { PageResourcesContext } from '../../../components/page-resources';
import { useAreaFlash } from '../../../components/use-area-flash';
import { LIST_EXCLUSIONS, REGISTER_EXCLUSION, REMOVE_EXCLUSION } from '../exclusions-api';
import { ExclusionsPage } from './exclusions';

vi.mock('../../../../../../lib/aws/client-factory', () => ({ createAwsClient: vi.fn() }));

const endpoint = 'http://127.0.0.1:8314';
const settingsPath = '/aws/ecr/registry-settings';
const register = 'Register exclusion';
const remove = 'Remove pull time update exclusion?';
const upper = 'arn:aws:iam::111122223333:user/team/Alice';
const lower = 'arn:aws:iam::111122223333:user/team/alice';
const later = 'arn:aws-us-gov:iam::111122223333:role/external/nested/PULLER';
const roleArn = 'arn:aws:iam::000000000000:role/ci/Puller';
const userArn = 'arn:aws:iam::000000000000:user/team/Alice';
const newArn = 'arn:aws:iam::000000000000:user/Other';
const role = { RoleName: 'Puller', Arn: roleArn, Path: '/ci/', Description: 'Pulls release images.' };
const user = { UserName: 'Alice', Arn: userArn, Path: '/team/' };
const fresh = { UserName: 'Other', Arn: newArn, Path: '/' };
const nextToken = 'opaque-token';
const first = { pullTimeUpdateExclusions: [upper, lower], nextToken };
const last = { pullTimeUpdateExclusions: [later] };
const connection = { engineOrigin: endpoint, result: undefined };

type Command =
  | ListPullTimeUpdateExclusionsCommand
  | RegisterPullTimeUpdateExclusionCommand
  | DeregisterPullTimeUpdateExclusionCommand
  | ListRolesCommand
  | ListUsersCommand;
const send = vi.fn<(command: Command, options: { abortSignal: AbortSignal }) => Promise<unknown>>();

function commands<T extends Command>(kind: new (input: T['input']) => T) {
  return send.mock.calls.flatMap(([command, opts]) =>
    command instanceof kind ? [{ input: command.input, ...opts }] : [],
  );
}

const reads = () => commands(ListPullTimeUpdateExclusionsCommand);
const registrations = () => commands(RegisterPullTimeUpdateExclusionCommand);
const removals = () => commands(DeregisterPullTimeUpdateExclusionCommand);
const roles = () => commands(ListRolesCommand);
const users = () => commands(ListUsersCommand);

type Write = 'register' | 'remove';

function isWrite(command: Command, kind: Write) {
  return kind === 'register'
    ? command instanceof RegisterPullTimeUpdateExclusionCommand
    : command instanceof DeregisterPullTimeUpdateExclusionCommand;
}

function normalAnswer(command: Command): object {
  if (command instanceof ListPullTimeUpdateExclusionsCommand)
    return command.input.nextToken === undefined ? first : last;
  if (command instanceof ListRolesCommand) return { Roles: [role] };
  if (command instanceof ListUsersCommand) return { Users: [user] };
  return {};
}

function refusal(name: string, message: string, httpStatusCode = 400) {
  return { name, message, $fault: 'client', $metadata: { httpStatusCode } };
}

function deferred<T = object>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

beforeEach(() => {
  send.mockReset();
  send.mockImplementation(async (command) => normalAnswer(command));
  vi.mocked(createAwsClient).mockReturnValue({ send } as unknown as ReturnType<typeof createAwsClient>);
});

function renderPage(initialConnection: AreaConnection = connection) {
  const resources = vi.fn();
  const client = new QueryClient();
  function Area({ at, open }: { at: AreaConnection; open: boolean }) {
    const root = useRef<HTMLDivElement>(null);
    const flash = useAreaFlash('/aws/ecr/pull-time-update-exclusions', 0, true, 0);
    return (
      <AreaRootContext.Provider value={root}>
        <div ref={root}>
          <PageResourcesContext.Provider value={resources}>
            <PageFlashContext.Provider value={flash.pageFlash}>
              <div aria-label="Page flash">
                {flash.shown !== null && (
                  <AreaFlash result={flash.shown} onDismiss={flash.dismiss} onAnnounce={flash.announce} />
                )}
              </div>
              <FlashAnnouncer announcement={flash.announcement} />
              {open && <ExclusionsPage connection={at} registrySettingsPath={settingsPath} />}
            </PageFlashContext.Provider>
          </PageResourcesContext.Provider>
        </div>
      </AreaRootContext.Provider>
    );
  }
  const viewAt = (at: AreaConnection, open: boolean) => (
    <MemoryRouter>
      <QueryClientProvider client={client}>
        <Area at={at} open={open} />
      </QueryClientProvider>
    </MemoryRouter>
  );
  const view = render(viewAt(initialConnection, true));
  return { resources, show: (at = initialConnection, open = true) => view.rerender(viewAt(at, open)) };
}

const button = (name: string) => screen.getByRole('button', { name });
const click = (name: string) => fireEvent.click(button(name));
const flash = () => screen.getByLabelText('Page flash');
const table = () => within(screen.getByRole('table', { name: 'Pull time update exclusions' }));
function cells() {
  const wrapper = createWrapper().findTable();
  if (wrapper === null) throw new Error('Expected an exclusions table');
  return wrapper.findRows().map((_, index) => wrapper.findBodyCell(index + 1, 2)?.getElement().textContent);
}
const selectRow = async (arn: string) => fireEvent.click(await table().findByRole('radio', { name: arn }));
const expectRows = (rows: string[]) => waitFor(() => expect(cells()).toEqual(rows));
const expectNoSelection = () => expect(table().queryByRole('radio', { checked: true })).toBeNull();
function expectDisabled(element: HTMLElement) {
  if (element.hasAttribute('aria-disabled')) expect(element).toHaveAttribute('aria-disabled', 'true');
  else expect(element).toBeDisabled();
}

async function openRegister() {
  click(register);
  return screen.findByRole('dialog', { name: register });
}

async function openRemove(arn = upper) {
  await selectRow(arn);
  click('Remove');
  return screen.findByRole('dialog', { name: remove });
}

function picker(dialog: HTMLElement) {
  const select = createWrapper(dialog).findSelect();
  if (select === null) throw new Error('Expected an IAM principal selector');
  return select;
}

async function findChoice(select: ReturnType<typeof picker>, arn: string) {
  await waitFor(() => expect(select.findDropdown().findOptionByValue(arn)).not.toBeNull());
  return select.findDropdown().findOptionByValue(arn);
}

async function chooseRole(dialog: HTMLElement) {
  const select = picker(dialog);
  act(() => select.openDropdown());
  await findChoice(select, roleArn);
  act(() => select.selectOptionByValue(roleArn));
}

function typeConfirmation(dialog: HTMLElement, value: string) {
  fireEvent.change(within(dialog).getByRole('textbox', { name: 'To confirm, type “remove” in the field.' }), {
    target: { value },
  });
}

async function prepareWrite(kind: Write) {
  if (kind === 'register') {
    const dialog = await openRegister();
    await chooseRole(dialog);
    return {
      dialog,
      submit: within(dialog).getByRole('button', { name: register }),
      writes: registrations,
      arn: roleArn,
    };
  }
  const dialog = await openRemove();
  typeConfirmation(dialog, 'remove');
  return { dialog, submit: within(dialog).getByRole('button', { name: 'Remove' }), writes: removals, arn: upper };
}

it('lists exact case-sensitive ARNs with no dates and goes forward, back and refreshes using API tokens', async () => {
  const { resources } = renderPage();
  await expectRows([upper, lower]);
  expect(resources).toHaveBeenCalledWith({ word: 'pull time update exclusions' });
  expect(screen.getByRole('link', { name: 'Registry settings' })).toHaveAttribute('href', settingsPath);
  expect(
    table()
      .getAllByRole('columnheader')
      .map((header) => header.textContent)
      .filter(Boolean),
  ).toEqual(['Pull time update exclusion selection', 'Principal ARN']);
  expectDisabled(button('Remove'));
  await selectRow(lower);
  click('Next page');
  await expectRows([later]);
  expectNoSelection();
  expectDisabled(button('Next page'));
  click('Refresh');
  await expectRows([later]);
  await selectRow(later);
  click('Previous page');
  await expectRows([upper, lower]);
  expectNoSelection();
  expect(reads().map(({ input }) => input)).toEqual([
    { maxResults: 25 },
    { maxResults: 25, nextToken },
    { maxResults: 25, nextToken },
    { maxResults: 25 },
  ]);
});

it('shows subject loading and the contextual empty list with no forward action', async () => {
  const answer = deferred<ListPullTimeUpdateExclusionsResponse>();
  send.mockReturnValueOnce(answer.promise);
  renderPage();
  expect(await screen.findByText('Loading pull time update exclusions…')).toBeVisible();
  await act(async () => answer.resolve({ pullTimeUpdateExclusions: [] }));
  expect(await screen.findByText('No pull time update exclusions')).toBeVisible();
  expectDisabled(button('Next page'));
  expect(cells()).toEqual([]);
  expect(reads().map(({ input }) => input)).toEqual([{ maxResults: 25 }]);
});

it('registers the exact ARN selected from roles and users and preserves a duplicate refusal', async () => {
  send.mockImplementation(async (command) => {
    if (command instanceof RegisterPullTimeUpdateExclusionCommand && registrations().length === 1) {
      throw refusal('ExclusionAlreadyExistsException', 'Exclusion already registered for this principal.');
    }
    if (command instanceof ListPullTimeUpdateExclusionsCommand && registrations().length === 2) {
      return { pullTimeUpdateExclusions: [userArn] };
    }
    return normalAnswer(command);
  });

  renderPage();
  await expectRows([upper, lower]);
  click('Next page');
  await expectRows([later]);
  await selectRow(later);

  const dialog = await openRegister();
  const submit = within(dialog).getByRole('button', { name: register });
  expectDisabled(submit);
  fireEvent.click(submit);
  expect(registrations()).toHaveLength(0);

  const select = picker(dialog);
  act(() => select.openDropdown());
  const roleOption = await findChoice(select, roleArn);
  expect(roleOption?.getElement()).toHaveTextContent('Puller');
  expect(roleOption?.getElement()).toHaveTextContent(roleArn);
  expect(roleOption?.getElement()).toHaveTextContent('/ci/');
  expect(roleOption?.getElement()).toHaveTextContent('Pulls release images.');
  const dropdown = within(select.findDropdown().getElement());
  fireEvent.click(dropdown.getByRole('button', { name: 'Load more' }));
  const userOption = await findChoice(select, userArn);
  expect(userOption?.getElement()).toHaveTextContent('Alice');
  expect(userOption?.getElement()).toHaveTextContent(userArn);
  expect(userOption?.getElement()).toHaveTextContent('/team/');
  expect(select.findDropdown().findOptions()).toHaveLength(2);

  act(() => select.selectOptionByValue(userArn));
  fireEvent.click(submit);
  expect(await within(dialog).findByText('Could not register exclusion.')).toBeVisible();
  expect(within(dialog).getByRole('group', { name: /Could not register exclusion/ })).toHaveTextContent(
    'ExclusionAlreadyExistsException: Exclusion already registered',
  );
  expect(select.findTrigger().getElement()).toHaveTextContent(userArn);
  fireEvent.click(submit);
  await expectRows([userArn]);
  expectNoSelection();
  expect(flash()).toHaveTextContent(`Exclusion registered for ${userArn}.`);
  expect(registrations().map(({ input }) => input)).toEqual([{ principalArn: userArn }, { principalArn: userArn }]);
  expect(reads().at(-1)?.input).toEqual({ maxResults: 25 });
});

it('removes only the confirmed case variant and reloads after a missing refusal with its returned reason', async () => {
  send.mockImplementation(async (command) => {
    if (command instanceof DeregisterPullTimeUpdateExclusionCommand && command.input.principalArn === lower) {
      throw refusal('ExclusionNotFoundException', 'The exclusion has already been removed.');
    }
    if (command instanceof ListPullTimeUpdateExclusionsCommand && removals().length > 0) {
      return { pullTimeUpdateExclusions: removals().length === 1 ? [lower] : [] };
    }
    return normalAnswer(command);
  });
  renderPage();
  const dialog = await openRemove();
  expect(dialog).toHaveTextContent(upper);
  typeConfirmation(dialog, 'REMOVE');
  const submit = within(dialog).getByRole('button', { name: 'Remove' });
  expectDisabled(submit);
  fireEvent.click(submit);
  expect(removals()).toHaveLength(0);
  typeConfirmation(dialog, 'remove');
  fireEvent.click(submit);
  await expectRows([lower]);
  expectNoSelection();
  expect(flash()).toHaveTextContent(`Exclusion removed for ${upper}.`);

  const missingDialog = await openRemove(lower);
  typeConfirmation(missingDialog, 'remove');
  fireEvent.click(within(missingDialog).getByRole('button', { name: 'Remove' }));
  expect(await within(flash()).findByText('Exclusion was not found.')).toBeVisible();
  expect(flash()).toHaveTextContent('ExclusionNotFoundException: The exclusion has already been removed.');
  expect(await screen.findByText('No pull time update exclusions')).toBeVisible();
  expect(screen.queryByRole('dialog', { name: remove })).toBeNull();
  expect(removals().map(({ input }) => input)).toEqual([{ principalArn: upper }, { principalArn: lower }]);
  expect(reads().map(({ input }) => input)).toEqual([{ maxResults: 25 }, { maxResults: 25 }, { maxResults: 25 }]);
});

function escape() {
  fireEvent.keyDown(document.activeElement as Element, { key: 'Escape', code: 'Escape', keyCode: 27 });
}

describe.each(['register', 'remove'] as const)('%s dialog', (kind) => {
  it.each(['Cancel', 'Close dialog', 'Escape'])(
    'dismisses by %s without sending the prepared write',
    async (dismiss) => {
      renderPage();
      const { dialog, writes } = await prepareWrite(kind);
      if (dismiss === 'Escape') escape();
      else fireEvent.click(within(dialog).getByRole('button', { name: dismiss }));
      await waitFor(() => expect(dialog).not.toBeInTheDocument());
      expect(writes()).toHaveLength(0);
    },
  );

  it('blocks dismissal and rapid repeated submission and preserves the draft and returned denial', async () => {
    const write = deferred();
    send.mockImplementation(async (command) => (isWrite(command, kind) ? write.promise : normalAnswer(command)));
    renderPage();
    const { dialog, submit, writes, arn } = await prepareWrite(kind);
    fireEvent.click(submit);
    fireEvent.click(submit);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close dialog' }));
    escape();
    expect(dialog).toBeVisible();
    expect(writes().map(({ input }) => input)).toEqual([{ principalArn: arn }]);

    await act(async () => write.reject(refusal('AccessDeniedException', 'The engine refused this principal.', 403)));
    expect(
      await within(dialog).findByRole('group', { name: (name) => name.includes('The engine refused this principal.') }),
    ).toHaveTextContent('AccessDeniedException: The engine refused this principal.');
    if (kind === 'register') expect(picker(dialog).findTrigger().getElement()).toHaveTextContent(arn);
    else expect(within(dialog).getByRole('textbox')).toHaveValue('remove');
    expect(submit).not.toHaveAttribute('aria-disabled', 'true');
  });

  it('keeps a 501 operation visible and unavailable inside and after closing the dialog', async () => {
    const operation = kind === 'register' ? REGISTER_EXCLUSION : REMOVE_EXCLUSION;
    send.mockImplementation(async (command) => {
      if (isWrite(command, kind)) throw refusal('NotImplemented', 'Unavailable.', 501);
      return normalAnswer(command);
    });
    renderPage();
    const { dialog, submit, writes } = await prepareWrite(kind);
    fireEvent.click(submit);
    expect(await within(dialog).findByText('Not implemented by the emulator')).toBeVisible();
    expect(within(dialog).getByRole('group', { name: /Not implemented by the emulator/ })).toHaveTextContent(operation);
    expectDisabled(submit);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(dialog).not.toBeInTheDocument());
    expectDisabled(button(kind === 'register' ? register : 'Remove'));
    expect(writes()).toHaveLength(1);
  });

  it.each(['before the old read', 'after the old read', 'with its own error'])(
    'keeps the named success when the new read finishes %s',
    async (timing) => {
      const oldRead = deferred<ListPullTimeUpdateExclusionsResponse>();
      const newRead = deferred<ListPullTimeUpdateExclusionsResponse>();
      send.mockImplementation(async (command) => {
        const fallback = normalAnswer(command);
        if (!(command instanceof ListPullTimeUpdateExclusionsCommand)) return fallback;
        if (reads().length === 2) return oldRead.promise;
        if (reads().length === 3) return newRead.promise;
        return fallback;
      });

      renderPage();
      await expectRows([upper, lower]);
      const { dialog, submit, arn } = await prepareWrite(kind);
      click('Refresh');
      await waitFor(() => expect(reads()).toHaveLength(2));
      fireEvent.click(submit);
      const verb = kind === 'register' ? 'registered' : 'removed';
      await waitFor(() => expect(flash()).toHaveTextContent(`Exclusion ${verb} for ${arn}.`));
      expect(dialog).not.toBeInTheDocument();
      await waitFor(() => expect(reads()).toHaveLength(3));
      expect(reads()[1]?.abortSignal.aborted).toBe(true);
      const freshRows = kind === 'register' ? [roleArn] : [lower];
      const staleRows = ['arn:aws:iam::111122223333:user/stale'];
      if (timing === 'after the old read') {
        await act(async () => oldRead.resolve({ pullTimeUpdateExclusions: staleRows, nextToken: 'stale' }));
        expect(cells()).toEqual([]);
      }
      if (timing === 'with its own error') {
        await act(async () => newRead.reject(refusal('ServerException', 'The refreshed list failed.')));
        expect(await screen.findByText('The pull time update exclusions could not be read')).toBeVisible();
        expect(table().getByText('ServerException', { exact: true })).toBeVisible();
      } else {
        await act(async () => newRead.resolve({ pullTimeUpdateExclusions: freshRows }));
        await expectRows(freshRows);
      }
      if (timing !== 'after the old read') {
        await act(async () => oldRead.resolve({ pullTimeUpdateExclusions: staleRows, nextToken: 'stale' }));
      }
      expect(cells()).toEqual(timing === 'with its own error' ? [] : freshRows);
      expectDisabled(button('Next page'));
      expect(flash()).toHaveTextContent(`Exclusion ${verb} for ${arn}.`);
      expect(reads()[2]?.input).toEqual({ maxResults: 25 });
    },
  );
});

it.each([
  [refusal('AccessDenied', 'The read was denied.', 403), 'Access denied', 'The read was denied.'],
  [
    refusal('ServerException', 'The list could not be read.'),
    'The pull time update exclusions could not be read',
    'ServerException',
  ],
  [
    refusal('EmulatorUnavailable', 'The local target timed out.', 503),
    'The emulator did not answer',
    'Check that the local emulator is running.',
  ],
  [
    new TypeError('Failed to fetch'),
    /The EmuForge engine at .* did not answer/,
    'Check that the EmuForge engine is running.',
  ],
])('shows the read failure and retries successfully', async (failure, summary, detail) => {
  send.mockRejectedValueOnce(failure);
  renderPage();
  const status = table();
  if (typeof summary === 'string') {
    expect(await status.findByText(summary)).toBeVisible();
  } else {
    expect(await status.findByText('did not answer', { exact: false })).toHaveTextContent(summary);
  }
  expect(status.getByRole('button', { name: 'Retry' }).closest('td')).toHaveTextContent(detail);
  fireEvent.click(status.getByRole('button', { name: 'Retry' }));
  await expectRows([upper, lower]);
  expect(reads().map(({ input }) => input)).toEqual([{ maxResults: 25 }, { maxResults: 25 }]);
});

it('names an unavailable list operation and disables its refresh', async () => {
  send.mockRejectedValueOnce(refusal('NotImplemented', 'Unavailable.', 501));
  renderPage();
  expect(await screen.findByText('Not implemented by the emulator')).toBeVisible();
  expect(table().getByText(new RegExp(LIST_EXCLUSIONS))).toBeVisible();
  expectDisabled(button('Refresh'));
  expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
  expect(reads()).toHaveLength(1);
});

it('clears the old target selection and draft on a target change at the same engine address', async () => {
  const atTarget = (target: string): AreaConnection => ({
    engineOrigin: endpoint,
    result: { kind: 'connected', target, checkedAt: 0, emulator: { port: 8317, endpoint: 'https://127.0.0.1:8317' } },
  });
  const newTargetRows = deferred<ListPullTimeUpdateExclusionsResponse>();
  const oldChoices = deferred();
  const oldList = deferred<ListPullTimeUpdateExclusionsResponse>();
  send.mockImplementation(async (command) => {
    if (command instanceof ListRolesCommand && roles().length === 1) return oldChoices.promise;
    if (command instanceof ListPullTimeUpdateExclusionsCommand) {
      if (reads().length === 2) return oldList.promise;
      if (reads().length === 3) return newTargetRows.promise;
    }
    return normalAnswer(command);
  });
  const view = renderPage(atTarget('original'));
  await expectRows([upper, lower]);
  await selectRow(lower);
  const dialog = await openRegister();
  act(() => picker(dialog).openDropdown());
  await waitFor(() => expect(roles()).toHaveLength(1));
  click('Refresh');
  await waitFor(() => expect(reads()).toHaveLength(2));

  view.show(atTarget('replacement'));
  await waitFor(() => expect(reads()).toHaveLength(3));
  expect(dialog).not.toBeInTheDocument();
  expectNoSelection();
  expect(reads()[1]?.abortSignal.aborted).toBe(true);
  expect(roles()[0]?.abortSignal.aborted).toBe(true);
  expect(reads()[2]?.input).toEqual({ maxResults: 25 });
  await act(async () => newTargetRows.resolve({ pullTimeUpdateExclusions: [lower] }));
  await act(async () => oldList.resolve(last));
  await expectRows([lower]);
  expectNoSelection();
  const reset = await openRegister();
  expectDisabled(within(reset).getByRole('button', { name: register }));
  await act(async () => oldChoices.resolve({ Roles: [role] }));
  expect(roles()).toHaveLength(1);
});

it('discards superseded refresh and entry reads even when their answers arrive after the newest page', async () => {
  const older = deferred<ListPullTimeUpdateExclusionsResponse>();
  const refreshed = deferred<ListPullTimeUpdateExclusionsResponse>();
  const latest = deferred<ListPullTimeUpdateExclusionsResponse>();
  send.mockReturnValueOnce(older.promise).mockReturnValueOnce(refreshed.promise).mockReturnValueOnce(latest.promise);

  const view = renderPage();
  await waitFor(() => expect(reads()).toHaveLength(1));
  click('Refresh');
  await waitFor(() => expect(reads()).toHaveLength(2));
  view.show(connection, false);
  view.show(connection, true);
  await waitFor(() => expect(reads()).toHaveLength(3));
  expect(
    reads()
      .slice(0, 2)
      .map(({ abortSignal }) => abortSignal.aborted),
  ).toEqual([true, true]);
  await act(async () => latest.resolve(last));
  await expectRows([later]);
  await act(async () => refreshed.resolve(first));
  await act(async () => older.resolve(first));
  expect(cells()).toEqual([later]);
  expectDisabled(button('Next page'));
});

it('shows loading and an empty choices message when both roles and users are absent', async () => {
  const answer = deferred();
  send.mockImplementation(async (command) => {
    if (command instanceof ListRolesCommand) return answer.promise;
    if (command instanceof ListUsersCommand) return { Users: [] };
    return normalAnswer(command);
  });
  renderPage();
  const dialog = await openRegister();
  const select = picker(dialog);
  act(() => select.openDropdown());
  const dropdown = within(select.findDropdown().getElement());
  expect(await dropdown.findByText('Loading IAM principals')).toBeVisible();
  await act(async () => answer.resolve({ Roles: [] }));
  expect(await dropdown.findByText('No IAM users or roles available')).toBeVisible();
  expect(roles().map(({ input }) => input)).toEqual([{ MaxItems: 50 }]);
  expect(users().map(({ input }) => input)).toEqual([{ MaxItems: 50 }]);
});

it('retries a failed choices page, keeps the selection and reads anew on reopening', async () => {
  send.mockImplementation(async (command) => {
    if (command instanceof ListUsersCommand) {
      if (users().length === 1) throw refusal('ServiceFailure', 'Users were refused.');
      return { Users: users().length > 2 ? [user, fresh] : [user] };
    }
    return normalAnswer(command);
  });
  renderPage();
  const dialog = await openRegister();
  await chooseRole(dialog);
  const select = picker(dialog);
  act(() => select.openDropdown());
  await findChoice(select, roleArn);
  const dropdown = within(select.findDropdown().getElement());
  fireEvent.click(dropdown.getByRole('button', { name: 'Load more' }));
  expect(await dropdown.findByText(/ServiceFailure: Users were refused/)).toBeVisible();
  expect(select.findTrigger().getElement()).toHaveTextContent(roleArn);
  fireEvent.click(dropdown.getByRole('button', { name: 'Retry' }));
  await findChoice(select, userArn);
  expect(select.findDropdown().findOptionByValue(newArn)).toBeNull();
  fireEvent.mouseDown(select.findTrigger().getElement());
  expect(select.findTrigger().getElement()).toHaveAttribute('aria-expanded', 'false');
  act(() => select.openDropdown());
  await findChoice(select, roleArn);
  fireEvent.click(await within(select.findDropdown().getElement()).findByRole('button', { name: 'Load more' }));
  await findChoice(select, newArn);
  expect(select.findTrigger().getElement()).toHaveTextContent(roleArn);
  expect(roles()).toHaveLength(3);
});

it('ignores a late choice page after reopening its picker', async () => {
  const old = deferred();
  send.mockImplementation(async (command) => {
    if (command instanceof ListRolesCommand) {
      if (roles().length === 1) return old.promise;
      return { Roles: [] };
    }
    if (command instanceof ListUsersCommand) return { Users: [fresh] };
    return normalAnswer(command);
  });
  renderPage();
  const select = picker(await openRegister());
  act(() => select.openDropdown());
  await waitFor(() => expect(roles()).toHaveLength(1));
  fireEvent.mouseDown(select.findTrigger().getElement());
  expect(select.findTrigger().getElement()).toHaveAttribute('aria-expanded', 'false');
  act(() => select.openDropdown());
  await findChoice(select, newArn);
  expect(roles()[0]?.abortSignal.aborted).toBe(true);
  await act(async () => old.resolve({ Roles: [role] }));
  expect(select.findDropdown().findOptionByValue(roleArn)).toBeNull();
  expect(select.findDropdown().findOptionByValue(newArn)).not.toBeNull();
});
