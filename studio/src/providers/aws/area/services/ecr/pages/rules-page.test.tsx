import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useRef } from 'react';
import { MemoryRouter, useLocation } from 'react-router';
import { beforeEach, expect, it, vi } from 'vitest';

import { createAwsClient } from '../../../../../../lib/aws/client-factory';
import { RequestError, type RequestFailure } from '../../../../../../lib/aws/request';
import { AreaRootContext } from '../../../area-root';
import { AreaFlash, FlashAnnouncer } from '../../../components/area-flash';
import { PageFlashContext } from '../../../components/page-flash';
import { PageResourcesContext } from '../../../components/page-resources';
import { useAreaFlash } from '../../../components/use-area-flash';
import { CREATE_RULE_PATH, RULES_PATH } from '../rule-paths';
import {
  DELETE_RULE,
  DESCRIBE_RULES,
  deleteRule,
  listRules,
  readRule,
  UPDATE_RULE,
  updateRule,
  VALIDATE_RULE,
  validateRule,
  type RuleValidation,
} from '../rules-api';
import { RulesPage } from './rules-page';

vi.mock('../../../../../../lib/aws/client-factory', () => ({ createAwsClient: vi.fn() }));
vi.mock('../rules-api', async (original) => ({
  ...(await original<typeof import('../rules-api')>()),
  listRules: vi.fn(),
  readRule: vi.fn(),
  deleteRule: vi.fn(),
  updateRule: vi.fn(),
  validateRule: vi.fn(),
}));

const endpoint = 'http://127.0.0.1:8314';
const nextEndpoint = 'http://127.0.0.1:8315';
const prefix = 'team/app/';
const role = 'arn:aws:iam::000000000000:role/a-long-rule-role';
const credential = 'arn:aws:secretsmanager:us-east-1:000000000000:secret:ecr-pullthroughcache/example';
const firstRow = {
  ecrRepositoryPrefix: prefix,
  upstreamRegistryUrl: '123456789012.dkr.ecr.eu-west-1.amazonaws.com',
  upstreamRepositoryPrefix: 'upstream/team/',
  credentialArn: credential,
  customRoleArn: role,
  createdAt: new Date('2026-12-01T10:00:00Z'),
};
const first = { items: [firstRow, { ecrRepositoryPrefix: 'ROOT', customRoleArn: '' }], next: 'opaque-next' };
const second = { items: [{ ecrRepositoryPrefix: 'later', upstreamRegistryUrl: 'second.example' }] };
const createLabel = 'Create pull through cache rule';
const editName = 'Edit pull through cache rule';
const deleteName = 'Delete pull through cache rule?';
const read = vi.mocked(listRules);
const exact = vi.mocked(readRule);
const validate = vi.mocked(validateRule);
const update = vi.mocked(updateRule);
const drop = vi.mocked(deleteRule);
const button = (name: string) => screen.getByRole('button', { name });
const click = (name: string) => fireEvent.click(button(name));
const select = async (name: string) => fireEvent.click(await screen.findByRole('radio', { name }));
const checked = () => screen.queryByRole('radio', { checked: true });
const flashStatus = () => screen.getByLabelText('Page flash');
const readRefusal = new RequestError({
  kind: 'other',
  operation: DESCRIBE_RULES,
  code: 'ServiceException',
  message: '<list refused>',
});

beforeEach(() => {
  vi.resetAllMocks();
  read.mockImplementation(async (_engine, token) => (token === undefined ? first : second));
  exact.mockImplementation(async (_engine, name) => ({
    kind: 'found',
    rule: { ...firstRow, ecrRepositoryPrefix: name },
  }));
  drop.mockResolvedValue({ kind: 'deleted' });
  update.mockResolvedValue({ kind: 'updated' });
  validate.mockResolvedValue({ kind: 'valid' });
  vi.mocked(createAwsClient).mockReturnValue({
    send: vi.fn().mockResolvedValue({ Roles: [] }),
  } as unknown as ReturnType<typeof createAwsClient>);
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

function renderPage(initialPath = RULES_PATH) {
  const resources = vi.fn();
  const client = new QueryClient();

  function Area({ generation }: { generation: number }) {
    const root = useRef<HTMLDivElement>(null);
    const { pathname } = useLocation();
    const visit = initialPath !== pathname ? 1 : 0;
    const flash = useAreaFlash(pathname, visit, true, generation);
    const connection = { engineOrigin: generation === 0 ? endpoint : nextEndpoint, result: undefined };
    return (
      <AreaRootContext.Provider value={root}>
        <div ref={root}>
          <PageResourcesContext.Provider value={resources}>
            <PageFlashContext.Provider value={flash.pageFlash}>
              <div aria-label="Page flash">
                <FlashAnnouncer announcement={flash.announcement} />
                {flash.shown && (
                  <AreaFlash result={flash.shown} onDismiss={flash.dismiss} onAnnounce={flash.announce} />
                )}
              </div>
              <button
                onClick={() =>
                  flash.pageFlash.handOver(RULES_PATH, [{ type: 'success', content: 'Rule created/ created.' }])
                }
              >
                Deliver create result
              </button>
              {pathname === RULES_PATH ? (
                <RulesPage key={generation} connection={connection} params={{}} />
              ) : (
                <h1>{createLabel}</h1>
              )}
            </PageFlashContext.Provider>
          </PageResourcesContext.Provider>
        </div>
      </AreaRootContext.Provider>
    );
  }

  const viewAt = (generation: number) => (
    <MemoryRouter initialEntries={[initialPath]}>
      <QueryClientProvider client={client}>
        <Area generation={generation} />
      </QueryClientProvider>
    </MemoryRouter>
  );
  const view = render(viewAt(0));
  return { resources, wrapper: createWrapper(view.container), switchTarget: () => view.rerender(viewAt(1)) };
}

function expectRead(token?: string, engine = endpoint) {
  expect(read).toHaveBeenLastCalledWith(engine, token, expect.any(AbortSignal));
}

function dialog(name: string) {
  return screen.findByRole('dialog', { name });
}

async function confirmDelete(target = prefix) {
  click('Delete');
  const body = within(await dialog(deleteName));
  const text = body.getByRole('textbox', { name: 'ECR repository prefix' });
  fireEvent.change(text, { target: { value: target } });
  fireEvent.click(body.getByRole('button', { name: 'Delete rule' }));
}

async function submitEdit() {
  click('Edit');
  const element = await dialog(editName);
  await within(element).findByText(firstRow.upstreamRegistryUrl);
  const select = createWrapper(element).findAllSelects()[1];
  if (!select) throw new Error('Expected the custom role selector');
  select.openDropdown();
  await waitFor(() => expect(select.findDropdown().findOptionByValue('')).not.toBeNull());
  act(() => select.selectOptionByValue(''));
  fireEvent.click(within(element).getByRole('button', { name: 'Save changes' }));
}

it('reports the resource notice, loads and shows six full values in API order', async () => {
  const answer = deferred<typeof first>();
  read.mockReturnValueOnce(answer.promise);
  const { resources, wrapper } = renderPage();
  expect(resources).toHaveBeenCalledWith({ word: 'pull through cache rules' });
  expect(screen.getByText('Loading pull through cache rules…')).toBeVisible();
  expectRead();
  await act(async () => answer.resolve(first));
  await screen.findByRole('radio', { name: prefix });
  const table = wrapper.findTable();
  if (!table) throw new Error('Expected the rules table');
  expect(
    table
      .findColumnHeaders()
      .slice(1)
      .map((cell) => cell.getElement().textContent),
  ).toEqual([
    'ECR repository prefix',
    'Upstream registry URL',
    'Created at',
    'Upstream repository prefix',
    'Credential ARN',
    'Custom role ARN',
  ]);
  expect(screen.getAllByRole('radio').map((radio) => radio.getAttribute('aria-label'))).toEqual([prefix, 'ROOT']);
  const [ruleValues, rootValues] = table
    .findRows()
    .map((_, row) => [2, 3, 4, 5, 6, 7].map((column) => table.findBodyCell(row + 1, column)?.getElement().textContent));
  expect(ruleValues).toEqual([
    prefix,
    firstRow.upstreamRegistryUrl,
    expect.stringMatching(/December 1, 2026, \d\d:\d\d:\d\d \(UTC[+-]\d\d:\d\d\)/),
    firstRow.upstreamRepositoryPrefix,
    credential,
    role,
  ]);
  expect(rootValues).toEqual(['ROOT', '–', '–', '–', '–', '–']);
  expect(screen.queryByRole('link', { name: firstRow.upstreamRegistryUrl })).toBeNull();
});

it.each([
  { width: 390, tableWidth: 1680 },
  { width: 1280, tableWidth: 1680 },
  { width: 1680, tableWidth: 1680 },
])('shows the scroll hint only when the table overflows at width $width', async ({ width, tableWidth }) => {
  // jsdom does not measure the table's scroll pane.
  const scrollWidth = vi.spyOn(Element.prototype, 'scrollWidth', 'get').mockImplementation(function (this: Element) {
    return this.querySelector(':scope > table') ? tableWidth : 0;
  });
  const clientWidth = vi.spyOn(Element.prototype, 'clientWidth', 'get').mockImplementation(function (this: Element) {
    return this.querySelector(':scope > table') ? width : 0;
  });
  try {
    renderPage();
    await screen.findByRole('radio', { name: prefix });
    const table = screen.getByRole('table');
    if (width < tableWidth) {
      expect(screen.getByText(/Scroll sideways for more columns\./)).toBeVisible();
      expect(table).toHaveAccessibleName('Pull through cache rules. Scroll sideways for more columns.');
    } else {
      expect(screen.queryByText(/Scroll sideways for more columns\./)).toBeNull();
      expect(table).toHaveAccessibleName('Pull through cache rules');
    }
  } finally {
    scrollWidth.mockRestore();
    clientWidth.mockRestore();
  }
});

it('shows a selection hint while the rule actions need a selection', async () => {
  renderPage();
  await screen.findByRole('radio', { name: prefix });
  const hint = /Select a rule to edit, validate, or delete\./;
  expect(screen.getByText(hint)).toBeVisible();
  await select(prefix);
  expect(screen.queryByText(hint)).toBeNull();
  click('Refresh');
  await screen.findByRole('radio', { name: prefix });
  expect(screen.getByText(hint)).toBeVisible();
});

it('offers the create route from the empty first page', async () => {
  read.mockResolvedValueOnce({ items: [] });
  const { wrapper } = renderPage();
  await screen.findByText('No pull through cache rules');
  const empty = wrapper.findTable()?.findEmptySlot();
  if (!empty) throw new Error('Expected the table empty state');
  const link = within(empty.getElement()).getByRole('link', { name: createLabel });
  expect(link).toHaveAttribute('href', CREATE_RULE_PATH);
  expect(screen.queryByRole('button', { name: 'Previous page' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Next page' })).toBeNull();
  fireEvent.click(link);
  expect(screen.getByRole('heading', { name: createLabel })).toBeVisible();
});

it('clears selection on paging or refresh and offers Previous on an empty later page', async () => {
  read.mockResolvedValueOnce(first).mockResolvedValueOnce(second).mockResolvedValueOnce(first);
  read.mockResolvedValueOnce({ items: [] });
  renderPage();
  await select(prefix);
  click('Next page');
  await screen.findByRole('radio', { name: 'later' });
  expectRead('opaque-next');
  expect(checked()).toBeNull();
  await select('later');
  click('Previous page');
  await screen.findByRole('radio', { name: prefix });
  expectRead();
  expect(checked()).toBeNull();
  click('Next page');
  expect(await screen.findByText('No more pull through cache rules')).toBeVisible();
  expect(button('Previous page')).toBeEnabled();
  click('Refresh');
  await screen.findByRole('radio', { name: prefix });
  expectRead();
  expect(checked()).toBeNull();
});

const readFailures: { label: string; error: RequestError; detail: string; heading?: string }[] = [
  { label: 'refusal', error: readRefusal, detail: '<list refused>' },
  {
    label: 'denial',
    error: new RequestError({ kind: 'access-denied', operation: DESCRIBE_RULES, message: '<read denied>' }),
    detail: '<read denied>',
  },
  {
    label: 'engine',
    error: new RequestError({ kind: 'engine-did-not-answer', operation: DESCRIBE_RULES }),
    detail: 'Check the engine.',
    heading: 'did not answer',
  },
  {
    label: 'emulator',
    error: new RequestError({ kind: 'emulator-did-not-answer', operation: DESCRIBE_RULES, message: '<unreachable>' }),
    detail: 'Check the emulator.',
    heading: 'The emulator did not answer',
  },
];
it.each(readFailures)('reports $label with a named operation and allows Retry', async ({ error, detail, heading }) => {
  read.mockRejectedValueOnce(error);
  renderPage();
  await screen.findByRole('button', { name: 'Retry' });
  const table = screen.getByRole('table', { name: 'Pull through cache rules' });
  expect(table).toHaveTextContent(DESCRIBE_RULES);
  expect(table).toHaveTextContent(detail);
  if (heading) expect(table).toHaveTextContent(heading);
  click('Retry');
  await screen.findByRole('radio', { name: prefix });
  expectRead();
});

it('shows a list 501 with the operation and keeps the read action visibly unavailable', async () => {
  read.mockRejectedValueOnce(new RequestError({ kind: 'not-implemented', operation: DESCRIBE_RULES }));
  renderPage();
  const table = screen.getByRole('table');
  await within(table).findByText('Not implemented by the emulator');
  expect(table).toHaveTextContent(DESCRIBE_RULES);
  expect(button('Refresh')).toHaveAttribute('aria-disabled', 'true');
  expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
});

const validationCases: { result: RuleValidation; message: string; details: string[] }[] = [
  { result: { kind: 'valid' }, message: `Rule ${prefix} is valid.`, details: [] },
  {
    result: { kind: 'invalid', failureCode: 'BadHost', failureReason: '<not trusted>' },
    message: `Rule ${prefix} is invalid.`,
    details: ['Failure code: BadHost', '<not trusted>'],
  },
  {
    result: { kind: 'invalid', failureText: '<literal result>' },
    message: `Rule ${prefix} is invalid.`,
    details: ['<literal result>'],
  },
  { result: { kind: 'no-result' }, message: `No validation result for ${prefix}.`, details: [] },
  { result: { kind: 'not-found' }, message: `Rule ${prefix} not found`, details: ['Refresh the list.'] },
];
it.each(validationCases)(
  'announces $message and uses the selected prefix once',
  async ({ result, message, details }) => {
    const answer = deferred<RuleValidation>();
    validate.mockReturnValueOnce(answer.promise);
    renderPage();
    await select(prefix);
    const control = button('Validate');
    fireEvent.click(control);
    fireEvent.click(control);
    expect(validate).toHaveBeenCalledExactlyOnceWith(endpoint, prefix, expect.any(AbortSignal));
    await act(async () => answer.resolve(result));
    expect(flashStatus()).toHaveTextContent(message);
    for (const detail of details) expect(flashStatus()).toHaveTextContent(detail);
    expect(checked()).toHaveAccessibleName(prefix);
  },
);

it('labels the failure code and shows the literal reason separately', async () => {
  validate.mockResolvedValueOnce({ kind: 'invalid', failureCode: 'BadHost', failureReason: '<not trusted>' });
  renderPage();
  await select(prefix);
  click('Validate');
  const content = within(flashStatus());
  const code = await content.findByText('BadHost');
  const codeLine = content.getByText('Failure code').parentElement;
  const reason = content.getByText('<not trusted>');
  expect(codeLine).toContainElement(code);
  expect(codeLine).not.toContainElement(reason);
});

const validateFailures: RequestFailure[] = [
  { kind: 'access-denied', operation: VALIDATE_RULE, message: '<validation denied>' },
  { kind: 'not-implemented', operation: VALIDATE_RULE },
];
it.each(validateFailures)('distinguishes validation $kind from an invalid rule', async (failure) => {
  validate.mockRejectedValueOnce(new RequestError(failure));
  renderPage();
  await select(prefix);
  click('Validate');
  await waitFor(() => expect(flashStatus()).toHaveTextContent(VALIDATE_RULE));
  expect(flashStatus()).toHaveTextContent(prefix);
  expect(flashStatus()).not.toHaveTextContent('is invalid');
  expect(button('Validate')).toBeVisible();
  if (failure.kind === 'not-implemented') {
    expect(flashStatus()).toHaveTextContent('Not implemented by the emulator');
    expect(button('Validate')).toHaveAttribute('aria-disabled', 'true');
    expect(checked()).toHaveAccessibleName(prefix);
    for (const name of ['Edit', 'Delete', 'Refresh']) expect(button(name)).not.toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByRole('link', { name: createLabel })).toHaveAttribute('href', CREATE_RULE_PATH);
  } else {
    expect(flashStatus()).toHaveTextContent('Access denied');
    expect(flashStatus()).toHaveTextContent('<validation denied>');
  }
});

it('retires the shown result when validating again, then when paging', async () => {
  renderPage();
  await select(prefix);
  click('Validate');
  await waitFor(() => expect(flashStatus()).toHaveTextContent('is valid.'));
  const later = deferred<RuleValidation>();
  validate.mockReturnValueOnce(later.promise);
  click('Validate');
  expect(flashStatus()).not.toHaveTextContent('is valid.');
  await act(async () => later.resolve({ kind: 'no-result' }));
  expect(flashStatus()).toHaveTextContent('No validation result');
  click('Next page');
  expect(flashStatus()).not.toHaveTextContent('No validation result');
});

it.each(['Next page', 'Refresh', 'target change'])(
  'ignores older validation after %s and a newer result',
  async (move) => {
    const old = deferred<RuleValidation>();
    validate.mockReturnValueOnce(old.promise).mockResolvedValueOnce({ kind: 'no-result' });
    const { switchTarget } = renderPage();
    await select(prefix);
    click('Validate');
    if (move === 'target change') switchTarget();
    else click(move);
    const next = move === 'Next page' ? 'later' : 'ROOT';
    await screen.findByRole('radio', { name: next });
    expect(checked()).toBeNull();
    await select(next);
    click('Validate');
    await waitFor(() => expect(flashStatus()).toHaveTextContent(`No validation result for ${next}.`));
    if (move === 'Refresh') await act(async () => old.resolve({ kind: 'valid' }));
    else {
      await act(async () => old.reject(new RequestError({ kind: 'not-implemented', operation: VALIDATE_RULE })));
    }
    expect(flashStatus()).toHaveTextContent(`No validation result for ${next}.`);
    expect(button('Validate')).not.toHaveAttribute('aria-disabled', 'true');
    expect(checked()).toHaveAccessibleName(next);
    if (move === 'target change') {
      expectRead(undefined, nextEndpoint);
      expect(validate.mock.calls[0]?.[2].aborted).toBe(true);
    }
  },
);

it.each(['edit', 'delete'] as const)(
  'retire a pending validation at %s dispatch even when the write fails',
  async (action) => {
    const old = deferred<RuleValidation>();
    validate.mockReturnValueOnce(old.promise);
    const write = action === 'edit' ? update : drop;
    write.mockRejectedValueOnce(
      new RequestError({
        kind: 'access-denied',
        operation: action === 'edit' ? UPDATE_RULE : DELETE_RULE,
        message: 'Write refused',
      }),
    );
    renderPage();
    await select(prefix);
    click('Validate');
    if (action === 'edit') await submitEdit();
    else await confirmDelete();
    const element = await dialog(action === 'edit' ? editName : deleteName);
    expect(await within(element).findByRole('group', { name: /Write refused/ })).toHaveTextContent('Write refused');
    await act(async () => old.resolve({ kind: 'valid' }));
    expect(flashStatus()).not.toHaveTextContent('is valid.');
    expect(checked()).toHaveAccessibleName(prefix);
  },
);

it.each([
  { action: 'edit', later: false, failed: false },
  { action: 'edit', later: true, failed: true },
  { action: 'delete', later: false, failed: true },
  { action: 'delete', later: true, failed: false },
])(
  'keeps the $action result through a first-page reread (later=$later, failed=$failed)',
  async ({ action, later, failed }) => {
    const reload = deferred<typeof second>();
    renderPage();
    await screen.findByRole('radio', { name: prefix });
    if (later) click('Next page');
    const target = later ? 'later' : prefix;
    await select(target);
    if (later) read.mockReturnValueOnce(reload.promise);
    else if (failed) read.mockRejectedValueOnce(readRefusal);
    else read.mockResolvedValueOnce(second);
    if (action === 'edit') {
      await submitEdit();
      expect(exact).toHaveBeenCalledExactlyOnceWith(endpoint, target, expect.any(AbortSignal));
      expect(update).toHaveBeenCalledExactlyOnceWith(
        endpoint,
        { ecrRepositoryPrefix: target, customRoleArn: '' },
        expect.any(AbortSignal),
      );
    } else {
      await confirmDelete(target);
      expect(exact).not.toHaveBeenCalled();
      expect(drop).toHaveBeenCalledExactlyOnceWith(endpoint, target, expect.any(AbortSignal));
    }
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expectRead());
    expect(read).toHaveBeenCalledTimes(later ? 3 : 2);
    const result = `Rule ${target} ${action === 'edit' ? 'updated' : 'deleted'}.`;
    expect(flashStatus()).toHaveTextContent(result);
    expect(checked()).toBeNull();
    if (failed) {
      if (later) await act(async () => reload.reject(readRefusal));
      expect(await screen.findByRole('button', { name: 'Retry' })).toBeEnabled();
      expect(screen.getByRole('table')).toHaveTextContent('<list refused>');
    } else {
      if (later) await act(async () => reload.resolve(second));
      expect(await screen.findByRole('radio', { name: 'later' })).toBeVisible();
    }
    expect(flashStatus()).toHaveTextContent(result);
  },
);

it.each([DESCRIBE_RULES, UPDATE_RULE, DELETE_RULE])(
  'keeps the corresponding action unavailable after a dialog reports %s',
  async (operation) => {
    const refusal = new RequestError({ kind: 'not-implemented', operation });
    if (operation === DESCRIBE_RULES) exact.mockRejectedValueOnce(refusal);
    if (operation === UPDATE_RULE) update.mockRejectedValueOnce(refusal);
    if (operation === DELETE_RULE) drop.mockRejectedValueOnce(refusal);
    renderPage();
    await select(prefix);
    if (operation === DELETE_RULE) await confirmDelete();
    else if (operation === UPDATE_RULE) await submitEdit();
    else click('Edit');
    const element = await dialog(operation === DELETE_RULE ? deleteName : editName);
    expect(
      await (operation === DESCRIBE_RULES
        ? within(element).findByRole('alert')
        : within(element).findByRole('group', { name: /Not implemented by the emulator/ })),
    ).toHaveTextContent(operation);
    fireEvent.click(within(element).getByRole('button', { name: 'Cancel' }));
    expect(button(operation === DELETE_RULE ? 'Delete' : 'Edit')).toHaveAttribute('aria-disabled', 'true');
    expect(button(operation === DELETE_RULE ? 'Edit' : 'Delete')).not.toHaveAttribute('aria-disabled', 'true');
    expect(button('Validate')).not.toHaveAttribute('aria-disabled', 'true');
    expect(checked()).toHaveAccessibleName(prefix);
  },
);

it.each([
  { before: true, failed: false },
  { before: true, failed: true },
  { before: false, failed: false },
  { before: false, failed: true },
])(
  'keeps creation handover when the first read completes before=$before, failed=$failed',
  async ({ before, failed }) => {
    const answer = deferred<typeof first>();
    read.mockReturnValueOnce(answer.promise);
    renderPage(before ? RULES_PATH : CREATE_RULE_PATH);
    if (!before) click('Deliver create result');
    if (failed) {
      await act(async () => answer.reject(readRefusal));
      await screen.findByRole('button', { name: 'Retry' });
    } else {
      await act(async () => answer.resolve(first));
      await screen.findByRole('radio', { name: prefix });
    }
    if (before) click('Deliver create result');
    expect(flashStatus()).toHaveTextContent('Rule created/ created.');
    expectRead();
    expect(read).toHaveBeenCalledTimes(1);
  },
);
