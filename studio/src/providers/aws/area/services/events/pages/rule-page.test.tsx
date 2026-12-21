import type { RuleState, Target } from '@aws-sdk/client-eventbridge';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, waitFor, within } from '@testing-library/react';
import { StrictMode, useRef, useState } from 'react';
import { MemoryRouter, useLocation, useNavigate } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { RequestError, type RequestFailure } from '../../../../../../lib/aws/request';
import { AreaLayout } from '../../../area-layout';
import { AreaRootContext } from '../../../area-root';
import { PageFlashContext, usePageFlash, type HandOverNote } from '../../../components/page-flash';
import { PageResourcesContext } from '../../../components/page-resources';
import { listResourceTags } from '../bus-api';
import { PartialTagSaveError, saveBusTags } from '../bus-settings-api';
import { editRulePath, rulePath } from '../format';
import { testEventPattern } from '../pattern-test-api';
import * as queries from '../queries';
import { getRule, listRuleTargets, type RuleRead } from '../rule-api';
import {
  DeleteAfterRemovalError,
  deleteRule,
  RemoveTargetsError,
  removeRuleTarget,
  setRuleEnabled,
} from '../rule-change-api';
import { allowTargetAccess, readTargetAccess, type TargetAccess } from '../target-access-api';
import { putRuleTargets, saveTarget } from '../target-api';
import { RulePage } from './rule-page';

vi.mock('../bus-api', async (original) => ({
  ...(await original<typeof import('../bus-api')>()),
  listResourceTags: vi.fn(),
}));

vi.mock('../bus-settings-api', async (original) => ({
  ...(await original<typeof import('../bus-settings-api')>()),
  saveBusTags: vi.fn(),
}));

vi.mock('../pattern-test-api', async (original) => ({
  ...(await original<typeof import('../pattern-test-api')>()),
  testEventPattern: vi.fn(),
}));

vi.mock('../rule-api', async (original) => ({
  ...(await original<typeof import('../rule-api')>()),
  getRule: vi.fn(),
  listRuleTargets: vi.fn(),
}));

vi.mock('../rule-change-api', async (original) => ({
  ...(await original<typeof import('../rule-change-api')>()),
  deleteRule: vi.fn(),
  removeRuleTarget: vi.fn(),
  setRuleEnabled: vi.fn(),
}));

vi.mock('../target-api', async (original) => ({
  ...(await original<typeof import('../target-api')>()),
  putRuleTargets: vi.fn(),
  saveTarget: vi.fn(),
}));
vi.mock('../target-access-api', () => ({
  allowTargetAccess: vi.fn(),
  readTargetAccess: vi.fn(),
}));
vi.mock('../target-sources', async (original) => ({
  ...(await original<typeof import('../target-sources')>()),
  targetChoiceSource: (_kind: string, endpoint: string) => ({
    key: ['topics'],
    endpoint,
    operation: 'ListTopics',
    read: () => Promise.resolve({ items: [{ label: 'Orders', value: 'arn:topic', description: 'arn:topic' }] }),
    optionOf: (resource: { value: string; label: string }) => resource,
  }),
}));

vi.mock('../../../area-page', async (original) => {
  const area = await original<typeof import('../../../area-page')>();
  return {
    ...area,
    areaPage: (path: string) => {
      if (path !== handOverPath) return area.areaPage(path);
      const page = area.areaPage(destination);
      if (page.kind !== 'screen') throw new Error('Expected the EventBridge rule screen');
      return { ...page, screen: { ...page.screen, Page: HandOverSource } };
    },
  };
});

const operation = 'DescribeRule';
const engineOrigin = 'http://127.0.0.1:8314';
const arn = 'arn:aws:events:us-east-1:000000000000:rule/../.';
const found = { kind: 'found', rule: { Arn: arn, Description: 'Routes orders' } } satisfies RuleRead;
const read = vi.mocked(getRule);
const readTargets = vi.mocked(listRuleTargets);
const changeState = vi.mocked(setRuleEnabled);
const remove = vi.mocked(removeRuleTarget);
const drop = vi.mocked(deleteRule);
const add = vi.mocked(putRuleTargets);
const edit = vi.mocked(saveTarget);
const readTags = vi.mocked(listResourceTags);
const writeTags = vi.mocked(saveBusTags);
const testPattern = vi.mocked(testEventPattern);
const inspectAccess = vi.mocked(readTargetAccess);
const grantAccess = vi.mocked(allowTargetAccess);

beforeEach(() => {
  read.mockReset();
  changeState.mockReset();
  remove.mockReset();
  drop.mockReset();
  add.mockReset().mockResolvedValue(undefined);
  readTargets.mockReset().mockResolvedValue([]);
  edit.mockReset().mockResolvedValue({ kind: 'saved' });
  readTags.mockReset().mockResolvedValue({});
  writeTags.mockReset().mockResolvedValue(undefined);
  testPattern.mockReset().mockResolvedValue({ kind: 'matches' });
  inspectAccess.mockReset();
  grantAccess.mockReset();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function open() {
  const resources = vi.fn();
  const show = vi.fn();
  const handOver = vi.fn();
  const client = new QueryClient();
  function Area() {
    const root = useRef<HTMLDivElement>(null);
    return (
      <AreaRootContext.Provider value={root}>
        <div ref={root}>
          <MemoryRouter>
            <QueryClientProvider client={client}>
              <PageResourcesContext.Provider value={resources}>
                <PageFlashContext.Provider value={{ show, handOver }}>
                  <RulePage connection={{ engineOrigin, result: undefined }} params={{ bus: '*..', rule: '*.' }} />
                </PageFlashContext.Provider>
              </PageResourcesContext.Provider>
            </QueryClientProvider>
          </MemoryRouter>
        </div>
      </AreaRootContext.Provider>
    );
  }
  const { container } = render(<Area />);
  return { page: createWrapper(container), container, resources, show, handOver, client };
}

it('uses the address to read the rule before reading its targets', async () => {
  let finishRead: (value: RuleRead) => void = () => {
    throw new Error('The rule read has not started');
  };
  read.mockImplementationOnce(
    () =>
      new Promise<RuleRead>((resolve) => {
        finishRead = resolve;
      }),
  );
  const { page, resources } = open();
  expect(page.findHeader()?.findHeadingText().getElement().textContent).toBe('.');
  expect(resources).toHaveBeenCalledWith({ word: 'targets' });
  await waitFor(() => expect(read).toHaveBeenCalledWith(engineOrigin, '..', '.', expect.any(AbortSignal)));
  expect(readTargets).not.toHaveBeenCalled();
  expect(readTags).not.toHaveBeenCalled();
  expect(page.findStatusIndicator()?.getElement().textContent).toBe('Loading rule');

  finishRead(found);
  await waitFor(() => expect(readTargets).toHaveBeenCalledWith(engineOrigin, '..', '.', expect.any(AbortSignal)));
  await waitFor(() => expect(page.findTable()?.findEmptySlot()?.getElement()).toHaveTextContent(/^No targets$/));
});

it.each(['Rule . does not exist on EventBus ...', 'Event bus .. does not exist.'])(
  'shows Rule not found for "%s" and skips the targets read',
  async (message) => {
    read.mockResolvedValueOnce({ kind: 'not-found', message });
    const { page } = open();
    const state = page.findContainer()?.getElement();
    await waitFor(() => expect(state).toHaveTextContent('Rule not found'));
    expect(state).toHaveTextContent(message);
    const back = page.findButton('a')?.getElement();
    expect(back).toHaveAccessibleName('Go to Rules');
    expect(back).toHaveAttribute('href', '/aws/events/rules');
    expect(readTargets).not.toHaveBeenCalled();
  },
);

it.each([
  [{ kind: 'not-implemented', operation }, 'Not implemented by the emulator', operation],
  [{ kind: 'access-denied', operation, message: 'Policy denied' }, 'Access denied', 'Policy denied'],
  [{ kind: 'emulator-did-not-answer', operation, message: 'Timed out' }, 'The emulator did not answer', 'Timed out'],
  [{ kind: 'engine-did-not-answer', operation }, `The EmuForge engine at ${engineOrigin} did not answer`, ''],
  [
    { kind: 'other', operation, code: 'ValidationException', message: 'Read refused' },
    'The rule could not be read',
    'Read refused',
  ],
] satisfies [RequestFailure, string, string][])(
  'shows the rule failure %j and retries the rule',
  async (failure, status, detail) => {
    read.mockRejectedValueOnce(new RequestError(failure)).mockResolvedValueOnce(found);
    const { page } = open();
    await waitFor(() => expect(page.findStatusIndicator()?.getElement().textContent).toBe(status));
    if (detail) expect(page.findContainer()?.getElement()).toHaveTextContent(detail);
    expect(readTargets).not.toHaveBeenCalled();
    const retry = page.findButton()?.getElement();
    expect(retry).toHaveAccessibleName('Retry');
    if (retry) fireEvent.click(retry);
    await waitFor(() => expect(readTargets).toHaveBeenCalledOnce());
    expect(read).toHaveBeenCalledTimes(2);
  },
);

it('keeps the rule details visible when only the targets read fails', async () => {
  read.mockResolvedValueOnce(found);
  readTargets.mockRejectedValueOnce(
    new RequestError({
      kind: 'access-denied',
      operation: 'ListTargetsByRule',
      message: 'Targets refused',
    }),
  );
  const { page } = open();
  await waitFor(() =>
    expect(page.findTable()?.findEmptySlot()?.findStatusIndicator()?.getElement().textContent).toBe('Access denied'),
  );
  expect(page.findKeyValuePairs()?.findItems()[0]?.findValue()?.getElement().textContent).toBe(arn);
  expect(page.findTable()?.findEmptySlot()?.getElement()).toHaveTextContent(
    'ListTargetsByRule was refused: Targets refused',
  );
});

const queue = { Id: 'queue', Arn: 'arn:aws:sqs:us-east-1:000000000000:orders' } satisfies Target;
const topic = { Id: 'topic', Arn: 'arn:aws:sns:us-east-1:000000000000:orders' } satisfies Target;
const logs = { Id: 'logs', Arn: 'arn:aws:logs:us-east-1:000000000000:log-group:orders' } satisfies Target;
const ruleIn = (State: RuleState): RuleRead => ({ ...found, rule: { ...found.rule, State } });
const refused = (operation: string, message: string) =>
  new RequestError({ kind: 'other', operation, code: 'ValidationException', message });

type Page = ReturnType<typeof createWrapper>;

const headerPositions = { switch: 0, edit: 1, add: 2, delete: 3 };
const headerLabels = { switch: 'Disable', edit: 'Edit rule', add: 'Add target', delete: 'Delete rule' };
type HeaderAction = keyof typeof headerPositions;

function headerAction(page: Page, action: HeaderAction, label = headerLabels[action]) {
  const button = page.findHeader()?.findActions()?.findAllButtons()[headerPositions[action]];
  if (!button) throw new Error(`Expected the ${action} header button`);
  expect(button.findTextRegion()?.getElement().textContent).toBe(label);
  return button;
}

function headerButton(page: Page, action: HeaderAction, label?: string) {
  return headerAction(page, action, label).getElement();
}

async function modal(page: Page) {
  return waitFor(() => {
    const dialog = page.findModal();
    if (!dialog) throw new Error('Expected an open dialog');
    return dialog;
  });
}

async function openDelete(page: Page) {
  await waitFor(() => expect(headerButton(page, 'delete')).toBeEnabled());
  fireEvent.click(headerButton(page, 'delete'));
  return modal(page);
}

function confirmDelete(dialog: Awaited<ReturnType<typeof modal>>) {
  const field = dialog.findContent().findInput()?.findNativeInput().getElement();
  const [, confirm] = dialog.findFooter()?.findAllButtons() ?? [];
  if (!field || !confirm) throw new Error('Expected the delete controls');
  fireEvent.change(field, { target: { value: '.' } });
  fireEvent.click(confirm.getElement());
  return confirm;
}

async function confirmRemove(page: Page) {
  const dialog = await openRemove(page);
  const [, confirm] = dialog.findFooter()?.findAllButtons() ?? [];
  if (!confirm) throw new Error('Expected the Remove confirmation');
  fireEvent.click(confirm.getElement());
  return dialog;
}

async function openRemove(page: Page) {
  const button = await waitFor(() => {
    const action = page.findTable()?.findRows()[0]?.findButton('[aria-label^="Remove target "]');
    if (!action || action.isDisabled()) throw new Error('Expected an enabled target Remove button');
    return action;
  });
  fireEvent.click(button.getElement());
  return modal(page);
}

function cancelDialog(dialog: Awaited<ReturnType<typeof modal>>) {
  const [cancel] = dialog.findFooter()?.findAllButtons() ?? [];
  if (!cancel) throw new Error('Expected the Cancel button');
  fireEvent.click(cancel.getElement());
}

function expectUnavailableDialog(dialog: Awaited<ReturnType<typeof modal>>, operation: string) {
  const alert = dialog.findContent().findAlert()?.getElement();
  expect(alert).toHaveTextContent('Not implemented by the emulator');
  expect(alert).toHaveTextContent(operation);
  const [, confirm] = dialog.findFooter()?.findAllButtons() ?? [];
  if (!confirm) throw new Error('Expected the confirmation button');
  expect(confirm.getElement()).toBeDisabled();
  return confirm;
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

function flashText(callback: ReturnType<typeof vi.fn>, argument = 0) {
  const result = callback.mock.lastCall?.[argument] as import('../../../components/page-flash').FlashResult | undefined;
  if (!result) throw new Error('Expected a page flash');
  const { container, unmount } = render(
    <>
      {result.map((item, index) => (
        <div key={index}>
          {item.header}
          {item.content}
        </div>
      ))}
    </>,
  );
  const message = container.textContent;
  unmount();
  return message;
}

it.each([
  ['ENABLED', 'Disable'],
  ['DISABLED', 'Enable'],
  ['ENABLED_WITH_ALL_CLOUDTRAIL_MANAGEMENT_EVENTS', 'Disable'],
] satisfies [RuleState, string][])('offers the correct switch action in %s', async (state, label) => {
  read.mockResolvedValue(ruleIn(state));
  const { page } = open();
  await waitFor(() => expect(headerButton(page, 'switch', label)).toBeEnabled());
});

it.each([true, false])('reports the switch to enabled=%s and reads the rule again', async (enable) => {
  const pending = deferred<undefined>();
  changeState.mockReturnValueOnce(pending.promise);
  read
    .mockResolvedValueOnce(ruleIn(enable ? 'DISABLED' : 'ENABLED'))
    .mockResolvedValueOnce(ruleIn(enable ? 'ENABLED' : 'DISABLED'));
  const { page, show } = open();
  const button = await waitFor(() => headerButton(page, 'switch', enable ? 'Enable' : 'Disable'));
  fireEvent.click(button);
  const action = headerAction(page, 'switch', enable ? 'Enable' : 'Disable');
  expect(action.isDisabled()).toBe(true);
  expect(action.findLoadingIndicator()).not.toBeNull();
  expect(changeState).toHaveBeenCalledExactlyOnceWith(engineOrigin, '..', '.', enable, expect.any(AbortSignal));

  await act(async () => pending.resolve(undefined));
  await waitFor(() => expect(headerButton(page, 'switch', enable ? 'Disable' : 'Enable')).toBeEnabled());
  expect(flashText(show)).toBe(`Rule . ${enable ? 'enabled' : 'disabled'}.`);
  expect(read).toHaveBeenCalledTimes(2);
  expect(readTargets).toHaveBeenCalledOnce();
});

it('flashes a refused switch with its operation and keeps the rule state', async () => {
  read.mockResolvedValue(ruleIn('ENABLED'));
  changeState.mockRejectedValueOnce(refused('DisableRule', 'Switch refused'));
  const { page, show } = open();
  fireEvent.click(await waitFor(() => headerButton(page, 'switch')));
  await waitFor(() => expect(show).toHaveBeenCalledOnce());
  expect(flashText(show)).toBe('DisableRule failedValidationException: Switch refused');
  expect(headerButton(page, 'switch')).toBeEnabled();
  expect(read).toHaveBeenCalledOnce();
});

it.each([
  ['ENABLED', 'Disable', 'DisableRule'],
  ['DISABLED', 'Enable', 'EnableRule'],
] satisfies [RuleState, string, string][])(
  'keeps the switch unavailable when %s returns 501',
  async (state, label, op) => {
    read.mockResolvedValue(ruleIn(state));
    changeState.mockRejectedValueOnce(new RequestError({ kind: 'not-implemented', operation: op }));
    const { page, show } = open();
    fireEvent.click(await waitFor(() => headerButton(page, 'switch', label)));
    await waitFor(() => expect(show).toHaveBeenCalledOnce());
    expect(flashText(show)).toContain(
      `Not implemented by the emulatorThe emulator answered 501 Not Implemented for ${op}.`,
    );
    expect(headerButton(page, 'switch', label)).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(headerButton(page, 'switch', label));
    expect(changeState).toHaveBeenCalledOnce();
    expect(read).toHaveBeenCalledOnce();
  },
);

it.each([
  ['before', 'value'],
  ['after', 'value'],
  ['before', 'failure'],
  ['after', 'failure'],
])('ignores an old rule read returning %s the switch read (%s)', async (order, outcome) => {
  const old = deferred<RuleRead>();
  const fresh = deferred<RuleRead>();
  read.mockResolvedValueOnce(ruleIn('ENABLED')).mockReturnValueOnce(old.promise).mockReturnValueOnce(fresh.promise);
  changeState.mockResolvedValueOnce(undefined);
  const { page, client, show } = open();
  const disable = await waitFor(() => headerButton(page, 'switch'));
  void client.refetchQueries({ queryKey: ['events', 'rule'] });
  await waitFor(() => expect(read).toHaveBeenCalledTimes(2));
  fireEvent.click(disable);
  await waitFor(() => expect(read).toHaveBeenCalledTimes(3));
  const answerOld = () =>
    outcome === 'value' ? old.resolve(ruleIn('ENABLED')) : old.reject(refused(operation, 'Old refusal'));
  if (order === 'before') await act(async () => answerOld());
  await act(async () => fresh.resolve(ruleIn('DISABLED')));
  await waitFor(() => expect(headerButton(page, 'switch', 'Enable')).toBeEnabled());
  if (order === 'after') await act(async () => answerOld());
  expect(headerButton(page, 'switch', 'Enable')).toBeEnabled();
  expect(flashText(show)).toBe('Rule . disabled.');
});

it('closes the remove dialog, flashes success and refreshes the targets', async () => {
  read.mockResolvedValue(found);
  readTargets.mockResolvedValueOnce([queue]).mockResolvedValueOnce([]);
  remove.mockResolvedValueOnce(undefined);
  const { page, show } = open();
  await confirmRemove(page);
  await waitFor(() => expect(page.findTable()?.findEmptySlot()?.getElement()).toHaveTextContent('No targets'));
  expect(page.findModal()).toBeNull();
  expect(flashText(show)).toBe('Target queue removed from ..');
  expect(readTargets).toHaveBeenCalledTimes(2);
});

it.each(['before', 'after'])('ignores a targets read returning %s the read started by removal', async (order) => {
  const old = deferred<Target[]>();
  const fresh = deferred<Target[]>();
  const removal = deferred<undefined>();
  read.mockResolvedValue(found);
  readTargets.mockResolvedValueOnce([queue]).mockReturnValueOnce(old.promise).mockReturnValueOnce(fresh.promise);
  remove.mockReturnValueOnce(removal.promise);
  const { page, client, show } = open();
  await waitFor(() => expect(page.findTable()?.findRows()).toHaveLength(1));
  void client.refetchQueries({ queryKey: ['events', 'targets'] });
  await waitFor(() => expect(readTargets).toHaveBeenCalledTimes(2));
  await confirmRemove(page);
  await act(async () => removal.resolve(undefined));
  await waitFor(() => expect(readTargets).toHaveBeenCalledTimes(3));
  if (order === 'before') await act(async () => old.resolve([queue]));
  await act(async () => fresh.resolve([]));
  await waitFor(() => expect(page.findTable()?.findEmptySlot()?.getElement()).toHaveTextContent('No targets'));
  if (order === 'after') await act(async () => old.resolve([queue]));
  expect(page.findTable()?.findEmptySlot()?.getElement()).toHaveTextContent('No targets');
  expect(page.findModal()).toBeNull();
  expect(flashText(show)).toBe('Target queue removed from ..');
});

it('keeps the removal result when its fresh read fails and offers Retry', async () => {
  read.mockResolvedValue(found);
  readTargets.mockResolvedValueOnce([queue]).mockRejectedValueOnce(refused('ListTargetsByRule', 'Refresh refused'));
  remove.mockResolvedValueOnce(undefined);
  const { page, show } = open();
  await confirmRemove(page);
  await waitFor(() => expect(page.findTable()?.findEmptySlot()?.getElement()).toHaveTextContent('Refresh refused'));
  expect(page.findTable()?.findEmptySlot()?.findButton()?.getElement()).toHaveAccessibleName('Retry');
  expect(page.findModal()).toBeNull();
  expect(flashText(show)).toBe('Target queue removed from ..');
});

it('reopens Remove with its action unavailable after RemoveTargets answers 501', async () => {
  read.mockResolvedValue(found);
  readTargets.mockResolvedValueOnce([queue]);
  remove.mockRejectedValueOnce(new RequestError({ kind: 'not-implemented', operation: 'RemoveTargets' }));
  const { page, show } = open();
  const dialog = await confirmRemove(page);
  await waitFor(() => expectUnavailableDialog(dialog, 'RemoveTargets'));
  cancelDialog(dialog);
  const reopened = await openRemove(page);
  fireEvent.click(expectUnavailableDialog(reopened, 'RemoveTargets').getElement());
  expect(remove).toHaveBeenCalledOnce();
  expect(show).not.toHaveBeenCalled();
});

it.each(['DeleteRule', 'RemoveTargets'])('reopens Delete rule with %s unavailable', async (operation) => {
  read.mockResolvedValue(found);
  readTargets.mockResolvedValueOnce(operation === 'RemoveTargets' ? [queue] : []);
  drop.mockRejectedValueOnce(new RequestError({ kind: 'not-implemented', operation }));
  const { page, show, handOver } = open();
  const dialog = await openDelete(page);
  confirmDelete(dialog);
  await waitFor(() => expectUnavailableDialog(dialog, operation));
  cancelDialog(dialog);
  const reopened = await openDelete(page);
  expectUnavailableDialog(reopened, operation);
  expect(confirmDelete(reopened).getElement()).toBeDisabled();
  expect(drop).toHaveBeenCalledOnce();
  expect(show).not.toHaveBeenCalled();
  expect(handOver).not.toHaveBeenCalled();
});

it('can delete a rule without targets when only RemoveTargets is unavailable', async () => {
  read.mockResolvedValue(found);
  readTargets.mockResolvedValueOnce([queue]).mockResolvedValueOnce([]);
  remove.mockRejectedValueOnce(new RequestError({ kind: 'not-implemented', operation: 'RemoveTargets' }));
  drop.mockResolvedValueOnce(undefined);
  const { page, client, handOver } = open();
  const dialog = await confirmRemove(page);
  await waitFor(() => expectUnavailableDialog(dialog, 'RemoveTargets'));
  cancelDialog(dialog);
  await act(() => client.refetchQueries({ queryKey: ['events', 'targets'] }));
  await waitFor(() => expect(page.findTable()?.findEmptySlot()?.getElement()).toHaveTextContent('No targets'));
  confirmDelete(await openDelete(page));
  await waitFor(() => expect(handOver).toHaveBeenCalledOnce());
  expect(drop).toHaveBeenCalledOnce();
});

it('waits for targets then hands off a successful delete to Rules for this bus', async () => {
  const targets = deferred<Target[]>();
  read.mockResolvedValue(found);
  readTargets.mockReturnValueOnce(targets.promise);
  drop.mockResolvedValueOnce(undefined);
  const { page, handOver, show } = open();
  await waitFor(() => expect(headerButton(page, 'delete')).toBeDisabled());
  await act(async () => targets.resolve([queue]));
  confirmDelete(await openDelete(page));
  await waitFor(() => expect(handOver).toHaveBeenCalledOnce());
  expect(handOver.mock.lastCall?.[0]).toBe('/aws/events/rules?bus=..');
  expect(flashText(handOver, 1)).toBe('Rule . deleted.');
  expect(show).not.toHaveBeenCalled();
});

it.each(['before', 'after'])(
  'keeps missing reads that answer %s the delete from replacing the page or dialog',
  async (order) => {
    const oldRule = deferred<RuleRead>();
    const oldTargets = deferred<Target[]>();
    const deletion = deferred<undefined>();
    read.mockResolvedValueOnce(found).mockReturnValueOnce(oldRule.promise);
    readTargets.mockResolvedValueOnce([queue]).mockReturnValueOnce(oldTargets.promise);
    drop.mockReturnValueOnce(deletion.promise);
    const { page, client, container, handOver } = open();
    const dialog = await openDelete(page);
    void client.refetchQueries({ queryKey: ['events', 'rule'] });
    void client.refetchQueries({ queryKey: ['events', 'targets'] });
    await waitFor(() => {
      expect(read).toHaveBeenCalledTimes(2);
      expect(readTargets).toHaveBeenCalledTimes(2);
    });
    const action = confirmDelete(dialog);
    const answerOld = () => {
      oldRule.resolve({ kind: 'not-found', message: 'Rule no longer exists' });
      oldTargets.reject(refused('ListTargetsByRule', 'Rule no longer exists'));
    };
    if (order === 'before') {
      await act(async () => answerOld());
      expect(page.findModal()?.getElement()).toBeVisible();
      expect(action.isDisabled()).toBe(true);
      expect(action.findLoadingIndicator()).not.toBeNull();
      expect(container).toHaveTextContent('Routes orders');
      expect(container).not.toHaveTextContent('Rule no longer exists');
      expect(container).not.toHaveTextContent('Rule not found');
    }
    await act(async () => deletion.resolve(undefined));
    if (order === 'after') await act(async () => answerOld());
    expect(handOver.mock.lastCall?.[0]).toBe('/aws/events/rules?bus=..');
    expect(flashText(handOver, 1)).toBe('Rule . deleted.');
    expect(container).not.toHaveTextContent('Rule not found');
  },
);

it('shows a missing rule after dismissing the delete dialog without confirming', async () => {
  const old = deferred<RuleRead>();
  read.mockResolvedValueOnce(found).mockReturnValueOnce(old.promise);
  const { page, client, container } = open();
  const dialog = await openDelete(page);
  void client.refetchQueries({ queryKey: ['events', 'rule'] });
  await waitFor(() => expect(read).toHaveBeenCalledTimes(2));
  await act(async () => old.resolve({ kind: 'not-found' }));
  expect(container).not.toHaveTextContent('Rule not found');
  const [cancel] = dialog.findFooter()?.findAllButtons() ?? [];
  if (!cancel) throw new Error('Expected the Cancel button');
  fireEvent.click(cancel.getElement());
  await waitFor(() => expect(container).toHaveTextContent('Rule not found'));
  expect(drop).not.toHaveBeenCalled();
});

it('reads the targets again behind the dialog after a delete refused following removal', async () => {
  read.mockResolvedValue(found);
  readTargets.mockResolvedValueOnce([queue]).mockResolvedValueOnce([]);
  drop.mockRejectedValueOnce(new DeleteAfterRemovalError(refused('DeleteRule', 'Delete refused')));
  const { page, handOver } = open();
  confirmDelete(await openDelete(page));
  await waitFor(() => expect(page.findTable()?.findEmptySlot()?.getElement()).toHaveTextContent('No targets'));
  expect(page.findModal()?.findContent().getElement()).toHaveTextContent(
    'The rule is removed from your local emulator.',
  );
  expect(page.findModal()?.findContent().findAlert()?.getElement()).toHaveTextContent(
    "The rule's targets were removed, but the rule was not deleted.",
  );
  expect(handOver).not.toHaveBeenCalled();
});

it.each(['ordinary', 'before', 'after'])('refreshes a partial removal behind the open dialog (%s)', async (order) => {
  const old = deferred<Target[]>();
  const fresh = deferred<Target[]>();
  const deletion = deferred<undefined>();
  read.mockResolvedValue(found);
  const all = [queue, topic, logs];
  readTargets.mockResolvedValueOnce(all);
  if (order !== 'ordinary') readTargets.mockReturnValueOnce(old.promise);
  readTargets.mockReturnValueOnce(fresh.promise);
  drop.mockReturnValueOnce(deletion.promise);
  const { page, client, handOver, show } = open();
  const dialog = await openDelete(page);
  if (order !== 'ordinary') {
    void client.refetchQueries({ queryKey: ['events', 'targets'] });
    await waitFor(() => expect(readTargets).toHaveBeenCalledTimes(2));
  }
  confirmDelete(dialog);
  await act(async () =>
    deletion.reject(
      new RemoveTargetsError([{ TargetId: 'topic', ErrorCode: 'Busy', ErrorMessage: 'Topic target refused' }]),
    ),
  );
  await waitFor(() => expect(readTargets).toHaveBeenCalledTimes(order === 'ordinary' ? 2 : 3));
  if (order === 'before') await act(async () => old.resolve(all));
  await act(async () => fresh.resolve([topic]));
  await waitFor(() => expect(page.findTable()?.findRows()).toHaveLength(1));
  if (order === 'after') await act(async () => old.resolve(all));
  expect(page.findTable()?.findRows()).toHaveLength(1);
  expect(page.findTable()?.findBodyCell(1, 1)?.getElement()).toHaveTextContent('topic');
  expect(page.findModal()?.findContent().getElement()).toHaveTextContent(
    'The rule and its target are removed from your local emulator.',
  );
  const alert = page.findModal()?.findContent().findAlert()?.getElement();
  expect(alert).toHaveTextContent('RemoveTargets failed');
  expect(alert).toHaveTextContent('topic Busy: Topic target refused');
  expect(handOver).not.toHaveBeenCalled();
  expect(show).not.toHaveBeenCalled();
});

const addedTarget = { Id: 'delivery', Arn: 'arn:topic' };

async function confirmAdd(page: Page) {
  await waitFor(() => expect(headerAction(page, 'add').isDisabled()).toBe(false));
  fireEvent.click(headerButton(page, 'add'));
  const dialog = await modal(page);
  const input = dialog.findContent().findInput()?.findNativeInput().getElement();
  if (!input) throw new Error('Expected target ID field');
  fireEvent.change(input, { target: { value: addedTarget.Id } });
  act(() => dialog.findContent().findSelect()?.openDropdown());
  act(() => dialog.findContent().findSelect()?.selectOptionByValue('sns'));
  const select = dialog.findContent().findAllSelects()[1];
  act(() => select?.openDropdown());
  await waitFor(() => expect(select?.findDropdown().findOptionByValue(addedTarget.Arn)).toBeTruthy());
  act(() => select?.selectOptionByValue(addedTarget.Arn));
  const confirm = dialog.findFooter()?.findAllButtons()[1];
  if (!confirm) throw new Error('Expected Add target confirmation');
  act(() => confirm.click());
  return dialog;
}

it('offers Add target after reading fewer than five targets and opens its dialog', async () => {
  const pending = deferred<Target[]>();
  read.mockResolvedValue(found);
  readTargets.mockReturnValueOnce(pending.promise);
  const { page } = open();
  await waitFor(() => expect(headerAction(page, 'add').isDisabled()).toBe(true));
  await act(async () => pending.resolve([queue]));
  await waitFor(() => expect(headerAction(page, 'add').isDisabled()).toBe(false));
  fireEvent.click(headerButton(page, 'add'));
  expect((await modal(page)).findHeader()?.getElement()).toHaveTextContent('Add target');
});

it('shows why Add target is unavailable after reading five targets', async () => {
  read.mockResolvedValue(found);
  readTargets.mockResolvedValueOnce(
    Array.from({ length: 5 }, (_, i) => ({ Id: String(i), Arn: `arn:target:${String(i)}` })),
  );
  const { page } = open();
  await waitFor(() => expect(headerButton(page, 'add')).toHaveAccessibleDescription('A rule holds at most 5 targets.'));
  expect(headerAction(page, 'add').isDisabled()).toBe(true);
});

it('closes Add target, flashes the result and refreshes the targets', async () => {
  read.mockResolvedValue(found);
  readTargets.mockResolvedValueOnce([]).mockResolvedValueOnce([]).mockResolvedValueOnce([addedTarget]);
  const { page, show } = open();
  await confirmAdd(page);
  await waitFor(() => expect(page.findTable()?.findBodyCell(1, 1)?.getElement()).toHaveTextContent('delivery'));
  expect(page.findModal()).toBeNull();
  expect(flashText(show)).toBe('Target delivery added to ..');
  expect(readTargets).toHaveBeenCalledTimes(3);
});

it('reopens Add target with its action unavailable after PutTargets answers 501 on the rule page', async () => {
  read.mockResolvedValue(found);
  add.mockRejectedValueOnce(new RequestError({ kind: 'not-implemented', operation: 'PutTargets' }));
  const { page, show } = open();
  const dialog = await confirmAdd(page);
  await waitFor(() => expectUnavailableDialog(dialog, 'PutTargets'));
  expect(dialog.findContent().findInput()?.findNativeInput().getElement()).toHaveValue(addedTarget.Id);
  cancelDialog(dialog);
  await waitFor(() => expect(headerButton(page, 'add')).toBeEnabled());
  fireEvent.click(headerButton(page, 'add'));
  const reopened = await modal(page);
  fireEvent.click(expectUnavailableDialog(reopened, 'PutTargets').getElement());
  expect(readTargets).toHaveBeenCalledTimes(2);
  expect(add).toHaveBeenCalledOnce();
  expect(show).not.toHaveBeenCalled();
});

it.each(['before', 'after'])('ignores an old targets read answering %s the one started by adding', async (order) => {
  const old = deferred<Target[]>();
  const fresh = deferred<Target[]>();
  read.mockResolvedValue(found);
  readTargets
    .mockResolvedValueOnce([queue])
    .mockReturnValueOnce(old.promise)
    .mockResolvedValueOnce([queue])
    .mockReturnValueOnce(fresh.promise);
  const { page, client, show } = open();
  await waitFor(() => expect(page.findTable()?.findRows()).toHaveLength(1));
  void client.refetchQueries({ queryKey: ['events', 'targets'] });
  await waitFor(() => expect(readTargets).toHaveBeenCalledTimes(2));
  await confirmAdd(page);
  await waitFor(() => expect(readTargets).toHaveBeenCalledTimes(4));
  if (order === 'before') await act(async () => old.resolve([queue]));
  await act(async () => fresh.resolve([queue, addedTarget]));
  await waitFor(() => expect(page.findTable()?.findBodyCell(2, 1)?.getElement()).toHaveTextContent('delivery'));
  if (order === 'after') await act(async () => old.resolve([queue]));
  expect(page.findTable()?.findRows()).toHaveLength(2);
  expect(page.findModal()).toBeNull();
  expect(flashText(show)).toBe('Target delivery added to ..');
});

it('shows the fresh read failure and Retry while keeping the addition result', async () => {
  read.mockResolvedValue(found);
  readTargets
    .mockResolvedValueOnce([])
    .mockResolvedValueOnce([])
    .mockRejectedValueOnce(refused('ListTargetsByRule', 'Refresh refused'));
  const { page, show } = open();
  await confirmAdd(page);
  await waitFor(() => expect(page.findTable()?.findEmptySlot()?.getElement()).toHaveTextContent('Refresh refused'));
  expect(page.findTable()?.findEmptySlot()?.findButton()?.getElement()).toHaveAccessibleName('Retry');
  expect(page.findModal()).toBeNull();
  expect(flashText(show)).toBe('Target delivery added to ..');
});

const handOverPath = '/aws/events/from-test';
const destination = rulePath('..', '.');
const warning = 'PutTargets was not implemented while creating the rule.';
const matchingNote = { notImplemented: 'PutTargets', bus: '..', rule: '.' };
let offeredNote: HandOverNote;
const handOverText = 'Open the created rule';

function HandOverSource() {
  const flash = usePageFlash();
  return (
    <button
      type="button"
      data-testid="hand-over-rule"
      onClick={() => flash.handOver(destination, [{ type: 'warning', content: warning }], offeredNote)}
    >
      {handOverText}
    </button>
  );
}

function openFrame({
  path = handOverPath,
  strict = false,
  note = matchingNote,
  compact = false,
}: {
  path?: string;
  strict?: boolean;
  note?: HandOverNote;
  compact?: boolean;
} = {}) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: compact && query === '(max-width: 688px)',
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
  }));
  offeredNote = note;
  const initialPath = path.split('?')[0];
  const connection = {
    engineOrigin,
    result: {
      kind: 'connected',
      checkedAt: 1,
      emulator: { port: 9327, endpoint: 'https://127.0.0.1:9327' },
      target: 'earlier-target',
    } as const,
  };
  function Frame({ generation }: { generation: number }) {
    const { pathname } = useLocation();
    const navigate = useNavigate();
    const [last, setLast] = useState({ path: initialPath, visits: 0 });
    const visits = last.visits + Number(pathname !== last.path);
    if (pathname !== last.path) setLast({ path: pathname, visits });
    return (
      <>
        <button type="button" data-testid="open-other-rule" onClick={() => void navigate(rulePath('..', 'other'))}>
          Open another rule
        </button>
        <button type="button" data-testid="open-original-rule" onClick={() => void navigate(destination)}>
          Open the original rule
        </button>
        <AreaLayout
          headerSelector="#test-header"
          connection={connection}
          routeChanges={visits}
          targetGeneration={generation}
          onPageTitle={() => {}}
          onContentTarget={() => {}}
        />
      </>
    );
  }
  const client = new QueryClient();
  const tree = (generation: number) => {
    const element = (
      <MemoryRouter initialEntries={[path]}>
        <QueryClientProvider client={client}>
          <Frame generation={generation} />
        </QueryClientProvider>
      </MemoryRouter>
    );
    return strict ? <StrictMode>{element}</StrictMode> : element;
  };
  const view = render(tree(0));
  const ui = within(view.container);
  return {
    page: createWrapper(view.container),
    ui,
    handOver: () => fireEvent.click(ui.getByTestId('hand-over-rule')),
    changeTarget: () => view.rerender(tree(1)),
  };
}

async function readyOffered(page: Page) {
  await waitFor(() => expect(headerButton(page, 'add')).toBeEnabled());
}

function expectUnavailable(page: Page) {
  const control = headerButton(page, 'add');
  expect(control).toHaveAttribute('aria-disabled', 'true');
  expect(control).toHaveAccessibleDescription('Not implemented by the emulator (PutTargets).');
  return control;
}

function expectHandOverWarning(page: Page) {
  const [item] = page.findFlashbar()?.findItemsByType('warning') ?? [];
  if (!item) throw new Error('Expected the hand-over warning flash');
  expect(item.findContent()?.getElement()).toHaveTextContent(warning);
  expect(page.find('.aws-area-flash-announcer')?.getElement()).toHaveTextContent(`Warning ${warning}`);
  return item;
}

function expectNoHandOverWarning(page: Page) {
  expect(page.findFlashbar()?.findItemsByType('warning') ?? []).toHaveLength(0);
  expect(page.find('.aws-area-flash-announcer')?.getElement()).not.toHaveTextContent(warning);
}

it('keeps the hand-over refusal after reading again, dismissal and a later result', async () => {
  read.mockResolvedValue(found);
  readTargets.mockResolvedValueOnce([queue]).mockResolvedValueOnce([]);
  remove.mockResolvedValueOnce(undefined);
  const frame = openFrame();
  frame.handOver();
  const button = await waitFor(() => expectUnavailable(frame.page));
  await waitFor(() => expect(frame.page.findTable()?.findRows()).toHaveLength(1));
  fireEvent.click(button);
  expect(frame.page.findModal()).toBeNull();
  expect(add).not.toHaveBeenCalled();
  act(() => expectHandOverWarning(frame.page).findDismissButton()?.click());
  await waitFor(() => expectNoHandOverWarning(frame.page));
  expectUnavailable(frame.page);
  await confirmRemove(frame.page);
  await waitFor(() => expect(frame.page.findTable()?.findEmptySlot()?.getElement()).toHaveTextContent('No targets'));
  expectUnavailable(frame.page);
  expect(frame.page.findFlashbar()?.getElement()).toHaveTextContent('Target queue removed from ..');
});

it('keeps the handed refusal under StrictMode', async () => {
  read.mockResolvedValue(found);
  const frame = openFrame({ strict: true });
  frame.handOver();
  await waitFor(() => expectUnavailable(frame.page));
});

it.each([
  { ...matchingNote, bus: 'other' },
  { ...matchingNote, rule: 'other' },
])('offers Add target when the note names another resource %j', async (note) => {
  read.mockResolvedValue(found);
  const frame = openFrame({ note });
  frame.handOver();
  await readyOffered(frame.page);
});

it.each([destination, `${destination}?not-implemented=PutTargets`])(
  'offers Add target on a fresh load of %s',
  async (path) => {
    read.mockResolvedValue(found);
    const frame = openFrame({ path });
    await readyOffered(frame.page);
    expectNoHandOverWarning(frame.page);
  },
);

it.each(['before', 'while'])(
  'enables Add target and clears the warning when the target changes %s showing the rule',
  async (timing) => {
    read.mockResolvedValue(found);
    const frame = openFrame();
    if (timing === 'before') {
      act(() => {
        frame.handOver();
        frame.changeTarget();
      });
    } else {
      frame.handOver();
      await waitFor(() => expectUnavailable(frame.page));
      expectHandOverWarning(frame.page);
      frame.changeTarget();
    }
    await readyOffered(frame.page);
    expect(frame.page.findFlashbar()).toBeNull();
    expectNoHandOverWarning(frame.page);
  },
);

it('offers Add target on a linked rule and on returning to the original rule', async () => {
  read.mockResolvedValue(found);
  const frame = openFrame();
  frame.handOver();
  await waitFor(() => expectUnavailable(frame.page));
  fireEvent.click(frame.ui.getByTestId('open-other-rule'));
  await readyOffered(frame.page);
  fireEvent.click(frame.ui.getByTestId('open-original-rule'));
  await readyOffered(frame.page);
  expectNoHandOverWarning(frame.page);
});

async function openEditTarget(page: Page, id: string) {
  const edit = await waitFor(() => {
    const button = page.findButton(`[aria-label="Edit target ${id}"]`);
    if (!button || button.isDisabled()) throw new Error('Expected an enabled target Edit button');
    return button;
  });
  act(() => edit.click());
  const dialog = await modal(page);
  expect(dialog.findHeader()?.getElement()).toHaveTextContent(`Edit target ${id}`);
  return within(dialog.getElement());
}

function tagsTable(page: Page) {
  const table = page
    .findAllTables()
    .find(
      (candidate) => candidate.findHeaderSlot()?.findHeader()?.findHeadingText().getElement().textContent === 'Tags',
    );
  if (!table) throw new Error('Expected the Tags table');
  return table;
}

function manageButton(page: Page) {
  const button = tagsTable(page).findHeaderSlot()?.findButton();
  if (!button) throw new Error('Expected Manage tags');
  expect(button.getElement()).toHaveAccessibleName('Manage tags');
  return button;
}

async function openTags(page: Page) {
  const manage = await waitFor(() => {
    const button = manageButton(page);
    expect(button.isDisabled()).toBe(false);
    return button;
  });
  act(() => manage.click());
  const dialog = await modal(page);
  expect(dialog.findHeader()?.getElement()).toHaveTextContent(/^Manage tags of \.$/);
  return within(dialog.getElement());
}

function submit(form: ReturnType<typeof within>) {
  fireEvent.click(form.getByRole('button', { name: 'Save' }));
}

function changeTagValue(form: ReturnType<typeof within>, value: string) {
  const valueField = form.getAllByRole('textbox', { name: 'Value' })[0];
  if (!valueField) throw new Error('Expected a tag value field');
  fireEvent.change(valueField, { target: { value } });
}

it('links to Edit rule between Disable and Add target and blocks it during a switch', async () => {
  const pending = deferred<undefined>();
  read.mockResolvedValue(found);
  changeState.mockReturnValueOnce(pending.promise);
  const { page, container } = open();
  expect(within(container).queryByRole('link', { name: 'Edit rule' })).toBeNull();
  const edit = await waitFor(() => headerAction(page, 'edit'));
  expect(edit.getElement()).toHaveAttribute('href', editRulePath('..', '.'));
  expect(edit.isDisabled()).toBe(false);
  fireEvent.click(headerButton(page, 'switch'));
  expect(headerAction(page, 'edit').isDisabled()).toBe(true);
  await act(async () => pending.resolve(undefined));
  await waitFor(() => expect(headerAction(page, 'edit').isDisabled()).toBe(false));
});

const constantTarget = { ...topic, Input: '{"before":true}' };
const updatedTarget = { ...topic, Input: '{"after":true}' };
const initialTags = { team: 'before' };
const updatedTags = { team: 'after' };

it('edits the selected target, flashes success and reads only the targets again', async () => {
  read.mockResolvedValue(found);
  readTargets.mockResolvedValueOnce([queue, constantTarget]).mockResolvedValueOnce([queue, updatedTarget]);
  const frame = openFrame({ path: destination });
  const form = await openEditTarget(frame.page, topic.Id);
  const json = form.getByRole('textbox', { name: 'JSON text' });
  expect(json).toHaveValue(constantTarget.Input);
  fireEvent.change(json, { target: { value: updatedTarget.Input } });
  submit(form);
  await waitFor(() => {
    expect(frame.page.findModal()).toBeNull();
    expect(frame.page.findTable()?.getElement()).toHaveTextContent(updatedTarget.Input);
  });
  expect(edit).toHaveBeenCalledExactlyOnceWith(
    engineOrigin,
    '..',
    '.',
    expect.objectContaining({ id: topic.Id }),
    expect.any(AbortSignal),
  );
  expect(frame.page.findFlashbar()?.getElement()).toHaveTextContent('Target topic saved.');
  expect(readTargets).toHaveBeenCalledTimes(2);
  expect(read).toHaveBeenCalledOnce();
  expect(readTags).toHaveBeenCalledOnce();
});

it('makes Edit target Save unavailable from the handed-over PutTargets refusal', async () => {
  read.mockResolvedValue(found);
  readTargets.mockResolvedValueOnce([queue]);
  const frame = openFrame();
  frame.handOver();
  const form = await openEditTarget(frame.page, queue.Id);
  const save = form.getByRole('button', { name: 'Save' });
  expect(save).toBeDisabled();
  fireEvent.click(save);
  expect(form.getByText(/Not implemented by the emulator/)).toBeVisible();
  expect(edit).not.toHaveBeenCalled();
});

it('loads tags by the rule ARN and enables Manage tags after an empty read', async () => {
  const pending = deferred<Record<string, string>>();
  read.mockResolvedValue(found);
  readTags.mockReturnValueOnce(pending.promise);
  const { page } = open();
  await waitFor(() => expect(tagsTable(page).findLoadingText()?.getElement()).toHaveTextContent('Loading tags'));
  expect(readTags).toHaveBeenCalledExactlyOnceWith(engineOrigin, arn, expect.any(AbortSignal));
  expect(manageButton(page).isDisabled()).toBe(true);
  await act(async () => pending.resolve({}));
  await waitFor(() => expect(tagsTable(page).findEmptySlot()?.getElement()).toHaveTextContent(/^No tags$/));
  expect(manageButton(page).isDisabled()).toBe(false);
});

it.each([
  [refused('ListTagsForResource', 'Tag read refused'), 'The rule tags could not be read'],
  [new RequestError({ kind: 'not-implemented', operation: 'ListTagsForResource' }), 'Not implemented by the emulator'],
])('shows the tag read failure and retries just the tags', async (error, message) => {
  read.mockResolvedValue(found);
  readTags.mockRejectedValueOnce(error).mockResolvedValueOnce(initialTags);
  const { page } = open();
  await waitFor(() => expect(tagsTable(page).findEmptySlot()?.getElement()).toHaveTextContent(message));
  expect(manageButton(page).isDisabled()).toBe(true);
  act(() => {
    const retry = tagsTable(page).findEmptySlot()?.findButton();
    expect(retry?.getElement()).toHaveAccessibleName('Retry');
    retry?.click();
  });
  await waitFor(() => expect(tagsTable(page).getElement()).toHaveTextContent('before'));
  expect(readTags).toHaveBeenCalledTimes(2);
  expect(read).toHaveBeenCalledOnce();
  expect(readTargets).toHaveBeenCalledOnce();
});

it('opens Manage tags on the stored tags, flashes success and reads only the tags again', async () => {
  read.mockResolvedValue(found);
  readTags.mockResolvedValueOnce(initialTags).mockResolvedValueOnce(updatedTags);
  const frame = openFrame({ path: destination });
  const form = await openTags(frame.page);
  expect(form.getByRole('textbox', { name: 'Key' })).toHaveValue('team');
  expect(form.getByRole('textbox', { name: 'Value' })).toHaveValue('before');
  changeTagValue(form, 'after');
  submit(form);
  await waitFor(() => {
    expect(frame.page.findModal()).toBeNull();
    expect(tagsTable(frame.page).findBodyCell(1, 2)?.getElement()).toHaveTextContent(/^after$/);
  });
  expect(frame.page.findFlashbar()?.getElement()).toHaveTextContent('Tags of . saved.');
  expect(writeTags).toHaveBeenCalledExactlyOnceWith(
    engineOrigin,
    arn,
    { remove: [], put: updatedTags },
    expect.any(AbortSignal),
  );
  expect(readTags).toHaveBeenCalledTimes(2);
  expect(read).toHaveBeenCalledOnce();
  expect(readTargets).toHaveBeenCalledOnce();
});

it('leaves a partial tag save open and shows the latest tags behind the dialog', async () => {
  read.mockResolvedValue(found);
  readTags.mockResolvedValueOnce({ obsolete: 'remove', team: 'before' }).mockResolvedValueOnce({
    team: 'before',
    external: 'new',
  });
  writeTags.mockRejectedValueOnce(new PartialTagSaveError(refused('TagResource', 'Tag write refused')));
  const { page, show } = open();
  const form = await openTags(page);
  const row = page.findModal()?.findContent().findAttributeEditor()?.findRow(1);
  expect(row?.findField(1)?.findControl()?.findInput()?.findNativeInput().getElement()).toHaveValue('obsolete');
  act(() => row?.findRemoveButton()?.click());
  changeTagValue(form, 'after');
  submit(form);

  expect(await form.findByText('TagResource failed')).toBeVisible();
  expect(form.getByText('The removed tags were saved. The added and changed tags were not.')).toBeVisible();
  await waitFor(() => expect(tagsTable(page).getElement()).toHaveTextContent('external'));
  expect(tagsTable(page).getElement()).not.toHaveTextContent('obsolete');
  expect(form.getByRole('textbox', { name: 'Value' })).toHaveValue('after');
  expect(readTags).toHaveBeenCalledTimes(2);
  expect(show).not.toHaveBeenCalled();
});

it('keeps Manage tags Save unavailable after TagResource answers 501', async () => {
  read.mockResolvedValue(found);
  readTags.mockResolvedValue(initialTags);
  writeTags.mockRejectedValueOnce(new RequestError({ kind: 'not-implemented', operation: 'TagResource' }));
  const { page } = open();
  const form = await openTags(page);
  changeTagValue(form, 'after');
  submit(form);
  expect(await form.findByText(/Not implemented by the emulator/)).toBeVisible();
  expect(form.getByRole('button', { name: 'Save' })).toBeDisabled();
  fireEvent.click(form.getByRole('button', { name: 'Cancel' }));
  const reopened = await openTags(page);
  expect(reopened.getByRole('button', { name: 'Save' })).toBeDisabled();
  expect(writeTags).toHaveBeenCalledOnce();
});

function useImmediateRead<T>(
  read: { value: T | undefined; loading: boolean; failure: RequestFailure | undefined; refresh: () => void },
  answer: () => T,
) {
  const [fresh, setFresh] = useState<T>();
  return { ...read, value: fresh ?? read.value, refresh: () => setFresh(answer()) };
}

const queueAccess = {
  kind: 'missing',
  grant: { principal: 'events.amazonaws.com', actions: ['sqs:SendMessage'], resource: queue.Arn, sourceArn: arn },
} satisfies TargetAccess;

async function openAccess(page: Page, id: string) {
  const button = await waitFor(() => {
    const action = page.findButton(`[aria-label="Check access for target ${id}"]`);
    if (!action || action.isDisabled()) throw new Error('Expected an enabled Check access button');
    return action;
  });
  button.getElement().focus();
  act(() => button.click());
  const dialog = await modal(page);
  expect(dialog.getElement()).toHaveAccessibleName('EventBridge access');
  return within(dialog.getElement());
}

const allowEventBridge = { name: 'Allow EventBridge' };

it('checks and explicitly grants access for a saved target, preserving the other target actions', async () => {
  const qualified = { Id: 'qualified', Arn: 'arn:aws:lambda:us-east-1:000000000000:function:orders:live' };
  const foreign = { Id: 'foreign', Arn: 'arn:aws:sns:us-west-1:000000000000:orders' };
  read.mockResolvedValue(found);
  readTargets.mockResolvedValue([queue, qualified, foreign]);
  inspectAccess.mockResolvedValue(queueAccess);
  grantAccess.mockResolvedValue({ kind: 'allowed' });
  remove.mockResolvedValue(undefined);
  const { page, container } = open();
  const ui = within(container);
  await ui.findByRole('button', { name: 'Check access for target queue' });

  for (const id of [qualified.Id, foreign.Id]) {
    const row = ui.getByRole('rowheader', { name: id }).closest('tr');
    expect(row).toHaveTextContent('This target type does not support access checks in Studio.');
    expect(ui.queryByRole('button', { name: `Check access for target ${id}` })).toBeNull();
    expect(ui.getByRole('button', { name: `Edit target ${id}` })).toBeEnabled();
    expect(ui.getByRole('button', { name: `Remove target ${id}` })).toBeEnabled();
  }
  const editForm = await openEditTarget(page, qualified.Id);
  fireEvent.click(editForm.getByRole('button', { name: 'Cancel' }));
  const removeAction = ui.getByRole('button', { name: 'Remove target foreign' });
  fireEvent.click(removeAction);
  const removal = await modal(page);
  readTargets.mockResolvedValue([queue, qualified]);
  fireEvent.click(within(removal.getElement()).getByRole('button', { name: 'Remove' }));
  await waitFor(() => expect(page.findModal()).toBeNull());
  expect(remove).toHaveBeenCalledOnce();
  expect(inspectAccess).not.toHaveBeenCalled();
  expect(grantAccess).not.toHaveBeenCalled();

  const access = await openAccess(page, queue.Id);
  const button = await access.findByRole('button', allowEventBridge);
  const identity = { bus: '..', ruleName: '.', ruleArn: arn, targetId: queue.Id, targetArn: queue.Arn };
  expect(inspectAccess).toHaveBeenCalledExactlyOnceWith(engineOrigin, identity, expect.any(AbortSignal));
  expect(grantAccess).not.toHaveBeenCalled();
  fireEvent.click(button);
  expect(await access.findByText('Allowed for this rule')).toBeVisible();
  expect(grantAccess).toHaveBeenCalledExactlyOnceWith(engineOrigin, identity, expect.any(AbortSignal));
  fireEvent.click(access.getByRole('button', { name: 'Close', exact: true }));
  expect(ui.getByRole('rowheader', { name: queue.Id }).closest('tr')).toHaveTextContent('Allowed for this rule');
  expect(inspectAccess).toHaveBeenCalledOnce();
});

it('keeps each completed inspection with its current saved target and clears it when the ARN changes', async () => {
  read.mockResolvedValue(found);
  readTargets.mockResolvedValueOnce([queue, topic]).mockResolvedValueOnce([{ ...queue, Arn: topic.Arn }, topic]);
  inspectAccess.mockResolvedValueOnce(queueAccess).mockResolvedValueOnce({ kind: 'denied' });
  const { page, container, client } = open();
  const row = (id: string) => within(container).getByRole('rowheader', { name: id }).closest('tr');
  const first = await openAccess(page, queue.Id);
  expect(await first.findByText('Permission needed')).toBeVisible();
  fireEvent.click(first.getByRole('button', { name: 'Cancel' }));
  expect(row(queue.Id)).toHaveTextContent('Permission needed');
  expect(row(topic.Id)).not.toHaveTextContent('Permission needed');

  const second = await openAccess(page, topic.Id);
  expect(await second.findByText('An explicit deny blocks this rule.')).toBeVisible();
  fireEvent.click(second.getByRole('button', { name: 'Cancel' }));
  expect(row(topic.Id)).toHaveTextContent('An explicit deny blocks this rule.');

  await act(async () => client.invalidateQueries({ queryKey: ['events', 'targets'] }));
  await waitFor(() => expect(row(queue.Id)).toHaveTextContent(topic.Arn));
  expect(row(queue.Id)).not.toHaveTextContent('Permission needed');
  expect(row(queue.Id)).not.toHaveTextContent('An explicit deny blocks this rule.');
  expect(row(topic.Id)).toHaveTextContent('An explicit deny blocks this rule.');
  expect(inspectAccess).toHaveBeenCalledTimes(2);
  expect(grantAccess).not.toHaveBeenCalled();
});

it('cancels the first check when a second target is selected and discards its late permission result', async () => {
  const first = deferred<TargetAccess>();
  read.mockResolvedValue(found);
  readTargets.mockResolvedValue([queue, topic]);
  inspectAccess.mockReturnValueOnce(first.promise).mockResolvedValueOnce({ kind: 'denied' });
  const { page } = open();
  const start = await openAccess(page, queue.Id);
  await waitFor(() => expect(inspectAccess).toHaveBeenCalledOnce());
  fireEvent.click(start.getByRole('button', { name: 'Cancel' }));
  const next = await openAccess(page, topic.Id);
  expect(await next.findByText('An explicit deny blocks this rule.')).toBeVisible();
  expect(inspectAccess.mock.calls[0]?.[2].aborted).toBe(true);
  await act(async () => first.resolve(queueAccess));
  expect((await modal(page)).getElement()).toHaveTextContent(topic.Arn);
  expect(next.queryByRole('button', allowEventBridge)).toBeNull();
  expect(grantAccess).not.toHaveBeenCalled();
});

it('discards an open access check when navigating to another rule with the same target ID', async () => {
  const first = deferred<TargetAccess>();
  const nextArn = 'arn:aws:events:us-east-1:000000000000:rule/../other';
  read.mockImplementation(async (_endpoint, _bus, name) =>
    name === 'other' ? { kind: 'found', rule: { Arn: nextArn } } : found,
  );
  readTargets.mockResolvedValue([queue]);
  inspectAccess.mockReturnValueOnce(first.promise).mockResolvedValueOnce({ kind: 'allowed' });
  const frame = openFrame({ path: destination });
  await openAccess(frame.page, queue.Id);
  await waitFor(() => expect(inspectAccess).toHaveBeenCalledOnce());
  fireEvent.click(frame.ui.getByTestId('open-other-rule'));
  const next = await openAccess(frame.page, queue.Id);
  expect(await next.findByText('Allowed for this rule')).toBeVisible();
  expect(inspectAccess.mock.calls[0]?.[2].aborted).toBe(true);
  expect(inspectAccess).toHaveBeenLastCalledWith(
    engineOrigin,
    { bus: '..', ruleName: 'other', ruleArn: nextArn, targetId: queue.Id, targetArn: queue.Arn },
    expect.any(AbortSignal),
  );
  await act(async () => first.resolve(queueAccess));
  expect(next.queryByRole('button', allowEventBridge)).toBeNull();
  expect(grantAccess).not.toHaveBeenCalled();
});

it('invalidates an open check when a refreshed target keeps its ID and changes its ARN', async () => {
  const pending = deferred<TargetAccess>();
  read.mockResolvedValue(found);
  readTargets.mockResolvedValueOnce([queue]).mockResolvedValueOnce([{ ...queue, Arn: topic.Arn }]);
  inspectAccess.mockReturnValueOnce(pending.promise);
  const { page, client } = open();
  const access = await openAccess(page, queue.Id);
  await waitFor(() => expect(inspectAccess).toHaveBeenCalledOnce());
  await act(async () => client.invalidateQueries({ queryKey: ['events', 'targets'] }));
  expect(await access.findByText('The rule or target changed. Refresh the rule before trying again.')).toBeVisible();
  expect(inspectAccess.mock.calls[0]?.[2].aborted).toBe(true);
  await act(async () => pending.resolve(queueAccess));
  expect(access.queryByRole('button', allowEventBridge)).toBeNull();
  expect(grantAccess).not.toHaveBeenCalled();
});

it.each([
  ['rule', 1280],
  ['targets', 390],
] as const)(
  'focuses and retains the confirmation after closing with the %s refresh first at %dpx',
  async (first, width) => {
    const nextRule = deferred<RuleRead>();
    const nextTargets = deferred<Target[]>();
    read.mockResolvedValueOnce(found).mockReturnValueOnce(nextRule.promise);
    readTargets.mockResolvedValueOnce([queue, topic]).mockReturnValueOnce(nextTargets.promise);
    inspectAccess.mockResolvedValueOnce(queueAccess);
    grantAccess.mockResolvedValueOnce({ kind: 'confirmed' });
    const frame = openFrame({ path: destination, compact: width === 390 });
    const scrollBy = vi.fn();
    vi.stubGlobal('scrollBy', scrollBy);
    const measure = HTMLElement.prototype.getBoundingClientRect;
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      return this === frame.page.findFlashbar()?.getElement().parentElement
        ? new DOMRect(0, -50, width, 40)
        : measure.call(this);
    });
    const access = await openAccess(frame.page, queue.Id);
    const activeDialog = (await modal(frame.page)).getElement();
    await waitFor(() => expect(activeDialog).toContainElement(document.activeElement as HTMLElement));
    fireEvent.click(await access.findByRole('button', allowEventBridge));
    await waitFor(() => {
      expect(frame.page.findModal()).toBeNull();
      expect(read).toHaveBeenCalledTimes(2);
      expect(readTargets).toHaveBeenCalledTimes(2);
      expect(frame.page.findFlashbar()?.getElement()).toHaveTextContent('EventBridge access confirmed for queue.');
    });
    await waitFor(() => expect(scrollBy).toHaveBeenCalledExactlyOnceWith({ top: -50, behavior: 'instant' }));
    const confirmationFocus = () => {
      const focus = document.activeElement;
      expect(frame.page.findFlashbar()?.getElement()).toContainElement(focus as HTMLElement);
      expect(focus).toHaveTextContent('EventBridge access confirmed for queue.');
    };
    await waitFor(confirmationFocus);

    const finish = {
      rule: () => nextRule.resolve({ kind: 'found', rule: { ...found.rule, Description: 'Refreshed rule' } }),
      targets: () => nextTargets.resolve([{ ...queue, Input: '{"refreshed":true}' }, topic]),
    };
    const confirmation = () => frame.page.findFlashbar()?.getElement();
    async function settle(which: 'rule' | 'targets') {
      await act(async () => finish[which]());
      const text = which === 'rule' ? 'Refreshed rule' : '{"refreshed":true}';
      expect(await frame.ui.findByText(text)).toBeVisible();
      expect(confirmation()).toHaveTextContent('EventBridge access confirmed for queue.');
      expect(confirmation()).not.toHaveTextContent('EventBridge access confirmed for topic.');
      confirmationFocus();
      if (which === 'targets') {
        const row = (id: string) =>
          frame.ui.getByRole('button', { name: `Check access for target ${id}` }).closest('tr');
        expect(row(queue.Id)).toHaveTextContent('Allowed for this rule');
        expect(row(topic.Id)).not.toHaveTextContent('Allowed for this rule');
      }
    }
    await settle(first);
    await settle(first === 'rule' ? 'targets' : 'rule');
    expect(grantAccess).toHaveBeenCalledOnce();
  },
);

it('retains the target flash when the targets read answers before the dialog closes', async () => {
  read.mockResolvedValue(found);
  readTargets.mockResolvedValueOnce([constantTarget]);
  const readTargetsHook = queries.useRuleTargets;
  const answer = vi.fn(() => {
    expect(page.findModal()?.getElement()).toBeVisible();
    expect(show).toHaveBeenCalledOnce();
    return [updatedTarget];
  });
  vi.spyOn(queries, 'useRuleTargets').mockImplementation(function useRuleTargets(...args) {
    return useImmediateRead(readTargetsHook(...args), answer);
  });

  const { page, show } = open();
  const form = await openEditTarget(page, topic.Id);
  fireEvent.change(form.getByRole('textbox', { name: 'JSON text' }), { target: { value: updatedTarget.Input } });
  submit(form);
  await waitFor(() => expect(page.findTable()?.getElement()).toHaveTextContent(updatedTarget.Input));
  expect(answer).toHaveBeenCalledOnce();
  expect(page.findModal()).toBeNull();
  expect(flashText(show)).toBe('Target topic saved.');
});

it('retains the tags flash when the tags read answers before the dialog closes', async () => {
  read.mockResolvedValue(found);
  readTags.mockResolvedValueOnce(initialTags);
  const readTagsHook = queries.useResourceTags;
  const answer = vi.fn(() => {
    expect(page.findModal()?.getElement()).toBeVisible();
    expect(show).toHaveBeenCalledOnce();
    return updatedTags;
  });
  vi.spyOn(queries, 'useResourceTags').mockImplementation(function useResourceTags(...args) {
    return useImmediateRead(readTagsHook(...args), answer);
  });

  const { page, show } = open();
  const form = await openTags(page);
  changeTagValue(form, 'after');
  submit(form);
  await waitFor(() => expect(tagsTable(page).findBodyCell(1, 2)?.getElement()).toHaveTextContent(/^after$/));
  expect(answer).toHaveBeenCalledOnce();
  expect(page.findModal()).toBeNull();
  expect(flashText(show)).toBe('Tags of . saved.');
});

it.each(['{"source":["orders"]}', undefined])(
  'starts Test pattern with the stored pattern %s and performs no resource reads after testing',
  async (pattern) => {
    read.mockResolvedValue({
      ...found,
      rule: { ...found.rule, EventPattern: pattern, ScheduleExpression: pattern ? undefined : 'rate(1 minute)' },
    });
    const { container } = open();
    const content = within(container);
    expect(await content.findByRole('heading', { name: 'Test pattern' })).toBeVisible();
    const field = content.getByRole('textbox', { name: 'Event pattern' });
    expect(field).toHaveValue(pattern ?? '');
    if (!pattern) fireEvent.change(field, { target: { value: '{}' } });
    const event = content.getByRole<HTMLTextAreaElement>('textbox', { name: 'Event' });
    fireEvent.click(content.getByRole('button', { name: 'Test' }));
    expect(
      await content.findByText('The event matches the pattern.', { selector: 'div:not([aria-live])' }),
    ).toBeVisible();
    expect(testPattern).toHaveBeenCalledExactlyOnceWith(
      engineOrigin,
      pattern ?? '{}',
      event.value,
      expect.any(AbortSignal),
    );
    expect(read).toHaveBeenCalledOnce();
    expect(readTargets).toHaveBeenCalledOnce();
    expect(readTags).toHaveBeenCalledOnce();
  },
);

it('disables the rule, target and tag actions while a dialog is open', async () => {
  read.mockResolvedValue(found);
  readTargets.mockResolvedValue([queue]);
  const { page } = open();
  await waitFor(() => expect(manageButton(page).isDisabled()).toBe(false));

  await openEditTarget(page, queue.Id);
  for (const action of ['switch', 'edit', 'add', 'delete'] as const) {
    expect(headerAction(page, action).isDisabled()).toBe(true);
  }
  expect(manageButton(page).isDisabled()).toBe(true);
  expect(page.findButton('[aria-label="Remove target queue"]')?.isDisabled()).toBe(true);
  expect(page.findButton('[aria-label="Remove target queue"]')?.getElement()).toHaveAccessibleDescription(
    'Another action is in progress.',
  );
  expect(page.findAllModals()).toHaveLength(1);

  cancelDialog(await modal(page));
  await waitFor(() => expect(manageButton(page).isDisabled()).toBe(false));
  const form = await openTags(page);
  expect(form.getByRole('button', { name: 'Save' })).toBeEnabled();
  expect(page.findButton('[aria-label="Edit target queue"]')?.isDisabled()).toBe(true);
});

it('returns focus to Manage tags after Escape closes the rule tags dialog', async () => {
  read.mockResolvedValue(found);
  const { page } = open();
  const opener = await waitFor(() => {
    const button = manageButton(page).getElement();
    expect(button).toBeEnabled();
    return button;
  });
  opener.focus();
  fireEvent.click(opener);
  const dialog = (await modal(page)).getElement();
  expect(opener).toBeEnabled();

  await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
  fireEvent.keyDown(document.activeElement as Element, { key: 'Escape', code: 'Escape', keyCode: 27 });
  await waitFor(() => {
    expect(dialog).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
  });
});
