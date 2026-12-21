import { LambdaClient, ListFunctionsCommand } from '@aws-sdk/client-lambda';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useRef } from 'react';
import { MemoryRouter, useLocation } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { RequestError } from '../../../../../../lib/aws/request';
import { AreaRootContext } from '../../../area-root';
import { AreaFlash, FlashAnnouncer } from '../../../components/area-flash';
import { PageFlashContext, type PageFlash } from '../../../components/page-flash';
import { roleChoices } from '../../../components/role-choices';
import { useAreaFlash } from '../../../components/use-area-flash';
import { getEventBus, listEventBuses } from '../bus-api';
import { createRule, ruleNameTaken } from '../rule-create-api';
import { PutTargetsError, putRuleTargets } from '../target-api';
import { getTargetQueueArn, targetChoiceSource } from '../target-sources';
import { CreateRulePage } from './create-rule-page';

vi.mock('../../../components/role-choices', async (original) => ({
  ...(await original<typeof import('../../../components/role-choices')>()),
  roleChoices: vi.fn(),
}));
vi.mock('../bus-api', async (original) => ({
  ...(await original<typeof import('../bus-api')>()),
  getEventBus: vi.fn(),
  listEventBuses: vi.fn(),
}));
vi.mock('../rule-create-api', async (original) => ({
  ...(await original<typeof import('../rule-create-api')>()),
  ruleNameTaken: vi.fn(),
  createRule: vi.fn(),
}));
vi.mock('../target-api', async (original) => ({
  ...(await original<typeof import('../target-api')>()),
  putRuleTargets: vi.fn(),
}));
vi.mock('../target-sources', async (original) => ({
  ...(await original<typeof import('../target-sources')>()),
  getTargetQueueArn: vi.fn(),
  targetChoiceSource: vi.fn(),
}));

const endpoint = 'http://127.0.0.1:8346';
const createPath = '/aws/events/rules/create';
const rulePath = '/aws/events/rules/rule/default/route';
const lookup = vi.mocked(ruleNameTaken);
const put = vi.mocked(createRule);
const putTargets = vi.mocked(putRuleTargets);
const queueUrl = 'https://127.0.0.1/queues/orders';
const topicArn = 'arn:aws:sns:us-east-1:000000000000:orders';
const functionArn = 'arn:aws:lambda:us-east-1:000000000000:function:orders';
const roleArn = 'arn:aws:iam::000000000000:role/orders-router';
const pattern = '{"source":["shop"]}';
const unsupported = (operation: string) => new RequestError({ operation, kind: 'not-implemented' });
const refused = (operation: string, message: string) =>
  new RequestError({ operation, kind: 'other', code: 'ValidationException', message });

const { targetChoiceSource: actualTargetChoiceSource } =
  await vi.importActual<typeof import('../target-sources')>('../target-sources');

beforeEach(() => {
  vi.mocked(roleChoices).mockReturnValue({
    key: ['roles'],
    endpoint,
    operation: 'ListRoles',
    read: () => Promise.resolve({ items: [{ name: 'orders-router', arn: roleArn }] }),
    optionOf: (role) => ({ label: role.name, value: role.arn, description: role.arn }),
  });
  lookup.mockReset().mockResolvedValue(false);
  put.mockReset().mockResolvedValue(undefined);
  putTargets.mockReset().mockResolvedValue(undefined);
  vi.mocked(getEventBus)
    .mockReset()
    .mockImplementation((_endpoint, Name) => Promise.resolve({ kind: 'found', bus: { Name } }));
  vi.mocked(listEventBuses)
    .mockReset()
    .mockResolvedValue({ items: [{ Name: 'default' }, { Name: 'orders' }] });
  vi.mocked(getTargetQueueArn).mockReset().mockResolvedValue('arn:queue');
  vi.mocked(targetChoiceSource)
    .mockReset()
    .mockImplementation((kind, origin) =>
      kind === 'lambda'
        ? actualTargetChoiceSource(kind, origin)
        : {
            key: [kind],
            endpoint,
            operation: kind === 'sqs' ? 'ListQueues' : 'ListTopics',
            read: () =>
              Promise.resolve({
                items: [{ value: kind === 'sqs' ? queueUrl : topicArn, label: 'orders', description: 'Orders' }],
              }),
            optionOf: (resource) => resource,
          },
    );
});

afterEach(() => vi.restoreAllMocks());

function waitForRender<T>(assertion: () => T) {
  // Cloudscape's scoped selectors temporarily change attributes as they query.
  return waitFor(assertion, { mutationObserverOptions: { childList: true, characterData: true, subtree: true } });
}

function open(search = '') {
  const handOver = vi.fn<PageFlash['handOver']>();
  const client = new QueryClient();
  function Area() {
    const root = useRef<HTMLDivElement>(null);
    const { pathname, search } = useLocation();
    const flash = useAreaFlash(pathname, pathname === createPath ? 0 : 1, true);
    return (
      <AreaRootContext.Provider value={root}>
        <div ref={root}>
          <div data-testid="address">
            {pathname}
            {search}
          </div>
          <FlashAnnouncer announcement={flash.announcement} />
          {flash.shown !== null && (
            <AreaFlash result={flash.shown} onDismiss={flash.dismiss} onAnnounce={flash.announce} />
          )}
          <PageFlashContext.Provider
            value={{
              show: flash.pageFlash.show,
              handOver: (...args) => {
                handOver(...args);
                flash.pageFlash.handOver(...args);
              },
            }}
          >
            {pathname === createPath && (
              <CreateRulePage connection={{ engineOrigin: endpoint, result: undefined }} params={{}} />
            )}
          </PageFlashContext.Provider>
        </div>
      </AreaRootContext.Provider>
    );
  }
  const { container } = render(
    <MemoryRouter initialEntries={[createPath + search]}>
      <QueryClientProvider client={client}>
        <Area />
      </QueryClientProvider>
    </MemoryRouter>,
  );
  const dom = createWrapper(container);
  const settingsFields = () => dom.findAllContainers()[0]?.findContent().findAllFormFields() ?? [];
  const triggerFields = () => dom.findAllContainers()[1]?.findContent().findAllFormFields() ?? [];
  const targets = () => dom.findAllContainers()[2];
  const targetRows = () => targets()?.findContent().findAll('[data-testid="create-rule-target-row"]') ?? [];
  const targetFields = (index = 0) => targetRows()[index]?.findAllFormFields() ?? [];
  const fieldSlots = {
    bus: [() => settingsFields()[0], 'Event bus'],
    name: [() => settingsFields()[1], 'Rule name'],
    description: [() => settingsFields()[2], 'Description - optional'],
    role: [() => settingsFields()[4], 'Role'],
    trigger: [() => triggerFields()[0], 'What starts the rule'],
    pattern: [() => triggerFields()[1], 'Event pattern'],
    rate: [() => triggerFields()[2], 'Rate'],
    cron: [() => triggerFields()[2], 'Cron expression'],
    targetId: [(row: number) => targetFields(row)[0], 'Target ID'],
    targetKind: [(row: number) => targetFields(row)[1], 'Target kind'],
    topic: [(row: number) => targetFields(row)[2], 'Topic'],
    queue: [(row: number) => targetFields(row)[2], 'Queue'],
    function: [(row: number) => targetFields(row)[2], 'Function'],
    targetInput: [(row: number) => targetFields(row)[3], 'What the target receives'],
    targetJson: [(row: number) => targetFields(row)[4], 'JSON text'],
  } as const;
  type FieldSlot = keyof typeof fieldSlots;

  function field(slot: FieldSlot, row = 0) {
    const [locate, label] = fieldSlots[slot];
    const wrapper = locate(row);
    expect(wrapper?.findLabel()?.getElement()).toHaveTextContent(label);
    return wrapper;
  }
  function textbox(slot: FieldSlot, row = 0) {
    const control = field(slot, row)?.findControl();
    const input =
      control?.findInput()?.findNativeInput().getElement() ??
      control?.findTextarea()?.findNativeTextarea().getElement();
    if (!input) throw new Error(`Expected an input for ${slot}`);
    expect(input).toHaveAccessibleName(fieldSlots[slot][1]);
    return input;
  }
  function enter(slot: FieldSlot, value: string, row = 0) {
    fireEvent.change(textbox(slot, row), { target: { value } });
  }
  function select(slot: FieldSlot, row = 0) {
    const found = field(slot, row)?.findControl()?.findSelect();
    if (!found) throw new Error(`Expected a select for ${slot}`);
    return found;
  }
  async function choose(slot: FieldSlot, value: string, row = 0) {
    const control = select(slot, row);
    act(() => control.openDropdown());
    await waitForRender(() => expect(control.findDropdown().findOptionByValue(value)).not.toBeNull());
    act(() => control.selectOptionByValue(value));
  }
  const formActions = () => dom.findForm()?.findActions()?.findAllButtons() ?? [];
  const submitButton = () => requireButton(formActions()[1]?.getElement(), 'Create rule');
  const submit = () => fireEvent.click(submitButton());
  const cancel = () => fireEvent.click(requireButton(formActions()[0]?.getElement(), 'Cancel'));
  const addTarget = () => requireButton(targets()?.findContent().findAllButtons().at(-1)?.getElement(), 'Add target');
  function removeTarget(index: number) {
    const action = targetRows()[index]?.findHeader()?.findActions()?.findButton();
    fireEvent.click(requireButton(action?.getElement(), `Remove target ${index + 1}`));
  }
  function radio(value: string) {
    for (const group of dom.findAllRadioGroups()) {
      const input = group.findInputByValue(value);
      if (input) return input.getElement();
    }
    throw new Error(`Expected a radio option for ${value}`);
  }
  function fill() {
    enter('name', 'route');
    enter('description', 'Routes orders');
    enter('pattern', pattern);
  }
  const fixture = dom.find('[data-testid="address"]');
  const announcer = dom.find('.aws-area-flash-announcer');
  return {
    dom,
    handOver,
    select,
    choose,
    field,
    triggerFields,
    targets,
    targetRows,
    textbox,
    enter,
    submit,
    submitButton,
    cancel,
    addTarget,
    removeTarget,
    radio,
    fill,
    fixture,
    announcer,
  };
}

function requireButton(button: HTMLButtonElement | undefined, name: string) {
  if (!button) throw new Error(`Expected a button named ${name}`);
  expect(button).toHaveAccessibleName(name);
  return button;
}

function expectUnsent() {
  expect(lookup).not.toHaveBeenCalled();
  expect(put).not.toHaveBeenCalled();
  expect(putTargets).not.toHaveBeenCalled();
}

async function addTopic(page: ReturnType<typeof open>, id: string, index = 0) {
  fireEvent.click(page.addTarget());
  page.enter('targetId', id, index);
  await page.choose('targetKind', 'sns', index);
  await page.choose('topic', topicArn, index);
}

it('opens with the bus from the address, a pattern, an enabled state and no target row', async () => {
  const page = open('?bus=orders');
  await waitForRender(() => expect(page.select('bus').findTrigger().getElement()).toHaveTextContent(/^orders$/));
  expect(getEventBus).toHaveBeenCalledWith(endpoint, 'orders', expect.any(AbortSignal));
  expect(page.radio('pattern')).toBeChecked();
  expect(page.radio('ENABLED')).toBeChecked();
  expect(page.textbox('name')).toHaveAccessibleDescription(
    '1 to 64 characters. Use letters, digits, periods, hyphens and underscores.',
  );
  expect(page.textbox('description')).toBeVisible();
  expect(page.targets()?.findHeader()?.findHeader()?.findHeadingText().getElement()).toHaveTextContent(
    /^Targets - optional$/,
  );
  expect(page.textbox('pattern')).toHaveValue('');
  expect(page.textbox('pattern')).toHaveAccessibleDescription(
    expect.stringContaining(
      'List the source values you want to match in an array, such as {"source":["shop.checkout"]}',
    ),
  );
  expect(page.textbox('pattern')).toHaveAccessibleDescription(expect.stringContaining('up to 2048 characters'));
  expect(page.targetRows()).toHaveLength(0);
  for (const [value, description] of [
    ['pattern', 'Runs for each event on the bus that matches the pattern.'],
    [
      'schedule',
      'Runs at a fixed rate or at the times of a cron expression. The emulator accepts a schedule only on the default event bus.',
    ],
    [
      'ENABLED',
      "Matching events are routed to the rule's targets. A target receives them only if it allows EventBridge to deliver.",
    ],
    ['DISABLED', 'The rule is kept and routes nothing until it is enabled.'],
  ] as const) {
    expect(page.radio(value)).toHaveAccessibleDescription(description);
  }
});

it('offers both schedule kinds on default and returns to a pattern on another bus', async () => {
  const page = open();
  expect(page.select('bus').findTrigger().getElement()).toHaveTextContent(/^default$/);
  expect(page.radio('schedule')).toBeEnabled();
  const trigger = page.field('trigger');
  const restriction = 'Schedules are available only on the default event bus.';
  expect(trigger?.findDescription()).toBeNull();
  fireEvent.click(page.radio('schedule'));
  expect(page.radio('rate')).toBeChecked();
  expect(page.radio('rate')).toHaveAccessibleDescription(
    'Runs again each time the number of minutes, hours or days has passed.',
  );
  expect(page.radio('cron')).toHaveAccessibleDescription(
    'Runs at the times a cron expression of six fields names, such as cron(0 12 * * ? *).',
  );
  expect(page.textbox('rate')).toHaveValue('1');
  fireEvent.click(page.radio('cron'));
  expect(page.textbox('cron')).toBeVisible();
  expect(page.triggerFields()).toHaveLength(3);
  await page.choose('bus', 'orders');
  expect(page.radio('schedule')).toBeDisabled();
  expect(trigger?.findDescription()?.getElement()).toHaveTextContent(restriction);
  expect(trigger?.findControl()?.findRadioGroup()?.getElement()).toHaveAccessibleDescription(restriction);
  expect(page.radio('pattern')).toBeChecked();
  expect(page.textbox('pattern')).toBeVisible();
  await page.choose('bus', 'default');
  expect(trigger?.findDescription()).toBeNull();
});

it('accepts up to five target rows and makes room when one is removed', () => {
  const page = open();
  for (let row = 0; row < 5; row += 1) {
    fireEvent.click(page.addTarget());
    expect(page.textbox('targetId', row)).toHaveFocus();
  }
  expect(page.targetRows()).toHaveLength(5);
  expect(page.addTarget()).toBeDisabled();
  expect(page.targets()?.findContent().findAllBoxes().at(-1)?.getElement()).toHaveTextContent(
    'A rule holds at most 5 targets.',
  );
  page.removeTarget(1);
  expect(page.targetRows()).toHaveLength(4);
  expect(page.addTarget()).toBeEnabled();
  fireEvent.click(page.addTarget());
  expect(page.textbox('targetId', 4)).toHaveFocus();
});

it('reads the name before creating a rule without targets and hands over success', async () => {
  let resolveLookup!: (taken: boolean) => void;
  lookup.mockReturnValueOnce(
    new Promise((resolve) => {
      resolveLookup = resolve;
    }),
  );
  const page = open();
  page.fill();
  page.submit();
  expect(lookup).toHaveBeenCalledExactlyOnceWith(endpoint, 'default', 'route', expect.any(AbortSignal));
  expect(put).not.toHaveBeenCalled();
  expect(putTargets).not.toHaveBeenCalled();
  await act(() => resolveLookup(false));
  expect(put).toHaveBeenCalledExactlyOnceWith(
    endpoint,
    {
      Name: 'route',
      EventBusName: 'default',
      Description: 'Routes orders',
      State: 'ENABLED',
      EventPattern: pattern,
    },
    expect.any(AbortSignal),
  );
  expect(putTargets).not.toHaveBeenCalled();
  expect(page.fixture?.getElement()).toHaveTextContent(rulePath);
  expect(page.handOver).toHaveBeenCalledOnce();
  expect(page.dom.findFlashbar()?.findItemsByType('success')[0]?.findContent()?.getElement()).toHaveTextContent(
    'Rule route created.',
  );
});

it('waits for PutRule, then writes both targets and hands over success', async () => {
  let resolvePut!: () => void;
  put.mockReturnValueOnce(
    new Promise((resolve) => {
      resolvePut = resolve;
    }),
  );
  const page = open();
  page.fill();
  await addTopic(page, 'first');
  await addTopic(page, 'second', 1);
  page.submit();
  await waitFor(() => expect(put).toHaveBeenCalledOnce());
  expect(putTargets).not.toHaveBeenCalled();
  await act(() => resolvePut());
  expect(putTargets).toHaveBeenCalledExactlyOnceWith(
    endpoint,
    'default',
    'route',
    [
      { Id: 'first', Arn: topicArn },
      { Id: 'second', Arn: topicArn },
    ],
    expect.any(AbortSignal),
  );
  expect(page.fixture?.getElement()).toHaveTextContent(rulePath);
  expect(page.dom.findFlashbar()?.findItemsByType('success')[0]?.findContent()?.getElement()).toHaveTextContent(
    'Rule route created.',
  );
});

it.each(['accepted', 'refused'])(
  'writes a function and topic after creating the rule when the function entry is %s',
  async (result) => {
    const lambda = vi.spyOn(LambdaClient.prototype, 'send').mockResolvedValueOnce({
      Functions: [{ FunctionArn: functionArn, FunctionName: 'orders' }],
    } as never);
    let finishRule!: () => void;
    put.mockReturnValueOnce(
      new Promise((resolve) => {
        finishRule = resolve;
      }),
    );
    if (result === 'refused') {
      putTargets.mockRejectedValueOnce(
        new PutTargetsError([{ TargetId: 'invoke', ErrorCode: 'Refused', ErrorMessage: 'Function target refused' }]),
      );
    }
    const page = open('?bus=orders');
    page.fill();
    fireEvent.click(page.addTarget());
    page.enter('targetId', 'invoke');
    await page.choose('targetKind', 'lambda');
    await page.choose('function', functionArn);
    await page.choose('targetInput', 'constant');
    page.enter('targetJson', '{"mode":"local"}');
    await addTopic(page, 'notify', 1);

    page.submit();
    await waitFor(() =>
      expect(put).toHaveBeenCalledExactlyOnceWith(
        endpoint,
        expect.objectContaining({ EventBusName: 'orders', Name: 'route' }),
        expect.any(AbortSignal),
      ),
    );
    expect(putTargets).not.toHaveBeenCalled();
    await act(() => finishRule());
    expect(putTargets).toHaveBeenCalledExactlyOnceWith(
      endpoint,
      'orders',
      'route',
      [
        { Id: 'invoke', Arn: functionArn, Input: '{"mode":"local"}' },
        { Id: 'notify', Arn: topicArn },
      ],
      expect.any(AbortSignal),
    );
    expect(lambda).toHaveBeenCalledExactlyOnceWith(expect.any(ListFunctionsCommand), {
      abortSignal: expect.any(AbortSignal),
    });
    expect(page.fixture?.getElement()).toHaveTextContent('/aws/events/rules/rule/orders/route');
    const flash = page.dom.findFlashbar();
    if (result === 'refused') {
      expect(flash?.findItemsByType('warning')[0]?.getElement()).toHaveTextContent('Function target refused');
    } else {
      expect(flash?.findItemsByType('success')[0]?.getElement()).toHaveTextContent('Rule route created.');
    }
  },
);

it('reports an existing name, focuses its field and sends no write', async () => {
  lookup.mockResolvedValueOnce(true);
  const page = open();
  page.fill();
  screen.getByRole('button', { name: 'Create rule' }).focus();
  page.submit();
  await waitForRender(() =>
    expect(page.field('name')?.findError()?.getElement()).toHaveTextContent(
      'A rule named route already exists on default. Creating it again would replace it.',
    ),
  );
  expect(page.textbox('name')).toHaveAccessibleDescription(/already exists on default/);
  expect(page.textbox('name')).toHaveFocus();
  expect(put).not.toHaveBeenCalled();
  expect(putTargets).not.toHaveBeenCalled();
  expect(page.handOver).not.toHaveBeenCalled();
});

it.each([
  ['DescribeRule', refused('DescribeRule', 'Read refused'), 'Read refused', false],
  ['PutRule', refused('PutRule', 'Pattern refused'), 'Pattern refused', false],
  ['PutRule', unsupported('PutRule'), 'Not implemented by the emulator', true],
  ['DescribeRule', unsupported('DescribeRule'), 'Not implemented by the emulator', false],
] as const)('keeps the form after a failure of %s (%s)', async (operation, error, reason, disables) => {
  const page = open();
  page.fill();
  await addTopic(page, 'first');
  if (operation === 'DescribeRule') lookup.mockRejectedValueOnce(error);
  else put.mockRejectedValueOnce(error);
  page.submit();
  await waitForRender(() => expect(page.dom.findAlert()?.getElement()).toHaveTextContent(operation));
  expect(page.dom.findAlert()?.getElement()).toHaveTextContent(reason);
  expect(page.textbox('name')).toHaveValue('route');
  expect(page.textbox('description')).toHaveValue('Routes orders');
  expect(page.textbox('pattern')).toHaveValue(pattern);
  expect(page.textbox('targetId')).toHaveValue('first');
  expect(page.select('topic').findTrigger().getElement()).toHaveTextContent(/^orders$/);
  expect(page.fixture?.getElement()).toHaveTextContent(createPath);
  if (disables) expect(page.submitButton()).toBeDisabled();
  else expect(page.submitButton()).toBeEnabled();
  if (operation === 'DescribeRule') expect(put).not.toHaveBeenCalled();
  expect(putTargets).not.toHaveBeenCalled();
  expect(page.handOver).not.toHaveBeenCalled();
  expect(page.dom.findFlashbar()).toBeNull();
});

it.each([
  [refused('PutTargets', 'Targets refused'), 'Targets refused'],
  [new PutTargetsError([{ ErrorCode: 'Refused', ErrorMessage: 'Entry refused', TargetId: 'first' }]), 'Entry refused'],
  [unsupported('PutTargets'), 'Not implemented by the emulator'],
] as const)('hands over a warning after a refused target write (%s)', async (error, reason) => {
  const page = open();
  page.fill();
  await addTopic(page, 'first');
  putTargets.mockRejectedValueOnce(error);
  page.submit();
  const warning = 'Rule route created, but its targets were not added.';
  const flashContent = () => page.dom.findFlashbar()?.findItemsByType('warning')[0]?.findContent()?.getElement();
  await waitForRender(() => expect(flashContent()).toHaveTextContent(warning));
  expect(page.handOver).toHaveBeenCalledOnce();
  const [to, , note] = page.handOver.mock.calls[0] ?? [];
  expect(to).toBe(rulePath);
  expect(page.fixture?.getElement()).toHaveTextContent(new RegExp(`^${rulePath}$`));
  expect(flashContent()).toHaveTextContent('PutTargets');
  expect(flashContent()).toHaveTextContent(reason);
  const liveRegion = page.announcer?.getElement();
  expect(liveRegion).toHaveAttribute('role', 'status');
  expect(liveRegion).toHaveTextContent(`Warning ${warning}`);
  expect(liveRegion).toHaveTextContent('PutTargets');
  expect(liveRegion).toHaveTextContent(reason);
  expect(note).toEqual(
    error.failure.kind === 'not-implemented'
      ? { notImplemented: 'PutTargets', bus: 'default', rule: 'route' }
      : undefined,
  );
});

it('shows a 501 bus read at the field with Retry and sends no rule read or write', async () => {
  vi.mocked(getEventBus).mockRejectedValueOnce(unsupported('DescribeEventBus'));
  const page = open('?bus=orders');
  const busFailure = () => page.field('bus')?.findSecondaryControl();
  await waitForRender(() =>
    expect(busFailure()?.findStatusIndicator()?.getElement()).toHaveTextContent('Not implemented by the emulator'),
  );
  expect(busFailure()?.getElement()).toHaveTextContent(/for DescribeEventBus/);
  const retry = busFailure()?.findButton()?.getElement();
  expect(retry).toHaveAccessibleName('Retry');
  expect(retry).toBeEnabled();
  expect(page.select('bus').findTrigger().getElement()).toHaveTextContent('Choose an event bus');
  page.fill();
  page.submit();
  expectUnsent();
  if (retry) fireEvent.click(retry);
  await waitForRender(() => expect(page.select('bus').findTrigger().getElement()).toHaveTextContent(/^orders$/));
  expectUnsent();
});

it.each([
  ['?bus=missing', 'Event bus missing is not in your local emulator. Choose an event bus.'],
  ['?bus=arn%3Abus', 'Event bus arn:bus is not in your local emulator. Choose an event bus.'],
  ['?bus=', 'The address names no event bus. Choose an event bus.'],
])('validates an unresolved bus from %s and accepts a listed bus instead', async (search, message) => {
  vi.mocked(getEventBus).mockResolvedValueOnce({ kind: 'not-found' });
  const page = open(search);
  await waitForRender(() => expect(page.field('bus')?.findError()?.getElement()).toHaveTextContent(message));
  page.fill();
  page.submit();
  expect(page.select('bus').findTrigger().getElement()).toHaveFocus();
  expectUnsent();
  await page.choose('bus', 'orders');
  expect(page.field('bus')?.findError()).toBeNull();
  page.submit();
  await waitFor(() => expect(page.handOver).toHaveBeenCalledOnce());
  expect(lookup).toHaveBeenCalledWith(endpoint, 'orders', 'route', expect.any(AbortSignal));
});

it('focuses the first invalid field and sends no requests to create the rule', () => {
  const page = open();
  page.enter('name', 'invalid/name');
  page.enter('pattern', '[]');
  page.submit();
  expect(page.textbox('name')).toHaveFocus();
  expect(page.textbox('name')).toHaveAttribute('aria-invalid', 'true');
  expect(page.textbox('pattern')).toHaveAttribute('aria-invalid', 'true');
  expectUnsent();
});

it('focuses a queue with its ARN still outstanding and sends no requests to create the rule', async () => {
  vi.mocked(getTargetQueueArn).mockReturnValueOnce(new Promise(() => undefined));
  const page = open();
  page.fill();
  fireEvent.click(page.addTarget());
  page.enter('targetId', 'queue');
  await page.choose('targetKind', 'sqs');
  await page.choose('queue', queueUrl);
  page.submit();
  expect(page.field('queue')?.findError()?.getElement()).toHaveTextContent('The queue ARN must be read before saving.');
  expect(page.select('queue').findTrigger().getElement()).toHaveFocus();
  expectUnsent();
});

it('cancels an unchanged form directly to the chosen bus’s Rules', async () => {
  const page = open('?bus=orders');
  await waitForRender(() => expect(page.select('bus').findTrigger().getElement()).toHaveTextContent(/^orders$/));
  page.cancel();
  expect(page.fixture?.getElement()).toHaveTextContent(/^\/aws\/events\/rules\?bus=orders$/);
  expect(page.dom.findModal()).toBeNull();
  expectUnsent();
});

it.each(['field', 'choice', 'row', 'role', 'tag'] as const)('asks before discarding a changed %s', async (change) => {
  const page = open();
  if (change === 'field') page.enter('description', 'Routes orders');
  if (change === 'choice') fireEvent.click(page.radio('DISABLED'));
  if (change === 'row') fireEvent.click(page.addTarget());
  if (change === 'role') await page.choose('role', roleArn);
  if (change === 'tag') addTag('team', 'orders');
  page.cancel();
  async function answerDialog(index: number, name: string) {
    const button = await waitForRender(() => {
      const dialog = page.dom.findModal();
      expect(dialog?.findHeader().getElement()).toHaveTextContent('Discard what you entered?');
      const button = dialog?.findFooter()?.findAllButtons()[index]?.getElement();
      return requireButton(button, name);
    });
    fireEvent.click(button);
  }
  await answerDialog(0, 'Keep editing');
  if (change === 'field') expect(page.textbox('description')).toHaveValue('Routes orders');
  if (change === 'choice') expect(page.radio('DISABLED')).toBeChecked();
  if (change === 'row') expect(page.textbox('targetId')).toBeVisible();
  if (change === 'role') expect(page.select('role').findTrigger().getElement()).toHaveTextContent('orders-router');
  if (change === 'tag') expect(tagInput('Key', 0)).toHaveValue('team');
  page.cancel();
  await answerDialog(1, 'Discard');
  expect(page.fixture?.getElement()).toHaveTextContent(/^\/aws\/events\/rules\?bus=default$/);
  expectUnsent();
});

function addTag(key: string, value: string, row = 0) {
  fireEvent.click(screen.getByRole('button', { name: 'Add tag' }));
  fireEvent.change(tagInput('Key', row), { target: { value: key } });
  fireEvent.change(tagInput('Value', row), { target: { value } });
}

function tagInput(name: 'Key' | 'Value', row: number) {
  const input = screen.getAllByRole('textbox', { name })[row];
  if (!input) throw new Error(`Expected tag ${name} in row ${row + 1}`);
  return input;
}

it('writes the chosen role and ordered tags with the rule before writing its targets and handing over', async () => {
  const page = open();
  page.fill();
  await page.choose('role', roleArn);
  addTag('team', 'orders');
  addTag('stage', 'local', 1);
  await addTopic(page, 'first');
  put.mockImplementationOnce(async () => {
    expect(putTargets).not.toHaveBeenCalled();
    expect(page.handOver).not.toHaveBeenCalled();
  });
  page.submit();
  await waitFor(() => expect(page.handOver).toHaveBeenCalledOnce());
  expect(put).toHaveBeenCalledExactlyOnceWith(
    endpoint,
    {
      Name: 'route',
      EventBusName: 'default',
      Description: 'Routes orders',
      State: 'ENABLED',
      EventPattern: pattern,
      RoleArn: roleArn,
      Tags: [
        { Key: 'team', Value: 'orders' },
        { Key: 'stage', Value: 'local' },
      ],
    },
    expect.any(AbortSignal),
  );
  expect(putTargets).toHaveBeenCalledExactlyOnceWith(
    endpoint,
    'default',
    'route',
    [{ Id: 'first', Arn: topicArn }],
    expect.any(AbortSignal),
  );
  expect(put).toHaveBeenCalledBefore(putTargets);
  expect(putTargets).toHaveBeenCalledBefore(page.handOver);
  await waitFor(() => expect(page.fixture?.getElement()).toHaveTextContent(rulePath));
});

it.each([
  ['aws:team', '', 'Key', 'A tag key cannot start with aws:.'],
  ['a'.repeat(129), '', 'Key', 'Enter a key of 1 to 128 characters.'],
  ['team', 'v'.repeat(257), 'Value', 'Enter a value of up to 256 characters.'],
  ['stage', '', 'Key', 'Enter a unique tag key.'],
] as const)('focuses the invalid tag field for %s and sends nothing', (key, value, part, message) => {
  const page = open();
  page.fill();
  addTag('stage', 'local');
  addTag(key, value, 1);
  page.submit();
  expect(tagInput(part, 1)).toHaveFocus();
  expect(tagInput(part, 1)).toHaveAccessibleDescription(message);
  expectUnsent();
});

it('prevents adding a 51st tag and focuses the first invalid key on submit', () => {
  const page = open();
  page.fill();
  const add = screen.getByRole('button', { name: 'Add tag' });
  for (let row = 0; row < 50; row += 1) fireEvent.click(add);
  expect(add).toHaveAttribute('aria-disabled', 'true');
  fireEvent.click(add);
  expect(screen.getAllByRole('textbox', { name: 'Key' })).toHaveLength(50);
  expect(screen.getByText('You can add up to 50 tags.')).toBeVisible();
  page.submit();
  expect(tagInput('Key', 0)).toHaveFocus();
  expectUnsent();
});

it('leaves without asking if the added tag was removed', () => {
  const page = open();
  addTag('team', 'orders');
  fireEvent.click(screen.getByRole('button', { name: 'Remove tag team' }));
  page.cancel();
  expect(page.fixture?.getElement()).toHaveTextContent(/^\/aws\/events\/rules\?bus=default$/);
  expect(page.dom.findModal()).toBeNull();
  expectUnsent();
});
