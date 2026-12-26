import ButtonWrapper from '@cloudscape-design/components/test-utils/dom/button';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor as waitForAny, within } from '@testing-library/react';
import { useState, useSyncExternalStore } from 'react';
import { createMemoryRouter, RouterProvider, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { engineEndpoint } from '../../../../../../lib/aws/client-factory';
import type { CheckResult } from '../../../../../../lib/engine/engine-client';
import type { AreaConnection } from '../../../components/emulator-line';
import AwsArea from '../../../index';

// SQS's "Create queue" rendered inside the area's layout, as Studio's frame renders the area, against a fake engine
// behind the page's `fetch` that answers SQS's JSON 1.0 protocol (issue 489, test-criteria.md, "Unit s1").

// ---------------------------------------------------------------------------------------------------------------
// The fake engine.
// ---------------------------------------------------------------------------------------------------------------

const AWS_HOST = 'https://sqs.us-east-1.amazonaws.com/000000000000';
const ARN = 'arn:aws:sqs:us-east-1:000000000000';
const JSON_1_0 = 'application/x-amz-json-1.0';

interface FakeQueue {
  name: string;
  attributes: Record<string, string>;
  /** The names of the queues whose redrive policy names this one. */
  sources?: string[];
}

interface Answer {
  status: number;
  body: unknown;
  /** The query error header of the JSON protocol's query compatibility: `<code>;Sender`. */
  queryError?: string;
}

type EngineAnswer = Answer | 'network-error' | Promise<Answer>;

type Handler = (body: Record<string, unknown>) => EngineAnswer | undefined;

interface Sent {
  operation: string;
  body: Record<string, unknown>;
}

function ok(body: unknown): Answer {
  return { status: 200, body };
}

function refused(status: number, type: string, message: string, queryCode?: string): Answer {
  return {
    status,
    body: { __type: `com.amazonaws.sqs#${type}`, message },
    ...(queryCode === undefined ? {} : { queryError: `${queryCode};Sender` }),
  };
}

const urlOf = (name: string) => `${AWS_HOST}/${name}`;

interface KmsKey {
  id: string;
  spec: string;
  state: 'Enabled' | 'Disabled';
  aliases: string[];
}

const keyArn = (id: string) => `arn:aws:kms:us-east-1:000000000000:key/${id}`;

class FakeEngine {
  /** The queues the emulator holds, in its order. */
  queues: FakeQueue[] = [];
  /** The keys the emulator holds for the key field. */
  kmsKeys: KmsKey[] = [
    { id: 'alpha', spec: 'SYMMETRIC_DEFAULT', state: 'Enabled', aliases: ['alias/alpha'] },
    { id: 'rsa', spec: 'RSA_2048', state: 'Enabled', aliases: ['alias/rsa'] },
    { id: 'off', spec: 'SYMMETRIC_DEFAULT', state: 'Disabled', aliases: ['alias/off'] },
  ];
  readonly sent: Sent[] = [];
  /** A case's own answer to an operation; `undefined` from it leaves the emulator's. */
  readonly handlers = new Map<string, Handler>();

  on(operation: string, handler: Handler) {
    this.handlers.set(operation, handler);
  }

  of(operation: string): Sent[] {
    return this.sent.filter((sent) => sent.operation === operation);
  }

  private queue(url: unknown): FakeQueue | undefined {
    return this.queues.find((queue) => urlOf(queue.name) === url);
  }

  /** The emulator's answer: `ListQueues` pages by the index of the next queue as its token. */
  private emulator(operation: string, body: Record<string, unknown>): Answer {
    switch (operation) {
      case 'ListQueues': {
        const prefix = typeof body['QueueNamePrefix'] === 'string' ? body['QueueNamePrefix'] : '';
        const size = typeof body['MaxResults'] === 'number' ? body['MaxResults'] : 1000;
        const from = typeof body['NextToken'] === 'string' ? Number(body['NextToken']) : 0;
        const matching = this.queues.filter((queue) => queue.name.startsWith(prefix));
        const page = matching.slice(from, from + size);
        const next = from + size < matching.length ? String(from + size) : undefined;
        return ok({
          QueueUrls: page.map((queue) => urlOf(queue.name)),
          ...(next === undefined ? {} : { NextToken: next }),
        });
      }
      case 'GetQueueAttributes': {
        const queue = this.queue(body['QueueUrl']);
        return queue === undefined
          ? refused(
              400,
              'QueueDoesNotExist',
              'The specified queue does not exist.',
              'AWS.SimpleQueueService.NonExistentQueue',
            )
          : ok({ Attributes: queue.attributes });
      }
      case 'ListDeadLetterSourceQueues': {
        const queue = this.queue(body['QueueUrl']);
        return queue === undefined
          ? refused(
              400,
              'QueueDoesNotExist',
              'The specified queue does not exist.',
              'AWS.SimpleQueueService.NonExistentQueue',
            )
          : ok({ queueUrls: (queue.sources ?? []).map(urlOf) });
      }
      case 'GetQueueUrl': {
        const queue = this.queues.find((held) => held.name === body['QueueName']);
        return queue === undefined
          ? refused(
              400,
              'QueueDoesNotExist',
              'The specified queue does not exist.',
              'AWS.SimpleQueueService.NonExistentQueue',
            )
          : ok({ QueueUrl: urlOf(queue.name) });
      }
      case 'CreateQueue': {
        const name = String(body['QueueName']);
        const attributes = (body['Attributes'] ?? {}) as Record<string, string>;
        this.queues.push({ name, attributes: { QueueArn: `${ARN}:${name}`, ...attributes } });
        return ok({ QueueUrl: urlOf(name) });
      }
      default:
        return ok({});
    }
  }

  /** A KMS answer, by the operation the SDK names in `X-Amz-Target`. */
  private kms(operation: string, body: { KeyId?: string }): Response {
    const key = this.kmsKeys.find(({ id }) => id === body.KeyId);
    switch (operation) {
      case 'ListKeys':
        return Response.json({ Keys: this.kmsKeys.map(({ id }) => ({ KeyId: id, KeyArn: keyArn(id) })) });
      case 'ListAliases':
        return Response.json({
          Aliases: this.kmsKeys.flatMap(({ id, aliases }) =>
            aliases.map((AliasName) => ({ AliasName, TargetKeyId: id })),
          ),
        });
      case 'DescribeKey':
        return key === undefined
          ? Response.json({ __type: 'NotFoundException', message: 'no such key' }, { status: 400 })
          : Response.json({
              KeyMetadata: {
                KeyId: key.id,
                Arn: keyArn(key.id),
                KeyState: key.state,
                KeySpec: key.spec,
                KeyUsage: 'ENCRYPT_DECRYPT',
                KeyManager: 'CUSTOMER',
              },
            });
      default:
        return Response.json({ __type: 'UnknownOperation', message: operation }, { status: 400 });
    }
  }

  readonly fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const request = input instanceof Request ? input : new Request(String(input), init);
    if (new URL(request.url).pathname === '/__emuforge/session') {
      return new Response(JSON.stringify({ token: 'emuforge-test-token-481' }), { status: 200 });
    }
    const target = request.headers.get('x-amz-target') ?? '';
    if (target.startsWith('TrentService.')) {
      const kmsBody = JSON.parse((await request.text()) || '{}') as { KeyId?: string };
      return this.kms(target.split('.').at(-1) ?? '', kmsBody);
    }
    const operation = (request.headers.get('x-amz-target') ?? '').replace(/^AmazonSQS\./, '');
    const body = JSON.parse((await request.text()) || '{}') as Record<string, unknown>;
    this.sent.push({ operation, body });
    const own = this.handlers.get(operation)?.(body);
    const answer = await Promise.race([
      Promise.resolve(own ?? this.emulator(operation, body)),
      new Promise<never>((_, reject) => {
        request.signal.addEventListener('abort', () => {
          reject(new DOMException('The operation was aborted.', 'AbortError'));
        });
      }),
    ]);
    if (answer === 'network-error') {
      throw new TypeError('Failed to fetch');
    }
    const headers: Record<string, string> = { 'content-type': JSON_1_0 };
    if (answer.queryError !== undefined) {
      headers['x-amzn-query-error'] = answer.queryError;
    }
    return new Response(JSON.stringify(answer.body), { status: answer.status, headers });
  };
}

// ---------------------------------------------------------------------------------------------------------------
// The area as Studio's frame renders it.
// ---------------------------------------------------------------------------------------------------------------

class Connection {
  value: AreaConnection = { result: undefined, engineOrigin: undefined };
  private readonly listeners = new Set<() => void>();

  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  readonly get = () => this.value;

  set(result: CheckResult | undefined) {
    this.value = { ...this.value, result };
    act(() => {
      for (const listener of this.listeners) {
        listener();
      }
    });
  }
}

const EMULATOR_PORT = 9304;
const EMULATOR_ENDPOINT = `https://127.0.0.1:${String(EMULATOR_PORT)}`;

function connectedResult(): CheckResult {
  return { kind: 'connected', checkedAt: Date.now(), emulator: { port: EMULATOR_PORT, endpoint: EMULATOR_ENDPOINT } };
}

// Sessions and clients are held per engine endpoint for the life of the page, so each case has a port of its own.
let nextPort = 9400;
let engine: FakeEngine;
let connection: Connection;
let engineOrigin: string;

function AreaWithStudioProps() {
  const { pathname } = useLocation();
  const [seen, setSeen] = useState({ pathname, changes: 0 });
  const current = useSyncExternalStore(connection.subscribe, connection.get);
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
      connection={current}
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
  engineOrigin = engineEndpoint(nextPort);
  connection = new Connection();
  connection.value = { result: connectedResult(), engineOrigin };
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function open(path = '/aws/sqs/queues/create') {
  const router = createMemoryRouter(
    [
      { path: '/', element: <p>Studio&apos;s Home</p> },
      { path: '/aws/*', element: <AreaWithStudioProps /> },
    ],
    { initialEntries: [path] },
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
// ---------------------------------------------------------------------------------------------------------------
// Readers and actions.
// ---------------------------------------------------------------------------------------------------------------

const PAGE = createWrapper(document.body);

// Cloudscape's test-utils mark an element with a `data-awsui-test-scope-*` attribute for the length of a scoped query,
// which wakes `waitFor`'s observer of attribute changes: a check that reads through them and does not yet hold runs
// again at once, without end, and nothing else (a timer, an answer of the fake engine) gets a turn. Waits here are
// woken by what the page renders and by their interval, never by an attribute.
function waitFor<T>(check: () => T | Promise<T>): Promise<T> {
  return waitForAny(check, { mutationObserverOptions: { subtree: true, childList: true, characterData: true } });
}

const text = (element: Element) => (element.textContent ?? '').replace(/\s+/g, ' ').trim();

function h1(): HTMLElement {
  return screen.getByRole('heading', { level: 1 });
}

async function openForm(queues: FakeQueue[] = []) {
  engine.queues = queues;
  const opened = open();
  await screen.findByRole('heading', { level: 1, name: 'Create queue' });
  return opened;
}

function field(label: string) {
  const found = PAGE.findAllFormFields().find(
    (each) => text(each.findLabel()?.getElement() ?? document.body) === label,
  );
  expect(found, label).toBeDefined();
  return found as NonNullable<typeof found>;
}

function fieldError(label: string): string {
  return text(field(label).findError()?.getElement() ?? document.createElement('i'));
}

function typeName(value: string) {
  act(() => {
    field('Name').findControl()?.findInput()?.setInputValue(value);
  });
}

function chooseType(kind: 'standard' | 'fifo') {
  act(() => {
    PAGE.findTiles()?.findInputByValue(kind)?.click();
  });
}

function deduplication() {
  return PAGE.findCheckbox();
}

function toggleDeadLetter() {
  act(() => {
    PAGE.findToggle()?.findNativeInput().click();
  });
}

function selectOf(label: string) {
  const found = field(label).findControl()?.findSelect();
  expect(found, label).toBeDefined();
  return found as NonNullable<typeof found>;
}

function deadLetterSelect() {
  return selectOf('Dead-letter queue');
}

function optionLabels(select = deadLetterSelect()): string[] {
  return (select.findDropdown().findOptions() ?? []).map((option) => text(option.findLabel().getElement()));
}

function optionDescriptions(select = deadLetterSelect()): string[] {
  return (select.findDropdown().findOptions() ?? []).map((option) =>
    text(option.findDescription()?.getElement() ?? document.createElement('i')),
  );
}

async function openChoices(expected: string[]) {
  act(() => {
    deadLetterSelect().openDropdown();
  });
  await waitFor(() => {
    expect(optionLabels()).toEqual(expected);
  });
}

async function chooseDeadLetter(name: string) {
  act(() => {
    deadLetterSelect().selectOptionByValue(`${ARN}:${name}`);
  });
  await waitFor(() => {
    expect(text(deadLetterSelect().findTrigger().getElement())).toContain(name);
  });
}

function typeText(label: string, value: string) {
  act(() => {
    field(label).findControl()?.findInput()?.setInputValue(value);
  });
}

function chooseEncryption(value: 'managed' | 'kms' | 'none') {
  act(() => {
    field('Encryption').findControl()?.findRadioGroup()?.findInputByValue(value)?.click();
  });
}

async function chooseKey(id: string) {
  act(() => {
    selectOf('KMS key').openDropdown();
  });
  await waitFor(() => {
    expect(optionLabels(selectOf('KMS key')).length).toBeGreaterThan(0);
  });
  act(() => {
    selectOf('KMS key').selectOptionByValue(keyArn(id));
  });
}

function addTag(key: string, value: string) {
  act(() => {
    PAGE.findAttributeEditor()?.findAddButton().click();
  });
  const rows = PAGE.findAttributeEditor()?.findRows() ?? [];
  const row = rows.at(-1);
  act(() => {
    row?.findField(1)?.findControl()?.findInput()?.setInputValue(key);
    row?.findField(2)?.findControl()?.findInput()?.setInputValue(value);
  });
}

function tagErrors(): string[] {
  return (PAGE.findAttributeEditor()?.findRows() ?? [])
    .flatMap((row) => [row.findField(1)?.findError(), row.findField(2)?.findError()])
    .map((error) => text(error?.getElement() ?? document.createElement('i')))
    .filter((message) => message !== '');
}

function submitButton(): HTMLElement {
  return within(PAGE.findForm()?.getElement() as HTMLElement).getByRole('button', { name: /^Create queue$|Creating/ });
}

function submit() {
  fireEvent.click(submitButton());
}

function isDisabled(element: Element): boolean {
  return (element as HTMLButtonElement).disabled || element.getAttribute('aria-disabled') === 'true';
}

function flashItems(): [string, string][] {
  return (PAGE.findFlashbar()?.findItems() ?? []).map((item) => [
    text(item.findHeader()?.getElement() ?? document.createElement('i')),
    text(item.findContent()?.getElement() ?? document.createElement('i')),
  ]);
}

/** The form's own alert, not the area's notice above it. */
function formAlertElement(): HTMLElement | undefined {
  return createWrapper(PAGE.findForm()?.getElement() as HTMLElement)
    .findAlert()
    ?.getElement();
}

function formAlert(): string {
  return text(formAlertElement() ?? document.createElement('i'));
}

const standardQueue = (name: string): FakeQueue => ({ name, attributes: { QueueArn: `${ARN}:${name}` } });
const fifoQueue = (name: string): FakeQueue => ({
  name,
  attributes: { QueueArn: `${ARN}:${name}`, FifoQueue: 'true' },
});

// ---------------------------------------------------------------------------------------------------------------

describe('"Create queue", opened', () => {
  it('directly in the area’s router: the crumbs, "Queues" leading to the list and "Create queue" not a link, and SQS’s side navigation with "Queues" current', async () => {
    await openForm();

    const group = PAGE.findBreadcrumbGroup()?.getElement() as HTMLElement;
    expect(text(group)).toContain('EmuForge');
    const crumbs = (PAGE.findBreadcrumbGroup()?.findBreadcrumbLinks() ?? []).map((crumb) => text(crumb.getElement()));
    expect(crumbs).toEqual(['EmuForge', 'AWS', 'SQS', 'Queues', 'Create queue']);
    const links = within(group).getAllByRole('link');
    const queues = links.find((link) => text(link) === 'Queues');
    expect(queues).toHaveAttribute('href', '/aws/sqs/queues');
    expect(links.find((link) => text(link) === 'Create queue' && link.hasAttribute('href'))).toBeUndefined();

    const navigation = PAGE.findSideNavigation();
    expect(text(navigation?.findHeaderLink()?.getElement() as HTMLElement)).toBe('SQS');
    expect(text(navigation?.findActiveLink()?.getElement() as HTMLElement)).toBe('Queues');
  });

  it('the h1, the notice, the name’s rule, Standard chosen, no deduplication field, the switch off', async () => {
    await openForm();

    expect(h1()).toHaveTextContent('Create queue');
    expect(screen.getByText('These queues are in your local emulator')).toBeInTheDocument();
    expect(text(field('Name').findConstraint()?.getElement() as HTMLElement)).toBe(
      "1 to 80 characters: letters, numbers, hyphens (-) and underscores (_). A FIFO queue's name ends with .fifo, counted in the 80.",
    );
    expect(PAGE.findTiles()?.findInputByValue('standard')?.getElement().checked).toBe(true);
    expect(deduplication()).toBeNull();
    expect(PAGE.findToggle()?.findNativeInput().getElement().checked).toBe(false);
    expect(PAGE.findSelect()).toBeNull();
  });

  it('FIFO chosen: "Content-based deduplication" shown, off; Standard again: hidden', async () => {
    await openForm();

    chooseType('fifo');
    expect(text(deduplication()?.getElement() as HTMLElement)).toContain('Content-based deduplication');
    expect(deduplication()?.findNativeInput().getElement().checked).toBe(false);

    chooseType('standard');
    expect(deduplication()).toBeNull();
  });
});

describe('"Create queue", checked before sending', () => {
  it('a name that breaks its rule, submitted: its message under the field, nothing sent', async () => {
    await openForm();

    submit();
    expect(fieldError('Name')).toBe('Enter a name.');

    typeName('orders.fifo');
    submit();
    expect(fieldError('Name')).toBe("Only a FIFO queue's name ends with .fifo. Choose FIFO or change the name.");
    expect(document.activeElement).toBe(field('Name').findControl()?.findInput()?.findNativeInput().getElement());
    expect(engine.sent).toEqual([]);
  });

  it('the switch on, no queue chosen, submitted: "Choose a dead-letter queue.", nothing sent', async () => {
    await openForm();
    typeName('orders');
    toggleDeadLetter();

    submit();

    expect(fieldError('Dead-letter queue')).toBe('Choose a dead-letter queue.');
    expect(engine.of('GetQueueUrl')).toEqual([]);
    expect(engine.of('CreateQueue')).toEqual([]);
  });

  it('a maximum receives out of range: its message, nothing sent', async () => {
    engine.queues = [standardQueue('dead')];
    await openForm(engine.queues);
    typeName('orders');
    toggleDeadLetter();
    await openChoices(['dead']);
    await chooseDeadLetter('dead');
    act(() => {
      field('Maximum receives').findControl()?.findInput()?.setInputValue('0');
    });

    submit();

    expect(fieldError('Maximum receives')).toBe('Enter a whole number from 1 to 1000.');
    expect(engine.of('CreateQueue')).toEqual([]);
  });
});

describe('"Create queue", the dead-letter field', () => {
  it('with Standard: the standard queues, described, and the description names the kind; with FIFO: the FIFO ones', async () => {
    await openForm([standardQueue('dead'), fifoQueue('dead.fifo'), standardQueue('plain')]);
    toggleDeadLetter();

    expect(text(field('Dead-letter queue').findDescription()?.getElement() as HTMLElement)).toBe(
      "Only standard queues: a dead-letter queue is of the queue's own type.",
    );
    await openChoices(['dead', 'plain']);
    expect(optionDescriptions()).toEqual([`Standard · ${ARN}:dead`, `Standard · ${ARN}:plain`]);

    chooseType('fifo');
    expect(text(field('Dead-letter queue').findDescription()?.getElement() as HTMLElement)).toBe(
      "Only FIFO queues: a dead-letter queue is of the queue's own type.",
    );
    await openChoices(['dead.fifo']);
    expect(optionDescriptions()).toEqual([`FIFO · ${ARN}:dead.fifo`]);
  });

  it('a FIFO queue chosen, then Standard: the choice is cleared and create is refused until a queue is chosen; the name or maximum receives changed keeps it', async () => {
    await openForm([standardQueue('dead'), fifoQueue('dead.fifo')]);
    typeName('orders.fifo');
    chooseType('fifo');
    toggleDeadLetter();
    await openChoices(['dead.fifo']);
    await chooseDeadLetter('dead.fifo');

    typeName('jobs.fifo');
    typeText('Maximum receives', '5');
    expect(text(deadLetterSelect().findTrigger().getElement())).toContain('dead.fifo');

    chooseType('standard');
    typeName('orders');
    expect(text(deadLetterSelect().findTrigger().getElement())).toContain('Choose a queue');
    submit();
    expect(fieldError('Dead-letter queue')).toBe('Choose a dead-letter queue.');
    expect(engine.of('CreateQueue')).toEqual([]);

    chooseType('fifo');
    typeName('orders.fifo');
    expect(text(deadLetterSelect().findTrigger().getElement())).toContain('Choose a queue');
    submit();
    expect(fieldError('Dead-letter queue')).toBe('Choose a dead-letter queue.');
    expect(engine.of('CreateQueue')).toEqual([]);
  });

  it('a Type change that clears the chosen queue says so at the field, naming it, until a queue is chosen or the toggle is off', async () => {
    await openForm([standardQueue('dead'), fifoQueue('dead.fifo')]);
    const notice = () => text(field('Dead-letter queue').getElement());
    const sentence = "dead.fifo was cleared: a dead-letter queue is of the queue's own type.";
    typeName('orders.fifo');
    chooseType('fifo');
    toggleDeadLetter();
    await openChoices(['dead.fifo']);
    await chooseDeadLetter('dead.fifo');
    expect(notice()).not.toContain('was cleared');

    chooseType('standard');
    expect(notice()).toContain(sentence);

    await openChoices(['dead']);
    await chooseDeadLetter('dead');
    expect(notice()).not.toContain('was cleared');

    chooseType('fifo');
    expect(notice()).toContain("dead was cleared: a dead-letter queue is of the queue's own type.");
    toggleDeadLetter();
    toggleDeadLetter();
    expect(notice()).not.toContain('was cleared');
  });

  it('the dead-letter and KMS selects keep their names from their fields', async () => {
    await openForm([standardQueue('dead')]);
    toggleDeadLetter();
    const form = within(PAGE.findForm()?.getElement() as HTMLElement);
    expect(form.getByRole('button', { name: /Dead-letter queue/ })).toBeDefined();
    chooseEncryption('kms');
    expect(form.getByRole('button', { name: /KMS key/ })).toBeDefined();
  });

  it('(order) the list for Standard answers after Type changed to FIFO: the field shows the FIFO list', async () => {
    await openForm([standardQueue('dead'), fifoQueue('dead.fifo')]);
    toggleDeadLetter();
    let release: (answer: Answer) => void = () => undefined;
    let held = false;
    engine.on('ListQueues', () => {
      if (held) {
        return undefined;
      }
      held = true;
      return new Promise<Answer>((resolve) => (release = resolve));
    });
    act(() => {
      deadLetterSelect().openDropdown();
    });
    await waitFor(() => {
      expect(engine.of('ListQueues')).toHaveLength(1);
    });

    chooseType('fifo');
    await act(async () => {
      release({ status: 200, body: { QueueUrls: [urlOf('dead')] } });
      await Promise.resolve();
    });
    await openChoices(['dead.fifo']);
  });

  it('no queue of the kind: "No standard queues in the emulator", "No FIFO queues in the emulator"', async () => {
    await openForm([fifoQueue('dead.fifo')]);
    toggleDeadLetter();

    act(() => {
      deadLetterSelect().openDropdown();
    });
    await waitFor(() => {
      expect(text(deadLetterSelect().findDropdown().getElement())).toContain('No standard queues in the emulator');
    });
    act(() => {
      deadLetterSelect().closeDropdown();
    });

    engine.queues = [standardQueue('dead')];
    chooseType('fifo');
    act(() => {
      deadLetterSelect().openDropdown();
    });
    await waitFor(() => {
      expect(text(deadLetterSelect().findDropdown().getElement())).toContain('No FIFO queues in the emulator');
    });
  });

  it('opened again with the same type and no filter: read afresh, a queue added outside offered, one removed gone', async () => {
    await openForm();
    toggleDeadLetter();
    const dropdownText = () => text(deadLetterSelect().findDropdown().getElement());
    const offered = () => deadLetterSelect().findDropdown().findOptionByValue(`${ARN}:dead`);
    const openEmpty = async () => {
      act(() => {
        deadLetterSelect().openDropdown();
      });
      await waitFor(() => {
        expect(dropdownText()).toContain('No standard queues in the emulator');
      });
    };
    const close = () => {
      act(() => {
        deadLetterSelect().closeDropdown();
      });
    };
    const firstPage = { MaxResults: 50 };

    await openEmpty();
    expect(engine.of('ListQueues').map((sent) => sent.body)).toEqual([firstPage]);
    close();

    engine.queues = [standardQueue('dead')];
    await openChoices(['dead']);
    await waitFor(() => {
      expect(offered()).not.toBeNull();
    });
    expect(optionDescriptions()).toEqual([`Standard · ${ARN}:dead`]);
    expect(engine.of('ListQueues').map((sent) => sent.body)).toEqual([firstPage, firstPage]);
    close();

    engine.queues = [];
    await openEmpty();
    expect(optionLabels()).toEqual([]);
    expect(offered()).toBeNull();
    expect(dropdownText()).not.toContain(`${ARN}:dead`);
    expect(engine.of('ListQueues').map((sent) => sent.body)).toEqual([firstPage, firstPage, firstPage]);
  });

  it('a filter is sent as the name prefix', async () => {
    await openForm([standardQueue('dead')]);
    toggleDeadLetter();
    act(() => {
      deadLetterSelect().openDropdown();
    });
    await waitFor(() => {
      expect(optionLabels()).toEqual(['dead']);
    });

    act(() => {
      deadLetterSelect().findFilteringInput()?.setInputValue('zz');
    });
    await waitFor(() => {
      expect(engine.of('ListQueues').at(-1)?.body).toEqual({ MaxResults: 50, QueueNamePrefix: 'zz' });
    });
  });

  it('the list fails to load: the failure in the field, with a retry', async () => {
    engine.on('ListQueues', () => refused(500, 'InternalError', 'boom'));
    await openForm([standardQueue('dead')]);
    toggleDeadLetter();

    act(() => {
      deadLetterSelect().openDropdown();
    });
    await waitFor(() => {
      expect(text(deadLetterSelect().findDropdown().getElement())).toContain('The queues could not be loaded');
    });
    const retry = deadLetterSelect().findErrorRecoveryButton();
    expect(retry).not.toBeNull();
    engine.handlers.delete('ListQueues');
    const before = engine.of('ListQueues').length;
    act(() => {
      retry?.click();
    });
    await waitFor(() => {
      expect(optionLabels()).toEqual(['dead']);
    });
    expect(engine.of('ListQueues').length).toBeGreaterThan(before);
  });

  it('a queue chosen and maximum receives 3, create: RedrivePolicy with the chosen ARN and 3, no read of the queue between the choice and the create', async () => {
    const { router } = await openForm([standardQueue('dead')]);
    typeName('orders');
    toggleDeadLetter();
    await openChoices(['dead']);
    await chooseDeadLetter('dead');
    typeText('Maximum receives', '3');
    const reads = engine.of('GetQueueAttributes').length;

    submit();

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/aws/sqs/queues/queue/orders');
    });
    expect(engine.of('CreateQueue').map((sent) => sent.body)).toEqual([
      {
        QueueName: 'orders',
        Attributes: { RedrivePolicy: `{"deadLetterTargetArn":"${ARN}:dead","maxReceiveCount":"3"}` },
      },
    ]);
    const createdAt = engine.sent.findIndex((sent) => sent.operation === 'CreateQueue');
    expect(engine.sent.slice(0, createdAt).filter((sent) => sent.operation === 'GetQueueAttributes')).toHaveLength(
      reads,
    );
  });
});

describe('"Create queue", maximum message size', () => {
  it('shows its rule; empty sends nothing, 2048 sends 2048', async () => {
    await openForm();
    expect(text(field('Maximum message size - optional').findConstraint()?.getElement() as HTMLElement)).toBe(
      "In bytes, 1024 to 1048576. Empty: the emulator's own, 1048576.",
    );
    typeName('orders');
    submit();
    await waitFor(() => {
      expect(engine.of('CreateQueue')).toHaveLength(1);
    });
    expect(engine.of('CreateQueue')[0]?.body).toEqual({ QueueName: 'orders' });
  });

  it('2048: MaximumMessageSize "2048"', async () => {
    await openForm();
    typeName('orders');
    typeText('Maximum message size - optional', '2048');
    submit();
    await waitFor(() => {
      expect(engine.of('CreateQueue')).toHaveLength(1);
    });
    expect(engine.of('CreateQueue')[0]?.body).toEqual({
      QueueName: 'orders',
      Attributes: { MaximumMessageSize: '2048' },
    });
  });

  it.each(['1023', '1048577', '1.5', 'abc'])('%s: refused at the field, nothing sent', async (value) => {
    await openForm();
    typeName('orders');
    typeText('Maximum message size - optional', value);

    submit();

    expect(fieldError('Maximum message size - optional')).toBe('Enter a whole number of bytes from 1024 to 1048576.');
    expect(engine.of('CreateQueue')).toEqual([]);
    expect(engine.of('GetQueueUrl')).toEqual([]);
  });
});

describe('"Create queue", encryption', () => {
  it('starts on "SQS managed key" with each option’s sentence; create sends neither KmsMasterKeyId nor SqsManagedSseEnabled', async () => {
    await openForm();
    const group = field('Encryption').findControl()?.findRadioGroup();
    expect(group?.findInputByValue('managed')?.getElement().checked).toBe(true);
    const sentences = (group?.findButtons() ?? []).map((button) => text(button.getElement()));
    expect(sentences).toEqual([
      'SQS managed keyNothing is sent. The queue reports SQS managed encryption.',
      'KMS keyThe queue reports the chosen key.',
      'NoneThe queue reports no encryption.',
    ]);
    typeName('orders');

    submit();

    await waitFor(() => {
      expect(engine.of('CreateQueue')).toHaveLength(1);
    });
    expect(engine.of('CreateQueue')[0]?.body).toEqual({ QueueName: 'orders' });
  });

  it('"None": SqsManagedSseEnabled "false"', async () => {
    await openForm();
    typeName('orders');
    chooseEncryption('none');

    submit();

    await waitFor(() => {
      expect(engine.of('CreateQueue')).toHaveLength(1);
    });
    expect(engine.of('CreateQueue')[0]?.body['Attributes']).toEqual({ SqsManagedSseEnabled: 'false' });
  });

  it('"KMS key": the key field offers only enabled symmetric keys, with its description', async () => {
    await openForm();
    chooseEncryption('kms');

    expect(text(field('KMS key').findDescription()?.getElement() as HTMLElement)).toBe(
      'Only enabled symmetric keys: the emulator refuses a message sent under a disabled key, a key pending deletion and a key that is not symmetric.',
    );
    act(() => {
      selectOf('KMS key').openDropdown();
    });
    await waitFor(() => {
      expect(optionLabels(selectOf('KMS key'))).toEqual(['alias/alpha']);
    });
  });

  it('"KMS key": without a key refused at the field; with one KmsMasterKeyId its ARN alone', async () => {
    await openForm();
    typeName('orders');
    chooseEncryption('kms');

    submit();
    expect(fieldError('KMS key')).toBe('Choose a KMS key.');
    expect(engine.of('CreateQueue')).toEqual([]);

    await chooseKey('alpha');
    submit();
    await waitFor(() => {
      expect(engine.of('CreateQueue')).toHaveLength(1);
    });
    expect(engine.of('CreateQueue')[0]?.body['Attributes']).toEqual({ KmsMasterKeyId: keyArn('alpha') });
  });

  it('back to "SQS managed key": the key field is gone and no key is sent', async () => {
    await openForm();
    typeName('orders');
    chooseEncryption('kms');
    await chooseKey('alpha');
    chooseEncryption('managed');
    expect(
      PAGE.findAllFormFields().some((each) => text(each.findLabel()?.getElement() ?? document.body) === 'KMS key'),
    ).toBe(false);

    submit();

    await waitFor(() => {
      expect(engine.of('CreateQueue')).toHaveLength(1);
    });
    expect(engine.of('CreateQueue')[0]?.body).toEqual({ QueueName: 'orders' });
  });
});

describe('"Create queue", tags', () => {
  it('a = 1 and b = empty: both sent, the empty value kept', async () => {
    await openForm();
    typeName('orders');
    addTag('a', '1');
    addTag('b', '');

    submit();

    await waitFor(() => {
      expect(engine.of('CreateQueue')).toHaveLength(1);
    });
    expect(engine.of('CreateQueue')[0]?.body).toEqual({ QueueName: 'orders', tags: { a: '1', b: '' } });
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
    ['a key starting aws:', [['aws:x', '1']], 'A key cannot begin with “aws:”.'],
    ['a key of 129 characters', [['k'.repeat(129), '1']], 'A key can have up to 128 characters.'],
    ['a value of 257 characters', [['a', 'v'.repeat(257)]], 'A value can have up to 256 characters.'],
  ] as const)('%s: refused at its row, nothing sent', async (_name, rows, message) => {
    await openForm();
    typeName('orders');
    for (const [key, value] of rows) {
      addTag(key, value);
    }

    submit();

    expect(tagErrors()).toEqual([message]);
    expect(engine.of('CreateQueue')).toEqual([]);
    expect(engine.of('GetQueueUrl')).toEqual([]);
  });

  it('a 51st row cannot be added', async () => {
    await openForm();
    for (let index = 0; index < 50; index += 1) {
      addTag(`k${String(index)}`, '');
    }
    expect(PAGE.findAttributeEditor()?.findAddButton().getElement()).toHaveAttribute('aria-disabled', 'true');
    expect(text(PAGE.findAttributeEditor()?.getElement() as HTMLElement)).toContain('A queue can have up to 50 tags.');
  });
});

describe('"Create queue", sent', () => {
  it('a taken name: "A queue named {name} already exists." with "Open {name}" to its page, no CreateQueue', async () => {
    await openForm([standardQueue('orders')]);
    typeName('orders');

    submit();

    await waitFor(() => {
      expect(fieldError('Name')).toContain('A queue named orders already exists.');
    });
    const link = within(field('Name').findError()?.getElement() as HTMLElement).getByRole('link', {
      name: 'Open orders',
    });
    expect(link).toHaveAttribute('href', '/aws/sqs/queues/queue/orders');
    expect(engine.of('GetQueueUrl').map((sent) => sent.body)).toEqual([{ QueueName: 'orders' }]);
    expect(engine.of('CreateQueue')).toEqual([]);
    expect(flashItems()).toEqual([]);
  });

  it('a refused CreateQueue: "Create queue failed" with code and message on the form, the fields as entered, "Create queue" enabled again', async () => {
    engine.on('CreateQueue', () =>
      refused(
        400,
        'InvalidParameterValue',
        'Value {...} for parameter RedrivePolicy is invalid. Reason: Dead letter target does not exist.',
      ),
    );
    await openForm([standardQueue('dead')]);
    typeName('orders');
    toggleDeadLetter();
    await openChoices(['dead']);
    await chooseDeadLetter('dead');

    submit();

    await waitFor(() => {
      expect(formAlert()).toContain('Create queue failed');
    });
    expect(formAlert()).toContain(
      'InvalidParameterValue: Value {...} for parameter RedrivePolicy is invalid. Reason: Dead letter target does not exist.',
    );
    expect(field('Name').findControl()?.findInput()?.getInputValue()).toBe('orders');
    expect(text(deadLetterSelect().findTrigger().getElement())).toContain('dead');
    expect(isDisabled(submitButton())).toBe(false);
    expect(flashItems()).toEqual([]);
    await waitFor(() => {
      expect(formAlertElement()?.contains(document.activeElement)).toBe(true);
    });
  });

  it('a refused CreateQueue keeps the chosen key, queue, size and tags', async () => {
    engine.on('CreateQueue', () => refused(400, 'InvalidParameterValue', 'no'));
    await openForm([standardQueue('dead')]);
    typeName('orders');
    typeText('Maximum message size - optional', '2048');
    chooseEncryption('kms');
    await chooseKey('alpha');
    toggleDeadLetter();
    await openChoices(['dead']);
    await chooseDeadLetter('dead');
    addTag('a', '1');

    submit();

    await waitFor(() => {
      expect(formAlert()).toContain('Create queue failed');
    });
    expect(text(selectOf('KMS key').findTrigger().getElement())).toContain('alias/alpha');
    expect(text(deadLetterSelect().findTrigger().getElement())).toContain('dead');
    expect(field('Maximum message size - optional').findControl()?.findInput()?.getInputValue()).toBe('2048');
    expect(PAGE.findAttributeEditor()?.findRows()).toHaveLength(1);
  });

  it.each(['GetQueueUrl', 'CreateQueue'])(
    '%s answers 501: "Not implemented by the emulator" naming it, nothing reported as created',
    async (operation) => {
      engine.on(operation, () => refused(501, 'NotImplemented', 'not here'));
      const { router } = await openForm();
      typeName('orders');

      submit();

      await waitFor(() => {
        expect(formAlert()).toContain('Not implemented by the emulator');
      });
      expect(formAlert()).toContain(`The emulator answered 501 Not Implemented for ${operation}.`);
      expect(router.state.location.pathname).toBe('/aws/sqs/queues/create');
      expect(flashItems()).toEqual([]);
      if (operation === 'GetQueueUrl') {
        expect(engine.of('CreateQueue')).toEqual([]);
      }
    },
  );

  it('success: the new queue’s page with "Created queue {name}"', async () => {
    const { router } = await openForm([fifoQueue('dead.fifo')]);
    typeName('orders.fifo');
    chooseType('fifo');
    act(() => {
      deduplication()?.findNativeInput().click();
    });
    toggleDeadLetter();
    await openChoices(['dead.fifo']);
    await chooseDeadLetter('dead.fifo');
    act(() => {
      field('Maximum receives').findControl()?.findInput()?.setInputValue('3');
    });

    submit();

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/aws/sqs/queues/queue/orders.fifo');
    });
    await waitFor(() => {
      expect(flashItems()).toEqual([['', 'Created queue orders.fifo']]);
    });
    expect(engine.of('CreateQueue').map((sent) => sent.body)).toEqual([
      {
        QueueName: 'orders.fifo',
        Attributes: {
          FifoQueue: 'true',
          ContentBasedDeduplication: 'true',
          RedrivePolicy: `{"deadLetterTargetArn":"${ARN}:dead.fifo","maxReceiveCount":"3"}`,
        },
      },
    ]);
  });

  it('in flight: "Create queue" loading and disabled', async () => {
    let answer: (value: Answer) => void = () => undefined;
    engine.on('CreateQueue', () => new Promise<Answer>((resolve) => (answer = resolve)));
    await openForm();
    typeName('orders');

    submit();

    await waitFor(() => {
      expect(engine.of('CreateQueue')).toHaveLength(1);
    });
    expect(isDisabled(submitButton())).toBe(true);
    expect(new ButtonWrapper(submitButton() as HTMLButtonElement).findLoadingIndicator()).not.toBeNull();
    expect(text(PAGE.findForm()?.getElement() as HTMLElement)).toContain('Creating the queue');
    submit();
    await act(async () => {
      answer({ status: 200, body: { QueueUrl: urlOf('orders') } });
      await Promise.resolve();
    });
    expect(engine.of('CreateQueue')).toHaveLength(1);
  });
});

describe('"Create queue", "Cancel"', () => {
  function cancel() {
    fireEvent.click(within(PAGE.findForm()?.getElement() as HTMLElement).getByRole('button', { name: 'Cancel' }));
  }

  it('untouched: the queue list at once', async () => {
    const { router } = await openForm();

    cancel();

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/aws/sqs/queues');
    });
  });

  it('after a change: "Discard what you entered?"; "Keep editing" keeps the form, "Discard" leaves to the queue list', async () => {
    const { router } = await openForm();
    chooseType('fifo');

    cancel();
    const dialog = await screen.findByRole('dialog');
    expect(text(dialog)).toContain('Discard what you entered?');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Keep editing' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    expect(router.state.location.pathname).toBe('/aws/sqs/queues/create');
    expect(PAGE.findTiles()?.findInputByValue('fifo')?.getElement().checked).toBe(true);

    cancel();
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Discard' }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/aws/sqs/queues');
    });
  });
});
