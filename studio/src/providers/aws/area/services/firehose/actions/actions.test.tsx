import createWrapper, { type ElementWrapper } from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useEffect, useRef, useState } from 'react';
import { createMemoryRouter, RouterProvider, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { CheckResult } from '../../../../../../lib/engine/engine-client';
import { present } from '../../../../../../test/home-test-kit';
import { AreaRootContext } from '../../../area-root';
import { AreaFlash } from '../../../components/area-flash';
import { PageFlashContext, usePageFlash } from '../../../components/page-flash';
import { useAreaFlash } from '../../../components/use-area-flash';
import { getButton, getHeading, headerDescription, queryButton, turnPage } from '../cloudscape-lookups.test';
import { useStream } from '../queries';
import { encryptionInput, encryptionKeyError, NO_ENCRYPTION } from './encryption-draft';
import { EncryptionFields } from './encryption-fields';
import { StreamActions } from './stream-actions';
import { StreamTags } from './stream-tags';

// The actions and the tags on a page of the test's own, which reads the description as the stream's page does. The
// test plays the engine behind the page's `fetch`, and every request waits until the case answers it.

const DESCRIBE = 'DescribeDeliveryStream';
const PUT = 'PutRecord';
const PUT_BATCH = 'PutRecordBatch';
const START = 'StartDeliveryStreamEncryption';
const STOP = 'StopDeliveryStreamEncryption';
const DELETE = 'DeleteDeliveryStream';
const LIST_TAGS = 'ListTagsForDeliveryStream';
const TAG = 'TagDeliveryStream';
const UNTAG = 'UntagDeliveryStream';

const LIST_PATH = '/list';
const keyArn = (id: string) => `arn:aws:kms:us-east-1:000000000000:key/${id}`;

interface Sent {
  operation: string;
  body: Record<string, unknown>;
  answer: (json: object, status?: number) => Promise<void>;
  drop: () => Promise<void>;
}

let port = 9760;
let endpoint: string;
let sent: Sent[];

/** The held keys. The choices are read for real, and only their answers are immediate. */
function kmsAnswer(operation: string, body: Record<string, unknown>): object | undefined {
  switch (operation) {
    case 'ListAliases':
      return { Aliases: [], Truncated: false };
    case 'ListKeys':
      return { Keys: [{ KeyId: 'k-1' }, { KeyId: 'k-2' }], Truncated: false };
    case 'DescribeKey':
      return { KeyMetadata: { KeyId: body.KeyId, Arn: keyArn(String(body.KeyId)), KeyState: 'Enabled' } };
    default:
      return undefined;
  }
}

beforeEach(() => {
  port += 1;
  endpoint = `http://127.0.0.1:${String(port)}`;
  sent = [];
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);
    if (new URL(request.url).pathname === '/__emuforge/session') return Response.json({ token: 'session' });
    const body = JSON.parse(await request.clone().text()) as Record<string, unknown>;
    const operation = request.headers.get('x-amz-target')?.split('.').at(-1) ?? '';
    const held = kmsAnswer(operation, body);
    if (held !== undefined) return Response.json(held);
    return new Promise<Response>((resolve, reject) => {
      sent.push({
        operation,
        body,
        answer: (json, status = 200) => act(async () => resolve(Response.json(json, { status }))),
        drop: () => act(async () => reject(new TypeError('Failed to fetch'))),
      });
    });
  });
});

/** What is copied from now on, in order. */
function clipboard(): string[] {
  const copied: string[] = [];
  const writeText = (text: string) => {
    copied.push(text);
    return Promise.resolve();
  };
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  return copied;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  Reflect.deleteProperty(navigator, 'clipboard');
});

const refusal = (code: string, message = `${code} from the emulator`) => ({ __type: code, message });
const MISSING = refusal('ResourceNotFoundException', 'Firehose orders not found under account 000000000000.');

const requests = (operation: string) => sent.filter((request) => request.operation === operation);
const bodies = (operation: string) => requests(operation).map(({ body }) => body);

/** The `count`th request of `operation`, once it is sent. */
async function request(operation: string, count = 1): Promise<Sent> {
  await waitFor(() => expect(requests(operation).length).toBeGreaterThanOrEqual(count));
  return present(requests(operation)[count - 1], `${operation} ${String(count)}`);
}

const S3 = { RoleARN: 'arn:aws:iam::000000000000:role/firehose', BucketARN: 'arn:aws:s3:::orders' };
const ID = 'destinationId-000000000001';
const s3 = (members: object = {}) => ({
  Destinations: [{ DestinationId: ID, ExtendedS3DestinationDescription: { ...S3, ...members } }],
});
const processing = (...Processors: object[]) => s3({ ProcessingConfiguration: { Enabled: true, Processors } });
const delimiter = (ParameterValue: string) => ({
  Type: 'AppendDelimiterToRecord',
  Parameters: [{ ParameterName: 'Delimiter', ParameterValue }],
});
const encryption = (Status: string, KeyType = 'AWS_OWNED_CMK', KeyARN?: string) => ({
  DeliveryStreamEncryptionConfiguration: { Status, KeyType, ...(KeyARN && { KeyARN }) },
});

const description = (name: string, members: object = {}) => ({
  DeliveryStreamDescription: {
    DeliveryStreamName: name,
    DeliveryStreamStatus: 'ACTIVE',
    DeliveryStreamType: 'DirectPut',
    VersionId: '1',
    HasMoreDestinations: false,
    ...s3(),
    ...members,
  },
});

interface PageOptions {
  /** The page takes the actions and the tags away once the stream is missing, instead of telling them so. */
  dropsSlots?: boolean;
}

/** The stream's page as the actions meet it. A fresh description alone says that the stream is missing. */
function StreamPage({ name, dropsSlots = false }: PageOptions & { name: string }) {
  const flash = usePageFlash();
  const [target, setTarget] = useState('local');
  const result = { kind: 'connected', checkedAt: 1, target } as CheckResult;
  const connection = { result, engineOrigin: endpoint };
  const { value, failure, refresh } = useStream(connection, name);
  const [refreshes, setRefreshes] = useState(0);
  const [accepted, setAccepted] = useState(0);
  const here = useRef(false);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
    };
  }, []);
  const stream = value?.found ? value.stream : undefined;
  const missing = value?.found === false;
  const slot = { connection, name, stream, missing, refreshes, onAccepted: () => setAccepted((count) => count + 1) };
  const encrypted = stream?.DeliveryStreamEncryptionConfiguration;
  return (
    <div data-page>
      <button
        onClick={() => {
          refresh();
          setRefreshes((count) => count + 1);
        }}
      >
        Refresh page
      </button>
      <button onClick={() => setTarget('second')}>Switch target</button>
      <output aria-label="Accepted">{accepted}</output>
      <output aria-label="Detail">
        {failure !== undefined && 'Failed'}
        {missing && 'Missing'}
        {stream && `${name} ${String(stream.VersionId)} ${encrypted?.Status ?? ''}`.trim()}
      </output>
      {!(missing && dropsSlots) && (
        <>
          <StreamActions
            {...slot}
            onDeletionRequested={(deleted) => {
              if (here.current) flash.handOver(LIST_PATH, [{ type: 'success', content: `Deleting ${deleted}` }]);
            }}
          />
          <StreamTags {...slot} />
        </>
      )}
    </div>
  );
}

function Frame(options: PageOptions) {
  const { pathname } = useLocation();
  const root = useRef<HTMLDivElement>(null);
  const [visit, setVisit] = useState({ pathname, count: 0 });
  if (visit.pathname !== pathname) setVisit({ pathname, count: visit.count + 1 });
  const flash = useAreaFlash(pathname, visit.count, true);
  return (
    <AreaRootContext value={root}>
      <div ref={root}>
        <div role="group" aria-label="Flash">
          {flash.shown && <AreaFlash result={flash.shown} onDismiss={flash.dismiss} onAnnounce={flash.announce} />}
        </div>
        <PageFlashContext value={flash.pageFlash}>
          {pathname === LIST_PATH ? (
            <h1>The list</h1>
          ) : (
            <StreamPage key={pathname} name={pathname.slice(1)} {...options} />
          )}
        </PageFlashContext>
      </div>
    </AreaRootContext>
  );
}

function open(options: PageOptions = {}) {
  const router = createMemoryRouter([{ path: '*', element: <Frame {...options} /> }], { initialEntries: ['/orders'] });
  const visited: string[] = [];
  router.subscribe(({ location }) => {
    if (visited.at(-1) !== location.pathname) visited.push(location.pathname);
  });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { visited, go: (to: string) => act(() => router.navigate(to)) };
}

/** Open the page of `orders` with this description. */
async function openStream(members: object = {}, options: PageOptions = {}) {
  const page = open(options);
  await (await request(DESCRIBE)).answer(description('orders', members));
  await waitFor(() => expect(detail()).toContain('orders 1'));
  return page;
}

const detail = () => screen.getByLabelText('Detail').textContent;
const acceptances = () => screen.getByLabelText('Accepted').textContent;
const flashText = () => screen.getByRole('group', { name: 'Flash' }).textContent;
const wrapper = () => createWrapper();
const dialog = () => present(wrapper().findModal(), 'dialog').getElement();
const closed = () => waitFor(() => expect(wrapper().findModal()).toBeNull());
/** One of the plain buttons of the test's own page. */
const standIn = (name: string) => screen.getByRole('button', { name });
const pageButton = (name: string) => getButton(new RegExp(`^${name}`));
const dialogButton = (name: string) => getButton(new RegExp(`^${name}`), { inside: dialog() });
const press = (name: string) => fireEvent.click(dialogButton(name));
const isDisabled = (element: HTMLElement) =>
  element.hasAttribute('disabled') || element.getAttribute('aria-disabled') === 'true';
const input = (name: string) => within(dialog()).getByRole('textbox', { name });
const enter = (name: string, value: string) => fireEvent.change(input(name), { target: { value } });
const refreshPage = () => fireEvent.click(standIn('Refresh page'));

const menu = () => present(wrapper().findButtonDropdown(), 'encryption menu');
function encryptionItem(id: 'start' | 'stop'): ElementWrapper {
  if (menu().findOpenDropdown() === null) menu().openDropdown();
  return present(menu().findItemById(id), `item ${id}`);
}
const isItemDisabled = (id: 'start' | 'stop') => encryptionItem(id).find('[aria-disabled="true"]') !== null;

/** The dialog is drawn a moment after the press that opens it. */
const opened = () => waitFor(() => expect(wrapper().findModal()).not.toBeNull());
async function openFrom(name: string) {
  fireEvent.click(pageButton(name));
  await opened();
}
async function chooseEncryption(id: 'start' | 'stop') {
  encryptionItem(id).click();
  await opened();
}
const openRecords = () => openFrom('Send test records');
const radio = (value: string) =>
  present(present(wrapper().findRadioGroup(), 'choice').findInputByValue(value), `choice ${value}`);
const chooseRadio = (value: string) => act(() => radio(value).click());

/** The bytes sent for each record, as text. */
const recordText = (record: unknown) =>
  new TextDecoder().decode(Uint8Array.from(atob((record as { Data: string }).Data), (char) => char.charCodeAt(0)));

function tableRows(label: string): string[][] {
  const table = present(
    wrapper()
      .findAllTables()
      .find((each) => each.getElement().querySelector(`table[aria-label="${label}"]`) !== null),
    label,
  );
  return table.findRows().map((row) => row.findAll('td, th').map((cell) => cell.getElement().textContent));
}
const tableIn = (inside: HTMLElement = document.body) => present(createWrapper(inside).findTable(), 'table');
/** The tags' table says this alone in place of its rows. */
const noRowsBut = (said: string) =>
  waitFor(() => {
    const slot = tableIn().findEmptySlot()?.getElement();
    expect(slot?.textContent).toBe(said);
    expect(slot).toBeVisible();
  });
/** Key and value of each shown tag. */
const tagRows = () => tableRows('Tags').map((cells) => cells.slice(-2));

const TAGS = [
  { Key: 'a', Value: '1' },
  { Key: 'b', Value: '' },
  { Key: 'c', Value: '3' },
];
const tags = (Tags: object[] = TAGS, HasMoreTags = false) => ({ Tags, HasMoreTags });
async function showTags(answer: object = tags()) {
  await (await request(LIST_TAGS)).answer(answer);
}
/** The control that selects the tag `key`, in the row whose key cell holds it. */
function tagSelection(key: string): HTMLInputElement | undefined {
  const table = wrapper().findTable();
  if (table === null) return undefined;
  // The first cell of a row holds its selection control. In a narrow table the key's cell holds the value below it.
  const keyIn = (row: number) => table.findBodyCell(row, 2)?.find('.aws-area-value-name')?.getElement().textContent;
  const row = table.findRows().findIndex((_, index) => keyIn(index + 1) === key) + 1;
  if (row === 0) return undefined;
  return present(table.findRowSelectionArea(row)?.findCheckbox(), `checkbox of ${key}`).findNativeInput().getElement();
}
function selectTag(key: string) {
  const selection = present(tagSelection(key), `tag ${key}`);
  expect(selection).toHaveAccessibleName(`Select tag ${key}`);
  fireEvent.click(selection);
}

/** Neither the actions nor the tags are on the page. An open dialog is no part of it. */
function expectNothingOffered() {
  const page = present(wrapper().find('[data-page]'), 'page');
  const buttons = page.findAll('button, [role="button"]').map((each) => each.getElement().textContent);
  expect(buttons).toEqual(['Refresh page', 'Switch target']);
  expect(page.findTable()).toBeNull();
}

describe('test records', () => {
  it('sends one record exactly as entered and shows its ID and the returned encryption', async () => {
    await openStream();
    await openRecords();
    expect(dialog()).toHaveTextContent('Each record is sent exactly as entered, without an added newline.');
    const text = '  first\n\n  sécond \t\n';
    enter('Record', text);
    press('Send record');
    const put = await request(PUT);
    expect(put.body).toEqual({ DeliveryStreamName: 'orders', Record: { Data: expect.any(String) as string } });
    expect(recordText(put.body.Record)).toBe(text);

    await put.answer({ RecordId: 'id-1', Encrypted: false });
    await waitFor(() => expect(tableRows('Record results')).toEqual([['1', 'id-1', '-']]));
    expect(dialog()).toHaveTextContent('Encrypted: No');
    expect(dialog()).toHaveTextContent(
      'A record ID confirms acceptance. Check the destination separately for delivery.',
    );
    expect(dialog()).not.toHaveTextContent('Records that failed');
    expect(input('Record')).toHaveValue(text);
    expect(requests(PUT)).toHaveLength(1);
    expect(requests(PUT_BATCH)).toHaveLength(0);
  });

  it('opens on the record box, keeps focus on the way chosen, and gives it back to the button', async () => {
    await openStream();
    pageButton('Send test records').focus();
    await openRecords();
    await waitFor(() => expect(input('Record')).toHaveFocus());
    act(() => radio(PUT_BATCH).focus());
    chooseRadio(PUT_BATCH);
    expect(radio(PUT_BATCH).getElement()).toBeChecked();
    expect(radio(PUT_BATCH).getElement()).toHaveAccessibleName(/^Batch/);
    expect(input('Record 1')).toBeVisible();
    expect(radio(PUT_BATCH).getElement()).toHaveFocus();
    press('Cancel');
    await closed();
    expect(pageButton('Send test records')).toHaveFocus();
  });

  it('opens on the first record where only a batch can be sent', async () => {
    await openStream(processing(delimiter('\\n')));
    await openRecords();
    await waitFor(() => expect(input('Record 1')).toHaveFocus());
  });

  it('copies each record ID exactly, and offers none for a record that failed', async () => {
    const copied = clipboard();
    await openStream();
    await openRecords();
    chooseRadio(PUT_BATCH);
    press('Add record');
    press('Send records');
    const id = `${'a1B2+/'.repeat(30)}==`;
    await (
      await request(PUT_BATCH)
    ).answer({ FailedPutCount: 1, RequestResponses: [{ ErrorCode: 'InternalFailure' }, { RecordId: id }] });
    fireEvent.click(await waitFor(() => getButton('Copy Record 2 ID', { inside: dialog() })));
    expect(await screen.findByText('Record 2 ID copied')).toBeInTheDocument();
    expect(copied).toEqual([id]);
    expect(queryButton('Copy Record 1 ID', { inside: dialog() })).toBeNull();
  });

  it.each([
    [423, true],
    [326, false],
  ])('says that a failure is out of sight only when the results overflow (%i of 326)', async (width, cue) => {
    // jsdom does not measure the table's scroll pane.
    const ofPane = (value: number) =>
      function (this: Element) {
        return this.querySelector(':scope > table') === null ? 0 : value;
      };
    vi.spyOn(Element.prototype, 'clientWidth', 'get').mockImplementation(ofPane(326));
    vi.spyOn(Element.prototype, 'scrollWidth', 'get').mockImplementation(ofPane(width));
    await openStream();
    await openRecords();
    chooseRadio(PUT_BATCH);
    press('Send records');
    await (
      await request(PUT_BATCH)
    ).answer({ FailedPutCount: 1, RequestResponses: [{ ErrorCode: 'InternalFailure' }] });
    const said = 'Scroll sideways to see all columns.';
    const name = cue ? `Record results. ${said}` : 'Record results';
    await waitFor(() => expect(tableIn(dialog()).find('table')?.getElement()).toHaveAccessibleName(name));
    expect(headerDescription('Record results')).toBe(cue ? said : undefined);
  });

  it('sends a batch in order with blank data and line breaks, and none without a record', async () => {
    await openStream();
    await openRecords();
    chooseRadio(PUT_BATCH);
    press('Remove record 1');
    expect(within(dialog()).queryByRole('textbox')).toBeNull();
    expect(isDisabled(dialogButton('Send records'))).toBe(true);
    press('Send records');
    expect(requests(PUT_BATCH)).toHaveLength(0);

    const records = [' one ', '', 'two\nlines\n', 'dropped', 'last'];
    for (const [at, value] of records.entries()) {
      press('Add record');
      enter(`Record ${String(at + 1)}`, value);
    }
    press('Remove record 4');
    press('Send records');
    const put = await request(PUT_BATCH);
    expect(put.body.DeliveryStreamName).toBe('orders');
    expect((put.body.Records as unknown[]).map(recordText)).toEqual([' one ', '', 'two\nlines\n', 'last']);

    await put.answer({
      FailedPutCount: 2,
      Encrypted: true,
      RequestResponses: [
        { RecordId: 'id-1' },
        { ErrorCode: 'ServiceUnavailableException', ErrorMessage: 'Slow down.' },
        { RecordId: 'id-3' },
        { ErrorCode: 'InternalFailure' },
      ],
    });
    await waitFor(() =>
      expect(tableRows('Record results')).toEqual([
        ['1', 'id-1', '-'],
        ['2', '-', 'ServiceUnavailableException: Slow down.'],
        ['3', 'id-3', '-'],
        ['4', '-', 'InternalFailure'],
      ]),
    );
    expect(dialog()).toHaveTextContent('Records that failed: 2');
    expect(dialog()).toHaveTextContent('Encrypted: Yes');
    expect(input('Record 1')).toHaveValue(' one ');
    expect(requests(PUT_BATCH)).toHaveLength(1);
  });

  it('shows a failed count of zero and leaves out encryption that was not returned', async () => {
    await openStream(processing(delimiter(String.raw`\n`)));
    await openRecords();
    // The delimiter allows a batch alone, so there is nothing to choose.
    expect(wrapper().findRadioGroup()).toBeNull();
    press('Send records');
    const put = await request(PUT_BATCH);
    expect(put.body.Records).toEqual([{ Data: '' }]);
    await put.answer({ FailedPutCount: 0, RequestResponses: [{ RecordId: 'id-1' }] });
    await waitFor(() => expect(tableRows('Record results')).toEqual([['1', 'id-1', '-']]));
    expect(dialog()).toHaveTextContent('Records that failed: 0');
    expect(dialog()).not.toHaveTextContent('Encrypted');
  });

  it.each<[string, object]>([
    ['a stream being created', { DeliveryStreamStatus: 'CREATING' }],
    ['another source', { DeliveryStreamType: 'KinesisStreamAsSource' }],
    ['no destination', { Destinations: [] }],
    ['more destinations than returned', { HasMoreDestinations: true }],
    ['an incomplete S3 destination', s3({ BucketARN: undefined })],
    [
      'an S3 location nested in another kind',
      { Destinations: [{ DestinationId: ID, SplunkDestinationDescription: { S3DestinationDescription: S3 } }] },
    ],
    ['Lambda', processing({ Type: 'Lambda', Parameters: [] })],
    ['a processor chain', processing(delimiter(String.raw`\n`), { Type: 'Decompression' })],
    ['a real line break as delimiter', processing(delimiter('\n'))],
    ['format conversion', s3({ DataFormatConversionConfiguration: { Enabled: true } })],
    ['dynamic partitioning', s3({ DynamicPartitioningConfiguration: { Enabled: true } })],
  ])('offers no records with %s', async (_, members) => {
    await openStream(members);
    expect(isDisabled(pageButton('Send test records'))).toBe(true);
    fireEvent.click(pageButton('Send test records'));
    expect(wrapper().findModal()).toBeNull();
  });

  it('sends nothing once the description changes or cannot be read', async () => {
    await openStream();
    await openRecords();
    enter('Record', 'kept');
    refreshPage();
    await (await request(DESCRIBE, 2)).answer(description('orders', processing(delimiter(String.raw`\n`))));
    await waitFor(() => expect(isDisabled(dialogButton('Send record'))).toBe(true));
    press('Send record');

    refreshPage();
    await (await request(DESCRIBE, 3)).answer(refusal('InternalFailure'), 400);
    await waitFor(() => expect(detail()).toBe('Failed'));
    expect(isDisabled(dialogButton('Send record'))).toBe(true);
    press('Send record');

    refreshPage();
    await (await request(DESCRIBE, 4)).answer(description('orders'));
    await waitFor(() => expect(isDisabled(dialogButton('Send record'))).toBe(false));
    expect(requests(PUT)).toHaveLength(0);
    expect(input('Record')).toHaveValue('kept');
  });

  it.each([PUT, PUT_BATCH])('ends a failed %s without sending it again', async (operation) => {
    await openStream();
    await openRecords();
    chooseRadio(operation);
    const field = operation === PUT ? 'Record' : 'Record 1';
    enter(field, 'once');

    press('Send record');
    await (await request(operation)).answer(refusal('ServiceUnavailableException', 'Slow down.'), 503);
    await waitFor(() => expect(dialog()).toHaveTextContent(`${operation} was refused.`));
    expect(dialog()).toHaveTextContent('Slow down.');
    expect(isDisabled(dialogButton('Send record'))).toBe(false);
    expect(requests(operation)).toHaveLength(1);

    press('Send record');
    await (await request(operation, 2)).drop();
    await waitFor(() => expect(dialog()).toHaveTextContent('The EmuForge engine did not answer.'));
    expect(dialog()).toHaveTextContent('Check the destination before you send again.');
    expect(input(field)).toHaveValue('once');
    expect(requests(operation)).toHaveLength(2);
  });

  it('keeps the page when a put says not found, until a fresh description does', async () => {
    await openStream();
    await openRecords();
    const reasons = ['Firehose orders is not active.', 'Firehose orders not found under account 000000000000.'];
    for (const [at, reason] of reasons.entries()) {
      press('Send record');
      await (await request(PUT, at + 1)).answer(refusal('ResourceNotFoundException', reason), 400);
      await waitFor(() => expect(dialog()).toHaveTextContent(reason));
      expect(detail()).toBe('orders 1');
    }
    refreshPage();
    await (await request(DESCRIBE, 2)).answer(MISSING, 400);
    await waitFor(() => expect(detail()).toBe('Missing'));
    expect(requests(PUT)).toHaveLength(2);
  });
});

describe('tags', () => {
  it('pages by the last key and starts each page without a selection', async () => {
    await openStream();
    await showTags(tags(TAGS, true));
    await waitFor(() =>
      expect(tagRows()).toEqual([
        ['a', '1'],
        ['b', ''],
        ['c', '3'],
      ]),
    );
    selectTag('b');
    expect(isDisabled(pageButton('Remove tags'))).toBe(false);
    turnPage('Next page');
    await (await request(LIST_TAGS, 2)).answer(tags([{ Key: 'd', Value: '4' }]));
    await waitFor(() => expect(tagRows()).toEqual([['d', '4']]));
    turnPage('Previous page');
    await (await request(LIST_TAGS, 3)).answer(tags());
    await waitFor(() => expect(tagRows()).toHaveLength(3));
    expect(isDisabled(pageButton('Remove tags'))).toBe(true);
    expect(bodies(LIST_TAGS)).toEqual([
      { DeliveryStreamName: 'orders', Limit: 10 },
      { DeliveryStreamName: 'orders', Limit: 10, ExclusiveStartTagKey: 'c' },
      { DeliveryStreamName: 'orders', Limit: 10 },
    ]);
  });

  it.each([
    [404, 'Tags. Scroll sideways to see all columns.'],
    [348, 'Tags'],
  ])('says so when the table is wider than what shows of it (%i of 348)', async (width, name) => {
    const ofPane = (value: number) =>
      function (this: Element) {
        return this.querySelector(':scope > table') === null ? 0 : value;
      };
    vi.spyOn(Element.prototype, 'clientWidth', 'get').mockImplementation(ofPane(348));
    vi.spyOn(Element.prototype, 'scrollWidth', 'get').mockImplementation(ofPane(width));
    await openStream();
    await showTags();
    expect(await waitFor(() => present(tagSelection('a'), 'tag a'))).toHaveAccessibleName('Select tag a');
    expect(tableIn().find('table')?.getElement()).toHaveAccessibleName(name);
    expect(headerDescription('Tags')).toBe(name === 'Tags' ? undefined : 'Scroll sideways to see all columns.');
  });

  it.each([
    [348, ['Key and value'], ['a1', 'b', 'c3']],
    [949, ['Key', 'Value'], ['1', '', '3']],
  ])('puts each value below its key where the table is narrow (%i)', async (width, headers, last) => {
    vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(width);
    await openStream();
    await showTags();
    await waitFor(() => expect(tableRows('Tags').map((cells) => cells.at(-1))).toEqual(last));
    const shown = tableIn()
      .findColumnHeaders()
      .map((header) => header.getElement().textContent);
    expect(shown.slice(-headers.length)).toEqual(headers);
    selectTag('b');
    expect(isDisabled(pageButton('Remove tags'))).toBe(false);
  });

  it('sends the changed and added rows in order, blank values included, and refuses invalid ones', async () => {
    await openStream();
    await showTags();
    await waitFor(() => expect(tagRows()).toHaveLength(3));
    await openFrom('Edit tags');
    expect(isDisabled(dialogButton('Save tags'))).toBe(true);
    press('Save tags');

    enter('Value of c', '');
    press('Add tag');
    press('Save tags');
    await waitFor(() => expect(dialog()).toHaveTextContent('Enter a key.'));
    for (const [key, message] of [
      ['aws:x', 'A key cannot begin with “aws:”.'],
      ['a', 'This key is already used.'],
      ['k'.repeat(129), 'A key can have up to 128 characters.'],
    ] as const) {
      enter('Key 4', key);
      press('Save tags');
      expect(dialog()).toHaveTextContent(message);
    }
    enter('Key 4', 'z');
    enter('Value 4', 'v'.repeat(257));
    press('Save tags');
    expect(dialog()).toHaveTextContent('A value can have up to 256 characters.');
    expect(requests(TAG)).toHaveLength(0);

    enter('Value 4', '');
    press('Add tag');
    enter('Key 5', 'd');
    enter('Value 5', ' spaced ');
    press('Save tags');
    const save = await request(TAG);
    expect(save.body).toEqual({
      DeliveryStreamName: 'orders',
      Tags: [
        { Key: 'c', Value: '' },
        { Key: 'z', Value: '' },
        { Key: 'd', Value: ' spaced ' },
      ],
    });
    await save.answer({});
    await closed();
    expect(flashText()).toContain('Tags saved for orders.');
    await (await request(LIST_TAGS, 2)).answer(tags([{ Key: 'c', Value: '' }]));
    await waitFor(() => expect(tagRows()).toEqual([['c', '']]));
  });

  it('removes the selected keys alone, after a confirmation', async () => {
    await openStream();
    await showTags();
    await waitFor(() => expect(tagRows()).toHaveLength(3));
    selectTag('c');
    selectTag('a');
    await openFrom('Remove tags');
    expect(dialog()).toHaveTextContent('Remove the selected tags from orders in your local emulator?');
    press('Cancel');
    await closed();
    expect(requests(UNTAG)).toHaveLength(0);

    await openFrom('Remove tags');
    press('Remove tags');
    const removal = await request(UNTAG);
    expect(removal.body).toEqual({ DeliveryStreamName: 'orders', TagKeys: ['a', 'c'] });
    await removal.answer({});
    await closed();
    expect(flashText()).toContain('Tags removed from orders.');
    await (await request(LIST_TAGS, 2)).answer(tags([{ Key: 'b', Value: '' }]));
    await waitFor(() => expect(tagRows()).toEqual([['b', '']]));
    expect(isDisabled(pageButton('Remove tags'))).toBe(true);
    expect(acceptances()).toBe('0');
  });

  it('gives focus back to the button after Cancel, and to the heading once the tags are removed', async () => {
    await openStream();
    await showTags();
    await waitFor(() => expect(tagRows()).toHaveLength(3));
    selectTag('a');
    pageButton('Remove tags').focus();
    await openFrom('Remove tags');
    press('Cancel');
    await closed();
    expect(pageButton('Remove tags')).toHaveFocus();

    await openFrom('Remove tags');
    press('Remove tags');
    await (await request(UNTAG)).answer({});
    await closed();
    const heading = getHeading('Tags', 2).firstElementChild;
    expect(heading).toHaveTextContent(/^Tags$/);
    expect(heading).toHaveFocus();
    // The reread does not take the focus again.
    pageButton('Edit tags').focus();
    await (await request(LIST_TAGS, 2)).answer(tags([{ Key: 'b', Value: '' }]));
    await waitFor(() => expect(tagRows()).toEqual([['b', '']]));
    expect(pageButton('Edit tags')).toHaveFocus();
  });

  it('leaves the focus alone when the removal is accepted after the page changed', async () => {
    const page = await openStream();
    await showTags();
    await waitFor(() => expect(tagRows()).toHaveLength(3));
    selectTag('a');
    await openFrom('Remove tags');
    press('Remove tags');
    const removal = await request(UNTAG);
    await page.go('/other');
    await (await request(DESCRIBE, 2)).answer(description('other'));
    await waitFor(() => expect(detail()).toBe('other 1'));
    standIn('Refresh page').focus();
    await removal.answer({});
    expect(standIn('Refresh page')).toHaveFocus();
  });

  it('leaves the detail alone when there are none or they cannot be read', async () => {
    await openStream();
    await showTags(tags([]));
    await noRowsBut('No tags');
    refreshPage();
    await (await request(DESCRIBE, 2)).answer(description('orders'));
    await (await request(LIST_TAGS, 2)).answer(refusal('InternalFailure', 'Broken.'), 400);
    await noRowsBut('Could not load tags.InternalFailure: Broken.Retry');
    expect(detail()).toBe('orders 1');
    fireEvent.click(getButton('Retry'));
    await (await request(LIST_TAGS, 3)).answer({}, 501);
    await noRowsBut(`${LIST_TAGS} — Not implemented by the emulator`);
    expect(queryButton('Retry')).toBeNull();
    expect(detail()).toBe('orders 1');
  });

  it('offers no edit while the tags are not read, and offers it again once they are', async () => {
    const expectNoEdit = () => {
      expect(isDisabled(pageButton('Edit tags'))).toBe(true);
      expect(pageButton('Edit tags')).toHaveAccessibleDescription('The tags are not loaded.');
      fireEvent.click(pageButton('Edit tags'));
      expect(wrapper().findModal()).toBeNull();
    };
    await openStream();
    expectNoEdit();
    await (await request(LIST_TAGS)).answer(refusal('InternalFailure', 'Broken.'), 400);
    await noRowsBut('Could not load tags.InternalFailure: Broken.Retry');
    expectNoEdit();
    expect(detail()).toBe('orders 1');

    fireEvent.click(getButton('Retry'));
    await (await request(LIST_TAGS, 2)).answer(tags());
    await waitFor(() => expect(tagRows()).toHaveLength(3));
    await openFrom('Edit tags');
    expect(input('Value of a')).toHaveValue('1');
    press('Cancel');
    await closed();

    refreshPage();
    await (await request(DESCRIBE, 2)).answer(description('orders'));
    await (await request(LIST_TAGS, 3)).drop();
    expect(await screen.findByRole('alert')).toHaveTextContent(/The EmuForge engine at .* did not answer/);
    expectNoEdit();
    expect(detail()).toBe('orders 1');

    // A stream without tags is read all the same.
    fireEvent.click(getButton('Retry'));
    await (await request(LIST_TAGS, 4)).answer(tags([]));
    await noRowsBut('No tags');
    await openFrom('Edit tags');
    expect(input('Key 1')).toHaveValue('');
    expect(requests(TAG)).toHaveLength(0);
  });

  it('keeps the edit that is pending when the tags cannot be read, and shows how it ends', async () => {
    await openStream();
    await showTags();
    await waitFor(() => expect(tagRows()).toHaveLength(3));
    await openFrom('Edit tags');
    enter('Value of a', 'new');
    press('Save tags');
    const save = await request(TAG);
    refreshPage();
    await (await request(LIST_TAGS, 2)).answer(refusal('InternalFailure', 'Broken.'), 400);
    await noRowsBut('Could not load tags.InternalFailure: Broken.Retry');
    expect(input('Value of a')).toHaveValue('new');
    await save.answer({});
    await closed();
    expect(flashText()).toContain('Tags saved for orders.');
    await (await request(LIST_TAGS, 3)).answer(tags([{ Key: 'a', Value: 'new' }]));
    await waitFor(() => expect(tagRows()).toEqual([['a', 'new']]));
    expect(isDisabled(pageButton('Edit tags'))).toBe(false);
    expect(requests(TAG)).toHaveLength(1);
  });

  it('keeps the latest of overlapping reads, and the acceptance when the reread fails', async () => {
    await openStream();
    await showTags();
    await waitFor(() => expect(tagRows()).toHaveLength(3));
    const remove = async () => {
      selectTag('a');
      await openFrom('Remove tags');
      press('Remove tags');
    };
    await remove();
    refreshPage();
    const before = await request(LIST_TAGS, 2);
    await (await request(UNTAG)).answer({});
    await (await request(LIST_TAGS, 3)).answer(tags([{ Key: 'a', Value: 'new' }]));
    await before.answer(tags());
    await waitFor(() => expect(tagRows()).toEqual([['a', 'new']]));

    await remove();
    await (await request(UNTAG, 2)).answer({});
    await (await request(LIST_TAGS, 4)).answer(refusal('InternalFailure', 'Broken.'), 400);
    await noRowsBut(
      'Could not load tags.InternalFailure: Broken.The request was accepted. Refresh to see the latest state.Retry',
    );
    expect(flashText()).toContain('Tags removed from orders.');
    fireEvent.click(getButton('Retry'));
    await (await request(LIST_TAGS, 5)).answer(tags([]));
    await noRowsBut('No tags');
    expect(document.body).not.toHaveTextContent('The request was accepted. Refresh to see the latest state.');
    expect(requests(UNTAG)).toHaveLength(2);
  });
});

const keySelect = () => present(wrapper().findSelect(), 'key field');
async function chooseKey(id: string) {
  keySelect().openDropdown();
  await waitFor(() => expect(keySelect().findDropdown().findOptionByValue(keyArn(id))).not.toBeNull());
  keySelect().selectOptionByValue(keyArn(id));
}

describe('stream encryption', () => {
  it('gives a new stream no setting, a service-owned key or a held key', async () => {
    function Create() {
      const root = useRef<HTMLDivElement>(null);
      const [draft, setDraft] = useState(NO_ENCRYPTION);
      return (
        <AreaRootContext value={root}>
          <div ref={root}>
            <EncryptionFields
              optional
              connection={{ result: undefined, engineOrigin: endpoint }}
              draft={draft}
              onChange={setDraft}
              keyError={encryptionKeyError(draft)}
            />
            <output aria-label="Input">{JSON.stringify(encryptionInput(draft))}</output>
          </div>
        </AreaRootContext>
      );
    }
    render(
      <QueryClientProvider client={new QueryClient()}>
        <Create />
      </QueryClientProvider>,
    );
    const shown = () => screen.getByLabelText('Input').textContent;
    expect(shown()).toBe('');
    chooseRadio('AWS_OWNED_CMK');
    expect(shown()).toBe('{"KeyType":"AWS_OWNED_CMK"}');
    chooseRadio('CUSTOMER_MANAGED_CMK');
    expect(screen.getByText('Choose a KMS key.')).toBeVisible();
    await chooseKey('k-2');
    expect(shown()).toBe(JSON.stringify({ KeyType: 'CUSTOMER_MANAGED_CMK', KeyARN: keyArn('k-2') }));
    chooseRadio('AWS_OWNED_CMK');
    expect(shown()).toBe('{"KeyType":"AWS_OWNED_CMK"}');
    chooseRadio('none');
    expect(shown()).toBe('');
  });

  it('enables with a service-owned key, then changes to a held key', async () => {
    await openStream(encryption('DISABLED', 'CUSTOMER_MANAGED_CMK', keyArn('k-1')));
    await chooseEncryption('start');
    // The key the stream had before is not one it uses.
    expect(isDisabled(dialogButton('Enable encryption'))).toBe(true);
    chooseRadio('CUSTOMER_MANAGED_CMK');
    press('Enable encryption');
    expect(dialog()).toHaveTextContent('Choose a KMS key.');
    chooseRadio('AWS_OWNED_CMK');
    press('Enable encryption');
    const enable = await request(START);
    expect(enable.body).toEqual({
      DeliveryStreamName: 'orders',
      DeliveryStreamEncryptionConfigurationInput: { KeyType: 'AWS_OWNED_CMK' },
    });
    await enable.answer({});
    await closed();
    expect(flashText()).toContain('Encryption change requested for orders.');
    expect(acceptances()).toBe('1');
    // The old description still says disabled, and allows nothing.
    expect([isItemDisabled('start'), isItemDisabled('stop')]).toEqual([true, true]);
    await (await request(DESCRIBE, 2)).answer(description('orders', encryption('ENABLED')));
    await waitFor(() => expect(detail()).toBe('orders 1 ENABLED'));

    await chooseEncryption('start');
    expect(isDisabled(dialogButton('Change key'))).toBe(true);
    chooseRadio('CUSTOMER_MANAGED_CMK');
    await chooseKey('k-1');
    press('Change key');
    expect((await request(START, 2)).body).toEqual({
      DeliveryStreamName: 'orders',
      DeliveryStreamEncryptionConfigurationInput: { KeyType: 'CUSTOMER_MANAGED_CMK', KeyARN: keyArn('k-1') },
    });
  });

  it('starts a key change from the key in use, listed or not', async () => {
    await openStream(encryption('ENABLED', 'CUSTOMER_MANAGED_CMK', keyArn('gone')));
    await chooseEncryption('start');
    expect(keySelect().getElement()).toHaveTextContent('gone');
    expect(isDisabled(dialogButton('Change key'))).toBe(true);
    keySelect().openDropdown();
    await waitFor(() => expect(keySelect().getElement()).toHaveTextContent("Not in the emulator's list"));
    keySelect().selectOptionByValue(keyArn('k-2'));
    press('Change key');
    expect((await request(START)).body.DeliveryStreamEncryptionConfigurationInput).toEqual({
      KeyType: 'CUSTOMER_MANAGED_CMK',
      KeyARN: keyArn('k-2'),
    });
  });

  it('shows the whole ARN of the held and of the chosen key under the field', async () => {
    await openStream(encryption('ENABLED', 'CUSTOMER_MANAGED_CMK', keyArn('gone')));
    await chooseEncryption('start');
    const constraint = () =>
      present(
        wrapper()
          .findAllFormFields()
          .find((each) => each.findLabel()?.getElement().textContent === 'KMS key')
          ?.findConstraint() ?? null,
        'what stands under the key field',
      ).getElement();
    expect(constraint()).toHaveTextContent(keyArn('gone'));
    await chooseKey('k-2');
    expect(constraint()).toHaveTextContent(keyArn('k-2'));
    expect(constraint()).not.toHaveTextContent(keyArn('gone'));
    expect(constraint().textContent.split(keyArn('k-2'))).toHaveLength(2);
  });

  it.each([
    ['DirectPut', false],
    ['KinesisStreamAsSource', true],
    ['MSKAsSource', true],
    ['DatabaseAsSource', true],
  ])('stops it on an enabled %s stream, by name alone', async (type, irreversible) => {
    await openStream({ DeliveryStreamType: type, ...encryption('ENABLED') });
    expect(isItemDisabled('start')).toBe(irreversible);
    await chooseEncryption('stop');
    expect(dialog()).toHaveTextContent('Stop stream encryption for orders in your local emulator?');
    const warning = 'You cannot turn encryption back on for this stream after stopping it.';
    expect(within(dialog()).queryAllByText(warning)).toHaveLength(irreversible ? 1 : 0);
    press('Cancel');
    await closed();
    expect(requests(STOP)).toHaveLength(0);

    await chooseEncryption('stop');
    press('Stop encryption');
    const stop = await request(STOP);
    expect(stop.body).toEqual({ DeliveryStreamName: 'orders' });
    await stop.answer({});
    await closed();
    expect(flashText()).toContain('Encryption change requested for orders.');
    expect(requests(START)).toHaveLength(0);
  });

  it.each([
    ['ENABLING', true],
    ['DISABLING', true],
    ['DISABLED', false],
    ['DISABLING_FAILED', false],
  ])('never stops it while the status is %s', async (status, startDisabled) => {
    await openStream(encryption(status, 'CUSTOMER_MANAGED_CMK', keyArn('k-1')));
    expect(isItemDisabled('stop')).toBe(true);
    expect(isItemDisabled('start')).toBe(startDisabled);
    encryptionItem('stop').click();
    expect(wrapper().findModal()).toBeNull();
    expect(requests(STOP)).toHaveLength(0);
  });

  it('keeps the latest of overlapping descriptions, and the acceptance when the reread fails', async () => {
    await openStream(encryption('ENABLED'));
    await chooseEncryption('stop');
    press('Stop encryption');
    refreshPage();
    const before = await request(DESCRIBE, 2);
    await (await request(STOP)).answer({});
    await (await request(DESCRIBE, 3)).answer(description('orders', encryption('DISABLED')));
    await before.answer(description('orders', encryption('ENABLED')));
    await waitFor(() => expect(detail()).toBe('orders 1 DISABLED'));

    await chooseEncryption('start');
    chooseRadio('AWS_OWNED_CMK');
    press('Enable encryption');
    await (await request(START)).answer({});
    await (await request(DESCRIBE, 4)).answer(refusal('InternalFailure'), 400);
    await waitFor(() => expect(detail()).toBe('Failed'));
    expect(flashText()).toContain('Encryption change requested for orders.');
    expect(acceptances()).toBe('2');
    expect(isDisabled(pageButton('Delete'))).toBe(true);
    refreshPage();
    await (await request(DESCRIBE, 5)).answer(description('orders', encryption('ENABLED')));
    await waitFor(() => expect(detail()).toBe('orders 1 ENABLED'));
    expect(requests(START)).toHaveLength(1);
  });
});

describe('deletion', () => {
  const field = 'Delivery stream name';

  it('sends the request for the exact name alone', async () => {
    const page = await openStream();
    await openFrom('Delete');
    expect(dialog()).toHaveTextContent('Delete delivery stream orders?');
    expect(dialog()).toHaveTextContent(
      'This removes the delivery stream from your local emulator. Type orders to confirm.',
    );
    for (const typed of ['', 'Orders', 'orders ', ' orders']) {
      enter(field, typed);
      expect(isDisabled(dialogButton('Delete'))).toBe(true);
      fireEvent.keyDown(input(field), { key: 'Enter', keyCode: 13 });
      press('Delete');
    }
    enter(field, 'orders');
    press('Cancel');
    await closed();
    expect(requests(DELETE)).toHaveLength(0);

    await openFrom('Delete');
    expect(input(field)).toHaveValue('');
    enter(field, 'orders');
    press('Delete');
    const deletion = await request(DELETE);
    expect(deletion.body).toEqual({ DeliveryStreamName: 'orders' });
    expect(page.visited).toEqual([]);
    await deletion.answer({});
    expect(await screen.findByRole('heading', { name: 'The list' })).toBeVisible();
    expect(page.visited).toEqual([LIST_PATH]);
    expect(flashText()).toContain('Deleting orders');
  });

  it('copies the name to type', async () => {
    const copied = clipboard();
    await openStream();
    await openFrom('Delete');
    press('Copy delivery stream name');
    expect(await screen.findByText('Delivery stream name copied')).toBeInTheDocument();
    expect(copied).toEqual(['orders']);
    expect(input(field)).toHaveValue('');
    expect(requests(DELETE)).toHaveLength(0);
  });

  it.each([
    ['stay', false],
    ['go', true],
  ])(
    'leads to the list once when the detail disappears before the answer and the actions %s',
    async (_, dropsSlots) => {
      const page = await openStream({}, { dropsSlots });
      await openFrom('Delete');
      enter(field, 'orders');
      press('Delete');
      const deletion = await request(DELETE);
      refreshPage();
      await (await request(DESCRIBE, 2)).answer(MISSING, 400);
      await waitFor(() => expect(detail()).toBe('Missing'));
      expect(page.visited).toEqual([]);
      await deletion.answer({});
      expect(await screen.findByRole('heading', { name: 'The list' })).toBeVisible();
      expect(page.visited).toEqual([LIST_PATH]);
    },
  );
});

interface ActionCase {
  operation: string;
  members?: object;
  /** What the emulator answers when it accepts the request. */
  accepted?: object;
  /** What the page then shows, and where: in its flash, or in the dialog, which stays. */
  outcome: { flash: string } | { dialog: string[][] } | { list: string };
  /** Opens the dialog, fills it and gives the name of its button. */
  fill: () => Promise<string>;
  /** Whether the page still offers the action. */
  offered: () => boolean;
}

const ACTIONS: ActionCase[] = [
  {
    operation: PUT,
    accepted: { RecordId: 'id-1' },
    outcome: { dialog: [['1', 'id-1', '-']] },
    fill: async () => {
      await openRecords();
      enter('Record', 'x');
      return 'Send record';
    },
    offered: () => !isDisabled(pageButton('Send test records')),
  },
  {
    operation: PUT_BATCH,
    accepted: { FailedPutCount: 1, RequestResponses: [{ ErrorCode: 'InternalFailure', ErrorMessage: 'No.' }] },
    outcome: { dialog: [['1', '-', 'InternalFailure: No.']] },
    members: processing(delimiter(String.raw`\n`)),
    fill: async () => {
      await openRecords();
      return 'Send records';
    },
    offered: () => !isDisabled(pageButton('Send test records')),
  },
  {
    operation: START,
    outcome: { flash: 'Encryption change requested for orders.' },
    fill: async () => {
      await chooseEncryption('start');
      chooseRadio('AWS_OWNED_CMK');
      return 'Enable encryption';
    },
    offered: () => !isItemDisabled('start'),
  },
  {
    operation: STOP,
    outcome: { flash: 'Encryption change requested for orders.' },
    members: encryption('ENABLED'),
    fill: async () => {
      await chooseEncryption('stop');
      return 'Stop encryption';
    },
    offered: () => !isItemDisabled('stop'),
  },
  {
    operation: DELETE,
    outcome: { list: 'Deleting orders' },
    fill: async () => {
      await openFrom('Delete');
      enter('Delivery stream name', 'orders');
      return 'Delete';
    },
    offered: () => !isDisabled(pageButton('Delete')),
  },
  {
    operation: TAG,
    outcome: { flash: 'Tags saved for orders.' },
    fill: async () => {
      await openFrom('Edit tags');
      enter('Value of a', 'new');
      return 'Save tags';
    },
    offered: () => !isDisabled(pageButton('Edit tags')),
  },
  {
    operation: UNTAG,
    outcome: { flash: 'Tags removed from orders.' },
    fill: async () => {
      if (!present(tagSelection('a'), 'tag a').checked) selectTag('a');
      await openFrom('Remove tags');
      return 'Remove tags';
    },
    offered: () => !isDisabled(pageButton('Remove tags')),
  },
];

describe.each(ACTIONS)('$operation', ({ operation, members, accepted = {}, outcome, fill, offered }) => {
  async function openAction() {
    const page = await openStream(members);
    await showTags();
    await waitFor(() => expect(tagRows()).toHaveLength(3));
    return page;
  }

  it('is sent once while it is pending, and says why it failed', async () => {
    await openAction();
    const submit = await fill();
    const failures: [(attempt: Sent) => Promise<void>, string[]][] = [
      [(attempt) => attempt.answer(refusal('InvalidArgumentException', 'Not now.'), 400), ['was refused.', 'Not now.']],
      [
        (attempt) => attempt.answer(refusal('AccessDeniedException', 'Denied by policy.'), 403),
        ['was refused.', 'Denied by policy.'],
      ],
      [(attempt) => attempt.answer(MISSING, 400), ['was refused.', MISSING.message]],
      [
        (attempt) => attempt.answer(refusal('EmulatorUnavailable', 'No emulator.'), 502),
        ['The emulator did not answer.', 'Check the emulator.', 'may have been accepted'],
      ],
      [(attempt) => attempt.drop(), ['The EmuForge engine did not answer.', 'may have been accepted']],
    ];
    for (const [at, [fail, words]] of failures.entries()) {
      const send = dialogButton(submit);
      fireEvent.click(send);
      fireEvent.click(send);
      const attempt = await request(operation, at + 1);
      press('Cancel');
      expect(wrapper().findModal()).not.toBeNull();
      await fail(attempt);
      await waitFor(() => {
        for (const text of words) expect(dialog()).toHaveTextContent(text);
      });
      expect(requests(operation)).toHaveLength(at + 1);
    }
    expect(detail()).toContain('orders 1');
    expect(flashText()).toBe('');
    // A refusal belongs to the attempt, not to the action.
    press('Cancel');
    await closed();
    await fill();
    expect(dialog()).not.toHaveTextContent('did not answer');
  });

  it('is unavailable by name once the emulator answers 501', async () => {
    await openAction();
    const submit = await fill();
    press(submit);
    await (await request(operation)).answer({}, 501);
    await waitFor(() => expect(dialog()).toHaveTextContent(`${operation} — Not implemented by the emulator`));
    press(submit);
    expect(requests(operation)).toHaveLength(1);
    press('Cancel');
    await closed();
    // A plain stream still takes a batch when single records are not implemented.
    expect(offered()).toBe(operation === PUT);
  });

  it('shows nothing of an answer that comes after the switch to another stream', async () => {
    const page = await openAction();
    press(await fill());
    const attempt = await request(operation);
    await page.go('/other');
    const others = requests(DESCRIBE).length;
    await (await request(DESCRIBE, others)).answer(description('other'));
    await waitFor(() => expect(detail()).toBe('other 1'));
    await attempt.answer(accepted);
    expect(wrapper().findModal()).toBeNull();
    expect(flashText()).toBe('');
    expect(acceptances()).toBe('0');
    expect(page.visited).toEqual(['/other']);
    expect(detail()).toBe('other 1');
  });

  /** Submit, and let the read that says the stream is missing come before the answer. */
  async function submitThenMiss() {
    const page = await openAction();
    const submit = await fill();
    press(submit);
    const attempt = await request(operation);
    refreshPage();
    await (await request(DESCRIBE, 2)).answer(MISSING, 400);
    await waitFor(() => expect(detail()).toBe('Missing'));
    expectNothingOffered();
    return { page, submit, attempt };
  }

  it('shows how it was accepted when the stream is missing by then', async () => {
    const { page, submit, attempt } = await submitThenMiss();
    await attempt.answer(accepted);
    if ('list' in outcome) {
      expect(await screen.findByRole('heading', { name: 'The list' })).toBeVisible();
      expect(page.visited).toEqual([LIST_PATH]);
      expect(flashText()).toContain(outcome.list);
      return;
    }
    if ('dialog' in outcome) {
      await waitFor(() => expect(tableRows('Record results')).toEqual(outcome.dialog));
      expect(isDisabled(dialogButton(submit))).toBe(true);
      press(submit);
      fireEvent.click(getButton('Close', { inside: dialog() }));
      await closed();
      expect(flashText()).toBe('');
    } else {
      await closed();
      expect(flashText()).toContain(outcome.flash);
    }
    expect(acceptances()).toBe(operation === START || operation === STOP ? '1' : '0');
    expect(requests(operation)).toHaveLength(1);
    expect(page.visited).toEqual([]);
    expectNothingOffered();
  });

  it('shows why it was refused when the stream is missing by then, and sends nothing more', async () => {
    const { submit, attempt } = await submitThenMiss();
    await attempt.answer(refusal('InvalidArgumentException', 'Not now.'), 400);
    await waitFor(() => expect(dialog()).toHaveTextContent('Not now.'));
    expect(isDisabled(dialogButton(submit))).toBe(true);
    press(submit);
    press('Cancel');
    await closed();
    expect(requests(operation)).toHaveLength(1);
    expect(flashText()).toBe('');
    expectNothingOffered();
  });

  it('sends nothing from a dialog that was open when the stream went missing', async () => {
    await openAction();
    const submit = await fill();
    refreshPage();
    await (await request(DESCRIBE, 2)).answer(MISSING, 400);
    await waitFor(() => expect(detail()).toBe('Missing'));
    expect(isDisabled(dialogButton(submit))).toBe(true);
    press(submit);
    expect(requests(operation)).toHaveLength(0);
  });

  it('drops an answer that comes after a missing stream was left', async () => {
    const { page, attempt } = await submitThenMiss();
    await page.go('/other');
    await (await request(DESCRIBE, 3)).answer(description('other'));
    await waitFor(() => expect(detail()).toBe('other 1'));
    await attempt.answer(accepted);
    expect(wrapper().findModal()).toBeNull();
    expect(flashText()).toBe('');
    expect(acceptances()).toBe('0');
    expect(page.visited).toEqual(['/other']);
  });

  it('drops an answer that comes after a missing stream was left for another target', async () => {
    const { page, attempt } = await submitThenMiss();
    fireEvent.click(standIn('Switch target'));
    await (await request(DESCRIBE, 3)).answer(MISSING, 400);
    await waitFor(() => expect(detail()).toBe('Missing'));
    await attempt.answer(accepted);
    expect(wrapper().findTable()).toBeNull();
    expect(flashText()).toBe('');
    expect(acceptances()).toBe('0');
    expect(page.visited).toEqual([]);
    expect(requests(operation)).toHaveLength(1);
  });
});

describe('a missing stream', () => {
  it('offers no action and no tags from the first read on', async () => {
    open();
    await (await request(LIST_TAGS)).answer(tags());
    await (await request(DESCRIBE)).answer(MISSING, 400);
    await waitFor(() => expect(detail()).toBe('Missing'));
    expectNothingOffered();
    expect(wrapper().findModal()).toBeNull();
  });

  it('offers both again once the stream is back, with its tags read afresh from the first page', async () => {
    vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(348);
    await openStream();
    await showTags(tags(TAGS, true));
    await waitFor(() => expect(tagRows()).toHaveLength(3));
    turnPage('Next page');
    await (await request(LIST_TAGS, 2)).answer(tags([{ Key: 'd', Value: '4' }]));
    await waitFor(() => expect(tagRows()).toHaveLength(1));
    selectTag('d');
    refreshPage();
    await (await request(LIST_TAGS, 3)).answer(tags([{ Key: 'd', Value: '4' }]));
    await (await request(DESCRIBE, 2)).answer(MISSING, 400);
    await waitFor(() => expect(detail()).toBe('Missing'));
    expectNothingOffered();

    refreshPage();
    await (await request(DESCRIBE, 3)).answer(description('orders'));
    await waitFor(() => expect(detail()).toBe('orders 1'));
    expect(tagSelection('d')).toBeUndefined();
    const again = await request(LIST_TAGS, 4);
    expect(again.body).toEqual({ DeliveryStreamName: 'orders', Limit: 10 });
    await again.answer(tags([{ Key: 'd', Value: 'new' }]));
    await waitFor(() => expect(tableRows('Tags').map((cells) => cells.at(-1))).toEqual(['dnew']));
    expect(isDisabled(pageButton('Remove tags'))).toBe(true);
    expect(isDisabled(pageButton('Send test records'))).toBe(false);
  });
});
