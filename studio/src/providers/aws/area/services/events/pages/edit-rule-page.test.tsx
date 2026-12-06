import {
  DescribeRuleCommand,
  EventBridgeClient,
  ListTargetsByRuleCommand,
  PutRuleCommand,
  TestEventPatternCommand,
  type DescribeRuleResponse,
} from '@aws-sdk/client-eventbridge';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { MemoryRouter, useLocation } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { createAwsClient } from '../../../../../../lib/aws/client-factory';
import { AreaLayout } from '../../../area-layout';
import { roleChoices } from '../../../components/role-choices';
import { editRulePath, rulePath } from '../format';

vi.mock('../../../../../../lib/aws/client-factory', () => ({ createAwsClient: vi.fn() }));
vi.mock('../../../components/role-choices', async (original) => ({
  ...(await original<typeof import('../../../components/role-choices')>()),
  roleChoices: vi.fn(),
}));

const engineOrigin = 'http://127.0.0.1:8314';
const name = 'route';
const pattern = '{ "source": ["shop.checkout"] }';
const roleArn = 'arn:aws:iam::000000000000:role/orders-router';
const rule = {
  Name: name,
  Arn: 'arn:aws:events:us-east-1:000000000000:rule/route',
  Description: 'Routes orders',
  State: 'ENABLED',
  EventPattern: pattern,
  RoleArn: roleArn,
} satisfies DescribeRuleResponse;

const describe = vi.fn<(input: DescribeRuleCommand['input']) => Promise<DescribeRuleResponse>>();
const put = vi.fn<(input: PutRuleCommand['input']) => Promise<object>>();
const targets = vi.fn<() => Promise<object>>();
const testPattern = vi.fn<(input: TestEventPatternCommand['input']) => Promise<object>>();
const send = vi.fn(
  (command: DescribeRuleCommand | PutRuleCommand | ListTargetsByRuleCommand | TestEventPatternCommand) => {
    if (command instanceof DescribeRuleCommand) return describe(command.input);
    if (command instanceof PutRuleCommand) return put(command.input);
    if (command instanceof ListTargetsByRuleCommand) return targets();
    if (command instanceof TestEventPatternCommand) return testPattern(command.input);
    throw new Error('Unexpected EventBridge command');
  },
);

beforeEach(() => {
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
  }));
  send.mockClear();
  describe.mockReset().mockResolvedValue(rule);
  put.mockReset().mockResolvedValue({});
  targets.mockReset().mockResolvedValue({ Targets: [] });
  testPattern.mockReset().mockResolvedValue({ Result: true });
  const client = Object.assign(Object.create(EventBridgeClient.prototype) as EventBridgeClient, { send });
  vi.mocked(createAwsClient).mockReturnValue(client);
  vi.mocked(roleChoices).mockReturnValue({
    key: ['roles'],
    endpoint: engineOrigin,
    operation: 'ListRoles',
    read: () => Promise.resolve({ items: [{ name: 'orders-router', arn: roleArn }] }),
    optionOf: (role) => ({ label: role.name, value: role.arn, description: role.arn }),
  });
});

afterEach(() => vi.unstubAllGlobals());

const connection = {
  engineOrigin,
  result: {
    kind: 'connected',
    checkedAt: 1,
    emulator: { port: 9314, endpoint: 'https://127.0.0.1:9314' },
    target: 'test-emulator',
  } as const,
};

function open({ bus = 'default', showRulePage = false } = {}) {
  const client = new QueryClient();
  const initialPath = editRulePath(bus, name);

  function Frame() {
    const { pathname } = useLocation();
    const [last, setLast] = useState({ path: initialPath, visits: 0 });
    const visits = last.visits + Number(last.path !== pathname);
    if (last.path !== pathname) setLast({ path: pathname, visits });

    return (
      <>
        <output aria-label="Address">{pathname}</output>
        {(showRulePage || pathname === initialPath) && (
          <AreaLayout
            headerSelector="#test-header"
            connection={connection}
            routeChanges={visits}
            targetGeneration={0}
            onPageTitle={() => {}}
            onContentTarget={() => {}}
          />
        )}
      </>
    );
  }

  const { container } = render(
    <MemoryRouter initialEntries={[initialPath]}>
      <QueryClientProvider client={client}>
        <Frame />
      </QueryClientProvider>
    </MemoryRouter>,
  );
  const dom = createWrapper(container);
  const field = (label: string) => {
    const found = dom.findAllFormFields().find((field) => field.findLabel()?.getElement().textContent === label);
    if (!found) throw new Error(`Expected form field ${label}`);
    return found;
  };
  return {
    client,
    field,
    textbox(label: string) {
      const control = field(label).findControl();
      const input =
        control?.findTextarea()?.findNativeTextarea().getElement() ??
        control?.findInput()?.findNativeInput().getElement();
      if (!input) throw new Error(`Expected textbox for ${label}`);
      return input;
    },
  };
}

async function opened(options?: Parameters<typeof open>[0]) {
  const page = open(options);
  await screen.findByRole('button', { name: 'Save' });
  return page;
}

function button(name: string) {
  return screen.getByRole('button', { name });
}

function savedNotice(_text: string, element: Element | null) {
  return element?.getAttribute('data-flash-text') === '' && element.textContent === 'Rule route saved.';
}

function radio(name: string) {
  return screen.getByRole('radio', { name });
}

function change(input: HTMLInputElement | HTMLTextAreaElement, value: string) {
  fireEvent.change(input, { target: { value } });
}

function deferred<T>() {
  let finish: (value: T) => void = () => {
    throw new Error('The request has not started');
  };
  const promise = new Promise<T>((resolve) => (finish = resolve));
  return { promise, finish };
}

function refusal(name: string, message: string, httpStatusCode = 400) {
  return { name, message, $fault: 'client', $metadata: { httpStatusCode } };
}

it('loads the requested rule and starts its editable fields from the stored values', async () => {
  const pending = deferred<DescribeRuleResponse>();
  describe.mockReturnValueOnce(pending.promise);
  const page = open({ bus: 'orders' });
  expect(screen.getByText('Loading rule')).toBeVisible();
  expect(describe).toHaveBeenCalledExactlyOnceWith({ EventBusName: 'orders', Name: name });

  await act(() => pending.finish(rule));
  await screen.findByRole('button', { name: 'Save' });
  expect(screen.getByRole('heading', { level: 1, name: 'Edit rule route' })).toBeVisible();
  expect(screen.getByText('These rules are in your local emulator', { exact: false })).toBeVisible();
  expect(screen.getByText('Rule name').parentElement).toHaveTextContent('route');
  expect(screen.getByRole('link', { name: 'orders' })).toHaveAttribute('href', '/aws/events/event-buses/bus/orders');
  expect(page.textbox('Description')).toHaveValue(rule.Description);
  expect(page.textbox('Event pattern')).toHaveValue(pattern);
  expect(within(page.field('Role').getElement()).getByRole('button')).toHaveTextContent(roleArn);
  expect(radio('Schedule')).toBeDisabled();
  expect(screen.getByText('Schedules are available only on the default event bus.')).toBeVisible();
});

it('starts a fixed-rate rule in Schedule with its amount and unit, and no role or tester', async () => {
  describe.mockResolvedValueOnce({ ScheduleExpression: 'rate(5 minutes)' });
  const page = await opened();
  expect(radio('Schedule')).toBeChecked();
  expect(radio('Fixed rate')).toBeChecked();
  expect(page.textbox('Rate')).toHaveValue('5');
  expect(radio('Minutes')).toBeChecked();
  expect(page.field('Role').getElement()).toHaveTextContent('None');
  expect(screen.queryByRole('button', { name: 'Test' })).toBeNull();
});

it.each([false, true])('starts a cron rule with its stored expression (also has a pattern: %s)', async (both) => {
  const cron = 'cron(0 12 * * ? *)';
  describe.mockResolvedValueOnce({ ScheduleExpression: cron, EventPattern: both ? pattern : undefined });
  const page = await opened();
  expect(radio(both ? 'Event pattern and schedule' : 'Schedule')).toBeChecked();
  expect(radio('Cron expression')).toBeChecked();
  expect(page.textbox('Cron expression')).toHaveValue(cron);
  if (both) {
    expect(page.textbox('Event pattern')).toHaveValue(pattern);
    fireEvent.click(radio('Schedule'));
    fireEvent.click(radio('Event pattern and schedule'));
    expect(radio('Event pattern and schedule')).toBeChecked();
    expect(page.textbox('Cron expression')).toHaveValue(cron);
    expect(page.textbox('Event pattern')).toHaveValue(pattern);
  }
});

it('shows the missing rule and the emulator message with a way to Rules', async () => {
  describe.mockRejectedValueOnce(refusal('ResourceNotFoundException', 'Rule route does not exist.'));
  open();
  expect(await screen.findByText('Rule not found')).toBeVisible();
  expect(screen.getByText('Rule route does not exist.')).toBeVisible();
  expect(screen.getByRole('link', { name: 'Go to Rules' })).toHaveAttribute('href', '/aws/events/rules');
});

it('shows a failed read and reads again when asked to try again', async () => {
  describe.mockRejectedValueOnce(refusal('InternalException', 'Read refused'));
  open();
  expect(await screen.findByText('The rule could not be read')).toBeVisible();
  expect(screen.getByText(/Read refused/)).toBeVisible();
  fireEvent.click(button('Try again'));
  expect(await screen.findByRole('button', { name: 'Save' })).toBeVisible();
  expect(describe).toHaveBeenCalledTimes(2);
});

it('names DescribeRule when the initial read is unimplemented', async () => {
  describe.mockRejectedValueOnce(refusal('NotImplemented', '', 501));
  open();
  expect(await screen.findByText('Not implemented by the emulator')).toBeVisible();
  expect(screen.getByText(/501 Not Implemented for DescribeRule/)).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
});

it('keeps entered values when a later read returns different values', async () => {
  const page = await opened();
  change(page.textbox('Description'), 'Local edits');
  describe.mockResolvedValueOnce({ ...rule, Description: 'Changed elsewhere' });
  await act(() => page.client.refetchQueries({ queryKey: ['events', 'rule'] }));
  expect(describe).toHaveBeenCalledTimes(2);
  expect(page.textbox('Description')).toHaveValue('Local edits');
});

it('shows and focuses a failing field without sending a request', async () => {
  const page = await opened();
  const input = page.textbox('Event pattern');
  change(input, '[]');
  fireEvent.click(button('Save'));
  expect(page.field('Event pattern').findError()?.getElement()).toHaveTextContent(
    'Enter a JSON object of up to 2048 characters.',
  );
  expect(input).toHaveFocus();
  expect(send.mock.calls.map(([command]) => command.constructor)).toEqual([DescribeRuleCommand]);
});

it.each(['Save', 'Cancel'])(
  'leaves an unchanged form through %s without reading or writing from it again',
  async (action) => {
    await opened();
    fireEvent.click(button(action));
    expect(screen.getByLabelText('Address')).toHaveTextContent(rulePath('default', name));
    expect(send.mock.calls.map(([command]) => command.constructor)).toEqual([DescribeRuleCommand]);
    expect(screen.queryByRole('dialog')).toBeNull();
  },
);

it('reads again and saves the whole rule, keeping focus while Save is unavailable', async () => {
  const read = deferred<DescribeRuleResponse>();
  const write = deferred<object>();
  describe.mockResolvedValueOnce(rule).mockReturnValueOnce(read.promise);
  put.mockReturnValueOnce(write.promise);
  const page = await opened({ showRulePage: true });
  change(page.textbox('Description'), 'Updated orders');
  const save = button('Save');
  act(() => save.focus());
  fireEvent.click(save);
  expect(save).toHaveFocus();
  expect(save).toHaveAttribute('aria-disabled', 'true');
  expect(page.textbox('Description')).toHaveAttribute('readonly');
  fireEvent.click(save);
  expect(describe).toHaveBeenCalledTimes(2);
  expect(put).not.toHaveBeenCalled();

  await act(() => read.finish({ ...rule, State: 'ENABLED_WITH_ALL_CLOUDTRAIL_MANAGEMENT_EVENTS' }));
  expect(put).toHaveBeenCalledExactlyOnceWith({
    Name: name,
    EventBusName: 'default',
    State: 'ENABLED_WITH_ALL_CLOUDTRAIL_MANAGEMENT_EVENTS',
    Description: 'Updated orders',
    EventPattern: pattern,
    RoleArn: roleArn,
  });
  expect(save).toHaveFocus();
  expect(send.mock.calls.map(([command]) => command.constructor)).toEqual([
    DescribeRuleCommand,
    DescribeRuleCommand,
    PutRuleCommand,
  ]);

  await act(() => write.finish({}));
  expect(screen.getByLabelText('Address')).toHaveTextContent(rulePath('default', name));
  expect(await screen.findByRole('heading', { level: 1, name })).toBeVisible();
  expect(await screen.findByText(savedNotice)).toHaveTextContent('Rule route saved.');
});

it('keeps the handed-over success when targets finish before an outstanding rule read', async () => {
  const targetRead = deferred<object>();
  const ruleRead = deferred<DescribeRuleResponse>();
  targets.mockReturnValueOnce(targetRead.promise);
  const page = await opened({ showRulePage: true });
  change(page.textbox('Description'), 'Updated orders');
  fireEvent.click(button('Save'));
  await waitFor(() => expect(targets).toHaveBeenCalledOnce());

  describe.mockReturnValueOnce(ruleRead.promise);
  let refetch: Promise<void> | undefined;
  act(() => {
    refetch = page.client.refetchQueries({ queryKey: ['events', 'rule'] });
  });
  expect(describe).toHaveBeenCalledTimes(4);
  await act(() => targetRead.finish({ Targets: [] }));
  expect(await screen.findByText('No targets')).toBeVisible();
  expect(screen.getByText(savedNotice)).toHaveTextContent('Rule route saved.');
  await act(async () => {
    ruleRead.finish(rule);
    await refetch;
  });
  expect(screen.getByText(savedNotice)).toHaveTextContent('Rule route saved.');
});

it('keeps the entered values and sends no PutRule when the rule is gone at save time', async () => {
  describe.mockResolvedValueOnce(rule).mockRejectedValueOnce(refusal('ResourceNotFoundException', 'Rule is gone.'));
  const page = await opened();
  change(page.textbox('Description'), 'Keep these edits');
  fireEvent.click(button('Save'));
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Rule route is no longer in your local emulator. Saving would create it again, so nothing was saved.',
  );
  expect(page.textbox('Description')).toHaveValue('Keep these edits');
  expect(put).not.toHaveBeenCalled();
});

it.each([
  ['InvalidEventPatternException', 'Event pattern'],
  ['ValidationException', 'Cron expression'],
])('places %s with its operation and reason at %s and focuses the field', async (code, label) => {
  if (label === 'Cron expression') {
    describe.mockResolvedValue({ ScheduleExpression: 'cron(0 12 * * ? *)' });
  }
  put.mockRejectedValueOnce(refusal(code, 'Emulator refused the value'));
  const page = await opened();
  change(page.textbox('Description'), 'Edited');
  fireEvent.click(button('Save'));
  const error = `PutRule failed. ${code}: Emulator refused the value`;
  await screen.findByText(error);
  expect(page.field(label).findError()?.getElement()).toHaveTextContent(error);
  expect(page.textbox(label)).toHaveFocus();
});

it('shows another PutRule refusal at the form error place', async () => {
  put.mockRejectedValueOnce(refusal('InternalException', 'Write refused'));
  const page = await opened();
  change(page.textbox('Description'), 'Edited');
  fireEvent.click(button('Save'));
  expect(await screen.findByRole('alert')).toHaveTextContent(/PutRule failed.*InternalException: Write refused/);
});

it.each(['PutRule', 'DescribeRule'])(
  'makes Save unavailable with the reason when %s answers 501',
  async (operation) => {
    const unimplemented = refusal('NotImplemented', '', 501);
    if (operation === 'DescribeRule') describe.mockResolvedValueOnce(rule).mockRejectedValueOnce(unimplemented);
    else put.mockRejectedValueOnce(unimplemented);
    const page = await opened();
    change(page.textbox('Description'), 'Edited');
    fireEvent.click(button('Save'));
    expect(await screen.findByRole('alert')).toHaveTextContent(`501 Not Implemented for ${operation}`);
    expect(button('Save')).toBeDisabled();
  },
);

it('tests the form pattern in its container and shows a refusal until the pattern changes', async () => {
  const page = await opened();
  const input = page.textbox('Event pattern');
  const entered = '{"source":["orders"]}';
  change(input, entered);
  testPattern.mockRejectedValueOnce(refusal('InvalidEventPatternException', 'Test refused the pattern'));
  const patternContainer = createWrapper(input).findClosestContainer()?.getElement();
  if (!patternContainer) throw new Error('Expected the pattern container');
  expect(within(patternContainer).getByRole('heading', { level: 3, name: 'Test pattern' })).toBeVisible();
  const test = within(patternContainer).getByRole('button', { name: 'Test' });
  act(() => test.focus());
  fireEvent.click(test);

  expect(testPattern).toHaveBeenCalledExactlyOnceWith({ EventPattern: entered, Event: page.textbox('Event').value });
  await screen.findByText(/Test refused the pattern/);
  expect(page.field('Event pattern').findError()?.getElement()).toHaveTextContent('Test refused the pattern');
  expect(input).toHaveFocus();
  change(page.textbox('Description'), 'Edited');
  expect(page.field('Event pattern').findError()?.getElement()).toHaveTextContent('Test refused the pattern');
  change(input, pattern);
  expect(page.field('Event pattern').findError()).toBeNull();
  fireEvent.click(radio('Schedule'));
  expect(screen.queryByRole('heading', { name: 'Test pattern' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Test' })).toBeNull();
  expect(put).not.toHaveBeenCalled();
});

it('asks before discarding changes and keeps the edits when asked', async () => {
  const page = await opened();
  const description = page.textbox('Description');
  change(description, 'Keep these edits');
  fireEvent.click(button('Cancel'));
  expect(await screen.findByRole('dialog', { name: 'Discard what you entered?' })).toBeVisible();
  fireEvent.click(button('Keep editing'));
  expect(description).toHaveValue('Keep these edits');
  expect(screen.queryByRole('dialog')).toBeNull();
  fireEvent.click(button('Cancel'));
  const dialog = await screen.findByRole('dialog', { name: 'Discard what you entered?' });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Discard' }));
  expect(screen.getByLabelText('Address')).toHaveTextContent(rulePath('default', name));
  expect(send.mock.calls.map(([command]) => command.constructor)).toEqual([DescribeRuleCommand]);
});
