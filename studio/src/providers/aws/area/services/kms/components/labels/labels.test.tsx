import {
  CreateAliasCommand,
  DeleteAliasCommand,
  DescribeKeyCommand,
  ListAliasesCommand,
  ListKeysCommand,
  ListResourceTagsCommand,
  TagResourceCommand,
  UntagResourceCommand,
  UpdateAliasCommand,
  type KeyMetadata,
} from '@aws-sdk/client-kms';
import createWrapper, { type SelectWrapper } from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useRef } from 'react';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { AreaRootContext } from '../../../../area-root';
import { AreaFlash, FlashAnnouncer } from '../../../../components/area-flash';
import type { AreaConnection } from '../../../../components/emulator-line';
import { PageFlashContext } from '../../../../components/page-flash';
import { useAreaFlash } from '../../../../components/use-area-flash';
import { KeyPage } from '../../pages/key';
import { Labels } from './labels';

const { send } = vi.hoisted(() => ({ send: vi.fn() }));
vi.mock('../../../../../../../lib/aws/client-factory', () => ({ createAwsClient: () => ({ send }) }));

const NO_TARGET_KEY = 'No other key the alias can move to in the emulator';
const SAVING_REASSIGNMENT = 'The alias is being reassigned.';
const ALIAS_CONSTRAINT = 'Starts with alias/, not alias/aws/. Letters, digits, /, _, - and :.';
const keyId = 'test-key-1';
const targetId = 'test-key-2';
const alias = 'alias/events';
const page = createWrapper(document.body);
const endpoint = 'http://127.0.0.1:8308';
const connection = {
  engineOrigin: endpoint,
  result: { kind: 'connected', checkedAt: 0, emulator: { endpoint: 'https://127.0.0.1:9308', port: 9308 } },
} as const;
const offlineConnection: AreaConnection = {
  engineOrigin: endpoint,
  result: { kind: 'engine-unreachable', checkedAt: 1, lastEmulatorPort: 9308 },
};

interface LabelView {
  currentConnection?: AreaConnection;
  currentKey?: string;
  writesEnabled?: boolean;
  keyMissing?: boolean;
  targetGeneration?: number;
  metadata?: KeyMetadata | undefined;
}

function open(initial: LabelView = {}) {
  function Area({
    currentConnection = connection,
    currentKey = keyId,
    writesEnabled = true,
    keyMissing = false,
    targetGeneration = 0,
    metadata = undefined,
  }: LabelView) {
    const root = useRef<HTMLDivElement>(null);
    const flash = useAreaFlash(`/aws/kms/keys/${currentKey}`, 0, true);
    return (
      <AreaRootContext.Provider value={root}>
        <PageFlashContext.Provider value={flash.pageFlash}>
          <div ref={root}>
            <FlashAnnouncer announcement={flash.announcement} />
            {flash.shown && <AreaFlash result={flash.shown} onDismiss={flash.dismiss} onAnnounce={flash.announce} />}
            {keyMissing && <a href="/aws/kms/keys">View customer managed keys</a>}
            <div hidden={keyMissing}>
              <Labels
                key={targetGeneration}
                connection={currentConnection}
                keyId={currentKey}
                writesEnabled={writesEnabled}
                keyMissing={keyMissing}
                metadata={metadata}
              />
            </div>
          </div>
        </PageFlashContext.Provider>
      </AreaRootContext.Provider>
    );
  }
  const client = new QueryClient();
  const tree = (props: LabelView) => (
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <Area {...props} />
      </MemoryRouter>
    </QueryClientProvider>
  );
  const { rerender } = render(tree(initial));
  return (next: LabelView) => rerender(tree(next));
}

function aliasPage(name: string, target = keyId) {
  return { Aliases: [{ AliasName: name, TargetKeyId: target }] };
}

function labelsTable(heading: 'Aliases' | 'Tags') {
  const table = page
    .findAllTables()
    .find(
      (candidate) => candidate.findHeaderSlot()?.findHeader()?.findHeadingText().getElement().textContent === heading,
    );
  if (!table) throw new Error(`Missing ${heading} table`);
  return table;
}

function labelRow(heading: 'Aliases' | 'Tags', name: string) {
  const table = labelsTable(heading);
  const rows = table.findRows();
  const index = rows.findIndex((_, index) => table.findBodyCell(index + 1, 1)?.getElement().textContent === name);
  const row = rows[index];
  if (!row) throw new Error(`Missing ${name} row in ${heading}`);
  return { element: row.getElement(), cell: (column: number) => table.findBodyCell(index + 1, column)?.getElement() };
}

function expectTag(name: string, value: string, column = 2) {
  const cell = labelRow('Tags', name).cell(column);
  expect(cell).toBeVisible();
  expect(cell?.textContent).toBe(value);
}

function expectEmpty(heading: 'Aliases' | 'Tags', message: string) {
  const empty = labelsTable(heading).findEmptySlot()?.getElement();
  expect(empty).toBeVisible();
  expect(empty?.textContent).toBe(message);
}

function expectFlash(type: 'success' | 'error' | 'info', message: string | RegExp) {
  const content = page.findFlashbar()?.findItemsByType(type)[0]?.findContent()?.getElement();
  expect(content).toBeVisible();
  expect(content).toHaveTextContent(message);
}

async function labelModal(name: string) {
  const modal = await waitFor(() => {
    const dialog = page.findModal();
    if (!dialog?.isVisible()) throw new Error(`Missing ${name} modal`);
    expect(dialog.findHeader().getElement().textContent).toBe(name);
    return dialog;
  });
  expect(modal.getElement()).toHaveAccessibleName(name);
  const footer = modal.findFooter();
  if (!footer) throw new Error(`Missing ${name} modal footer`);
  return { modal: modal.getElement(), content: modal.findContent(), footer: within(footer.getElement()) };
}

async function openTargetPicker() {
  const row = await waitFor(() => labelRow('Aliases', alias));
  fireEvent.click(within(row.element).getByRole('button', { name: `Reassign alias ${alias}` }));
  const { content, footer } = await labelModal('Reassign alias');
  const select = content.findSelect();
  if (!select) throw new Error('Missing target key Select');
  select.openDropdown();
  return { content, footer, select };
}

interface FakeKey {
  id: string;
  aliases?: string[];
  metadata?: Partial<KeyMetadata>;
}

const arnOf = (id: string) => `arn:aws:kms:us-east-1:000000000000:key/${id}`;

function metadataOf({ id, metadata }: FakeKey): KeyMetadata {
  return {
    KeyId: id,
    Arn: arnOf(id),
    KeyManager: 'CUSTOMER',
    KeyState: 'Enabled',
    KeySpec: 'SYMMETRIC_DEFAULT',
    KeyUsage: 'ENCRYPT_DECRYPT',
    ...metadata,
  };
}

/** The emulator holds `keys` and their aliases; `extra` answers first, a command it returns nothing for falls through. */
function emulateKeys(keys: FakeKey[], extra: (command: unknown) => unknown = () => undefined) {
  send.mockImplementation(async (command: unknown) => {
    const answer = extra(command);
    if (answer !== undefined) return answer;
    if (command instanceof ListKeysCommand) return { Keys: keys.map(({ id }) => ({ KeyId: id })) };
    if (command instanceof DescribeKeyCommand) {
      const key = keys.find(({ id }) => id === command.input.KeyId);
      if (key === undefined) throw { name: 'NotFoundException', $fault: 'client', $metadata: { httpStatusCode: 400 } };
      return { KeyMetadata: metadataOf(key) };
    }
    if (command instanceof ListAliasesCommand) {
      return {
        Aliases: keys.flatMap((key) => (key.aliases ?? []).map((name) => ({ AliasName: name, TargetKeyId: key.id }))),
      };
    }
    return {};
  });
}

/** The labels of the options the target dropdown offers once it has finished reading: the options or the empty words. */
async function offeredTargets(select: SelectWrapper) {
  return waitFor(() => {
    const dropdown = select.findDropdown();
    const footer = dropdown.findFooterRegion()?.getElement().textContent ?? '';
    expect(footer).not.toMatch(/^Loading/);
    const labels = dropdown.findOptions().map((option) => option.findLabel().getElement().textContent ?? '');
    if (labels.length === 0) expect(dropdown.getElement()).toHaveTextContent(NO_TARGET_KEY);
    return labels;
  });
}

function tagPage(name: string, value: string) {
  return { Tags: [{ TagKey: name, TagValue: value }] };
}

function clickButton(name: string) {
  fireEvent.click(screen.getByRole('button', { name }));
}

async function submitLabel(name: string, field: string, value: string) {
  const opener = screen.getByRole('button', { name });
  await userEvent.click(opener);
  const { modal, content, footer } = await labelModal(name);
  const input = within(content.getElement()).getByRole('textbox', { name: field });
  fireEvent.change(input, { target: { value } });
  await userEvent.click(footer.getByRole('button', { name }));
  return { opener, modal };
}

function deferred<T>() {
  let resolve!: (answer: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

beforeEach(() => {
  send.mockReset();
});

describe('key labels', () => {
  it('shows empty alias and tag lists with actions to add each', async () => {
    send.mockResolvedValue({});
    open();

    await waitFor(() => expectEmpty('Aliases', 'No aliases'));
    await waitFor(() => expectEmpty('Tags', 'No tags'));
    clickButton('Create alias');
    const create = await labelModal('Create alias');
    expect(within(create.content.getElement()).getByRole('textbox', { name: 'Alias name' })).toBeEnabled();
    fireEvent.click(create.footer.getByRole('button', { name: 'Cancel' }));
    clickButton('Add tag');
    const { content } = await labelModal('Add tag');
    const add = within(content.getElement());
    expect(add.getByRole('textbox', { name: 'Tag name' })).toBeEnabled();
    expect(add.getByRole('textbox', { name: 'Value' })).toBeEnabled();
  });

  it('uses each list’s marker to reach later alias and tag pages for the current key', async () => {
    send.mockImplementation(async (command: unknown) => {
      if (command instanceof ListAliasesCommand) {
        expect(command.input.KeyId).toBe(keyId);
        return command.input.Marker === 'next-alias'
          ? aliasPage('alias/invoices')
          : { ...aliasPage(alias), Truncated: true, NextMarker: 'next-alias' };
      }
      if (command instanceof ListResourceTagsCommand) {
        expect(command.input.KeyId).toBe(keyId);
        return command.input.Marker === 'next-tag'
          ? tagPage('owner', 'billing team')
          : { ...tagPage('environment', 'development'), Truncated: true, NextMarker: 'next-tag' };
      }
      throw new Error('Unexpected KMS request');
    });
    open();

    await waitFor(() => expect(labelRow('Aliases', alias).cell(1)).toBeVisible());
    await waitFor(() => expectTag('environment', 'development'));
    const aliasesNext = labelsTable('Aliases').findPagination()?.findNextPageButton().getElement();
    const tagsNext = labelsTable('Tags').findPagination()?.findNextPageButton().getElement();
    if (!aliasesNext || !tagsNext) throw new Error('Missing label pagination');
    fireEvent.click(aliasesNext);
    fireEvent.click(tagsNext);
    await waitFor(() => expect(labelRow('Aliases', 'alias/invoices').cell(1)).toBeVisible());
    await waitFor(() => expectTag('owner', 'billing team'));
  });

  it.each([
    {
      heading: 'Aliases',
      commandType: ListAliasesCommand,
      operation: 'ListAliases',
      failure: new TypeError('Failed to fetch'),
      status: `The EmuForge engine at ${endpoint} is not answering`,
      rowName: alias,
    },
    {
      heading: 'Tags',
      commandType: ListResourceTagsCommand,
      operation: 'ListResourceTags',
      failure: {
        name: 'EmulatorTimeout',
        message: 'The emulator did not answer in time.',
        $fault: 'server',
        $metadata: { httpStatusCode: 504 },
      },
      status: `Not answering at ${connection.result.emulator.endpoint}`,
      rowName: 'environment',
    },
  ] as const)(
    'announces $operation recovery once without stealing focus from the connected Labels panel',
    async ({ heading, commandType, operation, failure, status, rowName }) => {
      const pendingRead = deferred<object>();
      let panelFails = true;
      send.mockImplementation(async (command: unknown) => {
        if (command instanceof DescribeKeyCommand) return { KeyMetadata: { KeyId: keyId, KeyState: 'Enabled' } };
        if (panelFails && command instanceof commandType) return pendingRead.promise;
        if (command instanceof ListAliasesCommand) return aliasPage(alias);
        if (command instanceof ListResourceTagsCommand) return tagPage('environment', 'development');
        throw new Error('Unexpected KMS request');
      });
      const client = new QueryClient();
      const tree = (current: AreaConnection) => (
        <QueryClientProvider client={client}>
          <MemoryRouter initialEntries={[`/aws/kms/keys/${keyId}`]}>
            <KeyPage connection={current} params={{ keyid: keyId }} />
          </MemoryRouter>
        </QueryClientProvider>
      );
      const { rerender } = render(tree(connection));

      await waitFor(() => {
        const details = screen.getByRole('tabpanel', { name: 'Details' });
        const metadata = createWrapper(details).findHeader()?.findHeadingText().getElement();
        expect(metadata).toBeVisible();
        expect(metadata).toHaveTextContent(/^Key metadata$/);
      });
      await userEvent.click(screen.getByRole('tab', { name: 'Labels' }));
      const panel = screen.getByRole('tabpanel', { name: 'Labels' });
      const regions = [...panel.querySelectorAll('[aria-live="polite"][aria-atomic="true"]')];
      const focused = within(panel).getByRole('button', { name: heading === 'Aliases' ? 'Create alias' : 'Add tag' });
      focused.focus();
      const detail = `The ${heading.toLowerCase()} (${operation}) could not be read.`;
      const message = `${status}. ${detail}`;
      expect(regions.some((region) => region.textContent === message)).toBe(false);
      await act(async () => pendingRead.reject(failure));
      const announcement = await waitFor(() => {
        const matches = regions.filter((region) => region.textContent === message);
        expect(matches).toHaveLength(1);
        return matches[0]?.firstChild;
      });
      expect(announcement).toBeInTheDocument();
      const region = announcement?.parentElement;
      expect(focused).toHaveFocus();
      rerender(tree({ ...connection, result: { ...connection.result, checkedAt: 1 } }));
      expect(region?.firstChild).toBe(announcement);
      expect(focused).toHaveFocus();

      const recovery = await waitFor(() => {
        const empty = labelsTable(heading).findEmptySlot();
        const indicator = empty?.findStatusIndicator()?.getElement();
        expect(indicator).toBeVisible();
        expect(indicator).toHaveTextContent(status);
        if (!empty) throw new Error(`Missing ${heading} recovery`);
        return within(empty.getElement());
      });
      expect(recovery.getByText(detail)).toBeVisible();
      const link = recovery.getByRole('link', { name: 'Connection status' });
      expect(link).toBeVisible();
      expect(link).toHaveAttribute('href', '/');
      const retry = recovery.getByRole('button', { name: 'Retry' });
      expect(retry).toBeVisible();
      const other = heading === 'Aliases' ? 'Tags' : 'Aliases';
      const otherName = heading === 'Aliases' ? 'environment' : alias;
      await waitFor(() => expect(labelRow(other, otherName).cell(1)).toBeVisible());

      panelFails = false;
      fireEvent.click(retry);
      await waitFor(() => expect(labelRow(heading, rowName).cell(1)).toBeVisible());
      if (heading === 'Tags') expectTag('environment', 'development');
      expect(retry).not.toBeInTheDocument();
      expect(region).toBeEmptyDOMElement();
      expect(send.mock.calls.filter(([command]) => command instanceof commandType)).toHaveLength(2);
      expect(send.mock.calls.filter(([command]) => command instanceof DescribeKeyCommand)).toHaveLength(1);
    },
  );

  it('retains a duplicate alias’s input and refusal without overwriting the existing alias', async () => {
    send.mockImplementation(async (command: unknown) => {
      if (command instanceof ListAliasesCommand) return aliasPage(alias);
      if (command instanceof CreateAliasCommand) {
        expect(command.input).toEqual({ AliasName: alias, TargetKeyId: keyId });
        throw {
          name: 'AlreadyExistsException',
          message: 'This alias already exists.',
          $fault: 'client',
          $metadata: { httpStatusCode: 400 },
        };
      }
      return {};
    });
    open();

    await waitFor(() => expect(labelRow('Aliases', alias).cell(1)).toBeVisible());
    clickButton('Create alias');
    const { content, footer } = await labelModal('Create alias');
    const body = within(content.getElement());
    const name = body.getByRole('textbox', { name: 'Alias name' });
    fireEvent.change(name, { target: { value: 'alias/events' } });
    fireEvent.click(footer.getByRole('button', { name: 'Create alias' }));

    expect(await body.findByText(/This alias already exists/)).toBeVisible();
    expect(name).toHaveValue('alias/events');
    expect(labelRow('Aliases', alias).cell(1)).toBeVisible();
    expect(send.mock.calls.filter(([command]) => command instanceof UpdateAliasCommand)).toHaveLength(0);
  });

  it('keeps the selected tag and shows why KMS refused to remove it', async () => {
    send.mockImplementation(async (command: unknown) => {
      if (command instanceof ListResourceTagsCommand) return tagPage('environment', 'development');
      if (command instanceof UntagResourceCommand) {
        expect(command.input).toEqual({ KeyId: keyId, TagKeys: ['environment'] });
        throw {
          name: 'KMSInvalidStateException',
          message: 'This key is pending deletion.',
          $fault: 'client',
          $metadata: { httpStatusCode: 400 },
        };
      }
      return {};
    });
    open();

    const tag = await waitFor(() => labelRow('Tags', 'environment'));
    fireEvent.click(within(tag.element).getByRole('button', { name: 'Remove tag environment' }));
    const { content, footer } = await labelModal('Remove tag');
    fireEvent.change(within(content.getElement()).getByRole('textbox'), { target: { value: 'remove' } });
    fireEvent.click(footer.getByRole('button', { name: 'Remove tag' }));

    await waitFor(() => expectFlash('error', /This key is pending deletion/));
    expectTag('environment', 'development');
  });

  it('keeps submit focused while saving, then focuses the refusal and lets Escape return to the opener', async () => {
    const save = deferred<object>();
    send.mockImplementation(async (command: unknown) => (command instanceof CreateAliasCommand ? save.promise : {}));
    const user = userEvent.setup();
    open();

    await waitFor(() => expectEmpty('Aliases', 'No aliases'));
    const opener = screen.getByRole('button', { name: 'Create alias' });
    await user.click(opener);
    const { modal, content, footer } = await labelModal('Create alias');
    const body = within(content.getElement());
    const name = body.getByRole('textbox', { name: 'Alias name' });
    expect(name).toHaveAccessibleDescription(ALIAS_CONSTRAINT);
    await user.type(name, 'alias/events');
    const submit = footer.getByRole('button', { name: 'Create alias' });
    await user.click(submit);

    expect(submit).toHaveFocus();
    expect(submit).toHaveAttribute('aria-disabled', 'true');
    await user.keyboard('{Enter}');
    fireEvent.keyDown(submit, { key: 'Escape', keyCode: 27 });
    expect(modal).toBeVisible();
    expect(send.mock.calls.filter(([command]) => command instanceof CreateAliasCommand)).toHaveLength(1);

    await act(async () => {
      save.reject({
        name: 'AlreadyExistsException',
        message: 'This alias already exists.',
        $fault: 'client',
        $metadata: { httpStatusCode: 400 },
      });
    });
    const refusal = await body.findByRole('alert');
    expect(refusal).toHaveFocus();
    expect(name).toHaveValue('alias/events');
    fireEvent.keyDown(refusal, { key: 'Escape', keyCode: 27 });
    expect(modal).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
  });

  it('waits for the page to enable writes and preserves a pending alias through a same-target disconnect', async () => {
    const save = deferred<object>();
    let signal: AbortSignal | undefined;
    send.mockImplementation(async (command: unknown, options: { abortSignal: AbortSignal }) => {
      if (command instanceof CreateAliasCommand) {
        signal = options.abortSignal;
        return save.promise;
      }
      return {};
    });
    const update = open({ writesEnabled: false });

    await waitFor(() => expectEmpty('Aliases', 'No aliases'));
    const create = screen.getByRole('button', { name: 'Create alias' });
    const add = screen.getByRole('button', { name: 'Add tag' });
    expect(create).toBeDisabled();
    expect(add).toBeDisabled();
    fireEvent.click(create);
    expect(screen.queryByRole('dialog', { name: 'Create alias' })).not.toBeInTheDocument();
    expect(send.mock.calls.filter(([command]) => command instanceof CreateAliasCommand)).toHaveLength(0);

    update({ writesEnabled: true });
    fireEvent.click(create);
    const { modal, content, footer } = await labelModal('Create alias');
    const name = within(content.getElement()).getByRole('textbox', { name: 'Alias name' });
    fireEvent.change(name, { target: { value: 'alias/events' } });
    const submit = footer.getByRole('button', { name: 'Create alias' });
    fireEvent.click(submit);
    expect(send.mock.calls.filter(([command]) => command instanceof CreateAliasCommand)).toHaveLength(1);
    expect(signal?.aborted).toBe(false);

    update({ currentConnection: offlineConnection });
    expect(modal).toBeVisible();
    expect(submit).toHaveAttribute('aria-disabled', 'true');
    expect(signal?.aborted).toBe(false);
    expect(add).toBeDisabled();
    await act(async () => save.resolve({}));
    expect(modal).not.toBeInTheDocument();
    expectFlash('success', /^Alias created\.$/);
    expect(create).toBeDisabled();

    update({});
    expect(create).toBeEnabled();
    expectFlash('success', /^Alias created\.$/);
  });

  it.each([
    { name: 'Create alias', field: 'Alias name', commandType: CreateAliasCommand, result: 'refusal', recovers: false },
    { name: 'Create alias', field: 'Alias name', commandType: CreateAliasCommand, result: 'refusal', recovers: true },
    { name: 'Add tag', field: 'Tag name', commandType: TagResourceCommand, result: 'success', recovers: false },
  ] as const)(
    'publishes the late $name $result once after the same key goes missing (recovers: $recovers)',
    async ({ name, field, commandType, result, recovers }) => {
      const save = deferred<object>();
      let signal: AbortSignal | undefined;
      send.mockImplementation(async (command: unknown, options: { abortSignal: AbortSignal }) => {
        if (!(command instanceof commandType)) return {};
        signal = options.abortSignal;
        return save.promise;
      });
      const update = open();

      const { opener, modal } = await submitLabel(name, field, 'alias/events');
      expect(signal?.aborted).toBe(false);
      update({ keyMissing: true });
      expect(modal).not.toBeInTheDocument();
      expect(signal?.aborted).toBe(false);
      await userEvent.tab();
      expect(screen.getByRole('link', { name: 'View customer managed keys' })).toHaveFocus();
      expect(opener).toBeDisabled();
      fireEvent.click(opener);
      expect(send.mock.calls.filter(([command]) => command instanceof commandType)).toHaveLength(1);
      expect(page.findFlashbar()?.findItems() ?? []).toHaveLength(0);

      if (recovers) {
        update({});
        expect(opener).toBeDisabled();
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      }

      await act(async () => {
        if (result === 'refusal') {
          save.reject({
            name: 'AlreadyExistsException',
            message: 'This alias already exists.',
            $fault: 'client',
            $metadata: { httpStatusCode: 400 },
          });
        } else {
          save.resolve({});
        }
      });
      if (result === 'refusal') {
        expectFlash('error', /This alias already exists/);
        const alerts = screen
          .getAllByRole('alert')
          .filter((alert) => alert.textContent?.includes('This alias already exists.'));
        expect(alerts).toHaveLength(1);
      } else {
        expectFlash('success', /^Tag added\.$/);
        expect(screen.getByRole('status')).toHaveTextContent(/^Success Tag added\.$/);
      }
      expect(page.findFlashbar()?.findItems()).toHaveLength(1);
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      if (!recovers) expect(opener).toBeDisabled();
    },
  );

  it.each([{ currentKey: targetId }, { targetGeneration: 1 }])(
    'cancels a held alias after the missing-key transition when identity changes %o',
    async (nextScope) => {
      const save = deferred<object>();
      let signal: AbortSignal | undefined;
      send.mockImplementation(async (command: unknown, options: { abortSignal: AbortSignal }) => {
        if (!(command instanceof CreateAliasCommand)) return {};
        signal = options.abortSignal;
        return save.promise;
      });
      const update = open();
      const { modal } = await submitLabel('Create alias', 'Alias name', 'alias/events');

      update({ keyMissing: true });
      expect(modal).not.toBeInTheDocument();
      expect(signal?.aborted).toBe(false);
      update(nextScope);
      expect(signal?.aborted).toBe(true);
      await act(async () => save.resolve({}));
      expect(page.findFlashbar()?.findItems() ?? []).toHaveLength(0);
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Create alias' })).toBeEnabled();
    },
  );

  it.each([
    { title: 'Create alias', submit: 'Create alias', opener: 'Create alias', type: undefined },
    { title: 'Delete alias', submit: 'Delete alias', opener: `Delete alias ${alias}`, type: 'delete' },
    { title: 'Add tag', submit: 'Add tag', opener: 'Add tag', type: 'team' },
    { title: 'Edit tag', submit: 'Save tag', opener: 'Edit tag environment', type: undefined },
    { title: 'Remove tag', submit: 'Remove tag', opener: 'Remove tag environment', type: 'remove' },
  ])('keeps the focus on the submit of "$title" and Escape over a lost connection', async (action) => {
    send.mockImplementation(async (command: unknown) => {
      if (command instanceof ListResourceTagsCommand) return tagPage('environment', 'development');
      if (command instanceof ListAliasesCommand) return aliasPage(alias);
      return {};
    });
    const update = open();
    await waitFor(() => labelRow('Tags', 'environment'));
    await waitFor(() => labelRow('Aliases', alias));
    fireEvent.click(screen.getByRole('button', { name: action.opener }));
    const { modal, content, footer } = await labelModal(action.title);
    const [field] = within(content.getElement()).getAllByRole('textbox');
    if (field === undefined) throw new Error(`Expected a field in ${action.title}.`);
    if (action.type !== undefined) fireEvent.change(field, { target: { value: action.type } });
    const submit = footer.getByRole('button', { name: action.submit });
    expect(submit).toBeEnabled();
    act(() => submit.focus());
    const sent = send.mock.calls.length;

    update({ currentConnection: offlineConnection });
    expect(submit).toHaveFocus();
    expect(submit).toHaveAttribute('aria-disabled', 'true');
    expect(submit).toHaveAccessibleDescription('Not connected. Reconnect to submit.');
    const reasons = footer.getAllByText('Not connected. Reconnect to submit.');
    expect(reasons.some((reason) => !submit.contains(reason))).toBe(true);
    fireEvent.click(submit);
    expect(send.mock.calls).toHaveLength(sent);

    update({});
    expect(submit).toHaveFocus();
    expect(submit).toBeEnabled();
    expect(submit).not.toHaveAttribute('aria-disabled');
    expect(footer.queryByText('Not connected. Reconnect to submit.')).not.toBeInTheDocument();

    update({ currentConnection: offlineConnection });
    fireEvent.keyDown(submit, { key: 'Escape', keyCode: 27 });
    await waitFor(() => expect(modal).not.toBeInTheDocument());
  });

  it.each([
    { title: 'Create alias', opener: 'Create alias', section: 'Aliases' },
    { title: 'Reassign alias', opener: `Reassign alias ${alias}`, section: 'Aliases' },
    { title: 'Delete alias', opener: `Delete alias ${alias}`, section: 'Aliases' },
    { title: 'Add tag', opener: 'Add tag', section: 'Tags' },
    { title: 'Edit tag', opener: 'Edit tag environment', section: 'Tags' },
    { title: 'Remove tag', opener: 'Remove tag environment', section: 'Tags' },
  ])('moves the focus to the section when "$title" is closed while disconnected', async (action) => {
    send.mockImplementation(async (command: unknown) => {
      if (command instanceof ListResourceTagsCommand) return tagPage('environment', 'development');
      if (command instanceof ListAliasesCommand) return aliasPage(alias);
      return {};
    });
    const update = open();
    const opener = await screen.findByRole('button', { name: action.opener });
    act(() => opener.focus());
    fireEvent.click(opener);
    const { modal } = await labelModal(action.title);

    update({ currentConnection: offlineConnection });
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape', keyCode: 27 });
    await waitFor(() => expect(modal).not.toBeInTheDocument());
    const heading = screen.getByText(action.section, { selector: 'h2 *[tabindex="-1"]' });
    await waitFor(() => expect(heading).toHaveFocus());
    expect(opener).toBeDisabled();

    update({});
    expect(opener).toBeEnabled();
    expect(heading).toHaveFocus();
  });

  it.each([{ currentKey: targetId }, { targetGeneration: 1 }])(
    'preserves a removal 501 across reconnect and clears it on scope change %o',
    async (nextScope) => {
      const remove = deferred<object>();
      send.mockImplementation(async (command: unknown) => {
        if (command instanceof ListResourceTagsCommand) return tagPage('environment', 'development');
        if (command instanceof UntagResourceCommand) return remove.promise;
        return {};
      });
      const update = open();

      const tag = await waitFor(() => labelRow('Tags', 'environment'));
      fireEvent.click(within(tag.element).getByRole('button', { name: 'Remove tag environment' }));
      const { modal, content, footer } = await labelModal('Remove tag');
      const confirmation = within(content.getElement()).getByRole('textbox');
      fireEvent.change(confirmation, { target: { value: 'remove' } });
      const submit = footer.getByRole('button', { name: 'Remove tag' });
      update({ currentConnection: offlineConnection });
      expect(submit).toHaveAttribute('aria-disabled', 'true');
      fireEvent.keyDown(confirmation, { key: 'Enter' });
      expect(send.mock.calls.some(([command]) => command instanceof UntagResourceCommand)).toBe(false);

      update({});
      fireEvent.click(submit);
      expect(send.mock.calls.filter(([command]) => command instanceof UntagResourceCommand)).toHaveLength(1);
      update({ currentConnection: offlineConnection });
      expect(modal).toBeVisible();
      await act(async () => {
        remove.reject({ name: 'NotImplemented', $fault: 'server', $metadata: { httpStatusCode: 501 } });
      });
      expect(modal).not.toBeInTheDocument();
      const notice = 'The emulator answered 501 Not Implemented for UntagResource.';
      expectFlash('info', notice);
      const dismiss = page.findFlashbar()?.findItemsByType('info')[0]?.findDismissButton()?.getElement();
      if (!dismiss) throw new Error('Missing notice dismiss control');
      fireEvent.click(dismiss);

      update({});
      expect(screen.getByText(notice)).toBeVisible();
      const current = within(labelRow('Tags', 'environment').element);
      expect(current.getByRole('button', { name: 'Remove tag environment' })).toBeDisabled();
      expect(current.getByRole('button', { name: 'Edit tag environment' })).toBeEnabled();

      update(nextScope);
      const next = await waitFor(() => labelRow('Tags', 'environment'));
      expect(within(next.element).getByRole('button', { name: 'Remove tag environment' })).toBeEnabled();
      expect(screen.queryByText(notice)).not.toBeInTheDocument();
    },
  );

  it.each([
    { visibleWidth: 348, scrollWidth: 404, compact: true, overflows: true },
    { visibleWidth: 348, scrollWidth: 348, compact: true, overflows: false },
    { visibleWidth: 949, scrollWidth: 949, compact: false, overflows: false },
  ])(
    'prioritizes tag actions and reports actual overflow at table width $visibleWidth/$scrollWidth',
    async ({ visibleWidth, scrollWidth, compact, overflows }) => {
      vi.spyOn(Element.prototype, 'clientWidth', 'get').mockImplementation(function (this: Element) {
        return this.querySelector(':scope > table') ? visibleWidth : 0;
      });
      vi.spyOn(Element.prototype, 'scrollWidth', 'get').mockImplementation(function (this: Element) {
        return this.querySelector(':scope > table') ? scrollWidth : 0;
      });
      send.mockImplementation(async (command: unknown) =>
        command instanceof ListResourceTagsCommand ? tagPage('environment', 'local development') : {},
      );
      open();

      const row = await waitFor(() => labelRow('Tags', 'environment'));
      const table = screen.getByRole('table', { name: /^Tags/ });
      const wrapper = labelsTable('Tags');
      const hint = 'Scroll sideways to see more of the table.';
      expect(table).toHaveAccessibleName(overflows ? `Tags. ${hint}` : 'Tags');
      const description = wrapper.findHeaderSlot()?.findHeader()?.findDescription()?.getElement();
      if (overflows) {
        expect(description).toBeVisible();
        expect(description?.textContent).toBe(hint);
      } else {
        expect(description ?? null).not.toBeInTheDocument();
      }
      expect(wrapper.findColumnHeaders().map((header) => header.getElement().textContent)).toEqual(
        compact ? ['Tag name', 'Actions', 'Value'] : ['Tag name', 'Value', 'Actions'],
      );
      expectTag('environment', 'local development', compact ? 3 : 2);

      const edit = within(row.element).getByRole('button', { name: 'Edit tag environment' });
      edit.focus();
      await userEvent.keyboard('{Enter}');
      const { content } = await labelModal('Edit tag');
      expect(within(content.getElement()).getByRole('textbox', { name: 'Value' })).toHaveValue('local development');
    },
  );

  it('adds, edits and removes a tag, sending one write each and reading the tags again', async () => {
    let tags: { TagKey: string; TagValue: string }[] = [];
    send.mockImplementation(async (command: unknown) => {
      if (command instanceof ListResourceTagsCommand) return { Tags: tags };
      if (command instanceof TagResourceCommand) {
        const written = command.input.Tags ?? [];
        tags = [
          ...tags.filter((tag) => !written.some((entry) => entry.TagKey === tag.TagKey)),
          ...written.map((entry) => ({ TagKey: entry.TagKey ?? '', TagValue: entry.TagValue ?? '' })),
        ];
        return {};
      }
      if (command instanceof UntagResourceCommand) {
        tags = tags.filter((tag) => !(command.input.TagKeys ?? []).includes(tag.TagKey));
        return {};
      }
      return {};
    });
    const writes = (type: typeof TagResourceCommand | typeof UntagResourceCommand) =>
      send.mock.calls.filter(([command]) => command instanceof type).map(([command]) => command.input);
    open();

    await waitFor(() => expectEmpty('Tags', 'No tags'));
    clickButton('Add tag');
    const add = await labelModal('Add tag');
    fireEvent.change(within(add.content.getElement()).getByRole('textbox', { name: 'Tag name' }), {
      target: { value: 'team' },
    });
    fireEvent.change(within(add.content.getElement()).getByRole('textbox', { name: 'Value' }), {
      target: { value: 'original' },
    });
    fireEvent.click(add.footer.getByRole('button', { name: 'Add tag' }));
    await waitFor(() => expectFlash('success', /^Tag added\.$/));
    expect(writes(TagResourceCommand)).toEqual([{ KeyId: keyId, Tags: [{ TagKey: 'team', TagValue: 'original' }] }]);
    await waitFor(() => expectTag('team', 'original'));

    const row = labelRow('Tags', 'team');
    fireEvent.click(within(row.element).getByRole('button', { name: 'Edit tag team' }));
    const edit = await labelModal('Edit tag');
    fireEvent.change(within(edit.content.getElement()).getByRole('textbox', { name: 'Value' }), {
      target: { value: 'updated' },
    });
    fireEvent.click(edit.footer.getByRole('button', { name: 'Save tag' }));
    await waitFor(() => expectFlash('success', /^Tag updated\.$/));
    expect(writes(TagResourceCommand)).toHaveLength(2);
    expect(writes(TagResourceCommand)[1]).toEqual({ KeyId: keyId, Tags: [{ TagKey: 'team', TagValue: 'updated' }] });
    await waitFor(() => expectTag('team', 'updated'));

    fireEvent.click(within(labelRow('Tags', 'team').element).getByRole('button', { name: 'Remove tag team' }));
    const remove = await labelModal('Remove tag');
    fireEvent.change(within(remove.content.getElement()).getByRole('textbox'), { target: { value: 'remove' } });
    fireEvent.click(remove.footer.getByRole('button', { name: 'Remove tag' }));
    await waitFor(() => expectFlash('success', /^Tag removed\.$/));
    expect(writes(UntagResourceCommand)).toEqual([{ KeyId: keyId, TagKeys: ['team'] }]);
    await waitFor(() => expectEmpty('Tags', 'No tags'));
  });

  it('creates an alias and deletes it after the word is typed, reading the aliases again each time', async () => {
    let aliases: string[] = [];
    send.mockImplementation(async (command: unknown) => {
      if (command instanceof ListAliasesCommand) {
        return { Aliases: aliases.map((name) => ({ AliasName: name, TargetKeyId: keyId })) };
      }
      if (command instanceof CreateAliasCommand) {
        aliases = [command.input.AliasName ?? ''];
        return {};
      }
      if (command instanceof DeleteAliasCommand) {
        aliases = aliases.filter((name) => name !== command.input.AliasName);
        return {};
      }
      return {};
    });
    open();

    await waitFor(() => expectEmpty('Aliases', 'No aliases'));
    await submitLabel('Create alias', 'Alias name', alias);
    await waitFor(() => expectFlash('success', /^Alias created\.$/));
    await waitFor(() => expect(labelRow('Aliases', alias).cell(1)).toBeVisible());

    fireEvent.click(within(labelRow('Aliases', alias).element).getByRole('button', { name: `Delete alias ${alias}` }));
    const { content, footer } = await labelModal('Delete alias');
    const confirm = footer.getByRole('button', { name: 'Delete alias' });
    fireEvent.click(confirm);
    expect(send.mock.calls.some(([command]) => command instanceof DeleteAliasCommand)).toBe(false);
    fireEvent.change(within(content.getElement()).getByRole('textbox'), { target: { value: 'delete' } });
    fireEvent.click(confirm);

    await waitFor(() => expectFlash('success', /^Alias deleted\.$/));
    await waitFor(() => expectEmpty('Aliases', 'No aliases'));
    const deletes = send.mock.calls.filter(([command]) => command instanceof DeleteAliasCommand);
    expect(deletes.map(([command]) => command.input)).toEqual([{ AliasName: alias }]);
  });

  it('offers no alias on a key pending deletion and says why', async () => {
    send.mockResolvedValue({});
    open({ metadata: metadataOf({ id: keyId, metadata: { KeyState: 'PendingDeletion' } }) });

    await waitFor(() => expectEmpty('Aliases', 'No aliases'));
    const create = screen.getByRole('button', { name: 'Create alias' });
    expect(create).toHaveAttribute('aria-disabled', 'true');
    await userEvent.hover(create);
    const reason = await waitFor(() => {
      const found = page
        .findAllButtons()
        .find((button) => button.getElement() === create)
        ?.findDisabledReason();
      expect(found).toBeTruthy();
      return found?.getElement();
    });
    expect(reason).toHaveTextContent('A key pending deletion cannot take an alias.');
  });

  it.each(['x', 'alias/aws/x', 'alias/a b'])(
    'refuses the alias name %j with the constraint before any request',
    async (typed) => {
      send.mockResolvedValue({});
      open();

      await waitFor(() => expectEmpty('Aliases', 'No aliases'));
      clickButton('Create alias');
      const { content, footer } = await labelModal('Create alias');
      const body = within(content.getElement());
      fireEvent.change(body.getByRole('textbox', { name: 'Alias name' }), { target: { value: typed } });
      fireEvent.click(footer.getByRole('button', { name: 'Create alias' }));

      const field = content.findFormField();
      if (field === null) throw new Error('Missing alias name field');
      await waitFor(() => expect(field.findError()?.getElement()).toHaveTextContent(ALIAS_CONSTRAINT));
      expect(send.mock.calls.some(([command]) => command instanceof CreateAliasCommand)).toBe(false);
    },
  );

  it('creates an alias whose name has letters, digits, a colon, a hyphen and an underscore', async () => {
    send.mockImplementation(async (command: unknown) => {
      if (command instanceof CreateAliasCommand) {
        expect(command.input).toEqual({ AliasName: 'alias/a:b-c_d', TargetKeyId: keyId });
      }
      return {};
    });
    open();

    await waitFor(() => expectEmpty('Aliases', 'No aliases'));
    await submitLabel('Create alias', 'Alias name', 'alias/a:b-c_d');
    await waitFor(() => expectFlash('success', /^Alias created\.$/));
    expect(send.mock.calls.filter(([command]) => command instanceof CreateAliasCommand)).toHaveLength(1);
  });

  describe('reassign', () => {
    it('offers the customer managed symmetric keys of any state but pending deletion for a symmetric key', async () => {
      emulateKeys([
        { id: keyId, aliases: [alias] },
        { id: 'enabled-key' },
        { id: 'disabled-key', metadata: { KeyState: 'Disabled', Description: 'Parked' } },
        { id: 'rsa-key', metadata: { KeySpec: 'RSA_2048' } },
        { id: 'pending-key', metadata: { KeyState: 'PendingDeletion' } },
        { id: 'aws-key', metadata: { KeyManager: 'AWS' } },
      ]);
      open();

      const { select } = await openTargetPicker();
      expect(await offeredTargets(select)).toEqual(['enabled-key', 'disabled-key']);
      const disabled = select.findDropdown().findOptionByValue(arnOf('disabled-key'));
      expect(disabled?.findDescription()?.getElement()).toHaveTextContent('SYMMETRIC_DEFAULT · Disabled · Parked');
    });

    it('offers the RSA and SM2 encryption keys, and no symmetric key, for an RSA encryption key', async () => {
      emulateKeys([
        { id: keyId, aliases: [alias], metadata: { KeySpec: 'RSA_2048' } },
        { id: 'rsa-3072', metadata: { KeySpec: 'RSA_3072' } },
        { id: 'sm2-key', metadata: { KeySpec: 'SM2' } },
        { id: 'symmetric-key' },
        { id: 'rsa-signing', metadata: { KeySpec: 'RSA_2048', KeyUsage: 'SIGN_VERIFY' } },
      ]);
      open();

      const { select } = await openTargetPicker();
      expect(await offeredTargets(select)).toEqual(['rsa-3072', 'sm2-key']);
    });

    it('offers the ECC and RSA signing keys, and no encryption key, for a signing key', async () => {
      const signing = (KeySpec: KeyMetadata['KeySpec']) => ({ KeySpec, KeyUsage: 'SIGN_VERIFY' as const });
      emulateKeys([
        { id: keyId, aliases: [alias], metadata: signing('ECC_NIST_P256') },
        { id: 'ecc-p384', metadata: signing('ECC_NIST_P384') },
        { id: 'rsa-signing', metadata: signing('RSA_2048') },
        { id: 'symmetric-key' },
        { id: 'rsa-encryption', metadata: { KeySpec: 'RSA_2048' } },
      ]);
      open();

      const { select } = await openTargetPicker();
      expect(await offeredTargets(select)).toEqual(['ecc-p384', 'rsa-signing']);
    });

    it('moves the alias to the chosen key by its id, and reads the alias’s present key from the alias on reopening', async () => {
      let moved = false;
      const keys: FakeKey[] = [{ id: keyId, aliases: [alias] }, { id: targetId }];
      emulateKeys(keys, (command) => {
        if (command instanceof UpdateAliasCommand) {
          expect(command.input).toEqual({ AliasName: alias, TargetKeyId: targetId });
          moved = true;
          keys[0] = { id: keyId };
          keys[1] = { id: targetId, aliases: [alias] };
          return {};
        }
        return undefined;
      });
      const update = open();

      const { footer, select } = await openTargetPicker();
      await waitFor(() => expect(select.findDropdown().findOptionByValue(arnOf(targetId))?.getElement()).toBeVisible());
      select.selectOptionByValue(arnOf(targetId));
      fireEvent.click(footer.getByRole('button', { name: 'Reassign alias' }));

      await waitFor(() => expectEmpty('Aliases', 'No aliases'));
      expectFlash('success', /^Alias reassigned\.$/);
      expect(moved).toBe(true);

      // The page of the new key: the alias is its own, so the new key is the present key and the old one is offered.
      update({ currentKey: targetId });
      const row = await waitFor(() => labelRow('Aliases', alias));
      fireEvent.click(within(row.element).getByRole('button', { name: `Reassign alias ${alias}` }));
      const { content } = await labelModal('Reassign alias');
      const reopened = content.findSelect();
      if (!reopened) throw new Error('Missing target key Select');
      reopened.openDropdown();
      expect(await offeredTargets(reopened)).toEqual([keyId]);
    });

    it('keeps reassignment success when a target read started after the save finishes later', async () => {
      const other = 'alias/other';
      let moved = false;
      const late = deferred<{ Keys: { KeyId: string }[] }>();
      const keys: FakeKey[] = [{ id: keyId, aliases: [alias, other] }, { id: targetId }];
      emulateKeys(keys, (command) => {
        if (command instanceof UpdateAliasCommand && command.input.AliasName === alias) {
          moved = true;
          keys[0] = { id: keyId, aliases: [other] };
          keys[1] = { id: targetId, aliases: [alias] };
          return {};
        }
        if (moved && command instanceof ListKeysCommand) return late.promise;
        return undefined;
      });
      open();

      const { footer, select } = await openTargetPicker();
      await waitFor(() => expect(select.findDropdown().findOptionByValue(arnOf(targetId))?.getElement()).toBeVisible());
      select.selectOptionByValue(arnOf(targetId));
      fireEvent.click(footer.getByRole('button', { name: 'Reassign alias' }));
      await waitFor(() => expect(() => labelRow('Aliases', alias)).toThrow());
      expectFlash('success', /^Alias reassigned\.$/);

      // The other alias reads the targets again, and that read is still out when the flash is shown.
      const row = await waitFor(() => labelRow('Aliases', other));
      fireEvent.click(within(row.element).getByRole('button', { name: `Reassign alias ${other}` }));
      const { content } = await labelModal('Reassign alias');
      content.findSelect()?.openDropdown();
      await waitFor(() =>
        expect(send.mock.calls.filter(([command]) => command instanceof ListKeysCommand).length).toBeGreaterThan(1),
      );
      expectFlash('success', /^Alias reassigned\.$/);
      await act(async () => late.resolve({ Keys: [{ KeyId: targetId }] }));
      expectFlash('success', /^Alias reassigned\.$/);
    });

    it('holds the target choice while the reassignment is being saved', async () => {
      const save = deferred<object>();
      emulateKeys([{ id: keyId, aliases: [alias] }, { id: targetId }], (command) =>
        command instanceof UpdateAliasCommand ? save.promise : undefined,
      );
      open();

      const { footer, select } = await openTargetPicker();
      await waitFor(() => expect(select.findDropdown().findOptionByValue(arnOf(targetId))?.getElement()).toBeVisible());
      select.selectOptionByValue(arnOf(targetId));
      expect(screen.queryByText(SAVING_REASSIGNMENT)).not.toBeInTheDocument();
      fireEvent.click(footer.getByRole('button', { name: 'Reassign alias' }));

      await waitFor(() => expect(screen.getByText(SAVING_REASSIGNMENT)).toBeVisible());
      act(() => select.openDropdown());
      await waitFor(() => expect(select.findDropdown().findOptionByValue(arnOf(targetId))?.isDisabled()).toBe(true));
      await act(async () => save.resolve({}));
    });

    it('states the narrowing in the target field and warns when the chosen key is disabled', async () => {
      emulateKeys([
        { id: keyId, aliases: [alias] },
        { id: 'retired', metadata: { KeyState: 'Disabled' } },
      ]);
      open();

      const { content, select } = await openTargetPicker();
      expect(content.getElement()).toHaveTextContent(
        'Keys with the same usage and kind as the key this alias names now. A key pending deletion is not offered.',
      );
      expect(content.getElement()).not.toHaveTextContent('This key is disabled.');
      await waitFor(() =>
        expect(select.findDropdown().findOptionByValue(arnOf('retired'))?.getElement()).toBeVisible(),
      );
      select.selectOptionByValue(arnOf('retired'));
      expect(content.getElement()).toHaveTextContent(
        'This key is disabled. The alias moves to it, but the key cannot be used until it is enabled.',
      );
    });

    it.each([
      ['ListKeys', ListKeysCommand],
      ['DescribeKey', DescribeKeyCommand],
      ['ListAliases', ListAliasesCommand],
    ])('says the emulator does not implement %s, read for the target field', async (operation, Command) => {
      let armed = false;
      emulateKeys([{ id: keyId, aliases: [alias] }, { id: targetId }], (command) => {
        if (armed && command instanceof Command) {
          throw { name: 'NotImplemented', $fault: 'server', $metadata: { httpStatusCode: 501 } };
        }
        return undefined;
      });
      open();
      await waitFor(() => labelRow('Aliases', alias));
      armed = true;

      const { select } = await openTargetPicker();
      const status = await waitFor(() => {
        const footer = select.findDropdown().findFooterRegion()?.getElement();
        expect(footer).toHaveTextContent('Not implemented by the emulator');
        return footer;
      });
      expect(status).toHaveTextContent(operation);
    });

    it('says no other key can take the alias when none is left', async () => {
      emulateKeys([
        { id: keyId, aliases: [alias] },
        { id: 'rsa-key', metadata: { KeySpec: 'RSA_2048' } },
      ]);
      open();

      const { select } = await openTargetPicker();
      await waitFor(() =>
        expect(select.findDropdown().getElement()).toHaveTextContent(
          'No other key the alias can move to in the emulator',
        ),
      );
    });
  });
});
