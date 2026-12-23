import createWrapper from '@cloudscape-design/components/test-utils/dom';
import type SelectWrapper from '@cloudscape-design/components/test-utils/dom/select';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { createMemoryRouter, RouterProvider, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { engineEndpoint } from '../../../../../../lib/aws/client-factory';
import type { CheckResult } from '../../../../../../lib/engine/engine-client';
import type { AreaConnection } from '../../../components/emulator-line';
import { PageFlashContext, type PageFlash } from '../../../components/page-flash';
import AwsArea from '../../../index';
import { CreateTablePage } from './create-table-page';

// DynamoDB's "Create table", S3, rendered inside the area's layout as Studio's frame renders the area, against a fake
// engine behind the page's `fetch` that answers DynamoDB's JSON 1.0 protocol (issue 496, test-criteria.md, "Unit s2 —
// .../dynamodb/pages/create-table-page.test.tsx").

// ---------------------------------------------------------------------------------------------------------------
// The fake engine.
// ---------------------------------------------------------------------------------------------------------------

interface Answer {
  status: number;
  body: unknown;
}

interface Sent {
  operation: string;
  body: Record<string, unknown>;
}

function refused(status: number, code: string, message: string): Answer {
  return { status, body: { __type: `com.amazonaws.dynamodb.v20120810#${code}`, message } };
}

/** The keys the emulator holds, for the "KMS key" field: any spec, and a disabled one. */
const KEYS = [
  { id: 'alpha', spec: 'SYMMETRIC_DEFAULT', state: 'Enabled', alias: 'alias/alpha' },
  { id: 'rsa', spec: 'RSA_2048', state: 'Enabled', alias: 'alias/rsa' },
  { id: 'off', spec: 'SYMMETRIC_DEFAULT', state: 'Disabled', alias: 'alias/off' },
];

const keyArn = (id: string) => `arn:aws:kms:us-east-1:000000000000:key/${id}`;

/** The emulator's answer to the KMS reads of the key field. */
function kmsAnswer(operation: string, body: Record<string, unknown>): Answer {
  switch (operation) {
    case 'ListKeys':
      return { status: 200, body: { Keys: KEYS.map(({ id }) => ({ KeyId: id, KeyArn: keyArn(id) })) } };
    case 'ListAliases':
      return {
        status: 200,
        body: { Aliases: KEYS.map(({ id, alias }) => ({ AliasName: alias, TargetKeyId: id })) },
      };
    case 'DescribeKey': {
      const key = KEYS.find(({ id }) => id === body['KeyId']);
      return key === undefined
        ? refused(400, 'NotFoundException', 'no such key')
        : {
            status: 200,
            body: {
              KeyMetadata: {
                KeyId: key.id,
                Arn: keyArn(key.id),
                KeyState: key.state,
                KeySpec: key.spec,
                KeyUsage: 'ENCRYPT_DECRYPT',
              },
            },
          };
    }
    default:
      return refused(400, 'UnknownOperation', operation);
  }
}

class FakeEngine {
  readonly sent: Sent[] = [];
  /** The answer to `CreateTable`; by default the emulator's acceptance. */
  createAnswer: () => Answer | Promise<Answer> = () => ({ status: 200, body: { TableDescription: {} } });

  of(operation: string): Sent[] {
    return this.sent.filter((sent) => sent.operation === operation);
  }

  readonly fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const request = input instanceof Request ? input : new Request(String(input), init);
    if (new URL(request.url).pathname === '/__emuforge/session') {
      return new Response(JSON.stringify({ token: 'emuforge-test-token-496' }), { status: 200 });
    }
    const target = request.headers.get('x-amz-target') ?? '';
    const operation = target.replace('DynamoDB_20120810.', '').replace('TrentService.', '');
    const body = JSON.parse((await request.text()) || '{}') as Record<string, unknown>;
    this.sent.push({ operation, body });
    let answer: Answer = { status: 200, body: {} };
    if (target.startsWith('TrentService.')) answer = kmsAnswer(operation, body);
    else if (operation === 'CreateTable') answer = await this.createAnswer();
    return new Response(JSON.stringify(answer.body), {
      status: answer.status,
      headers: { 'content-type': 'application/x-amz-json-1.0' },
    });
  };
}

// ---------------------------------------------------------------------------------------------------------------
// The area as Studio's frame renders it.
// ---------------------------------------------------------------------------------------------------------------

const EMULATOR_PORT = 9307;

function connectedResult(): CheckResult {
  return {
    kind: 'connected',
    checkedAt: Date.now(),
    emulator: { port: EMULATOR_PORT, endpoint: `https://127.0.0.1:${String(EMULATOR_PORT)}` },
  };
}

let nextPort = 9700;
let engine: FakeEngine;
let connection: AreaConnection;

function AreaWithStudioProps() {
  const { pathname } = useLocation();
  const [seen, setSeen] = useState({ pathname, changes: 0 });
  let changes = seen.changes;
  if (seen.pathname !== pathname) {
    changes += 1;
    setSeen({ pathname, changes });
  }
  return (
    <AwsArea
      headerSelector="#top-bar"
      onPageTitle={() => undefined}
      onContentTarget={() => undefined}
      routeChanges={changes}
      connection={connection}
    />
  );
}

function matchMedia(query: string): MediaQueryList {
  return {
    media: query,
    matches: false,
    onchange: null,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  } as unknown as MediaQueryList;
}

beforeEach(() => {
  engine = new FakeEngine();
  vi.stubGlobal('fetch', engine.fetch);
  vi.stubGlobal('matchMedia', matchMedia);
  nextPort += 1;
  connection = { result: connectedResult(), engineOrigin: engineEndpoint(nextPort) };
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const CREATE_PATH = '/aws/dynamodb/tables/create';

function open() {
  const router = createMemoryRouter(
    [
      { path: '/', element: <p>Studio&apos;s Home</p> },
      { path: '/aws/*', element: <AreaWithStudioProps /> },
    ],
    { initialEntries: [CREATE_PATH] },
  );
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const result = render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { ...result, router };
}

// ---------------------------------------------------------------------------------------------------------------
// Readers and writers.
// ---------------------------------------------------------------------------------------------------------------

const PAGE = createWrapper(document.body);

const text = (element: Element) => (element.textContent ?? '').replace(/\s+/g, ' ').trim();

/** The form's field labelled `label` (a label's text, without "- optional"). */
function field(label: string) {
  const found = PAGE.findAllFormFields().find((each) => {
    const shown = each.findLabel()?.getElement();
    return shown !== undefined && text(shown).replace(/ - optional$/, '') === label;
  });
  expect(found).toBeDefined();
  return found as NonNullable<typeof found>;
}

function input(label: string): HTMLInputElement {
  return field(label).findControl()?.findInput()?.findNativeInput().getElement() as HTMLInputElement;
}

function type(label: string, value: string) {
  act(() => {
    field(label).findControl()?.findInput()?.setInputValue(value);
  });
}

function chooseKeyType(label: 'Partition key' | 'Sort key', value: 'S' | 'N' | 'B') {
  const select = () => field(label).findSecondaryControl()?.findSelect();
  act(() => {
    select()?.openDropdown();
  });
  act(() => {
    select()?.selectOptionByValue(value);
  });
}

function chooseMode(value: 'on-demand' | 'provisioned') {
  act(() => {
    field('Capacity mode').findControl()?.findRadioGroup()?.findInputByValue(value)?.click();
  });
}

function radioButtons(label: string) {
  return field(label).findControl()?.findRadioGroup()?.findButtons() ?? [];
}

/** The sentence of each option of a radio field, by the option's label. */
function sentences(label: string): Record<string, string> {
  return Object.fromEntries(
    radioButtons(label).map((button) => {
      const sentence = text(button.findDescription()?.getElement() ?? document.body);
      return [text(button.findLabel().getElement()).replace(sentence, '').trim(), sentence];
    }),
  );
}

function choose(label: string, value: string) {
  act(() => {
    field(label).findControl()?.findRadioGroup()?.findInputByValue(value)?.click();
  });
}

function keySelect(): SelectWrapper {
  return field('KMS key').findControl()?.findSelect() as SelectWrapper;
}

async function chooseKey(value: string) {
  const select = keySelect();
  act(() => {
    select.openDropdown();
  });
  await waitFor(() => {
    expect(select.findDropdown().findOptionByValue(value)).not.toBeNull();
  });
  act(() => {
    select.selectOptionByValue(value);
  });
}

function deletionProtection(): HTMLInputElement {
  return screen.getByRole('checkbox', { name: /Deletion protection/ });
}

function addTag(key: string, value: string) {
  const editor = PAGE.findAttributeEditor();
  expect(editor).not.toBeNull();
  act(() => {
    editor?.findAddButton().click();
  });
  const row = (PAGE.findAttributeEditor()?.findRows().length ?? 0) - 1;
  act(() => {
    PAGE.findAttributeEditor()
      ?.findRow(row + 1)
      ?.findField(1)
      ?.findControl()
      ?.findInput()
      ?.setInputValue(key);
    PAGE.findAttributeEditor()
      ?.findRow(row + 1)
      ?.findField(2)
      ?.findControl()
      ?.findInput()
      ?.setInputValue(value);
  });
}

function tagErrors(): string[] {
  return (PAGE.findAttributeEditor()?.findRows() ?? []).flatMap((row) =>
    [1, 2].flatMap((column) => {
      const error = row.findField(column)?.findError()?.getElement();
      return error === undefined ? [] : [text(error)];
    }),
  );
}

function messageOf(label: string): string | undefined {
  const error = field(label).findError()?.getElement();
  return error === undefined ? undefined : text(error);
}

function constraintOf(label: string): string | undefined {
  const constraint = field(label).findConstraint()?.getElement();
  return constraint === undefined ? undefined : text(constraint);
}

/** The failure shown inside the form (the page's other alert is the area's local-emulator notice). */
function formAlert() {
  const form = document.querySelector('form');
  return form === null ? null : createWrapper(form).findAlert();
}

function createButton(): HTMLElement {
  return screen.getByRole('button', { name: 'Create table' });
}

function cancelButton(): HTMLElement {
  return screen.getByRole('button', { name: 'Cancel' });
}

function isDisabled(element: Element): boolean {
  return (element as HTMLButtonElement).disabled || element.getAttribute('aria-disabled') === 'true';
}

async function opened() {
  const result = open();
  await waitFor(() => {
    expect(screen.getByRole('heading', { level: 1, name: 'Create table' })).toBeInTheDocument();
  });
  return result;
}

function fillValid() {
  type('Table name', 'orders');
  type('Partition key', 'customer');
}

const NAME_RULE = '3 to 255 characters: letters (A-Z, a-z), digits, underscores (_), periods (.) and hyphens (-).';
const UNITS_RULE = 'A whole number of 1 or more.';

// ---------------------------------------------------------------------------------------------------------------

describe('the form as it opens', () => {
  it('the constraint texts under "Table name", "Partition key", "Sort key - optional" and the capacity units', async () => {
    await opened();

    expect(constraintOf('Table name')).toBe(NAME_RULE);
    expect(constraintOf('Partition key')).toBe('1 to 255 characters.');
    expect(constraintOf('Sort key')).toBe('Up to 255 characters.');
    expect(text(field('Sort key').findLabel()?.getElement() as HTMLElement)).toBe('Sort key - optional');

    chooseMode('provisioned');

    expect(constraintOf('Read capacity units')).toBe(UNITS_RULE);
    expect(constraintOf('Write capacity units')).toBe(UNITS_RULE);
    expect(input('Read capacity units').value).toBe('5');
    expect(input('Write capacity units').value).toBe('5');
  });

  it('the keys’ types start as String, the mode as On-demand; the crumbs; the notice names "tables"', async () => {
    await opened();

    expect(text(field('Partition key').findSecondaryControl()?.getElement() as HTMLElement)).toContain('String');
    expect(text(field('Sort key').findSecondaryControl()?.getElement() as HTMLElement)).toContain('String');
    expect(
      field('Capacity mode').findControl()?.findRadioGroup()?.findInputByValue('on-demand')?.getElement(),
    ).toBeChecked();
    expect(PAGE.findAllFormFields().map((each) => text(each.findLabel()?.getElement() ?? document.body))).not.toContain(
      'Read capacity units',
    );
    const crumbs = (PAGE.findBreadcrumbGroup()?.findBreadcrumbLinks() ?? []).map((crumb) => text(crumb.getElement()));
    expect(crumbs).toEqual(['EmuForge', 'AWS', 'DynamoDB', 'Tables', 'Create table']);
    expect(screen.getByText('These tables are in your local emulator')).toBeInTheDocument();
    expect(engine.sent).toEqual([]);
  });
});

describe('the checks at "Create table"', () => {
  it.each([
    ['', 'Enter a table name.'],
    ['ab', 'The name must have 3 to 255 characters.'],
    ['a'.repeat(256), 'The name must have 3 to 255 characters.'],
    ['my table', 'Use only letters, digits, underscore (_), period (.) and hyphen (-).'],
    ['a/b', 'Use only letters, digits, underscore (_), period (.) and hyphen (-).'],
    ['tablé', 'Use only letters, digits, underscore (_), period (.) and hyphen (-).'],
  ])('table name %j → %s, focus on it, nothing sent', async (name, message) => {
    await opened();
    type('Table name', name);
    type('Partition key', 'pk');

    fireEvent.click(createButton());

    expect(messageOf('Table name')).toBe(message);
    expect(constraintOf('Table name')).toBe(NAME_RULE);
    expect(document.activeElement).toBe(input('Table name'));
    expect(engine.sent).toEqual([]);
  });

  it.each([
    ['Partition key', '', 'Enter a partition key.'],
    ['Partition key', 'k'.repeat(256), 'A key name can have up to 255 characters.'],
    ['Sort key', 'k'.repeat(256), 'A key name can have up to 255 characters.'],
    ['Sort key', 'customer', 'The sort key must differ from the partition key.'],
  ])('%s %j → %s, focus on it, nothing sent', async (label, value, message) => {
    await opened();
    type('Table name', 'orders');
    type('Partition key', 'customer');
    type(label, value);

    fireEvent.click(createButton());

    expect(messageOf(label)).toBe(message);
    expect(document.activeElement).toBe(input(label));
    expect(engine.sent).toEqual([]);
  });

  it.each([
    ['Read capacity units', '0'],
    ['Read capacity units', '-1'],
    ['Read capacity units', '1.5'],
    ['Read capacity units', ''],
    ['Write capacity units', 'ten'],
  ])('provisioned, %s %j → "Enter a whole number of 1 or more.", focus on it, nothing sent', async (label, value) => {
    await opened();
    fillValid();
    chooseMode('provisioned');
    type(label, value);

    fireEvent.click(createButton());

    expect(messageOf(label)).toBe('Enter a whole number of 1 or more.');
    expect(document.activeElement).toBe(input(label));
    expect(engine.sent).toEqual([]);
  });

  it('several fields fail: each shows its message, focus on the first', async () => {
    await opened();
    type('Sort key', 'k'.repeat(256));

    fireEvent.click(createButton());

    expect(messageOf('Table name')).toBe('Enter a table name.');
    expect(messageOf('Partition key')).toBe('Enter a partition key.');
    expect(messageOf('Sort key')).toBe('A key name can have up to 255 characters.');
    expect(document.activeElement).toBe(input('Table name'));
    expect(engine.sent).toEqual([]);
  });

  it('a name of 3 and one of 255 characters of the alphabet pass', async () => {
    await opened();
    type('Partition key', 'pk');
    for (const name of ['a-.', `A_9${'z'.repeat(252)}`]) {
      type('Table name', name);
      fireEvent.click(createButton());
      expect(messageOf('Table name')).toBeUndefined();
    }
  });
});

describe('sending', () => {
  it('on-demand, no sort key: one CreateTable of the partition key and PAY_PER_REQUEST', async () => {
    await opened();
    fillValid();

    fireEvent.click(createButton());

    await waitFor(() => {
      expect(engine.of('CreateTable')).toHaveLength(1);
    });
    expect(engine.of('CreateTable')[0]?.body).toEqual({
      TableName: 'orders',
      KeySchema: [{ AttributeName: 'customer', KeyType: 'HASH' }],
      AttributeDefinitions: [{ AttributeName: 'customer', AttributeType: 'S' }],
      BillingMode: 'PAY_PER_REQUEST',
    });
  });

  it('provisioned with a sort key and other types: both keys, their types and the units', async () => {
    await opened();
    fillValid();
    chooseKeyType('Partition key', 'B');
    type('Sort key', 'placed');
    chooseKeyType('Sort key', 'N');
    chooseMode('provisioned');
    type('Read capacity units', '5');
    type('Write capacity units', '7');

    fireEvent.click(createButton());

    await waitFor(() => {
      expect(engine.of('CreateTable')).toHaveLength(1);
    });
    expect(engine.of('CreateTable')[0]?.body).toEqual({
      TableName: 'orders',
      KeySchema: [
        { AttributeName: 'customer', KeyType: 'HASH' },
        { AttributeName: 'placed', KeyType: 'RANGE' },
      ],
      AttributeDefinitions: [
        { AttributeName: 'customer', AttributeType: 'B' },
        { AttributeName: 'placed', AttributeType: 'N' },
      ],
      BillingMode: 'PROVISIONED',
      ProvisionedThroughput: { ReadCapacityUnits: 5, WriteCapacityUnits: 7 },
    });
  });

  it('in flight: the button disabled, focus kept on it, and a second press sends nothing', async () => {
    let release: (answer: Answer) => void = () => undefined;
    engine.createAnswer = () => new Promise<Answer>((resolve) => (release = resolve));
    const { router } = await opened();
    fillValid();
    const button = createButton();
    act(() => {
      button.focus();
    });

    fireEvent.click(button);
    fireEvent.click(button);

    await waitFor(() => {
      expect(isDisabled(createButton())).toBe(true);
    });
    fireEvent.click(createButton());
    expect(document.activeElement).toBe(createButton());
    expect(engine.of('CreateTable')).toHaveLength(1);

    act(() => {
      release({ status: 200, body: { TableDescription: {} } });
    });
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/aws/dynamodb/tables/table/orders');
    });
    expect(engine.of('CreateTable')).toHaveLength(1);
  });

  it.each(['without a description', 'on-demand', 'provisioned'] as const)(
    'success %s: the table’s page opens with "Table {name} is being created." handed to it',
    async (mode) => {
      const schema = [{ AttributeName: 'customer', KeyType: 'HASH' }];
      const definitions = [{ AttributeName: 'customer', AttributeType: 'S' }];
      if (mode === 'on-demand') {
        schema.push({ AttributeName: 'placed', KeyType: 'RANGE' });
        definitions.push({ AttributeName: 'placed', AttributeType: 'N' });
      }
      if (mode !== 'without a description') {
        engine.createAnswer = () => ({
          status: 200,
          body: {
            TableDescription: {
              TableName: 'orders',
              TableStatus: 'CREATING',
              KeySchema: schema,
              AttributeDefinitions: definitions,
              ...(mode === 'on-demand'
                ? { BillingModeSummary: { BillingMode: 'PAY_PER_REQUEST' } }
                : { ProvisionedThroughput: { ReadCapacityUnits: 5, WriteCapacityUnits: 7 } }),
            },
          },
        });
      }
      const handOver = vi.fn<PageFlash['handOver']>();
      const show = vi.fn<PageFlash['show']>();
      const router = createMemoryRouter(
        [
          {
            path: '/aws/dynamodb/tables/create',
            element: (
              <PageFlashContext.Provider value={{ show, handOver }}>
                <CreateTablePage connection={connection} params={{}} />
              </PageFlashContext.Provider>
            ),
          },
        ],
        { initialEntries: [CREATE_PATH] },
      );
      render(
        <QueryClientProvider client={new QueryClient()}>
          <RouterProvider router={router} />
        </QueryClientProvider>,
      );
      fillValid();
      if (mode === 'on-demand') {
        type('Sort key', 'placed');
        chooseKeyType('Sort key', 'N');
      } else if (mode === 'provisioned') {
        chooseMode('provisioned');
        type('Read capacity units', '5');
        type('Write capacity units', '7');
      }

      fireEvent.click(createButton());

      await waitFor(() => {
        expect(handOver).toHaveBeenCalledTimes(1);
      });
      const [to, result, note] = handOver.mock.calls[0] ?? [];
      expect(to).toBe('/aws/dynamodb/tables/table/orders');
      expect(result?.map((item) => [item.type, item.content])).toEqual([['success', 'Table orders is being created.']]);
      expect(show).not.toHaveBeenCalled();
      expect(engine.of('CreateTable').map(({ body }) => body)).toEqual([
        {
          TableName: 'orders',
          KeySchema: schema,
          AttributeDefinitions: definitions,
          ...(mode === 'provisioned'
            ? { BillingMode: 'PROVISIONED', ProvisionedThroughput: { ReadCapacityUnits: 5, WriteCapacityUnits: 7 } }
            : { BillingMode: 'PAY_PER_REQUEST' }),
        },
      ]);
      expect(note).toEqual(
        mode === 'without a description'
          ? undefined
          : {
              name: 'orders',
              status: 'CREATING',
              partition: 'customer (S)',
              sort: mode === 'on-demand' ? 'placed (N)' : '-',
              capacity: mode === 'on-demand' ? 'On-demand' : 'Provisioned (5 read, 7 write)',
            },
      );
    },
  );

  it('refusal: the form kept with its values, the failure with its code and message above the buttons', async () => {
    engine.createAnswer = () => refused(400, 'ResourceInUseException', 'Table already exists: orders');
    const { router } = await opened();
    fillValid();
    type('Sort key', 'placed');

    fireEvent.click(createButton());

    const alert = await waitFor(() => {
      const found = formAlert();
      expect(found).not.toBeNull();
      return (found as NonNullable<typeof found>).getElement();
    });
    expect(text(alert)).toContain('Creating the table failed');
    expect(text(alert)).toContain('ResourceInUseException: Table already exists: orders');
    expect(alert.compareDocumentPosition(createButton()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(router.state.location.pathname).toBe(CREATE_PATH);
    expect(input('Table name').value).toBe('orders');
    expect(input('Partition key').value).toBe('customer');
    expect(input('Sort key').value).toBe('placed');
    expect(isDisabled(createButton())).toBe(false);
    expect(engine.of('CreateTable')).toHaveLength(1);
    expect(engine.of('DescribeTable')).toHaveLength(0);
  });

  it('a refusal of 501 or AccessDenied: their own words', async () => {
    engine.createAnswer = () => ({ status: 501, body: { __type: 'NotImplemented', message: 'no' } });
    await opened();
    fillValid();

    fireEvent.click(createButton());

    await waitFor(() => {
      expect(text(formAlert()?.getElement() ?? document.createElement('i'))).toContain(
        'The emulator answered 501 Not Implemented for CreateTable.',
      );
    });

    engine.createAnswer = () => refused(403, 'AccessDeniedException', 'no policy allows it');
    fireEvent.click(createButton());

    await waitFor(() => {
      expect(text(formAlert()?.getElement() ?? document.createElement('i'))).toContain(
        'CreateTable was refused: no policy allows it',
      );
    });
  });
});

describe('"Cancel"', () => {
  it('nothing changed: leaves for the table list at once', async () => {
    const { router } = await opened();

    fireEvent.click(cancelButton());

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/aws/dynamodb/tables');
    });
    expect(PAGE.findModal()).toBeNull();
  });

  it('a value typed and removed again: leaves at once', async () => {
    const { router } = await opened();
    type('Table name', 'x');
    type('Table name', '');

    fireEvent.click(cancelButton());

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/aws/dynamodb/tables');
    });
  });

  it.each([
    ['a name', () => type('Table name', 'orders')],
    ['a key type', () => chooseKeyType('Sort key', 'N')],
    ['the capacity mode', () => chooseMode('provisioned')],
  ])('with %s changed: the discard dialog; "Keep editing" keeps the form, "Discard" leaves', async (_, changeIt) => {
    const { router } = await opened();
    changeIt();

    fireEvent.click(cancelButton());

    await waitFor(() => {
      expect(text(PAGE.findModal()?.findHeader().getElement() ?? document.body)).toBe('Discard what you entered?');
    });
    expect(router.state.location.pathname).toBe(CREATE_PATH);
    fireEvent.click(
      within(PAGE.findModal()?.getElement() as HTMLElement).getByRole('button', { name: 'Keep editing' }),
    );
    await waitFor(() => {
      expect(PAGE.findModal()).toBeNull();
    });
    expect(router.state.location.pathname).toBe(CREATE_PATH);

    fireEvent.click(cancelButton());
    await waitFor(() => {
      expect(PAGE.findModal()).not.toBeNull();
    });
    fireEvent.click(within(PAGE.findModal()?.getElement() as HTMLElement).getByRole('button', { name: 'Discard' }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/aws/dynamodb/tables');
    });
    expect(engine.of('CreateTable')).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Issue 681: the options described, and what the emulator holds chosen.
// ---------------------------------------------------------------------------------------------------------------

/** The one `CreateTable` the form sent. */
async function sentCreate(): Promise<Record<string, unknown>> {
  await waitFor(() => {
    expect(engine.of('CreateTable')).toHaveLength(1);
  });
  return engine.of('CreateTable')[0]?.body as Record<string, unknown>;
}

const MEMBERS = ['TableClass', 'DeletionProtectionEnabled', 'SSESpecification', 'StreamSpecification', 'Tags'];

describe('the options described', () => {
  it('each key type shows its sentence', async () => {
    await opened();

    for (const label of ['Partition key', 'Sort key'] as const) {
      const select = field(label).findSecondaryControl()?.findSelect();
      act(() => {
        select?.openDropdown();
      });
      const sentenceOf = (value: string) =>
        text(select?.findDropdown().findOptionByValue(value)?.findDescription()?.getElement() ?? document.body);
      expect([sentenceOf('S'), sentenceOf('N'), sentenceOf('B')]).toEqual([
        'Attribute type S.',
        'Attribute type N.',
        'Attribute type B.',
      ]);
      act(() => {
        select?.closeDropdown();
      });
    }
  });

  it('each capacity option shows its sentence', async () => {
    await opened();

    expect(sentences('Capacity mode')).toEqual({
      'On-demand': 'The table reads billing mode PAY_PER_REQUEST.',
      Provisioned: 'The table reads the read and write capacity units given below.',
    });
  });
});

describe('what the form sends beyond its first fields', () => {
  it('nothing changed: the request holds none of the new members', async () => {
    await opened();
    fillValid();

    fireEvent.click(createButton());

    const body = await sentCreate();
    for (const member of MEMBERS) {
      expect(body).not.toHaveProperty(member);
    }
  });

  it('table class: Standard-IA is sent, each option shows its sentence', async () => {
    await opened();

    expect(sentences('Table class')).toEqual({
      Standard: 'The table reads class STANDARD.',
      'Standard-IA': 'The table reads class STANDARD_INFREQUENT_ACCESS.',
    });
    fillValid();
    choose('Table class', 'infrequent');
    fireEvent.click(createButton());

    expect((await sentCreate())['TableClass']).toBe('STANDARD_INFREQUENT_ACCESS');
  });

  it('deletion protection: off at the start; on is sent, its description shown', async () => {
    await opened();

    expect(deletionProtection()).not.toBeChecked();
    expect(text(document.body)).toContain('The emulator refuses to delete the table while this is on.');
    fillValid();
    fireEvent.click(deletionProtection());
    fireEvent.click(createButton());

    expect((await sentCreate())['DeletionProtectionEnabled']).toBe(true);
  });

  it('encryption starts on "Owned by DynamoDB"; "KMS key" shows the key field on "Default key" with its sentence', async () => {
    await opened();

    expect(sentences('Encryption')).toEqual({
      'Owned by DynamoDB': 'Nothing is sent. The table reports no key.',
      'KMS key': 'The table reports encryption KMS and the chosen key.',
    });
    expect(PAGE.findAllFormFields().map((each) => text(each.findLabel()?.getElement() ?? document.body))).not.toContain(
      'KMS key',
    );
    choose('Encryption', 'kms');

    expect(text(field('KMS key').getElement())).toContain('Default key');
    expect(text(field('KMS key').getElement())).toContain(
      'No key is sent. The table reports the key of alias/aws/dynamodb.',
    );
  });

  it('the settings sit in containers: Table, Capacity, Table class and deletion protection, Encryption, Stream', async () => {
    await opened();

    const headings = screen.getAllByRole('heading', { level: 2 }).map((each) => each.textContent);
    expect(headings.slice(headings.indexOf('Table'), headings.indexOf('Table') + 5)).toEqual([
      'Table',
      'Capacity',
      'Table class and deletion protection',
      'Encryption',
      'Stream',
    ]);
  });

  it('the key select is named once by its field label, and its trigger still reads the chosen option', async () => {
    await opened();
    choose('Encryption', 'kms');

    const trigger = within(field('KMS key').getElement()).getByRole('button', { name: /KMS key/ });
    expect(trigger.getAttribute('aria-label') ?? '').not.toMatch(/KMS key.*KMS key/);
    expect(
      (trigger.getAttribute('aria-labelledby') ?? '').length + (trigger.getAttribute('aria-label') ?? '').length,
    ).toBeGreaterThan(0);
    expect(trigger.textContent).toContain('Default key');
  });

  it('the key field offers every enabled key whatever its spec, and not a disabled one', async () => {
    await opened();
    choose('Encryption', 'kms');
    const select = keySelect();

    act(() => {
      select.openDropdown();
    });
    await waitFor(() => {
      expect(select.findDropdown().findOptionByValue(keyArn('alpha'))).not.toBeNull();
    });

    expect(
      select
        .findDropdown()
        .findOptions()
        .map((option) => option.getElement().getAttribute('data-value')),
    ).toEqual(['', keyArn('alpha'), keyArn('rsa')]);
  });

  it('"KMS key" with "Default key": SSESpecification enabled, type KMS, no key', async () => {
    await opened();
    fillValid();
    choose('Encryption', 'kms');
    fireEvent.click(createButton());

    expect((await sentCreate())['SSESpecification']).toEqual({ Enabled: true, SSEType: 'KMS' });
  });

  it('"KMS key" with a key: SSESpecification carries its ARN', async () => {
    await opened();
    fillValid();
    choose('Encryption', 'kms');
    await chooseKey(keyArn('rsa'));
    fireEvent.click(createButton());

    expect((await sentCreate())['SSESpecification']).toEqual({
      Enabled: true,
      SSEType: 'KMS',
      KMSMasterKeyId: keyArn('rsa'),
    });
  });

  it('back to "Owned by DynamoDB": no SSESpecification', async () => {
    await opened();
    fillValid();
    choose('Encryption', 'kms');
    await chooseKey(keyArn('alpha'));
    choose('Encryption', 'owned');
    fireEvent.click(createButton());

    expect(await sentCreate()).not.toHaveProperty('SSESpecification');
  });

  it('stream: "Off" sends nothing', async () => {
    await opened();
    fillValid();
    fireEvent.click(createButton());

    expect(await sentCreate()).not.toHaveProperty('StreamSpecification');
  });

  it('stream: each view type sends StreamEnabled true with it, and each option shows its sentence', async () => {
    await opened();

    expect(sentences('Stream')).toEqual({
      Off: 'Nothing is sent. The table has no stream.',
      'Keys only': 'A stream of the keys of changed items.',
      'New image': 'A stream of each item as it is after a change.',
      'Old image': 'A stream of each item as it was before a change.',
      'New and old images': 'A stream of each item before and after a change.',
    });
  });

  it.each(['KEYS_ONLY', 'NEW_IMAGE', 'OLD_IMAGE', 'NEW_AND_OLD_IMAGES'])('stream %s is sent', async (view) => {
    await opened();
    fillValid();
    choose('Stream', view);
    fireEvent.click(createButton());

    expect((await sentCreate())['StreamSpecification']).toEqual({ StreamEnabled: true, StreamViewType: view });
  });
});

describe('tags', () => {
  it('a = 1 and b = "": both sent, the empty value kept', async () => {
    await opened();
    fillValid();
    addTag('a', '1');
    addTag('b', '');
    fireEvent.click(createButton());

    expect((await sentCreate())['Tags']).toEqual([
      { Key: 'a', Value: '1' },
      { Key: 'b', Value: '' },
    ]);
  });

  it.each([
    [
      'a key used twice',
      [
        ['a', '1'],
        ['a', '2'],
      ],
      'This key is already used.',
    ],
    ['an aws: key', [['aws:x', '1']], 'A key cannot begin with “aws:”.'],
    ['a key of 129 characters', [['k'.repeat(129), '1']], 'A key can have up to 128 characters.'],
    ['a value of 257 characters', [['a', 'v'.repeat(257)]], 'A value can have up to 256 characters.'],
  ] as const)('%s is refused at the row and nothing is sent', async (_, rows, message) => {
    await opened();
    fillValid();
    for (const [key, value] of rows) addTag(key as string, value as string);

    fireEvent.click(createButton());

    expect(engine.of('CreateTable')).toHaveLength(0);
    if (message !== undefined) {
      expect(tagErrors()).toContain(message);
    }
  });
});

describe('the tag limit', () => {
  it('a 51st row cannot be added: "Add tag" is unavailable at 50 rows with the reason', async () => {
    await opened();
    for (let index = 0; index < 50; index += 1) {
      act(() => {
        PAGE.findAttributeEditor()?.findAddButton().click();
      });
    }

    expect(PAGE.findAttributeEditor()?.findRows()).toHaveLength(50);
    expect(PAGE.findAttributeEditor()?.findAddButton().getElement()).toHaveAttribute('aria-disabled', 'true');
    expect(PAGE.findAttributeEditor()?.getElement().textContent).toContain('A table can have up to 50 tags.');
  });
});

describe('a refusal after the new choices', () => {
  it('the form keeps every choice', async () => {
    engine.createAnswer = () => refused(400, 'ValidationException', 'no');
    const { router } = await opened();
    fillValid();
    choose('Table class', 'infrequent');
    fireEvent.click(deletionProtection());
    choose('Encryption', 'kms');
    await chooseKey(keyArn('rsa'));
    choose('Stream', 'NEW_IMAGE');
    addTag('a', '1');

    fireEvent.click(createButton());

    await waitFor(() => {
      expect(formAlert()).not.toBeNull();
    });
    expect(router.state.location.pathname).toBe(CREATE_PATH);
    expect(radioButtons('Table class').map((button) => button.findNativeInput().getElement().checked)).toEqual([
      false,
      true,
    ]);
    expect(deletionProtection()).toBeChecked();
    expect(field('Encryption').findControl()?.findRadioGroup()?.findInputByValue('kms')?.getElement()).toBeChecked();
    expect(text(field('KMS key').getElement())).toContain('alias/rsa');
    expect(field('Stream').findControl()?.findRadioGroup()?.findInputByValue('NEW_IMAGE')?.getElement()).toBeChecked();
    expect(PAGE.findAttributeEditor()?.findRows()).toHaveLength(1);
  });
});
