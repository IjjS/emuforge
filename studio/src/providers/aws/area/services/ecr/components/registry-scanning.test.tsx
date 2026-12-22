import {
  GetRegistryScanningConfigurationCommand,
  PutRegistryScanningConfigurationCommand,
  type GetRegistryScanningConfigurationResponse,
  type ScanFrequency,
  type ScanType,
} from '@aws-sdk/client-ecr';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useRef, useState } from 'react';
import { MemoryRouter } from 'react-router';
import { beforeEach, expect, it, vi } from 'vitest';

import { createAwsClient } from '../../../../../../lib/aws/client-factory';
import { AreaRootContext } from '../../../area-root';
import { AreaFlash } from '../../../components/area-flash';
import { PageFlashContext } from '../../../components/page-flash';
import { useAreaFlash } from '../../../components/use-area-flash';
import { RegistryScanningSection } from './registry-scanning';

vi.mock('../../../../../../lib/aws/client-factory', () => ({ createAwsClient: vi.fn() }));

type Command = GetRegistryScanningConfigurationCommand | PutRegistryScanningConfigurationCommand;
const send = vi.fn<(command: Command, options: { abortSignal: AbortSignal }) => Promise<unknown>>();
const endpoint = 'http://127.0.0.1:8311';
const registryId = '000000000001';
const dialogName = 'Edit registry scanning';
const clearName = 'Clear all registry scanning rules?';
const get = 'GetRegistryScanningConfiguration';
const put = 'PutRegistryScanningConfiguration';

const rule = (scanFrequency: ScanFrequency, ...filters: string[]) => ({
  scanFrequency,
  repositoryFilters: filters.map((filter) => ({ filter, filterType: 'WILDCARD' as const })),
});
const registry = (
  scanType: ScanType,
  ...rules: ReturnType<typeof rule>[]
): GetRegistryScanningConfigurationResponse => ({ registryId, scanningConfiguration: { scanType, rules } });

beforeEach(() => {
  send.mockReset();
  send.mockResolvedValue(registry('BASIC'));
  vi.mocked(createAwsClient).mockReturnValue({ send } as unknown as ReturnType<typeof createAwsClient>);
});

function renderSection() {
  function Area() {
    const root = useRef<HTMLDivElement>(null);
    const { pageFlash, shown, dismiss } = useAreaFlash('/aws/ecr/registry-settings', 0, true);
    const [visible, setVisible] = useState(true);
    return (
      <AreaRootContext.Provider value={root}>
        <PageFlashContext.Provider value={pageFlash}>
          <div ref={root}>
            {shown && <AreaFlash result={shown} onDismiss={dismiss} onAnnounce={() => undefined} />}
            <button onClick={() => setVisible((current) => !current)}>Toggle section</button>
            {visible && <RegistryScanningSection connection={{ engineOrigin: endpoint, result: undefined }} />}
          </div>
        </PageFlashContext.Provider>
      </AreaRootContext.Provider>
    );
  }

  const queryClient = new QueryClient();
  return render(
    <MemoryRouter>
      <QueryClientProvider client={queryClient}>
        <Area />
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((onResolve, onReject) => {
    resolve = onResolve;
    reject = onReject;
  });
  return { promise, resolve, reject };
}

const error = (name: string, message: string, httpStatusCode = 400) =>
  Object.assign(new Error(message), { name, $fault: 'client', $metadata: { httpStatusCode } });
const reads = () => send.mock.calls.filter(([command]) => command instanceof GetRegistryScanningConfigurationCommand);
const writes = () =>
  send.mock.calls
    .filter(([command]) => command instanceof PutRegistryScanningConfigurationCommand)
    .map(([command]) => command.input);

const refresh = () => screen.getByRole('button', { name: 'Refresh registry scanning' });
const dialog = (name = dialogName) => screen.getByRole('dialog', { name });
const fields = (name = dialogName) => within(dialog(name));
const save = () => fields().getByRole('button', { name: 'Save changes' });
const click = (name: string, modal = dialogName) => fireEvent.click(fields(modal).getByRole('button', { name }));
const filterField = (ruleNumber: number, filterNumber = 1) =>
  fields().getByRole('textbox', { name: `Repository filter ${filterNumber} for rule ${ruleNumber}` });
const change = (input: HTMLElement, value: string) => fireEvent.change(input, { target: { value } });
const close = () => click('Close');
const escape = (element: HTMLElement) => fireEvent.keyDown(element, { key: 'Escape', code: 'Escape', keyCode: 27 });

function select(index: number) {
  const wrapper = createWrapper(dialog()).findAllSelects()[index];
  if (!wrapper) throw new Error(`Expected scan choice ${index}`);
  return wrapper;
}

function choose(index: number, value: string) {
  const wrapper = select(index);
  act(() => wrapper.openDropdown());
  act(() => wrapper.selectOptionByValue(value));
}

function expectOptions(index: number, descriptions: Record<string, string>, excluded?: string) {
  const wrapper = select(index);
  act(() => wrapper.openDropdown());
  const dropdown = wrapper.findDropdown();
  expect(dropdown.findOptions()).toHaveLength(Object.keys(descriptions).length);
  for (const [value, description] of Object.entries(descriptions)) {
    expect(dropdown.findOptionByValue(value)?.getElement()).toHaveTextContent(description);
  }
  if (excluded) expect(dropdown.findOptionByValue(excluded)).toBeNull();
  act(() => wrapper.closeDropdown());
}

async function openEditor() {
  const opener = await screen.findByRole('button', { name: 'Edit registry scanning' });
  await waitFor(() => expect(opener).not.toHaveAttribute('aria-disabled', 'true'));
  opener.focus();
  fireEvent.click(opener);
  const modal = await screen.findByRole('dialog', { name: dialogName });
  return { opener, modal };
}

async function edit(data = registry('BASIC')) {
  send.mockResolvedValue(data);
  renderSection();
  const opened = await openEditor();
  await within(opened.modal).findByText('Scan type');
  return opened;
}

it('reads without parameters and shows the registry ID, type, and ordered rules and filters', async () => {
  send.mockResolvedValueOnce(registry('BASIC'));
  send.mockResolvedValueOnce(
    registry('ENHANCED', rule('CONTINUOUS_SCAN', 'apps/*', 'worker', 'apps/*'), rule('SCAN_ON_PUSH')),
  );
  renderSection();

  expect(await screen.findByText('No scanning rules')).toBeInTheDocument();
  expect(screen.getByText(registryId)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Copy Registry ID' })).toBeInTheDocument();
  expect(screen.getByText('BASIC')).toBeInTheDocument();

  fireEvent.click(refresh());
  const first = await screen.findByRole('region', { name: 'Rule 1' });
  const second = screen.getByRole('region', { name: 'Rule 2' });
  expect(first).toHaveTextContent('CONTINUOUS_SCAN');
  expect(first).toHaveTextContent(/apps\/\* \(WILDCARD\).*worker \(WILDCARD\).*apps\/\* \(WILDCARD\)/);
  expect(second).toHaveTextContent('SCAN_ON_PUSH');
  expect(second).toHaveTextContent('No repository filters');
  expect(screen.getByText('ENHANCED')).toBeInTheDocument();
  expect(reads().map(([command]) => command.input)).toStrictEqual([{}, {}]);
});

it.each([
  {
    starting: 'BASIC',
    other: 'ENHANCED',
    frequency: 'MANUAL',
    incompatible: 'CONTINUOUS_SCAN',
  },
  {
    starting: 'ENHANCED',
    other: 'BASIC',
    frequency: 'CONTINUOUS_SCAN',
    incompatible: 'MANUAL',
  },
] as const)('updates frequency choices when switching from $starting to $other', async (scenario) => {
  const { starting, other, frequency, incompatible } = scenario;
  await edit(registry(starting, rule(frequency, 'team/*'), rule('SCAN_ON_PUSH', 'next/*')));
  expectOptions(0, {
    BASIC: 'Send BASIC as the registry scan type.',
    ENHANCED: 'Send ENHANCED as the registry scan type.',
  });
  expectOptions(
    1,
    { SCAN_ON_PUSH: 'Send SCAN_ON_PUSH for this rule.', [frequency]: `Send ${frequency} for this rule.` },
    incompatible,
  );
  choose(0, other);
  expect(select(1).findTrigger().getElement()).toHaveTextContent(`Choose a scan frequency for ${other}`);
  expect(select(2).findTrigger().getElement()).toHaveTextContent('SCAN_ON_PUSH');
  expect(filterField(1)).toHaveValue('team/*');
  expect(filterField(2)).toHaveValue('next/*');
  expectOptions(
    1,
    { SCAN_ON_PUSH: 'Send SCAN_ON_PUSH for this rule.', [incompatible]: `Send ${incompatible} for this rule.` },
    frequency,
  );
  expect(save()).toBeDisabled();
  fireEvent.click(save());
  expect(writes()).toHaveLength(0);
  choose(0, starting);
  expect(select(1).findTrigger().getElement()).toHaveTextContent(frequency);
  expect(save()).toBeDisabled();

  choose(0, other);
  choose(1, 'SCAN_ON_PUSH');
  choose(0, starting);
  expect(select(1).findTrigger().getElement()).toHaveTextContent('SCAN_ON_PUSH');
  expect(save()).toBeEnabled();
});

it('limits adding rules and preserves the remaining rule and filters when earlier rows are removed', async () => {
  await edit();
  click('Add rule');
  choose(1, 'MANUAL');
  click('Add filter to rule 1');
  change(filterField(1), 'first/*');
  click('Add rule');
  choose(2, 'SCAN_ON_PUSH');
  click('Add filter to rule 2');
  change(filterField(2), 'second/*');
  click('Add filter to rule 2');
  const remainingInput = filterField(2, 2);
  expect(save()).toBeDisabled();
  fireEvent.click(save());
  expect(writes()).toHaveLength(0);
  change(remainingInput, 'keep/*');
  expect(fields().getByRole('button', { name: 'Add rule' })).toHaveAttribute('aria-disabled', 'true');
  click('Add rule');
  expect(fields().queryByRole('heading', { name: 'Rule 3' })).toBeNull();
  click('Remove rule 1');
  expect(select(1).findTrigger().getElement()).toHaveTextContent('SCAN_ON_PUSH');
  expect(filterField(1)).toHaveValue('second/*');
  click('Remove filter 1 from rule 1');
  expect(filterField(1)).toBe(remainingInput);
  expect(remainingInput).toHaveValue('keep/*');
  change(remainingInput, 'edited/*');
  choose(1, 'MANUAL');
  fireEvent.click(save());
  await screen.findByText('Registry scanning saved.');
  expect(writes()).toStrictEqual([{ scanType: 'BASIC', rules: [rule('MANUAL', 'edited/*')] }]);
});

it.each(['type only', 'rules only', 'both'] as const)(
  'sends a complete replacement when changing %s',
  async (changeKind) => {
    const sibling = rule('SCAN_ON_PUSH');
    await edit(registry('BASIC', rule('SCAN_ON_PUSH', 'repeat/*', 'repeat/*'), sibling));
    expect(save()).toBeDisabled();
    if (changeKind !== 'rules only') choose(0, 'ENHANCED');
    if (changeKind !== 'type only') {
      choose(1, changeKind === 'both' ? 'CONTINUOUS_SCAN' : 'MANUAL');
      click('Add filter to rule 1');
      change(filterField(1, 3), 'another');
    }
    fireEvent.click(save());
    await screen.findByText('Registry scanning saved.');
    expect(writes()).toStrictEqual([
      {
        scanType: changeKind === 'rules only' ? 'BASIC' : 'ENHANCED',
        rules: [
          changeKind === 'type only'
            ? rule('SCAN_ON_PUSH', 'repeat/*', 'repeat/*')
            : rule(changeKind === 'both' ? 'CONTINUOUS_SCAN' : 'MANUAL', 'repeat/*', 'repeat/*', 'another'),
          sibling,
        ],
      },
    ]);
  },
);

it('reopens from an external replacement and treats reverted fields as unchanged', async () => {
  send.mockResolvedValueOnce(registry('BASIC', rule('MANUAL', 'old/*')));
  send.mockResolvedValueOnce(registry('ENHANCED', rule('CONTINUOUS_SCAN', 'new/*', 'new/*'), rule('SCAN_ON_PUSH')));
  renderSection();
  expect(await screen.findByText('old/*')).toBeInTheDocument();
  await openEditor();
  await fields().findByText('Scan type');
  expect(select(0).findTrigger().getElement()).toHaveTextContent('ENHANCED');
  expect(select(1).findTrigger().getElement()).toHaveTextContent('CONTINUOUS_SCAN');
  expect(select(2).findTrigger().getElement()).toHaveTextContent('SCAN_ON_PUSH');
  expect(filterField(1, 1)).toHaveValue('new/*');
  expect(filterField(1, 2)).toHaveValue('new/*');
  change(filterField(1), 'edited/*');
  expect(save()).toBeEnabled();
  change(filterField(1), 'new/*');
  expect(save()).toBeDisabled();
  click('Add filter to rule 2');
  click('Remove filter 1 from rule 2');
  expect(save()).toBeDisabled();
  fireEvent.click(save());
  expect(writes()).toHaveLength(0);
});

it('confirms clearing all saved rules and keeps the selected type and draft through Keep editing', async () => {
  await edit(registry('BASIC', rule('MANUAL'), rule('SCAN_ON_PUSH')));
  choose(0, 'ENHANCED');
  click('Remove rule 1');
  click('Remove rule 1');
  fireEvent.click(save());
  await screen.findByRole('dialog', { name: clearName });
  const input = fields(clearName).getByRole('textbox', { name: 'To confirm, type “clear” in the field.' });
  change(input, 'CLEAR');
  expect(fields(clearName).getByRole('button', { name: 'Clear rules' })).toBeDisabled();
  click('Clear rules', clearName);
  fireEvent.keyDown(input, { key: 'Enter' });
  expect(writes()).toHaveLength(0);
  click('Keep editing', clearName);
  expect(select(0).findTrigger().getElement()).toHaveTextContent('ENHANCED');
  expect(fields().queryByRole('heading', { name: 'Rule 1' })).toBeNull();
  fireEvent.click(save());
  const again = fields(clearName).getByRole('textbox');
  expect(again).toHaveValue('');
  change(again, 'clear');
  click('Clear rules', clearName);
  await screen.findByText('Registry scanning saved.');
  expect(writes()).toStrictEqual([{ scanType: 'ENHANCED', rules: [] }]);
});

it.each(['Cancel', 'Close', 'Escape'])('dismisses a changed draft with %s without writing', async (control) => {
  const { opener, modal } = await edit(registry('BASIC', rule('MANUAL', 'original')));
  change(filterField(1), 'draft');
  if (control === 'Close') close();
  else if (control === 'Escape') escape(filterField(1));
  else click('Cancel');
  await waitFor(() => expect(modal).not.toBeInTheDocument());
  expect(opener).toHaveFocus();
  expect(writes()).toHaveLength(0);
  await openEditor();
  await fields().findByText('Scan type');
  expect(filterField(1)).toHaveValue('original');
});

it('shows loading on entry and in the editor until their fresh reads complete', async () => {
  const entry = deferred<GetRegistryScanningConfigurationResponse>();
  const editing = deferred<GetRegistryScanningConfigurationResponse>();
  send.mockReturnValueOnce(entry.promise).mockReturnValueOnce(editing.promise);
  renderSection();
  expect(screen.getByText('Loading registry scanning…')).toBeInTheDocument();
  expect(screen.queryByText('No scanning rules')).toBeNull();
  await act(() => entry.resolve(registry('BASIC')));
  await openEditor();
  expect(fields().getByText('Loading registry scanning…')).toBeInTheDocument();
  expect(save()).toBeDisabled();
  await act(() => editing.resolve(registry('ENHANCED')));
  await fields().findByText('Scan type');
  expect(select(0).findTrigger().getElement()).toHaveTextContent('ENHANCED');
});

it.each([
  [error('AccessDeniedException', 'Scanning read denied.'), 'Scanning read denied.'],
  [error('ServerException', 'Scanning read refused.'), 'Scanning read refused.'],
  [new TypeError('Failed to fetch'), 'Check the engine connection.'],
  [error('EmulatorUnavailable', 'Emulator stopped.', 502), 'Emulator stopped. Check the emulator.'],
])('shows a retryable read message for %s', async (failure, reason) => {
  send.mockRejectedValueOnce(failure);
  renderSection();
  expect(await screen.findByText(reason, { exact: false })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Edit registry scanning' })).toHaveAttribute('aria-disabled', 'true');
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(await screen.findByText('No scanning rules')).toBeInTheDocument();
  expect(reads()).toHaveLength(2);
});

it('shows the named 501 inside the editor and makes the read and edit actions unavailable', async () => {
  send.mockResolvedValueOnce(registry('BASIC'));
  send.mockRejectedValueOnce(error('NotImplemented', 'Read unavailable.', 501));
  renderSection();
  await openEditor();
  await fields().findByText('Not implemented by the emulator');
  expect(dialog()).toHaveTextContent(get);
  expect(save()).toBeDisabled();
  click('Cancel');
  expect(refresh()).toHaveAttribute('aria-disabled', 'true');
  expect(screen.getByRole('button', { name: 'Edit registry scanning' })).toHaveAttribute('aria-disabled', 'true');
  expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
});

it.each([
  ['InvalidParameterException', 'The uppercase filter was refused.'],
  ['AccessDeniedException', 'Saving scanning is denied.'],
])('preserves the rejected draft with the returned %s and reason', async (code, reason) => {
  await edit(registry('BASIC', rule('MANUAL', 'original')));
  send.mockRejectedValueOnce(error(code, reason));
  change(filterField(1), 'UPPERCASE');
  fireEvent.click(save());
  const failure = await fields().findByText('Could not save registry scanning.');
  expect(failure).toBeInTheDocument();
  expect(dialog()).toHaveTextContent(`${code}: ${reason}`);
  expect(
    fields().getByRole('group', {
      name: (name) => name.includes('Could not save registry scanning.') && name.includes(reason),
    }),
  ).toHaveFocus();
  expect(filterField(1)).toHaveValue('UPPERCASE');
  expect(save()).toBeEnabled();
  expect(screen.queryByText('Registry scanning saved.')).toBeNull();
  expect(writes()).toStrictEqual([{ scanType: 'BASIC', rules: [rule('MANUAL', 'UPPERCASE')] }]);
  expect(reads()).toHaveLength(2);
});

it('names a write 501, preserves the draft, and leaves Save changes and Edit unavailable', async () => {
  await edit(registry('BASIC', rule('MANUAL', 'original')));
  send.mockRejectedValueOnce(error('NotImplemented', 'Write unavailable.', 501));
  change(filterField(1), 'draft');
  fireEvent.click(save());
  await fields().findByText('Not implemented by the emulator');
  expect(dialog()).toHaveTextContent(put);
  expect(
    fields().getByRole('group', { name: /Not implemented by the emulator.*PutRegistryScanningConfiguration/ }),
  ).toHaveFocus();
  expect(filterField(1)).toHaveValue('draft');
  expect(save()).toBeDisabled();
  click('Cancel');
  expect(screen.getByRole('button', { name: 'Edit registry scanning' })).toHaveAttribute('aria-disabled', 'true');
  expect(refresh()).toBeEnabled();
  expect(writes()).toHaveLength(1);
});

it('blocks dismissal and repeat submissions during a pending write', async () => {
  const write = deferred<unknown>();
  const readback = deferred<GetRegistryScanningConfigurationResponse>();
  const { modal } = await edit(registry('BASIC'));
  send.mockReturnValueOnce(write.promise).mockReturnValueOnce(readback.promise);
  choose(0, 'ENHANCED');
  fireEvent.click(save());
  click('Cancel');
  close();
  escape(save());
  fireEvent.click(save());
  expect(modal).toBeInTheDocument();
  expect(writes()).toStrictEqual([{ scanType: 'ENHANCED', rules: [] }]);
  expect(reads()).toHaveLength(2);

  await act(() => write.resolve(registry('ENHANCED')));
  expect(await screen.findByText('Registry scanning saved.')).toBeInTheDocument();
  await waitFor(() => expect(modal).not.toBeInTheDocument());
  expect(screen.getByText('Loading registry scanning…')).toBeInTheDocument();
  await act(() => readback.resolve(registry('ENHANCED')));
  expect(await screen.findByText('ENHANCED')).toBeInTheDocument();
  expect(screen.getByText('Registry scanning saved.')).toBeInTheDocument();
  expect(reads()).toHaveLength(3);
});

it('drops a late answer after refresh, and rereads independently when the section reenters', async () => {
  const first = deferred<GetRegistryScanningConfigurationResponse>();
  const fresh = deferred<GetRegistryScanningConfigurationResponse>();
  send.mockReturnValueOnce(first.promise).mockResolvedValueOnce(registry('BASIC', rule('MANUAL', 'fresh/*')));
  renderSection();
  const firstSignal = reads()[0]?.[1].abortSignal;
  fireEvent.click(refresh());
  expect(await screen.findByText('fresh/*')).toBeInTheDocument();
  expect(firstSignal?.aborted).toBe(true);
  await act(() => first.resolve(registry('BASIC', rule('MANUAL', 'stale/*'))));
  expect(screen.queryByText('stale/*')).toBeNull();

  send.mockReturnValueOnce(fresh.promise);
  const toggle = screen.getByRole('button', { name: 'Toggle section' });
  fireEvent.click(toggle);
  fireEvent.click(toggle);
  expect(screen.getByText('Loading registry scanning…')).toBeInTheDocument();
  expect(screen.queryByText('fresh/*')).toBeNull();
  await act(() => fresh.resolve(registry('ENHANCED', rule('CONTINUOUS_SCAN', 'reentered/*'))));
  expect(await screen.findByText('reentered/*')).toBeInTheDocument();
});

it.each(['older response first', 'fresh response first', 'read failure'] as const)(
  'keeps flash and fresh read state when the write is followed by %s',
  async (outcome) => {
    const stale = deferred<GetRegistryScanningConfigurationResponse>();
    const readback = deferred<GetRegistryScanningConfigurationResponse>();
    send.mockResolvedValue(registry('BASIC', rule('MANUAL', 'original')));
    renderSection();
    await screen.findByText('original');
    send.mockReturnValueOnce(stale.promise);
    fireEvent.click(refresh());
    await waitFor(() => expect(reads()).toHaveLength(2));
    fireEvent.click(refresh());
    await screen.findByText('original');
    const { modal } = await openEditor();
    await fields().findByText('Scan type');
    change(filterField(1), 'submitted');
    send.mockResolvedValueOnce({}).mockReturnValueOnce(readback.promise);
    fireEvent.click(save());
    await waitFor(() => expect(modal).not.toBeInTheDocument());
    expect(screen.getByText('Registry scanning saved.')).toBeInTheDocument();
    expect(screen.queryByText('original')).toBeNull();
    const finishStale = () => act(() => stale.resolve(registry('ENHANCED', rule('SCAN_ON_PUSH', 'stale/*'))));
    if (outcome === 'older response first') {
      await finishStale();
      expect(screen.getByText('Loading registry scanning…')).toBeInTheDocument();
      expect(screen.queryByText('stale/*')).toBeNull();
    }

    if (outcome === 'read failure') {
      await act(() => readback.reject(error('ServerException', 'Reading the saved settings failed.')));
      expect(await screen.findByText('Reading the saved settings failed.', { exact: false })).toBeInTheDocument();
      expect(screen.queryByText('Could not save registry scanning.')).toBeNull();
    } else {
      await act(() => readback.resolve(registry('BASIC', rule('MANUAL', 'fresh/*'))));
      expect(await screen.findByText('fresh/*')).toBeInTheDocument();
    }

    if (outcome !== 'older response first') await finishStale();
    expect(screen.queryByText('stale/*')).toBeNull();
    expect(screen.getByText('Registry scanning saved.')).toBeInTheDocument();
    expect(writes()).toStrictEqual([{ scanType: 'BASIC', rules: [rule('MANUAL', 'submitted')] }]);
  },
);
