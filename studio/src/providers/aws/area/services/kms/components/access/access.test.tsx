import {
  CreateGrantCommand,
  DescribeKeyCommand,
  GetKeyPolicyCommand,
  ListGrantsCommand,
  ListKeyPoliciesCommand,
  NotFoundException,
  PutKeyPolicyCommand,
  RevokeGrantCommand,
} from '@aws-sdk/client-kms';
import { ListRolesCommand, ListUsersCommand } from '@aws-sdk/client-iam';
import Flashbar, { type FlashbarProps } from '@cloudscape-design/components/flashbar';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useRef, useState } from 'react';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { AreaRootContext } from '../../../../area-root';
import { AreaFlash, FlashAnnouncer } from '../../../../components/area-flash';
import { EmulatorLine } from '../../../../components/emulator-line';
import { PageFlashContext, type PageFlash } from '../../../../components/page-flash';
import { useAreaFlash } from '../../../../components/use-area-flash';
import { useKmsKey } from '../../queries';
import { Access, type AccessProps } from './access';

const { send } = vi.hoisted(() => ({ send: vi.fn() }));
vi.mock('../../../../../../../lib/aws/client-factory', () => ({ createAwsClient: () => ({ send }) }));

const KEY_ID = '98e1417e-67c5-4e6f-bbc8-9ee897c848fe';
const OLD_POLICY = '{"Statement":[{"Sid":"Original","Effect":"Allow","Action":"kms:*","Resource":"*"}]}';
const NEW_POLICY = OLD_POLICY.replace('Original', 'Changed');
const SYMMETRIC_KEY = {
  KeyId: KEY_ID,
  Arn: `arn:aws:kms:us-east-1:000000000000:key/${KEY_ID}`,
  Description: 'Key details',
  KeyState: 'Enabled',
  KeySpec: 'SYMMETRIC_DEFAULT',
  KeyUsage: 'ENCRYPT_DECRYPT',
};
const ROLE = {
  RoleName: 'log-writer',
  Arn: 'arn:aws:iam::123456789012:role/log-writer',
  Path: '/',
  Description: 'Writes logs',
};
const GRANTEE = 'arn:aws:iam::123456789012:role/log-writer';
const REFUSAL = 'The local emulator refused the change.';
const online = {
  engineOrigin: 'http://127.0.0.1:8309',
  result: { kind: 'connected', checkedAt: 0, emulator: { port: 9309, endpoint: 'https://127.0.0.1:9309' } },
} as const;
const offline: AccessProps['connection'] = {
  engineOrigin: online.engineOrigin,
  result: { kind: 'engine-unreachable', checkedAt: 1, lastEmulatorPort: online.result.emulator.port },
};

function open({ showConnection = false, ...initial }: Partial<AccessProps> & { showConnection?: boolean } = {}) {
  const client = new QueryClient();

  function Page(props: AccessProps) {
    const { key } = useKmsKey(online.engineOrigin, KEY_ID, true);
    const [items, setItems] = useState<FlashbarProps.MessageDefinition[]>([]);
    const rootRef = useRef<HTMLDivElement>(null);
    return (
      <div ref={rootRef}>
        <AreaRootContext.Provider value={rootRef}>
          <PageFlashContext.Provider value={{ show: (result) => setItems([...result]), handOver: vi.fn() }}>
            <Flashbar items={items} />
            {showConnection && <EmulatorLine connection={props.connection} />}
            {key && <h1>{key.Description}</h1>}
            <Access {...props} metadata={key ?? undefined} />
          </PageFlashContext.Provider>
        </AreaRootContext.Provider>
      </div>
    );
  }

  const page = (props: Partial<AccessProps>, targetGeneration = 0) => (
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <Page key={targetGeneration} connection={online} keyId={KEY_ID} {...initial} {...props} />
      </MemoryRouter>
    </QueryClientProvider>
  );
  const view = render(page({}));
  return (props: Partial<AccessProps>, targetGeneration?: number) => view.rerender(page(props, targetGeneration));
}

function openRefreshableAccess() {
  const client = new QueryClient();
  const published = vi.fn<PageFlash['show']>();

  function Page({ keyId }: { keyId: string }) {
    const root = useRef<HTMLDivElement>(null);
    const flash = useAreaFlash('/aws/kms/keys', 0, true);
    const read = useKmsKey(online.engineOrigin, keyId, true);
    const keyMissing = read.key === null;
    return (
      <div ref={root}>
        <AreaRootContext.Provider value={root}>
          <PageFlashContext.Provider
            value={{
              ...flash.pageFlash,
              show: (result) => {
                published(result);
                flash.pageFlash.show(result);
              },
            }}
          >
            <FlashAnnouncer announcement={flash.announcement} />
            {flash.shown && <AreaFlash result={flash.shown} onDismiss={flash.dismiss} onAnnounce={flash.announce} />}
            <button onClick={read.refresh}>Refresh</button>
            {read.key && <h1>{read.key.Description}</h1>}
            {keyMissing && <a href="/aws/kms/keys">View customer managed keys</a>}
            <div hidden={keyMissing}>
              <Access connection={online} keyId={keyId} keyMissing={keyMissing} metadata={read.key ?? undefined} />
            </div>
          </PageFlashContext.Provider>
        </AreaRootContext.Provider>
      </div>
    );
  }

  const page = (keyId = KEY_ID, target = 0) => (
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <Page key={target} keyId={keyId} />
      </MemoryRouter>
    </QueryClientProvider>
  );
  const view = render(page());
  return { published, update: (keyId: string, target: number) => view.rerender(page(keyId, target)) };
}

function holdMissingKeyAndSave(refused = false) {
  const metadata = deferred<undefined>();
  const save = deferred<undefined>();
  let describes = 0;
  let saveSignal: AbortSignal | undefined;
  send.mockImplementation(async (command: unknown, { abortSignal }: { abortSignal: AbortSignal }) => {
    if (command instanceof DescribeKeyCommand && ++describes === 2) {
      await metadata.promise;
      throw new NotFoundException({ message: 'Key not found', $metadata: { httpStatusCode: 400 } });
    }
    if (command instanceof PutKeyPolicyCommand) {
      saveSignal = abortSignal;
      await save.promise;
      if (refused) throw refusal();
      return {};
    }
    return fallback(command);
  });
  return { metadata, save, saveSignal: () => saveSignal };
}

function fallback(command: unknown, key: object = SYMMETRIC_KEY) {
  if (command instanceof ListRolesCommand) return { Roles: [ROLE] };
  if (command instanceof ListUsersCommand) return { Users: [] };
  if (command instanceof ListKeyPoliciesCommand) return { PolicyNames: ['default'] };
  if (command instanceof GetKeyPolicyCommand) return { Policy: OLD_POLICY };
  if (command instanceof ListGrantsCommand) return { Grants: [] };
  if (command instanceof DescribeKeyCommand) return { KeyMetadata: key };
  throw new Error('Unexpected command');
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function refusal() {
  return { name: 'ValidationException', message: REFUSAL, $fault: 'client', $metadata: { httpStatusCode: 400 } };
}

function modalSections(title: string) {
  return waitFor(() => {
    const modal = createWrapper()
      .findAllModals()
      .find((candidate) => candidate.isVisible() && candidate.findHeader().getElement().textContent === title);
    if (!modal) throw new Error(`Expected the ${title} modal.`);
    const footer = modal.findFooter();
    if (footer === null) throw new Error(`Expected the ${title} modal footer.`);
    const element = modal.getElement();
    expect(element).toBeVisible();
    expect(element).toHaveRole('dialog');
    expect(element).toHaveAccessibleName(title);
    expect(modal.findHeader().getElement()).toHaveTextContent(title);
    const body = modal.findContent();
    return {
      element,
      body,
      content: within(body.getElement()),
      dismiss: modal.findDismissButton(),
      footer: within(footer.getElement()),
    };
  });
}

async function expectOpenRefusal(
  dialog: Awaited<ReturnType<typeof modalSections>>,
  operation: string,
  published: ReturnType<typeof openRefreshableAccess>['published'],
) {
  const reason = await dialog.content.findByText(REFUSAL, { exact: false });
  expect(reason).toBeVisible();
  const alert = dialog.content.getByRole('alert');
  expect(alert).toHaveTextContent(`${operation} failed`);
  expect(alert).toContainElement(reason);
  expect(alert.contains(document.activeElement)).toBe(true);
  expect(document.activeElement).toContainElement(reason);
  expect(published).toHaveBeenCalledTimes(1);
  expect(published.mock.calls[0]?.[0][0]).toHaveProperty('announcedInDialog', true);
  const matchingPageAnnouncements = [
    ...document.querySelectorAll('[role="alert"], [role="status"], [aria-live]:not([aria-live="off"])'),
  ].filter((element) => !dialog.body.getElement().contains(element) && element.textContent.includes(REFUSAL));
  expect(matchingPageAnnouncements).toHaveLength(0);
}

async function editPolicy() {
  expect(await screen.findByText(OLD_POLICY)).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Edit key policy' }));
  const modal = await modalSections('Edit key policy');
  const field = modal.content.getByRole('textbox', { name: 'Policy document' });
  expect(field).toHaveValue(OLD_POLICY);
  fireEvent.change(field, { target: { value: NEW_POLICY } });
  fireEvent.click(modal.footer.getByRole('button', { name: 'Save policy' }));
  return modal;
}

function expectCommand(command: object) {
  expect(send).toHaveBeenCalledWith(command, { abortSignal: expect.any(AbortSignal) });
}

type GrantDialog = Awaited<ReturnType<typeof modalSections>>;

/** Opens the create-grant dialog of the page once the key has been read. */
async function openGrantDialog(): Promise<GrantDialog> {
  const create = await screen.findByRole('button', { name: 'Create grant' });
  await waitFor(() => expect(create).toBeEnabled());
  fireEvent.click(create);
  return modalSections('Create grant');
}

function granteeSelect(dialog: GrantDialog) {
  const select = dialog.body.findAllSelects()[0];
  if (select === undefined) throw new Error('Expected the grantee field.');
  return select;
}

function retiringSelect(dialog: GrantDialog) {
  const select = dialog.body.findAllSelects()[1];
  if (select === undefined) throw new Error('Expected the retiring principal field.');
  return select;
}

async function choose(select: ReturnType<typeof granteeSelect>, value: string) {
  act(() => select.openDropdown());
  await waitFor(() => expect(select.findDropdown().findOptionByValue(value)).not.toBeNull());
  act(() => select.selectOptionByValue(value));
}

const chooseGrantee = (dialog: GrantDialog, arn: string) => choose(granteeSelect(dialog), arn);

async function chooseOperations(dialog: GrantDialog, names: string[]) {
  const operations = dialog.body.findMultiselect();
  if (operations === null) throw new Error('Expected the allowed operations field.');
  act(() => operations.openDropdown());
  for (const name of names) {
    await waitFor(() => expect(operations.findDropdown().findOptionByValue(name)).not.toBeNull());
    act(() => operations.selectOptionByValue(name));
  }
}

function keyOf(KeySpec: string, KeyUsage: string, KeyState = 'Enabled') {
  return { ...SYMMETRIC_KEY, KeySpec, KeyUsage, KeyState };
}

const grant = { GrantId: 'grant-on-page-two', GranteePrincipal: GRANTEE, Operations: ['Encrypt', 'DescribeKey'] };

function grantsTable() {
  const table = createWrapper(screen.getByRole('region', { name: 'Grants' })).findTable();
  if (table === null) throw new Error('Expected the grants table.');
  return table;
}

function grantRow(id: string) {
  return grantsTable()
    .findRows()
    .map((row) => row.getElement())
    .find((row) => within(row).queryByText(id, { exact: true }) !== null);
}

function successFlash(message: string) {
  return createWrapper()
    .findFlashbar()
    ?.findItemsByType('success')
    .map((item) => item.findContent()?.getElement())
    .find((content) => content?.textContent === message);
}

async function openRevocation() {
  const revoke = await waitFor(() => {
    const row = grantRow(grant.GrantId);
    if (row === undefined) throw new Error(`Expected the row for grant ${grant.GrantId}.`);
    return within(row).getByRole('button', { name: `Revoke grant ${grant.GrantId}` });
  });
  fireEvent.click(revoke);
  return modalSections('Revoke grant');
}

beforeEach(() => {
  send.mockReset();
});

describe('KMS key access', () => {
  describe('same-visit missing key', () => {
    it.each([
      { outcome: 'success', refused: false },
      { outcome: 'ordinary refusal', refused: true },
    ])('closes the pending policy portal and announces its late $outcome once', async ({ refused }) => {
      const { metadata, save, saveSignal } = holdMissingKeyAndSave(refused);
      const { published } = openRefreshableAccess();
      const user = userEvent.setup();
      const refresh = screen.getByRole('button', { name: 'Refresh' });
      expect(await screen.findByRole('heading', { name: 'Key details' })).toBeVisible();
      await user.click(refresh);
      const dialog = await editPolicy();
      expect(dialog.footer.getByRole('button', { name: 'Save policy' })).toHaveAttribute('aria-disabled', 'true');

      await act(async () => metadata.resolve(undefined));
      const returnLink = await screen.findByRole('link', { name: 'View customer managed keys' });
      expect(screen.queryByRole('dialog', { hidden: true })).toBeNull();
      expect(saveSignal()?.aborted).toBe(false);
      expect(published).not.toHaveBeenCalled();
      refresh.focus();
      await user.tab();
      expect(returnLink).toHaveFocus();

      await act(async () => save.resolve(undefined));
      if (refused) {
        const alert = screen.getByRole('alert');
        expect(alert).toHaveTextContent('PutKeyPolicy failed');
        expect(alert).toHaveTextContent(REFUSAL);
      } else {
        expect(successFlash('Key policy saved.')).toBeVisible();
        expect(screen.getByRole('status')).toHaveTextContent('Success Key policy saved.');
      }
      expect(published).toHaveBeenCalledTimes(1);
      expect(screen.queryByRole('dialog', { hidden: true })).toBeNull();
      expect(returnLink).toHaveFocus();
    });

    it('announces the late policy refusal on the page after the missing key is found again', async () => {
      const { metadata, save, saveSignal } = holdMissingKeyAndSave(true);
      const { published } = openRefreshableAccess();
      const user = userEvent.setup();
      const refresh = screen.getByRole('button', { name: 'Refresh' });
      expect(await screen.findByRole('heading', { name: 'Key details' })).toBeVisible();
      await user.click(refresh);
      const dialog = await editPolicy();
      expect(dialog.footer.getByRole('button', { name: 'Save policy' })).toHaveAttribute('aria-disabled', 'true');

      await act(async () => metadata.resolve(undefined));
      const returnLink = await screen.findByRole('link', { name: 'View customer managed keys' });
      expect(createWrapper().findModal()).toBeNull();
      refresh.focus();
      await user.tab();
      expect(returnLink).toHaveFocus();

      await user.click(refresh);
      expect(await screen.findByRole('heading', { name: 'Key details' })).toBeVisible();
      expect(returnLink).not.toBeInTheDocument();
      expect(createWrapper().findModal()).toBeNull();
      expect(screen.getByRole('button', { name: 'Edit key policy' })).toBeDisabled();
      expect(saveSignal()?.aborted).toBe(false);
      expect(published).not.toHaveBeenCalled();

      await act(async () => save.resolve(undefined));
      const alert = screen.getByRole('alert');
      expect(alert).toHaveTextContent('PutKeyPolicy failed');
      expect(alert).toHaveTextContent(REFUSAL);
      expect(createWrapper().findFlashbar()?.getElement()).toContainElement(alert);
      expect(published).toHaveBeenCalledTimes(1);
      expect(createWrapper().findModal()).toBeNull();
    });

    it.each([
      { change: 'key', keyId: 'e89de8d1-a905-432b-adfd-c510da7413aa', target: 0 },
      { change: 'target', keyId: KEY_ID, target: 1 },
    ])('cancels the pending request on a real change of $change', async ({ keyId, target }) => {
      const { metadata, save, saveSignal } = holdMissingKeyAndSave(true);
      const { published, update } = openRefreshableAccess();
      expect(await screen.findByRole('heading', { name: 'Key details' })).toBeVisible();
      fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
      await editPolicy();
      await act(async () => metadata.resolve(undefined));
      expect(await screen.findByRole('link', { name: 'View customer managed keys' })).toBeVisible();
      expect(saveSignal()?.aborted).toBe(false);

      update(keyId, target);
      expect(saveSignal()?.aborted).toBe(true);
      await act(async () => save.resolve(undefined));
      expect(published).not.toHaveBeenCalled();
    });

    it('closes the grant confirmation and blocks new writes even when writesEnabled remains true', async () => {
      send.mockImplementation(async (command: unknown) => {
        if (command instanceof ListGrantsCommand) return { Grants: [grant] };
        return fallback(command);
      });
      const update = open();
      const dialog = await openRevocation();
      fireEvent.change(dialog.content.getByRole('textbox'), { target: { value: 'revoke' } });
      update({ keyMissing: true, writesEnabled: true });
      await waitFor(() => expect(screen.queryByRole('dialog', { hidden: true })).toBeNull());
      for (const name of ['Edit key policy', 'Create grant', `Revoke grant ${grant.GrantId}`]) {
        const button = screen.getByRole('button', { name });
        expect(button).toBeDisabled();
        fireEvent.click(button);
      }
      expect(screen.queryByRole('dialog', { hidden: true })).toBeNull();
      expect(send.mock.calls.some(([command]) => command instanceof RevokeGrantCommand)).toBe(false);
      update({ keyMissing: false });
      expect(screen.getByRole('button', { name: `Revoke grant ${grant.GrantId}` })).toBeEnabled();
      expect(screen.queryByRole('dialog', { hidden: true })).toBeNull();
    });
  });

  describe.each([
    { panel: 'default key policy', operation: 'GetKeyPolicy', ReadCommand: GetKeyPolicyCommand },
    { panel: 'grants', operation: 'ListGrants', ReadCommand: ListGrantsCommand },
  ])('$panel read recovery', ({ panel, operation, ReadCommand }) => {
    it.each([
      {
        kind: 'engine rejection',
        error: new TypeError('Failed to fetch'),
        status: `The EmuForge engine at ${online.engineOrigin} is not answering`,
      },
      {
        kind: 'emulator timeout',
        error: {
          name: 'EmulatorTimeout',
          message: 'The emulator did not answer in time.',
          $fault: 'server',
          $metadata: { httpStatusCode: 504 },
        },
        status: `Not answering at ${online.result.emulator.endpoint}`,
      },
    ])('diagnoses and retries a panel-only $kind with a connected frame', async ({ error, status }) => {
      const firstResponse = deferred<undefined>();
      let readCount = 0;
      send.mockImplementation(async (command: unknown) => {
        if (command instanceof ReadCommand) {
          readCount += 1;
          if (readCount === 1) {
            await firstResponse.promise;
            throw error;
          }
          if (command instanceof ListGrantsCommand) return { Grants: [grant] };
        }
        return fallback(command);
      });
      open({ showConnection: true });
      const metadata = await screen.findByRole('heading', { name: 'Key details' });
      const frame = screen.getByRole('group', { name: 'Local emulator, not AWS' });
      expect(frame).toHaveTextContent(`Connected at ${online.result.emulator.endpoint}`);
      await act(async () => firstResponse.resolve(undefined));

      const recovery = await waitFor(() => {
        const section =
          ReadCommand === GetKeyPolicyCommand
            ? createWrapper().findContainer()?.findContent()
            : grantsTable().findEmptySlot();
        const indicator = section?.findStatusIndicator()?.getElement();
        expect(indicator).toBeVisible();
        expect(indicator).toHaveTextContent(status);
        if (!section) throw new Error(`Expected the recovery for ${operation}.`);
        return within(section.getElement());
      });
      expect(metadata).toBeVisible();
      expect(frame).toHaveTextContent(`Connected at ${online.result.emulator.endpoint}`);
      expect(recovery.getByText(`The ${panel} (${operation}) could not be read.`)).toBeVisible();
      const link = recovery.getByRole('link', { name: 'Connection status' });
      expect(link).toBeVisible();
      expect(link).toHaveAttribute('href', '/');
      fireEvent.click(recovery.getByRole('button', { name: 'Retry' }));

      if (ReadCommand === GetKeyPolicyCommand) {
        expect(await screen.findByText(OLD_POLICY)).toBeVisible();
      } else {
        await waitFor(() => expect(grantRow(grant.GrantId)).toBeVisible());
      }
      expect(screen.queryByRole('link', { name: 'Connection status' })).not.toBeInTheDocument();
      expect(metadata).toBeVisible();
      expect(readCount).toBe(2);
      expect(send.mock.calls.filter(([command]) => command instanceof DescribeKeyCommand)).toHaveLength(1);
    });

    it('announces each failed read once while leaving focus and recovery controls in place', async () => {
      const initialResponse = deferred<undefined>();
      const retryResponse = deferred<undefined>();
      const responses = [initialResponse, retryResponse];
      let readCount = 0;
      send.mockImplementation(async (command: unknown) => {
        if (command instanceof ReadCommand) {
          const response = responses[readCount++];
          if (response !== undefined) {
            await response.promise;
            throw new TypeError('Failed to fetch');
          }
        }
        return fallback(command);
      });
      const update = open();
      expect(await screen.findByRole('heading', { name: 'Key details' })).toBeVisible();
      const policyPanel = ReadCommand === GetKeyPolicyCommand;
      const scope = policyPanel
        ? createWrapper().findContainer()?.findContent().getElement()
        : screen.getByRole('region', { name: 'Grants' });
      const region = scope?.querySelector('[role="status"][aria-atomic="true"]');
      if (!region) throw new Error(`Expected the live region for ${operation}.`);
      expect(region).toBeEmptyDOMElement();

      const updates: string[] = [];
      const observer = new MutationObserver(() => {
        if (region.textContent) updates.push(region.textContent);
      });
      observer.observe(region, { childList: true, characterData: true, subtree: true });
      const message = `${policyPanel ? 'Key policy' : 'Grants'}. The EmuForge engine at ${online.engineOrigin} is not answering`;
      const focused = screen.getByRole('link', { name: 'Jump to grants' });
      focused.focus();

      try {
        await act(async () => initialResponse.resolve(undefined));
        await waitFor(() => expect(updates).toEqual([message]));
        expect(focused).toHaveFocus();
        expect(screen.getByText(`The ${panel} (${operation}) could not be read.`)).toBeVisible();
        expect(screen.getByRole('link', { name: 'Connection status' })).toHaveAttribute('href', '/');
        const retry = screen.getByRole('button', { name: 'Retry' });
        expect(retry).toBeVisible();

        update({ connection: { ...online, result: { ...online.result, checkedAt: 1 } } });
        fireEvent.click(retry);
        await waitFor(() => expect(readCount).toBe(2));
        expect(updates).toEqual([message]);

        await act(async () => retryResponse.resolve(undefined));
        await waitFor(() => expect(updates).toEqual([message, message]));
        expect(focused).toHaveFocus();
        expect(screen.getByRole('button', { name: 'Retry' })).toBeVisible();

        fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
        await waitFor(() => expect(region).toBeEmptyDOMElement());
        expect(updates).toEqual([message, message]);
      } finally {
        observer.disconnect();
      }
    });
  });

  it('reads the default policy and keeps the edited document and refusal when a save fails', async () => {
    send.mockImplementation(async (command: unknown) => {
      if (command instanceof PutKeyPolicyCommand) throw refusal();
      return fallback(command);
    });
    const { published } = openRefreshableAccess();

    const dialog = await editPolicy();

    await expectOpenRefusal(dialog, 'PutKeyPolicy', published);
    expect(dialog.content.getByRole('textbox', { name: 'Policy document' })).toHaveValue(NEW_POLICY);
    expectCommand(expect.objectContaining({ input: { KeyId: KEY_ID } }));
    expect(send.mock.calls.some(([command]) => command instanceof ListKeyPoliciesCommand)).toBe(true);
    expect(
      send.mock.calls.some(
        ([command]) => command instanceof GetKeyPolicyCommand && command.input.PolicyName === 'default',
      ),
    ).toBe(true);
    expect(
      send.mock.calls.some(
        ([command]) =>
          command instanceof PutKeyPolicyCommand &&
          command.input.KeyId === KEY_ID &&
          command.input.PolicyName === 'default' &&
          command.input.Policy === NEW_POLICY,
      ),
    ).toBe(true);
    expect(send.mock.calls.filter(([command]) => command instanceof PutKeyPolicyCommand)).toHaveLength(1);
  });

  it('keeps the saved document and flash when the policy names finish after the document', async () => {
    const names = deferred<{ PolicyNames: string[] }>();
    let saved = false;
    send.mockImplementation(async (command: unknown) => {
      if (command instanceof PutKeyPolicyCommand) {
        saved = true;
        return {};
      }
      if (saved && command instanceof ListKeyPoliciesCommand) return names.promise;
      if (saved && command instanceof GetKeyPolicyCommand) return { Policy: NEW_POLICY };
      return fallback(command);
    });
    open();

    await editPolicy();

    await waitFor(() => expect(successFlash('Key policy saved.')).toBeVisible());
    expect(await screen.findByText(NEW_POLICY, { selector: ':not(textarea)' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Edit key policy' })).toBeDisabled();
    await act(async () => names.resolve({ PolicyNames: ['default'] }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Edit key policy' })).toBeEnabled());
    expect(screen.getByText(NEW_POLICY)).toBeVisible();
    expect(successFlash('Key policy saved.')).toBeVisible();
  });

  it('reads the next grants page and keeps the grant when revocation is cancelled', async () => {
    send.mockImplementation(async (command: unknown) => {
      if (command instanceof ListGrantsCommand) {
        return command.input.Marker === 'next-grants'
          ? { Grants: [grant] }
          : { Grants: [{ ...grant, GrantId: 'grant-on-page-one' }], Truncated: true, NextMarker: 'next-grants' };
      }
      return fallback(command);
    });
    open();

    await waitFor(() => expect(grantRow('grant-on-page-one')).toBeVisible());
    fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
    await waitFor(() => {
      const row = grantRow(grant.GrantId);
      expect(row).toBeVisible();
      expect(row).toHaveTextContent(GRANTEE);
      expect(row).toHaveTextContent('Encrypt');
      expect(row).toHaveTextContent('DescribeKey');
    });
    expectCommand(expect.objectContaining({ input: { KeyId: KEY_ID, Marker: 'next-grants', Limit: 20 } }));

    const dialog = await openRevocation();
    fireEvent.click(dialog.footer.getByRole('button', { name: 'Cancel' }));

    await waitFor(() => expect(grantRow(grant.GrantId)).toBeVisible());
    expect(send.mock.calls.some(([command]) => command instanceof RevokeGrantCommand)).toBe(false);
  });

  it('keeps the revoke result when the refreshed grant list finishes before the key details', async () => {
    const detail = deferred<{ KeyMetadata: { KeyId: string; Description: string } }>();
    let revoked = false;
    send.mockImplementation(async (command: unknown) => {
      if (command instanceof RevokeGrantCommand) {
        revoked = true;
        return {};
      }
      if (command instanceof ListGrantsCommand) return { Grants: revoked ? [] : [grant] };
      if (revoked && command instanceof DescribeKeyCommand) return detail.promise;
      return fallback(command);
    });
    open();
    expect(await screen.findByRole('heading', { name: 'Key details' })).toBeVisible();
    const dialog = await openRevocation();
    expect(dialog.content.getByText(grant.GrantId)).toBeVisible();
    expect(dialog.content.getByText(KEY_ID)).toBeVisible();
    fireEvent.change(dialog.content.getByRole('textbox'), { target: { value: 'revoke' } });
    fireEvent.click(dialog.footer.getByRole('button', { name: 'Revoke grant' }));

    await waitFor(() => {
      expect(grantsTable().findEmptySlot()?.getElement()).toHaveTextContent('No grants');
      expect(grantRow(grant.GrantId)).toBeUndefined();
      expect(successFlash('Grant revoked.')).toBeVisible();
    });
    expectCommand(expect.objectContaining({ input: { KeyId: KEY_ID, GrantId: grant.GrantId } }));
    expect(send.mock.calls.filter(([command]) => command instanceof DescribeKeyCommand)).toHaveLength(2);
    await act(async () => detail.resolve({ KeyMetadata: { KeyId: KEY_ID, Description: 'Refreshed key details' } }));
    expect(await screen.findByRole('heading', { name: 'Refreshed key details' })).toBeVisible();
    expect(successFlash('Grant revoked.')).toBeVisible();
  });

  it('keeps the grantee and selected operations visible when CreateGrant is refused', async () => {
    send.mockImplementation(async (command: unknown) => {
      if (command instanceof CreateGrantCommand) throw refusal();
      return fallback(command);
    });
    const { published } = openRefreshableAccess();
    const dialog = await openGrantDialog();
    await chooseGrantee(dialog, GRANTEE);
    await chooseOperations(dialog, ['Encrypt']);
    fireEvent.click(dialog.footer.getByRole('button', { name: 'Create grant' }));

    await expectOpenRefusal(dialog, 'CreateGrant', published);
    expect(dialog.content.getByRole('button', { name: 'Remove Encrypt' })).toBeVisible();
    expect(dialog.body.findSelect()?.findTrigger().getElement()).toHaveTextContent('log-writer');
    expectCommand(
      expect.objectContaining({ input: { KeyId: KEY_ID, GranteePrincipal: GRANTEE, Operations: ['Encrypt'] } }),
    );
    expect(send.mock.calls.filter(([command]) => command instanceof CreateGrantCommand)).toHaveLength(1);
  });

  it('names the narrowing of the allowed operations from the key spec and usage', async () => {
    send.mockImplementation(async (command: unknown) => fallback(command));
    open();
    const dialog = await openGrantDialog();
    expect(dialog.body.getElement()).toHaveTextContent(
      'Only the operations a SYMMETRIC_DEFAULT key with the usage ENCRYPT_DECRYPT allows in a grant are offered, besides CreateGrant, DescribeKey, RetireGrant, which every key allows.',
    );
  });

  it('holds the choice fields of the grant while it is being saved', async () => {
    const response = deferred<undefined>();
    send.mockImplementation(async (command: unknown) => {
      if (command instanceof CreateGrantCommand) {
        await response.promise;
        return { GrantId: 'new-grant' };
      }
      return fallback(command);
    });
    open();
    const dialog = await openGrantDialog();
    await chooseGrantee(dialog, GRANTEE);
    await chooseOperations(dialog, ['Encrypt']);
    expect(dialog.body.getElement()).not.toHaveTextContent('The grant is being saved.');
    fireEvent.click(dialog.footer.getByRole('button', { name: 'Create grant' }));

    await waitFor(() => expect(dialog.body.getElement()).toHaveTextContent('The grant is being saved.'));
    expect(dialog.content.getAllByText('The grant is being saved.')).toHaveLength(3);
    const select = granteeSelect(dialog);
    act(() => select.openDropdown());
    await waitFor(() => expect(select.findDropdown().findOptionByValue(GRANTEE)).not.toBeNull());
    expect(select.findDropdown().findOptionByValue(GRANTEE)?.isDisabled()).toBe(true);
    expect(dialog.content.getByRole('button', { name: 'Remove Encrypt' })).toHaveAttribute('aria-disabled', 'true');
    response.resolve(undefined);
  });

  it('keeps focus while saving, focuses the refusal, and restores the opener after dismissal', async () => {
    const response = deferred<undefined>();
    send.mockImplementation(async (command: unknown) => {
      if (command instanceof PutKeyPolicyCommand) {
        await response.promise;
        throw refusal();
      }
      return fallback(command);
    });
    open();
    const user = userEvent.setup();
    await screen.findByText(OLD_POLICY);
    const opener = screen.getByRole('button', { name: 'Edit key policy' });
    await user.click(opener);
    const dialog = await modalSections('Edit key policy');
    const save = dialog.footer.getByRole('button', { name: 'Save policy' });
    await user.click(save);
    expect(save).toHaveFocus();
    expect(save).toHaveAttribute('aria-disabled', 'true');

    response.resolve(undefined);
    const reason = await dialog.content.findByText(REFUSAL, { exact: false });
    expect(document.activeElement).toContainElement(reason);
    fireEvent.keyDown(document.activeElement as Element, { key: 'Escape', code: 'Escape', keyCode: 27 });
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Edit key policy' })).not.toBeInTheDocument());
    expect(opener).toHaveFocus();
  });

  it('reports a JSON syntax error on the policy field without sending a save', async () => {
    send.mockImplementation(async (command: unknown) => fallback(command));
    open();
    const user = userEvent.setup();
    await screen.findByText(OLD_POLICY);
    await user.click(screen.getByRole('button', { name: 'Edit key policy' }));
    const dialog = await modalSections('Edit key policy');
    const field = dialog.content.getByRole('textbox', { name: 'Policy document' });
    fireEvent.change(field, { target: { value: '{"Statement":' } });
    await user.click(dialog.footer.getByRole('button', { name: 'Save policy' }));

    const policyField = dialog.body
      .findAllFormFields()
      .find((candidate) => candidate.findLabel()?.getElement().textContent === 'Policy document');
    const error = policyField?.findError()?.getElement();
    expect(error).toBeVisible();
    expect(error).toHaveTextContent(/Invalid JSON/);
    expect(field).toHaveAttribute('aria-invalid', 'true');
    expect(field).toHaveFocus();
    expect(send.mock.calls.some(([command]) => command instanceof PutKeyPolicyCommand)).toBe(false);
  });

  it('keeps a dirty policy when the discard prompt is dismissed and drops it only on confirmation', async () => {
    send.mockImplementation(async (command: unknown) => fallback(command));
    open();
    const user = userEvent.setup();
    await screen.findByText(OLD_POLICY);
    const opener = screen.getByRole('button', { name: 'Edit key policy' });
    await user.click(opener);
    const editor = await modalSections('Edit key policy');
    const field = editor.content.getByRole('textbox', { name: 'Policy document' });
    field.focus();
    fireEvent.change(field, { target: { value: NEW_POLICY } });
    fireEvent.keyDown(field, { key: 'Escape', code: 'Escape', keyCode: 27 });

    await modalSections('Discard what you entered?');
    fireEvent.keyDown(document.activeElement as Element, { key: 'Escape', code: 'Escape', keyCode: 27 });
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Discard what you entered?' })).toBeNull());
    expect(field).toHaveValue(NEW_POLICY);
    expect(field).toHaveFocus();

    const dismiss = editor.dismiss.getElement();
    expect(dismiss).toBeVisible();
    expect(dismiss).toHaveRole('button');
    expect(dismiss).toHaveAccessibleName('Close dialog');
    await user.click(dismiss);
    const confirm = await modalSections('Discard what you entered?');
    expect(editor.element).toBeVisible();
    expect(confirm.element).not.toBe(editor.element);
    await user.click(confirm.footer.getByRole('button', { name: 'Discard' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(opener).toHaveFocus();
    expect(screen.getByText(OLD_POLICY)).toBeVisible();
  });

  it('keeps keyboard focus inside the refused policy editor after Keep editing', async () => {
    send.mockImplementation(async (command: unknown) => {
      if (command instanceof PutKeyPolicyCommand) throw refusal();
      return fallback(command);
    });
    const { published } = openRefreshableAccess();
    const user = userEvent.setup();
    expect(await screen.findByText(OLD_POLICY)).toBeVisible();
    const opener = screen.getByRole('button', { name: 'Edit key policy' });
    await user.click(opener);
    const editor = await modalSections('Edit key policy');
    const field = editor.content.getByRole('textbox', { name: 'Policy document' });
    const cancel = editor.footer.getByRole('button', { name: 'Cancel' });
    fireEvent.change(field, { target: { value: NEW_POLICY } });
    await user.click(editor.footer.getByRole('button', { name: 'Save policy' }));
    await expectOpenRefusal(editor, 'PutKeyPolicy', published);
    fireEvent.keyDown(document.activeElement as Element, { key: 'Escape', code: 'Escape', keyCode: 27 });
    const confirmation = await modalSections('Discard what you entered?');
    const keep = confirmation.footer.getByRole('button', { name: 'Keep editing' });
    keep.focus();
    await user.keyboard('{Enter}');

    await waitFor(() => expect(confirmation.element).not.toBeInTheDocument());
    expect(field).toHaveValue(NEW_POLICY);
    expect(field).toBeVisible();
    expect(field).toHaveFocus();
    await user.tab();
    expect(editor.element.contains(document.activeElement)).toBe(true);
    expect(editor.content.getByRole('alert')).toHaveTextContent(REFUSAL);
    expect(published).toHaveBeenCalledTimes(1);

    cancel.focus();
    await user.keyboard('{Enter}');
    const cancelConfirmation = await modalSections('Discard what you entered?');
    cancelConfirmation.footer.getByRole('button', { name: 'Keep editing' }).focus();
    await user.keyboard('{Enter}');
    await waitFor(() => expect(cancelConfirmation.element).not.toBeInTheDocument());
    expect(cancel).toHaveFocus();
    expect(field).toHaveValue(NEW_POLICY);

    await user.keyboard('{Enter}');
    const discardConfirmation = await modalSections('Discard what you entered?');
    discardConfirmation.footer.getByRole('button', { name: 'Discard' }).focus();
    await user.keyboard('{Enter}');
    await waitFor(() => expect(editor.element).not.toBeInTheDocument());
    expect(opener).toHaveFocus();
    expect(send.mock.calls.filter(([command]) => command instanceof PutKeyPolicyCommand)).toHaveLength(1);
  });

  it('keeps a pending policy save and announces its result across a same-target disconnect', async () => {
    const response = deferred<object>();
    let saveSignal: AbortSignal | undefined;
    let policy = OLD_POLICY;
    send.mockImplementation(async (command: unknown, options: { abortSignal: AbortSignal }) => {
      if (command instanceof PutKeyPolicyCommand) {
        saveSignal = options.abortSignal;
        const result = await response.promise;
        policy = NEW_POLICY;
        return result;
      }
      if (command instanceof GetKeyPolicyCommand) return { Policy: policy };
      return fallback(command);
    });
    const update = open();
    const dialog = await editPolicy();
    await waitFor(() => expect(saveSignal).toBeInstanceOf(AbortSignal));

    update({ connection: offline });
    expect(saveSignal?.aborted).toBe(false);
    expect(dialog.content.getByRole('textbox', { name: 'Policy document' })).toHaveValue(NEW_POLICY);
    expect(dialog.footer.getByRole('button', { name: 'Save policy' })).toHaveAttribute('aria-disabled', 'true');
    await act(async () => response.resolve({}));

    expect(successFlash('Key policy saved.')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Edit key policy' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Create grant' })).toBeDisabled();
    update({ connection: online });
    expect(await screen.findByText(NEW_POLICY)).toBeVisible();
    expect(successFlash('Key policy saved.')).toBeVisible();
  });

  it('gates Access writes before metadata and keeps a same-target grant dialog through connection changes', async () => {
    send.mockImplementation(async (command: unknown) => {
      if (command instanceof ListGrantsCommand) return { Grants: [grant] };
      return fallback(command);
    });
    const update = open({ writesEnabled: false });
    expect(await screen.findByText(OLD_POLICY)).toBeVisible();
    const controls = [
      screen.getByRole('button', { name: 'Edit key policy' }),
      screen.getByRole('button', { name: 'Create grant' }),
      await screen.findByRole('button', { name: `Revoke grant ${grant.GrantId}` }),
    ];
    for (const control of controls) {
      expect(control).toBeDisabled();
      fireEvent.click(control);
    }
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(
      send.mock.calls.some(
        ([command]) =>
          command instanceof PutKeyPolicyCommand ||
          command instanceof CreateGrantCommand ||
          command instanceof RevokeGrantCommand,
      ),
    ).toBe(false);

    update({ writesEnabled: true });
    const dialog = await openRevocation();
    const confirmation = dialog.content.getByRole('textbox');
    fireEvent.change(confirmation, { target: { value: 'revoke' } });
    expect(dialog.footer.getByRole('button', { name: 'Revoke grant' })).toBeEnabled();

    update({ connection: offline, writesEnabled: true });
    expect(confirmation).toHaveValue('revoke');
    const submit = dialog.footer.getByRole('button', { name: 'Revoke grant' });
    expect(submit).toHaveAttribute('aria-disabled', 'true');
    fireEvent.keyDown(confirmation, { key: 'Enter', keyCode: 13 });
    expect(send.mock.calls.some(([command]) => command instanceof RevokeGrantCommand)).toBe(false);

    update({ connection: online, writesEnabled: true });
    expect(submit).toBeEnabled();
  });

  it.each([
    {
      title: 'Create grant',
      submit: 'Create grant',
      openDialog: async () => {
        await openGrantDialog();
      },
    },
    {
      title: 'Edit key policy',
      submit: 'Save policy',
      openDialog: async () => {
        expect(await screen.findByText(OLD_POLICY)).toBeVisible();
        fireEvent.click(screen.getByRole('button', { name: 'Edit key policy' }));
      },
    },
    {
      title: 'Revoke grant',
      submit: 'Revoke grant',
      openDialog: async () => {
        const { content } = await openRevocation();
        fireEvent.change(content.getByRole('textbox'), { target: { value: 'revoke' } });
      },
    },
  ])('keeps the focus on the submit of "$title" and Escape over a lost connection', async (action) => {
    send.mockImplementation(async (command: unknown) => {
      if (command instanceof ListGrantsCommand) return { Grants: [grant] };
      return fallback(command);
    });
    const update = open();
    await action.openDialog();
    const { element, footer } = await modalSections(action.title);
    const submit = footer.getByRole('button', { name: action.submit });
    expect(submit).toBeEnabled();
    act(() => submit.focus());
    const sent = send.mock.calls.length;

    update({ connection: offline });
    expect(submit).toHaveFocus();
    expect(submit).toHaveAttribute('aria-disabled', 'true');
    expect(submit).toHaveAccessibleDescription('Not connected. Reconnect to submit.');
    const reasons = footer.getAllByText('Not connected. Reconnect to submit.');
    expect(reasons.some((reason) => !submit.contains(reason))).toBe(true);
    fireEvent.click(submit);
    expect(send.mock.calls).toHaveLength(sent);

    update({ connection: online });
    expect(submit).toHaveFocus();
    expect(submit).toBeEnabled();
    expect(submit).not.toHaveAttribute('aria-disabled');
    expect(footer.queryByText('Not connected. Reconnect to submit.')).not.toBeInTheDocument();

    update({ connection: offline });
    fireEvent.keyDown(submit, { key: 'Escape', keyCode: 27 });
    await waitFor(() => expect(element).not.toBeInTheDocument());
  });

  it.each([
    { title: 'Create grant', opener: 'Create grant', section: 'Grants' },
    { title: 'Revoke grant', opener: `Revoke grant ${grant.GrantId}`, section: 'Grants' },
    { title: 'Edit key policy', opener: 'Edit key policy', section: 'Key policy' },
  ])('moves the focus to the section when "$title" is closed while disconnected', async (action) => {
    send.mockImplementation(async (command: unknown) => {
      if (command instanceof ListGrantsCommand) return { Grants: [grant] };
      return fallback(command);
    });
    const update = open();
    const opener = await screen.findByRole('button', { name: action.opener });
    await waitFor(() => expect(opener).toBeEnabled());
    act(() => opener.focus());
    fireEvent.click(opener);
    const { element } = await modalSections(action.title);

    update({ connection: offline });
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape', keyCode: 27 });
    await waitFor(() => expect(element).not.toBeInTheDocument());
    const heading = screen.getByText(action.section, { selector: 'h2 *[tabindex="-1"]' });
    await waitFor(() => expect(heading).toHaveFocus());
    const button = screen.queryByRole('button', { name: action.opener });
    if (button !== null) expect(button).toBeDisabled();

    update({ connection: online });
    await waitFor(() => expect(screen.getByRole('button', { name: action.opener })).toBeEnabled());
    expect(heading).toHaveFocus();
  });

  it('returns the focus to the new row button when "Revoke grant" is closed after a reconnection', async () => {
    send.mockImplementation(async (command: unknown) => {
      if (command instanceof ListGrantsCommand) return { Grants: [grant] };
      return fallback(command);
    });
    const name = `Revoke grant ${grant.GrantId}`;
    const update = open();
    const opener = await screen.findByRole('button', { name });
    await waitFor(() => expect(opener).toBeEnabled());
    act(() => opener.focus());
    fireEvent.click(opener);
    const { element } = await modalSections('Revoke grant');

    update({ connection: offline });
    expect(opener).not.toBeInTheDocument();
    update({ connection: online });
    const row = await screen.findByRole('button', { name });
    await waitFor(() => expect(row).toBeEnabled());

    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape', keyCode: 27 });
    await waitFor(() => expect(element).not.toBeInTheDocument());
    await waitFor(() => expect(row).toHaveFocus());
  });

  it('keeps Enter focus on the protected revoke confirmation and sends a single write', async () => {
    const response = deferred<undefined>();
    send.mockImplementation(async (command: unknown) => {
      if (command instanceof ListGrantsCommand) return { Grants: [grant] };
      if (command instanceof RevokeGrantCommand) return response.promise;
      return fallback(command);
    });
    open();
    const user = userEvent.setup();
    const dialog = await openRevocation();
    const confirmation = dialog.content.getByRole('textbox');
    await user.type(confirmation, 'revoke{Enter}');

    expect(confirmation).toHaveFocus();
    expect(confirmation).toHaveAttribute('readonly');
    expect(confirmation).toBeEnabled();
    await user.keyboard('x{Enter}{Enter}');
    expect(confirmation).toHaveValue('revoke');
    expect(confirmation).toHaveFocus();
    expect(send.mock.calls.filter(([command]) => command instanceof RevokeGrantCommand)).toHaveLength(1);

    await act(async () => response.resolve(undefined));
    expect(successFlash('Grant revoked.')).toBeVisible();
  });

  it('keeps a grant action 501 received while offline and clears it for another key or target', async () => {
    const response = deferred<undefined>();
    let revokeSignal: AbortSignal | undefined;
    send.mockImplementation(async (command: unknown, options: { abortSignal: AbortSignal }) => {
      if (command instanceof ListGrantsCommand) return { Grants: [grant] };
      if (command instanceof RevokeGrantCommand) {
        revokeSignal = options.abortSignal;
        await response.promise;
        throw { name: 'NotImplemented', $metadata: { httpStatusCode: 501 } };
      }
      return fallback(command);
    });
    const update = open();

    async function startRevocation() {
      revokeSignal = undefined;
      const dialog = await openRevocation();
      fireEvent.change(dialog.content.getByRole('textbox'), { target: { value: 'revoke' } });
      fireEvent.click(dialog.footer.getByRole('button', { name: 'Revoke grant' }));
      await waitFor(() => expect(revokeSignal).toBeInstanceOf(AbortSignal));
    }

    const revokeName = `Revoke grant ${grant.GrantId}`;
    const notice = 'The emulator answered 501 Not Implemented for RevokeGrant.';
    await startRevocation();
    update({ connection: offline });
    expect(revokeSignal?.aborted).toBe(false);
    await act(async () => response.resolve(undefined));
    expect(grantsTable().findFooterSlot()?.getElement()).toHaveTextContent(notice);
    update({ connection: online });
    expect(await screen.findByRole('button', { name: revokeName })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Create grant' })).toBeEnabled();

    const nextKey = 'e89de8d1-a905-432b-adfd-c510da7413aa';
    update({ keyId: nextKey });
    expect(await screen.findByRole('button', { name: revokeName })).toBeEnabled();
    await startRevocation();
    await waitFor(() => expect(grantsTable().findFooterSlot()?.getElement()).toHaveTextContent(notice));
    expect(screen.getByRole('button', { name: revokeName })).toBeDisabled();

    // The AWS area's target generation remounts the page even when the engine origin and key ID are unchanged.
    update({ keyId: nextKey }, 1);
    expect(await screen.findByRole('button', { name: revokeName })).toBeEnabled();
  });

  describe('create grant', () => {
    it.each(['Disabled', 'PendingDeletion'])('is unavailable on a key that is %s, and says why', async (state) => {
      send.mockImplementation(async (command: unknown) =>
        fallback(command, keyOf('SYMMETRIC_DEFAULT', 'ENCRYPT_DECRYPT', state)),
      );
      open();

      const create = await screen.findByRole('button', { name: 'Create grant' });
      await waitFor(() => expect(create).toHaveAttribute('aria-disabled', 'true'));
      await userEvent.hover(create);
      const reason = await waitFor(() => {
        const found = createWrapper()
          .findAllButtons()
          .find((button) => button.getElement() === create)
          ?.findDisabledReason();
        expect(found).toBeTruthy();
        return found?.getElement();
      });
      expect(reason).toHaveTextContent('A disabled key or a key pending deletion cannot take a grant.');
    });

    it('offers the account first, then the roles, then the users, each page read by its marker', async () => {
      const role = (name: string) => ({
        RoleName: name,
        Arn: `arn:aws:iam::000000000000:role/${name}`,
        Path: '/',
        Description: `The ${name}`,
      });
      send.mockImplementation(async (command: unknown) => {
        if (command instanceof ListRolesCommand) {
          return command.input.Marker === 'more-roles'
            ? { Roles: [role('second')], IsTruncated: false }
            : { Roles: [role('first')], IsTruncated: true, Marker: 'more-roles' };
        }
        if (command instanceof ListUsersCommand) {
          return {
            Users: [{ UserName: 'emulator', Arn: 'arn:aws:iam::000000000000:user/team/emulator', Path: '/team/' }],
          };
        }
        return fallback(command, { ...SYMMETRIC_KEY, Arn: 'arn:aws:kms:us-east-1:000000000000:key/k' });
      });
      open();

      const dialog = await openGrantDialog();
      const select = granteeSelect(dialog);
      act(() => select.openDropdown());
      const labels = () =>
        select
          .findDropdown()
          .findOptions()
          .map((option) => option.findLabel().getElement().textContent);
      await waitFor(() => expect(labels()).toEqual(['This account', 'first']));
      const account = select.findDropdown().findOptionByValue('arn:aws:iam::000000000000:root');
      expect(account?.findDescription()?.getElement()).toHaveTextContent('arn:aws:iam::000000000000:root');
      expect(
        select
          .findDropdown()
          .findOptionByValue('arn:aws:iam::000000000000:role/first')
          ?.findDescription()
          ?.getElement(),
      ).toHaveTextContent('Role · / · The first');

      const more = () => within(select.findDropdown().getElement()).getByRole('button', { name: 'Load more' });
      fireEvent.click(more());
      await waitFor(() => expect(labels()).toEqual(['This account', 'first', 'second']));
      fireEvent.click(more());
      await waitFor(() => expect(labels()).toEqual(['This account', 'first', 'second', 'emulator']));
      expect(
        select
          .findDropdown()
          .findOptionByValue('arn:aws:iam::000000000000:user/team/emulator')
          ?.findDescription()
          ?.getElement(),
      ).toHaveTextContent('User · /team/');
      const markers = send.mock.calls.flatMap(([command]) =>
        command instanceof ListRolesCommand ? [command.input.Marker] : [],
      );
      expect(markers).toEqual([undefined, 'more-roles']);
    });

    it.each([
      [
        'a symmetric key',
        ['SYMMETRIC_DEFAULT', 'ENCRYPT_DECRYPT'],
        [
          'CreateGrant',
          'Decrypt',
          'DescribeKey',
          'Encrypt',
          'GenerateDataKey',
          'GenerateDataKeyPair',
          'GenerateDataKeyPairWithoutPlaintext',
          'GenerateDataKeyWithoutPlaintext',
          'ReEncryptFrom',
          'ReEncryptTo',
          'RetireGrant',
        ],
      ],
      [
        'an RSA encryption key',
        ['RSA_2048', 'ENCRYPT_DECRYPT'],
        [
          'CreateGrant',
          'Decrypt',
          'DescribeKey',
          'Encrypt',
          'GetPublicKey',
          'ReEncryptFrom',
          'ReEncryptTo',
          'RetireGrant',
        ],
      ],
      [
        'an SM2 encryption key',
        ['SM2', 'ENCRYPT_DECRYPT'],
        [
          'CreateGrant',
          'Decrypt',
          'DescribeKey',
          'Encrypt',
          'GetPublicKey',
          'ReEncryptFrom',
          'ReEncryptTo',
          'RetireGrant',
        ],
      ],
      [
        'a signing key',
        ['ECC_NIST_P256', 'SIGN_VERIFY'],
        ['CreateGrant', 'DescribeKey', 'GetPublicKey', 'RetireGrant', 'Sign', 'Verify'],
      ],
      [
        'an HMAC key',
        ['HMAC_256', 'GENERATE_VERIFY_MAC'],
        ['CreateGrant', 'DescribeKey', 'GenerateMac', 'RetireGrant', 'VerifyMac'],
      ],
      [
        'a key agreement key',
        ['ECC_NIST_P384', 'KEY_AGREEMENT'],
        ['CreateGrant', 'DeriveSharedSecret', 'DescribeKey', 'GetPublicKey', 'RetireGrant'],
      ],
      [
        'an ML-KEM key',
        ['ML_KEM_768', 'ENCAPSULATE_DECAPSULATE'],
        ['CreateGrant', 'Decapsulate', 'DescribeKey', 'Encapsulate', 'GetPublicKey', 'RetireGrant'],
      ],
    ] as const)(
      'offers for %s exactly the operations the emulator permits, each described',
      async (_kind, [spec, usage], expected) => {
        send.mockImplementation(async (command: unknown) => fallback(command, keyOf(spec, usage)));
        open();

        const dialog = await openGrantDialog();
        const operations = dialog.body.findMultiselect();
        if (operations === null) throw new Error('Expected the allowed operations field.');
        act(() => operations.openDropdown());
        await waitFor(() =>
          expect(
            operations
              .findDropdown()
              .findOptions()
              .map((option) => option.findLabel().getElement().textContent),
          ).toEqual(expected),
        );
        expect(
          operations.findDropdown().findOptionByValue(expected[0])?.findDescription()?.getElement(),
        ).toHaveTextContent(`The grant lets the grantee call ${expected[0]} with this key.`);
      },
    );

    it('sends the grantee, the retiring principal, the operations and the name, and sends none of the two optional ones left empty', async () => {
      send.mockImplementation(async (command: unknown) =>
        command instanceof CreateGrantCommand ? {} : fallback(command),
      );
      open();

      let dialog = await openGrantDialog();
      await chooseGrantee(dialog, 'arn:aws:iam::000000000000:root');
      await choose(retiringSelect(dialog), GRANTEE);
      await chooseOperations(dialog, ['Encrypt', 'Decrypt']);
      fireEvent.change(dialog.content.getByRole('textbox', { name: 'Grant name - optional' }), {
        target: { value: 'app:grant/1_a-b' },
      });
      fireEvent.click(dialog.footer.getByRole('button', { name: 'Create grant' }));
      await waitFor(() => expect(successFlash('Grant created.')).toBeVisible());
      expectCommand(
        expect.objectContaining({
          input: {
            KeyId: KEY_ID,
            GranteePrincipal: 'arn:aws:iam::000000000000:root',
            Operations: ['Encrypt', 'Decrypt'],
            RetiringPrincipal: GRANTEE,
            Name: 'app:grant/1_a-b',
          },
        }),
      );

      dialog = await openGrantDialog();
      expect(retiringSelect(dialog).findTrigger().getElement()).toHaveTextContent('None');
      expect(dialog.body.getElement()).toHaveTextContent('No retiring principal is sent.');
      await chooseGrantee(dialog, GRANTEE);
      await chooseOperations(dialog, ['Encrypt']);
      fireEvent.click(dialog.footer.getByRole('button', { name: 'Create grant' }));
      await waitFor(() =>
        expect(send.mock.calls.filter(([command]) => command instanceof CreateGrantCommand)).toHaveLength(2),
      );
      const second = send.mock.calls.filter(
        ([command]) => command instanceof CreateGrantCommand,
      )[1]?.[0] as CreateGrantCommand;
      expect(second.input).toEqual({ KeyId: KEY_ID, GranteePrincipal: GRANTEE, Operations: ['Encrypt'] });
    });

    it('reads the grants again after CreateGrant and shows the new grant with its grantee and operations', async () => {
      let grants: (typeof grant)[] = [];
      send.mockImplementation(async (command: unknown) => {
        if (command instanceof ListGrantsCommand) return { Grants: grants };
        if (command instanceof CreateGrantCommand) {
          grants = [{ GrantId: 'new-grant', GranteePrincipal: GRANTEE, Operations: ['Encrypt'] }];
          return { GrantId: 'new-grant' };
        }
        return fallback(command);
      });
      open();

      await waitFor(() => expect(grantsTable().findEmptySlot()?.getElement()).toHaveTextContent('No grants'));
      const dialog = await openGrantDialog();
      await chooseGrantee(dialog, GRANTEE);
      await chooseOperations(dialog, ['Encrypt']);
      fireEvent.click(dialog.footer.getByRole('button', { name: 'Create grant' }));

      await waitFor(() => expect(successFlash('Grant created.')).toBeVisible());
      await waitFor(() => {
        const row = grantRow('new-grant');
        expect(row).toBeVisible();
        expect(row).toHaveTextContent(GRANTEE);
        expect(row).toHaveTextContent('Encrypt');
      });
      expect(send.mock.calls.filter(([command]) => command instanceof CreateGrantCommand)).toHaveLength(1);
    });

    it('offers a role made while the dialog is open at the next opening of the grantee field', async () => {
      const later = {
        RoleName: 'later-role',
        Arn: 'arn:aws:iam::123456789012:role/later-role',
        Path: '/',
        Description: 'Made later',
      };
      let roles = [ROLE];
      send.mockImplementation(async (command: unknown) =>
        command instanceof ListRolesCommand ? { Roles: roles } : fallback(command),
      );
      open();

      const dialog = await openGrantDialog();
      const select = granteeSelect(dialog);
      act(() => select.openDropdown());
      await waitFor(() => expect(select.findDropdown().findOptionByValue(GRANTEE)).not.toBeNull());
      expect(select.findDropdown().findOptionByValue(later.Arn)).toBeNull();
      act(() => select.closeDropdown());

      roles = [ROLE, later];
      act(() => select.openDropdown());
      await waitFor(() => expect(select.findDropdown().findOptionByValue(later.Arn)).not.toBeNull());
    });

    it('refuses a grant with no grantee, no operation or a name outside the pattern, with no request', async () => {
      send.mockImplementation(async (command: unknown) => fallback(command));
      open();

      const dialog = await openGrantDialog();
      const submit = () => fireEvent.click(dialog.footer.getByRole('button', { name: 'Create grant' }));
      submit();
      expect(await dialog.content.findByText('Choose a grantee principal.')).toBeVisible();
      expect(dialog.content.getByText('Choose at least one operation.')).toBeVisible();

      await chooseGrantee(dialog, GRANTEE);
      submit();
      expect(dialog.content.queryByText('Choose a grantee principal.')).toBeNull();
      expect(dialog.content.getByText('Choose at least one operation.')).toBeVisible();

      await chooseOperations(dialog, ['Encrypt']);
      fireEvent.change(dialog.content.getByRole('textbox', { name: 'Grant name - optional' }), {
        target: { value: 'a b' },
      });
      submit();
      await waitFor(() =>
        expect(dialog.content.getAllByText('Letters, digits, :, /, _ and -.').length).toBeGreaterThan(1),
      );
      expect(send.mock.calls.some(([command]) => command instanceof CreateGrantCommand)).toBe(false);
    });

    it.each([
      ['ListRoles', ListRolesCommand],
      ['ListUsers', ListUsersCommand],
    ] as const)('says the emulator does not implement %s when its read answers 501', async (operation, commandType) => {
      send.mockImplementation(async (command: unknown) => {
        if (command instanceof commandType)
          throw { name: 'NotImplemented', $fault: 'server', $metadata: { httpStatusCode: 501 } };
        return fallback(command);
      });
      open();

      const dialog = await openGrantDialog();
      const select = granteeSelect(dialog);
      act(() => select.openDropdown());
      if (operation === 'ListUsers') {
        await waitFor(() => expect(select.findDropdown().findOptionByValue(GRANTEE)).not.toBeNull());
        fireEvent.click(within(select.findDropdown().getElement()).getByRole('button', { name: 'Load more' }));
      }
      const footer = await waitFor(() => {
        const found = select.findDropdown().findFooterRegion()?.getElement();
        expect(found).toHaveTextContent('Not implemented by the emulator');
        return found;
      });
      expect(footer).toHaveTextContent(operation);
    });
  });
});
