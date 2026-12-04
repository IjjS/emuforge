import Flashbar from '@cloudscape-design/components/flashbar';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useRef, useState } from 'react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { engineEndpoint } from '../../../../../../lib/aws/client-factory';
import { AreaRootContext } from '../../../area-root';
import type { AreaConnection } from '../../../components/emulator-line';
import { PageFlashContext, type FlashResult } from '../../../components/page-flash';
import { useEventSources } from '../event-source-queries';
import { EventSourcesTab, type EventSourceDraft } from './event-sources-tab';

const SOURCE_ARN = 'arn:aws:sqs:us-east-1:000000000000:orders';
const OTHER_SOURCE_ARN = 'arn:aws:kinesis:us-east-1:000000000000:stream/other';
const ROLE_HINT = 'Check the function execution role’s permissions for this source.';
const TABLE_ARN = 'arn:aws:dynamodb:us-east-1:000000000000:table/probe/stream/2026-11-22T16:43:19.257';
const STREAM_ARN = 'arn:aws:kinesis:us-east-1:000000000000:stream/probe';
const FIFO_ARN = 'arn:aws:sqs:us-east-1:000000000000:another.fifo';
const MAPPING = { UUID: 'mapping-id', EventSourceArn: SOURCE_ARN, State: 'Enabled' };
const PATH = '/2015-03-31/event-source-mappings';
const calls: { method: string; path: string; body: unknown }[] = [];
let endpoint: string;
let nextPort = 9600;
let list: () => Response;
let write: (method: string) => Response | Promise<Response>;
let choices: (operation: string, body: unknown) => Response | Promise<Response>;

function choiceAnswer(operation: string, body: unknown) {
  switch (operation) {
    case 'ListQueues':
      return Response.json({
        QueueUrls: ['https://127.0.0.1:9335/000000000000/orders', 'https://127.0.0.1:9335/000000000000/another.fifo'],
      });
    case 'GetQueueAttributes': {
      const name = (body as { QueueUrl: string }).QueueUrl.split('/').at(-1);
      return Response.json({ Attributes: { QueueArn: name === 'orders' ? SOURCE_ARN : FIFO_ARN } });
    }
    case 'ListTables':
      return Response.json({ TableNames: ['probe'] });
    case 'DescribeTable':
      return Response.json({ Table: { StreamSpecification: { StreamEnabled: true }, LatestStreamArn: TABLE_ARN } });
    case 'ListStreams':
      return Response.json({ StreamSummaries: [{ StreamName: 'probe', StreamARN: STREAM_ARN }] });
    default:
      throw new Error(`Unexpected operation ${operation}`);
  }
}

function holdWrite() {
  let respond!: (answer: Response) => void;
  const pending = new Promise<Response>((resolve) => {
    respond = resolve;
  });
  write = () => pending;
  return respond;
}

function refusal(message: string, status = 400, code = 'InvalidParameterValueException') {
  return Response.json({ message }, { status, headers: { 'x-amzn-errortype': code } });
}

function mappings(...items: object[]) {
  return Response.json({ EventSourceMappings: items });
}

beforeEach(() => {
  calls.length = 0;
  endpoint = engineEndpoint(++nextPort);
  list = () => mappings(MAPPING);
  choices = choiceAnswer;
  write = () => refusal('The mapping request was refused.');
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = input instanceof Request ? input : new Request(String(input), init);
    const url = new URL(request.url);
    if (url.pathname === '/__emuforge/session') {
      return Response.json({ token: 'event-source-test-session' });
    }
    const body = request.body === null ? undefined : await request.json();
    const operation = request.headers.get('x-amz-target')?.split('.').at(-1);
    if (operation !== undefined) return choices(operation, body);
    calls.push({ method: request.method, path: url.pathname, body });
    return request.method === 'GET' ? list() : write(request.method);
  });
});

afterEach(() => vi.unstubAllGlobals());

function Page({
  onCreateDraftChange,
}: {
  onCreateDraftChange: ((draft: EventSourceDraft | undefined) => void) | undefined;
}) {
  const root = useRef<HTMLDivElement>(null);
  const [messages, show] = useState<FlashResult>();
  const [createDraft, setCreateDraft] = useState<EventSourceDraft>();
  const connection: AreaConnection = { engineOrigin: endpoint, result: undefined };
  const sources = useEventSources({ endpoint, name: 'orders', scope: 'test-scope', active: true });
  return (
    <AreaRootContext.Provider value={root}>
      <PageFlashContext.Provider value={{ show, handOver: () => undefined }}>
        <div ref={root}>
          <div style={{ position: 'sticky' }}>
            <nav aria-label="Breadcrumbs" />
          </div>
          <Flashbar items={messages ?? []} />
          <EventSourcesTab
            name="orders"
            sources={sources}
            connection={connection}
            ready
            createDraft={createDraft}
            onCreateDraftChange={(draft) => {
              setCreateDraft(draft);
              onCreateDraftChange?.(draft);
            }}
          />
        </div>
      </PageFlashContext.Provider>
    </AreaRootContext.Provider>
  );
}

function open(onCreateDraftChange?: (draft: EventSourceDraft | undefined) => void) {
  const client = new QueryClient();
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <Page onCreateDraftChange={onCreateDraftChange} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const wrapper = createWrapper(document.body);
const actionIndex = { Refresh: 0, Disable: 1, Enable: 1, Delete: 2, 'Add event source': 3 };

function required<T>(value: T | null | undefined): T {
  if (value == null) {
    throw new Error('Expected the Cloudscape element');
  }
  return value;
}

function button(name: keyof typeof actionIndex) {
  const actions = wrapper.findTable()?.findHeaderSlot()?.findHeader()?.findActions();
  const element = required(actions?.findAllButtons()[actionIndex[name]]).getElement();
  expect(element).toHaveAccessibleName(name);
  return element;
}

function refresh() {
  return button('Refresh');
}

function row(index = 0) {
  return required(wrapper.findTable()?.findRows()[index]);
}

function emptyList() {
  return wrapper.findTable()?.findEmptySlot()?.getElement();
}

function flash() {
  return required(wrapper.findFlashbar()?.findItems()[0]);
}

function flashContent() {
  return flash().findContent()?.getElement();
}

async function select() {
  const radio = await waitFor(() =>
    required(wrapper.findTable()?.findRowSelectionArea(1)?.find('input[type="radio"]')).getElement(),
  );
  expect(radio.getAttribute('aria-label')).toContain(SOURCE_ARN);
  fireEvent.click(radio);
  return radio;
}

async function openDialog(name: 'Add event source' | 'Delete', title: string = name) {
  const opener = button(name);
  opener.focus();
  fireEvent.click(opener);
  const dialog = await waitFor(() => required(wrapper.findModal()));
  expect(dialog.findHeader().getElement()).toHaveTextContent(title);
  return dialog;
}

function fieldOf(dialog: Awaited<ReturnType<typeof openDialog>>, label: string) {
  return required(
    dialog
      .findContent()
      .findAllFormFields()
      .find((field) => field.findLabel()?.getElement().textContent === label),
  );
}

function selectOf(dialog: Awaited<ReturnType<typeof openDialog>>, label: string) {
  return required(fieldOf(dialog, label).findControl()?.findSelect());
}

function chooseType(dialog: Awaited<ReturnType<typeof openDialog>>, type: string) {
  const select = selectOf(dialog, 'Source type');
  select.openDropdown();
  select.selectOptionByValue(type);
}

async function add(arn?: string) {
  if (arn === SOURCE_ARN) list = () => mappings();
  const dialog = await openDialog('Add event source');
  if (arn !== undefined) {
    const [, , service] = arn.split(':');
    chooseType(dialog, service ?? '');
    const select = selectOf(dialog, service === 'sqs' ? 'Queue' : service === 'dynamodb' ? 'Table' : 'Stream');
    select.openDropdown();
    await waitFor(() => required(select.findDropdown().findOptionByValue(arn)));
    select.selectOptionByValue(arn);
  }
  const submitButton = required(dialog.findFooter()?.findAllButtons()[1]).getElement();
  expect(submitButton).toHaveAccessibleName('Add event source');
  return { dialog, submitButton, submit: () => fireEvent.click(submitButton) };
}

async function confirmDelete() {
  await select();
  const dialog = await openDialog('Delete', 'Delete event source mapping?');
  const buttons = required(dialog.findFooter()).findAllButtons();
  const cancel = required(buttons[0]).getElement();
  const confirm = required(buttons[1]).getElement();
  expect(cancel).toHaveAccessibleName('Cancel');
  expect(confirm).toHaveAccessibleName('Delete');
  return { cancel, confirm };
}

it('U1: shows an absent result and preserves a reported result in its own row', async () => {
  list = () =>
    mappings(MAPPING, {
      UUID: 'other-id',
      EventSourceArn: OTHER_SOURCE_ARN,
      State: 'Enabled',
      LastProcessingResult: 'No records processed',
    });
  open();
  const first = await waitFor(() => row().getElement());
  const second = row(1).getElement();
  expect(first).toBeVisible();
  expect(first).toHaveTextContent(SOURCE_ARN);
  expect(first).toHaveTextContent('Not reported');
  expect(second).toBeVisible();
  expect(second).toHaveTextContent(OTHER_SOURCE_ARN);
  expect(second).toHaveTextContent('No records processed');
});

it('keeps the full ARN, selection, state and processing result together in a narrow row', async () => {
  vi.stubGlobal('matchMedia', () => ({
    matches: true,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  const writeText = vi.fn<(value: string) => Promise<void>>().mockResolvedValue(undefined);
  vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
  list = () => mappings({ ...MAPPING, LastProcessingResult: 'No records processed' });
  open();

  const mapping = await waitFor(() => row());
  expect(mapping.getElement()).toHaveTextContent(SOURCE_ARN);
  const pairs = required(mapping.findKeyValuePairs()).findItems();
  const state = required(pairs[0]);
  const result = required(pairs[1]);
  expect(state.findLabel()?.getElement()).toHaveTextContent('State');
  expect(state.findValue()?.getElement()).toHaveTextContent('Enabled');
  expect(result.findLabel()?.getElement()).toHaveTextContent('Last processing result');
  expect(result.findValue()?.getElement()).toHaveTextContent('No records processed');
  const copy = required(mapping.findCopyToClipboard()).findCopyButton().getElement();
  expect(copy).toHaveAccessibleName('Copy Source ARN');
  fireEvent.click(copy);
  await waitFor(() => expect(writeText).toHaveBeenCalledExactlyOnceWith(SOURCE_ARN));

  expect(await select()).toBeChecked();
  expect(button('Disable')).toBeEnabled();
});

it('U2: shows a list refusal and refreshes successfully', async () => {
  list = () => refusal('The list could not be read.');
  open();
  await waitFor(() => expect(emptyList()).toHaveTextContent('The list could not be read.'));
  expect(refresh()).toBeEnabled();
  list = () => mappings(MAPPING);
  fireEvent.click(refresh());
  await waitFor(() => expect(row().getElement()).toHaveTextContent(SOURCE_ARN));
  expect(emptyList()).toBeUndefined();
  expect(calls).toHaveLength(2);
});

it('U3: leaves list Refresh visible and disabled when the list is unsupported', async () => {
  list = () => refusal('Not supported', 501);
  open();
  await waitFor(() => expect(emptyList()).toHaveTextContent('Not implemented by the emulator'));
  expect(emptyList()).toHaveTextContent('ListEventSourceMappings');
  expect(refresh()).toBeDisabled();
  fireEvent.click(refresh());
  expect(calls).toHaveLength(1);
});

it('describes the source types and requires a source choice', async () => {
  open();
  const { dialog, submitButton, submit } = await add();
  expect(selectOf(dialog, 'Source').findTrigger().getElement()).toBeDisabled();
  expect(selectOf(dialog, 'Source').findPlaceholder()?.getElement()).toHaveTextContent('Choose Source type first');
  expect(fieldOf(dialog, 'Source').getElement()).toHaveTextContent(
    "The function's role must allow reading the source, or the emulator refuses the mapping.",
  );
  expect(within(dialog.getElement()).queryByText('Starting position')).toBeNull();
  const type = selectOf(dialog, 'Source type');
  const typeTrigger = type.findTrigger().getElement();
  expect(type.findPlaceholder()?.getElement()).toHaveTextContent('Choose a source type');
  submitButton.focus();
  submit();
  expect(typeTrigger).toHaveFocus();
  expect(typeTrigger).toHaveAttribute('aria-invalid', 'true');
  expect(typeTrigger).toHaveAccessibleDescription('Choose a source type.');
  expect(selectOf(dialog, 'Source').findTrigger().getElement()).not.toHaveAttribute('aria-invalid');
  expect(calls.filter(({ method }) => method === 'POST')).toEqual([]);

  type.openDropdown();
  for (const [value, description] of [
    ['sqs', 'Lambda reads messages from the queue.'],
    ['dynamodb', 'Lambda reads the changes of a table whose stream is on.'],
    ['kinesis', 'Lambda reads the records of a stream.'],
  ] as const) {
    expect(type.findDropdown().findOptionByValue(value)?.getElement()).toHaveTextContent(description);
  }
  type.selectOptionByValue('sqs');
  const queueTrigger = selectOf(dialog, 'Queue').findTrigger().getElement();
  expect(typeTrigger).not.toHaveAttribute('aria-invalid');
  submitButton.focus();
  submit();
  expect(queueTrigger).toHaveFocus();
  expect(queueTrigger).toHaveAttribute('aria-invalid', 'true');
  expect(queueTrigger).toHaveAccessibleDescription(expect.stringContaining('Choose a queue.'));
  expect(fieldOf(dialog, 'Queue').findError()?.getElement()).toHaveTextContent('Choose a queue.');
  expect(within(dialog.getElement()).queryByText('Starting position')).toBeNull();
  expect(calls.filter(({ method }) => method === 'POST')).toEqual([]);
});

it('U5: reports a creation refusal unrelated to the execution role', async () => {
  open();
  const { submit } = await add(SOURCE_ARN);
  submit();
  await waitFor(() => expect(flashContent()).toHaveTextContent('The mapping request was refused.'));
  expect(flashContent()).toHaveTextContent('InvalidParameterValueException');
  expect(flashContent()).not.toHaveTextContent(ROLE_HINT);
  expect(calls).toContainEqual({
    method: 'POST',
    path: PATH,
    body: { FunctionName: 'orders', EventSourceArn: SOURCE_ARN },
  });
});

it('submits once from the keyboard and restores the Add button after success', async () => {
  const respond = holdWrite();
  const user = userEvent.setup();
  open();
  const { submitButton } = await add(SOURCE_ARN);
  submitButton.focus();
  await user.keyboard('{Enter}{Enter}');
  await waitFor(() => expect(calls.filter(({ method }) => method === 'POST')).toHaveLength(1));

  respond(Response.json(MAPPING, { status: 202 }));
  await waitFor(() => expect(flashContent()).toHaveTextContent(`Added the event source mapping for ${SOURCE_ARN}.`));
  expect(wrapper.findModal()).toBeNull();
  await waitFor(() => expect(button('Add event source')).toHaveFocus());
  expect(calls.filter(({ method }) => method === 'POST')).toHaveLength(1);
});

it('prefills the refused stream and its starting position, then clears the draft after success', async () => {
  open();
  const first = await add(TABLE_ARN);
  const position = selectOf(first.dialog, 'Starting position');
  position.openDropdown();
  expect(position.findDropdown().findOptionByValue('LATEST')?.getElement()).toHaveTextContent(
    'Reads records that arrive after the mapping is made.',
  );
  expect(position.findDropdown().findOptionByValue('TRIM_HORIZON')?.getElement()).toHaveTextContent(
    'Reads from the oldest record the stream holds.',
  );
  position.selectOptionByValue('TRIM_HORIZON');
  first.submit();
  await waitFor(() => expect(flashContent()).toHaveTextContent('The mapping request was refused.'));

  const retry = await add();
  expect(selectOf(retry.dialog, 'Source type').findTrigger().getElement()).toHaveTextContent('DynamoDB stream');
  expect(selectOf(retry.dialog, 'Table').findTrigger().getElement()).toHaveTextContent('probe');
  expect(selectOf(retry.dialog, 'Starting position').findTrigger().getElement()).toHaveTextContent('Trim horizon');
  write = () => Response.json(MAPPING, { status: 202 });
  retry.submit();
  await waitFor(() => expect(flashContent()).toHaveTextContent(`Added the event source mapping for ${TABLE_ARN}.`));
  expect(calls.filter(({ method }) => method === 'POST').map(({ body }) => body)).toEqual([
    { FunctionName: 'orders', EventSourceArn: TABLE_ARN, StartingPosition: 'TRIM_HORIZON' },
    { FunctionName: 'orders', EventSourceArn: TABLE_ARN, StartingPosition: 'TRIM_HORIZON' },
  ]);
  expect(
    selectOf((await add()).dialog, 'Source')
      .findTrigger()
      .getElement(),
  ).toBeDisabled();
});

it('U6: shows a state change refusal and keeps the last state read from the list', async () => {
  open();
  await select();
  fireEvent.click(button('Disable'));
  await waitFor(() => expect(flashContent()).toHaveTextContent('The mapping request was refused.'));
  expect(row().getElement()).toHaveTextContent('Enabled');
  expect(calls).toContainEqual({ method: 'PUT', path: `${PATH}/mapping-id`, body: { Enabled: false } });
});

it('U7: keeps the row and sends no delete when the confirmation is canceled', async () => {
  open();
  const { cancel } = await confirmDelete();
  fireEvent.click(cancel);
  expect(wrapper.findModal()).toBeNull();
  expect(row().getElement()).toHaveTextContent(SOURCE_ARN);
  expect(button('Delete')).toHaveFocus();
  expect(calls.filter(({ method }) => method === 'DELETE')).toEqual([]);
});

it('U8: shows a delete refusal and keeps the row', async () => {
  open();
  const { confirm } = await confirmDelete();
  fireEvent.click(confirm);
  await waitFor(() => expect(flashContent()).toHaveTextContent('The mapping request was refused.'));
  expect(row().getElement()).toHaveTextContent(SOURCE_ARN);
  expect(calls).toContainEqual({ method: 'DELETE', path: `${PATH}/mapping-id`, body: undefined });
});

it('U9: leaves Add event source visible and disabled when creation is unsupported', async () => {
  write = () => refusal('Not supported', 501);
  const onCreateDraftChange = vi.fn();
  open(onCreateDraftChange);
  await waitFor(() => row());
  const { submit } = await add(FIFO_ARN);
  submit();
  await waitFor(() => expect(flash().findHeader()?.getElement()).toHaveTextContent('Not implemented by the emulator'));
  expect(flashContent()).toHaveTextContent('CreateEventSourceMapping');
  expect(onCreateDraftChange).toHaveBeenLastCalledWith(undefined);
  expect(button('Add event source')).toBeDisabled();
  await waitFor(() => expect(refresh()).toHaveFocus());
});

it('U10: disables both update directions and moves focus when a keyboard update is unsupported', async () => {
  const respond = holdWrite();
  const user = userEvent.setup();
  open();
  await select();
  const disable = button('Disable');
  disable.focus();
  await user.keyboard('{Enter}');

  await waitFor(() => expect(disable).toHaveAttribute('aria-disabled', 'true'));
  expect(disable).toHaveFocus();
  respond(refusal('Not supported', 501));

  await waitFor(() => expect(flash().findHeader()?.getElement()).toHaveTextContent('Not implemented by the emulator'));
  expect(flashContent()).toHaveTextContent('UpdateEventSourceMapping');
  expect(disable).toBeDisabled();
  await waitFor(() => expect(button('Add event source')).toHaveFocus());
  list = () => mappings({ ...MAPPING, State: 'Disabled' });
  fireEvent.click(refresh());
  await waitFor(() => expect(button('Enable')).toBeDisabled());
});

it('leaves focus where the user moved it while waiting for an unsupported keyboard update', async () => {
  const respond = holdWrite();
  const user = userEvent.setup();
  list = () => mappings({ ...MAPPING, State: 'Disabled' });
  open();
  await select();
  const enable = button('Enable');
  enable.focus();
  await user.keyboard('{Enter}');
  await waitFor(() => expect(enable).toHaveAttribute('aria-disabled', 'true'));
  expect(enable).toHaveFocus();

  await user.tab({ shift: true });
  expect(refresh()).toHaveFocus();
  respond(refusal('Not supported', 501));

  await waitFor(() => expect(enable).toBeDisabled());
  expect(flashContent()).toHaveTextContent('UpdateEventSourceMapping');
  expect(refresh()).toHaveFocus();
});

it('reveals the focused mapping Refresh below a sticky breadcrumb after a narrow Disable refusal', async () => {
  vi.stubGlobal('matchMedia', () => ({
    matches: true,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  const scrollBy = vi.fn();
  vi.stubGlobal('scrollBy', scrollBy);
  const respond = holdWrite();
  const user = userEvent.setup();
  open();
  const breadcrumbs = required(wrapper.find('nav[aria-label="Breadcrumbs"]')).getElement();
  const stickyRow = required(breadcrumbs.parentElement);
  vi.spyOn(stickyRow, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 56, 390, 40));

  await select();
  const disable = button('Disable');
  disable.focus();
  await user.keyboard('{Enter}');
  await waitFor(() => expect(disable).toHaveAttribute('aria-disabled', 'true'));
  await user.tab({ shift: true });
  const focusedRefresh = refresh();
  expect(focusedRefresh).toHaveFocus();
  focusedRefresh.style.setProperty('--space-static-xs-b6kz15', '8px');
  vi.spyOn(focusedRefresh, 'getBoundingClientRect').mockReturnValue(new DOMRect(16, 83, 40, 32));
  expect(scrollBy).not.toHaveBeenCalled();

  respond(refusal('Not supported', 501));
  await waitFor(() => expect(scrollBy).toHaveBeenCalledExactlyOnceWith({ top: -21, behavior: 'instant' }));
  expect(focusedRefresh).toHaveFocus();
  expect(disable).toBeDisabled();
  expect(flashContent()).toHaveTextContent('UpdateEventSourceMapping');
});

it('U11: leaves Delete visible and disabled when deletion is unsupported', async () => {
  write = () => refusal('Not supported', 501);
  open();
  const { confirm } = await confirmDelete();
  fireEvent.click(confirm);
  await waitFor(() => expect(flash().findHeader()?.getElement()).toHaveTextContent('Not implemented by the emulator'));
  expect(flashContent()).toHaveTextContent('DeleteEventSourceMapping');
  expect(button('Delete')).toBeDisabled();
  await waitFor(() => expect(button('Add event source')).toHaveFocus());
});

it.each([
  {
    id: 'U12',
    service: 'DynamoDB',
    arn: 'arn:aws:dynamodb:us-east-1:000000000000:table/probe/stream/2026-11-22T16:43:19.257',
    permissionHelp: 'the GetRecords, GetShardIterator, DescribeStream, and ListStreams Actions on your stream in IAM.',
  },
  {
    id: 'U13',
    service: 'Kinesis',
    arn: 'arn:aws:kinesis:us-east-1:000000000000:stream/probe',
    permissionHelp:
      'the GetRecords, GetShardIterator, DescribeStream, DescribeStreamSummary, ListShards, and ListStreams Actions on your stream.',
  },
])('$id: shows the full $service stream refusal and the execution role hint', async ({ arn, permissionHelp }) => {
  const message = `Cannot access stream ${arn}. Please ensure the role can perform ${permissionHelp}`;
  write = () => refusal(message);
  open();
  const { dialog, submit } = await add(arn);
  const startingPosition = fieldOf(dialog, 'Starting position');
  expect(startingPosition.findLabel()?.getElement()).toHaveTextContent('Starting position');
  expect(startingPosition.findControl()?.getElement()).toHaveTextContent('Latest');
  submit();
  await waitFor(() => expect(flashContent()).toHaveTextContent(ROLE_HINT));
  expect(flashContent()).toHaveTextContent('InvalidParameterValueException');
  expect(flashContent()).toHaveTextContent(message);
  expect(calls).toContainEqual({
    method: 'POST',
    path: PATH,
    body: { FunctionName: 'orders', EventSourceArn: arn, StartingPosition: 'LATEST' },
  });
});

it('offers unmapped queues and clears the source if its type changes', async () => {
  open();
  await waitFor(() => row());
  const { dialog, submit } = await add();
  chooseType(dialog, 'sqs');
  const queue = selectOf(dialog, 'Queue');
  queue.openDropdown();
  await waitFor(() => required(queue.findDropdown().findOptionByValue(FIFO_ARN)));
  expect(queue.findDropdown().findOptionByValue(SOURCE_ARN)).toBeNull();
  queue.selectOptionByValue(FIFO_ARN);
  chooseType(dialog, 'kinesis');
  expect(selectOf(dialog, 'Stream').findPlaceholder()?.getElement()).toHaveTextContent('Choose a stream');
  submit();
  expect(fieldOf(dialog, 'Stream').findError()?.getElement()).toHaveTextContent('Choose a stream.');
  expect(calls.filter(({ method }) => method === 'POST')).toEqual([]);
});

it.each([
  ['sqs', 'Queue', 'ListQueues', 'No queues in the emulator that this function does not read'],
  ['dynamodb', 'Table', 'ListTables', 'No tables with a stream in the emulator'],
  ['kinesis', 'Stream', 'ListStreams', 'No Kinesis streams in the emulator'],
])('shows the empty %s list inside its field', async (type, label, operation, message) => {
  choices = (requested, body) => (requested === operation ? Response.json({}) : choiceAnswer(requested, body));
  open();
  const { dialog } = await add();
  chooseType(dialog, type);
  selectOf(dialog, label).openDropdown();
  await within(dialog.getElement()).findByText(message);
});

it('keeps Kinesis choices when the earlier queue read arrives late', async () => {
  let resolveAttributes!: (response: Response) => void;
  const attributes = new Promise<Response>((resolve) => {
    resolveAttributes = resolve;
  });
  const fifoAttributes = vi.fn(() => attributes);
  choices = (operation, body) =>
    operation === 'GetQueueAttributes' && (body as { QueueUrl: string }).QueueUrl.endsWith('.fifo')
      ? fifoAttributes()
      : choiceAnswer(operation, body);
  open();
  const { dialog } = await add();
  chooseType(dialog, 'sqs');
  selectOf(dialog, 'Queue').openDropdown();
  await waitFor(() => expect(fifoAttributes).toHaveBeenCalledOnce());
  chooseType(dialog, 'kinesis');
  const streams = selectOf(dialog, 'Stream');
  streams.openDropdown();
  await waitFor(() => required(streams.findDropdown().findOptionByValue(STREAM_ARN)));
  await act(async () => {
    resolveAttributes(Response.json({ Attributes: { QueueArn: FIFO_ARN } }));
    await fifoAttributes.mock.results[0]?.value;
  });
  expect(
    streams
      .findDropdown()
      .findOptions()
      .map((option) => option.getElement().getAttribute('data-value')),
  ).toEqual([STREAM_ARN]);
});
