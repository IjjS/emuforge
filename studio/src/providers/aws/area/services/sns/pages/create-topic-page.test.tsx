import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { createMemoryRouter, RouterProvider, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { RequestError } from '../../../../../../lib/aws/request';
import type { CheckResult } from '../../../../../../lib/engine/engine-client';
import type { AreaConnection } from '../../../components/emulator-line';
import AwsArea from '../../../index';
import * as api from '../api';

// S2 rendered inside the area's layout, with the calls of `api.ts` answered by the case (`api.test.ts` proves the
// calls against a fake engine). The topic's page it leads to is s1's, its tabs replaced by stand-ins.

vi.mock('../api', async (importOriginal) => {
  const real = await importOriginal<typeof import('../api')>();
  return { ...real, createTopic: vi.fn(), getTopic: vi.fn(), listTopics: vi.fn() };
});

vi.mock('../components/subscriptions-tab', () => ({ SubscriptionsTab: () => <div data-testid="stand-in" /> }));
vi.mock('../components/publish-tab', () => ({ PublishTab: () => <div data-testid="stand-in" /> }));

const CREATE_PATH = '/aws/sns/topics/create';
const ARN = 'arn:aws:sns:us-east-1:000000000000:orders';
const FIFO_ARN = 'arn:aws:sns:us-east-1:000000000000:jobs.fifo';
const STANDARD_RULE = '1 to 256 characters: letters, digits, hyphens and underscores.';
const FIFO_RULE = '1 to 256 characters: letters, digits, hyphens and underscores, ending with .fifo.';

const EMULATOR = { port: 9309, endpoint: 'https://127.0.0.1:9309' };
const connection: AreaConnection = {
  result: { kind: 'connected', checkedAt: Date.now(), emulator: EMULATOR } as CheckResult,
  engineOrigin: 'http://127.0.0.1:8309',
};

let router: ReturnType<typeof createMemoryRouter>;
const where = () => router.state.location.pathname;

function AreaWithStudioProps() {
  const location = useLocation();
  const [seen, setSeen] = useState({ pathname: location.pathname, changes: 0 });
  let changes = seen.changes;
  if (seen.pathname !== location.pathname) {
    changes += 1;
    setSeen({ pathname: location.pathname, changes });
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
  vi.clearAllMocks();
  vi.stubGlobal('matchMedia', matchMedia);
  vi.mocked(api.listTopics).mockResolvedValue({ arns: [] });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function open() {
  router = createMemoryRouter(
    [
      { path: '/', element: <p>Studio&apos;s Home</p> },
      { path: '/aws/*', element: <AreaWithStudioProps /> },
    ],
    { initialEntries: [CREATE_PATH] },
  );
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

const PAGE = createWrapper(document.body);

function nameField() {
  return fieldByLabel('Name');
}

/** The form field whose label is `label`. */
function fieldByLabel(label: string) {
  const field = PAGE.findAllFormFields().find((each) => each.findLabel()?.getElement().textContent === label);
  expect(field).toBeDefined();
  if (field === undefined) {
    throw new Error(`no field ${label}`);
  }
  return field;
}

/** The native input of the field `label`. */
function inputOf(label: string): HTMLInputElement {
  const input = fieldByLabel(label).getElement().querySelector('input');
  if (input === null) {
    throw new Error(`no input in ${label}`);
  }
  return input;
}

function type(label: string, value: string) {
  fireEvent.change(inputOf(label), { target: { value } });
}

function chooseKind(kind: 'standard' | 'fifo') {
  PAGE.findTiles()?.findInputByValue(kind)?.click();
}

function submit() {
  fireEvent.click(screen.getByRole('button', { name: 'Create topic' }));
}

async function opened() {
  await waitFor(() => {
    expect(screen.getByRole('heading', { level: 1, name: 'Create topic' })).toBeInTheDocument();
  });
}

describe('Create topic', () => {
  it('opens on "Standard" with the standard constraint text; "FIFO" → the FIFO constraint text and the checkbox', async () => {
    open();
    await opened();
    expect(PAGE.findTiles()?.findInputByValue('standard')?.getElement().checked).toBe(true);
    expect(fieldByLabel('Name').findConstraint()?.getElement().textContent).toBe(STANDARD_RULE);
    expect(screen.queryByText('Content-based deduplication')).not.toBeInTheDocument();
    chooseKind('fifo');
    expect(fieldByLabel('Name').findConstraint()?.getElement().textContent).toBe(FIFO_RULE);
    expect(screen.getByText('Content-based deduplication')).toBeInTheDocument();
    expect(PAGE.findCheckbox()?.findNativeInput().getElement().checked).toBe(false);
  });

  it('a name at fault → its message at the field and nothing sent; the constraint text stays', async () => {
    open();
    await opened();
    submit();
    expect(nameField().findError()?.getElement().textContent).toBe('Enter a name.');
    type('Name', 'my topic');
    submit();
    expect(nameField().findError()?.getElement().textContent).toBe(
      'A name can hold letters, digits, hyphens and underscores only.',
    );
    expect(nameField().findConstraint()?.getElement().textContent).toBe(STANDARD_RULE);
    chooseKind('fifo');
    type('Name', 'plain');
    submit();
    expect(nameField().findError()?.getElement().textContent).toBe("A FIFO topic's name ends with .fifo.");
    expect(nameField().findConstraint()?.getElement().textContent).toBe(FIFO_RULE);
    type('Name', 'ok.fifo');
    type('Display name - optional', 'x'.repeat(101));
    submit();
    expect(fieldByLabel('Display name - optional').findError()?.getElement().textContent).toBe(
      'The display name can have up to 100 characters.',
    );
    expect(api.createTopic).not.toHaveBeenCalled();
  });

  it('a standard topic with a display name → created with them; the topic opens with "Topic {name} is ready"', async () => {
    vi.mocked(api.createTopic).mockResolvedValue(ARN);
    vi.mocked(api.getTopic).mockResolvedValue({
      found: true,
      topic: { arn: ARN, displayName: 'Shown', fifo: false, contentBasedDeduplication: false },
    });
    open();
    await opened();
    type('Name', 'orders');
    type('Display name - optional', 'Shown');
    submit();
    await waitFor(() => {
      expect(screen.getByText('Topic orders is ready')).toBeInTheDocument();
    });
    expect(vi.mocked(api.createTopic).mock.calls[0]?.[1]).toEqual({
      name: 'orders',
      displayName: 'Shown',
      fifo: false,
      contentBasedDeduplication: false,
    });
    expect(where()).toBe(`/aws/sns/topics/topic/${encodeURIComponent(ARN)}`);
  });

  it('a FIFO topic with content-based deduplication → created so', async () => {
    vi.mocked(api.createTopic).mockResolvedValue(FIFO_ARN);
    vi.mocked(api.getTopic).mockResolvedValue({
      found: true,
      topic: { arn: FIFO_ARN, fifo: true, contentBasedDeduplication: true },
    });
    open();
    await opened();
    chooseKind('fifo');
    type('Name', 'jobs.fifo');
    PAGE.findCheckbox()?.findNativeInput().click();
    submit();
    await waitFor(() => {
      expect(screen.getByText('Topic jobs.fifo is ready')).toBeInTheDocument();
    });
    expect(vi.mocked(api.createTopic).mock.calls[0]?.[1]).toEqual({
      name: 'jobs.fifo',
      fifo: true,
      contentBasedDeduplication: true,
    });
  });

  it('a refusal → the form stays with the code and message', async () => {
    vi.mocked(api.createTopic).mockRejectedValue(
      new RequestError({
        kind: 'other',
        operation: 'CreateTopic',
        code: 'InvalidParameter',
        message: 'Invalid parameter: Attributes Reason: Topic already exists with different attributes',
      }),
    );
    open();
    await opened();
    type('Name', 'orders');
    type('Display name - optional', 'Other');
    submit();
    await waitFor(() => {
      expect(screen.getByText('InvalidParameter')).toBeInTheDocument();
    });
    expect(
      screen.getByText(/Invalid parameter: Attributes Reason: Topic already exists with different attributes/),
    ).toBeInTheDocument();
    expect(where()).toBe(CREATE_PATH);
    expect(inputOf('Name').value).toBe('orders');
    expect(inputOf('Display name - optional').value).toBe('Other');
  });

  it('while creating, the button reads "Creating" and a second press sends nothing', async () => {
    let finish: (arn: string) => void = () => undefined;
    vi.mocked(api.createTopic).mockImplementation(
      () =>
        new Promise<string>((resolve) => {
          finish = resolve;
        }),
    );
    vi.mocked(api.getTopic).mockResolvedValue({
      found: true,
      topic: { arn: ARN, fifo: false, contentBasedDeduplication: false },
    });
    open();
    await opened();
    type('Name', 'orders');
    submit();
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Creating/ })).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: /Creating/ }));
    fireEvent.submit(screen.getByRole('button', { name: /Creating/ }).closest('form') as HTMLFormElement);
    expect(api.createTopic).toHaveBeenCalledTimes(1);
    finish(ARN);
    await waitFor(() => {
      expect(screen.getByText('Topic orders is ready')).toBeInTheDocument();
    });
  });

  it('"Cancel" with nothing entered → the topics list at once', async () => {
    open();
    await opened();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => {
      expect(where()).toBe('/aws/sns/topics');
    });
    expect(screen.queryByText('Discard what you entered?')).not.toBeInTheDocument();
  });

  it('"Cancel" after an entry → the discard dialog; "Keep editing" keeps the form, "Discard" leaves', async () => {
    open();
    await opened();
    type('Name', 'orders');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(await screen.findByText('Discard what you entered?')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Keep editing' }));
    await waitFor(() => {
      expect(screen.queryByText('Discard what you entered?')).not.toBeInTheDocument();
    });
    expect(where()).toBe(CREATE_PATH);
    expect(inputOf('Name').value).toBe('orders');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Discard' }));
    await waitFor(() => {
      expect(where()).toBe('/aws/sns/topics');
    });
  });

  it('"Cancel" after choosing FIFO alone → the discard dialog', async () => {
    open();
    await opened();
    chooseKind('fifo');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(await screen.findByText('Discard what you entered?')).toBeInTheDocument();
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Issue 681, T1: the encryption key is a choice of the emulator's keys; the tags are the area's tags field.
// ---------------------------------------------------------------------------------------------------------------

interface KmsKey {
  id: string;
  spec: string;
  state: 'Enabled' | 'Disabled';
  aliases: string[];
}

const KEYS: KmsKey[] = [
  { id: 'alpha', spec: 'SYMMETRIC_DEFAULT', state: 'Enabled', aliases: ['alias/alpha'] },
  { id: 'rsa', spec: 'RSA_2048', state: 'Enabled', aliases: ['alias/rsa'] },
  { id: 'off', spec: 'SYMMETRIC_DEFAULT', state: 'Disabled', aliases: ['alias/off'] },
  { id: 'beta', spec: 'SYMMETRIC_DEFAULT', state: 'Enabled', aliases: ['alias/beta'] },
];
const keyArn = (id: string) => `arn:aws:kms:us-east-1:000000000000:key/${id}`;
const KEY_SENTENCE = 'No key is sent. The topic reports no key.';
const KEY_DESCRIPTION =
  'Only enabled symmetric keys: the emulator refuses a publish under a disabled key, a key pending deletion and a key that is not symmetric.';

/** The emulator's KMS behind the page's `fetch`: the session route, then `ListKeys`, `ListAliases` and `DescribeKey`. */
async function answerKms(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const request = input instanceof Request ? input : new Request(input, init);
  if (new URL(request.url).pathname === '/__emuforge/session') {
    return Response.json({ token: 'token-1' });
  }
  const operation = request.headers.get('x-amz-target')?.split('.').at(-1) ?? '';
  const body = JSON.parse((await request.text()) || '{}') as { KeyId?: string };
  switch (operation) {
    case 'ListKeys':
      return Response.json({ Keys: KEYS.map(({ id }) => ({ KeyId: id, KeyArn: keyArn(id) })) });
    case 'ListAliases':
      return Response.json({
        Aliases: KEYS.flatMap(({ id, aliases }) => aliases.map((AliasName) => ({ AliasName, TargetKeyId: id }))),
      });
    case 'DescribeKey': {
      const key = KEYS.find(({ id }) => id === body.KeyId);
      return key === undefined
        ? Response.json({ __type: 'NotFoundException', message: 'no such key' }, { status: 400 })
        : Response.json({
            KeyMetadata: {
              KeyId: key.id,
              Arn: keyArn(key.id),
              KeyState: key.state,
              KeySpec: key.spec,
              KeyUsage: 'ENCRYPT_DECRYPT',
            },
          });
    }
    default:
      return Response.json({ __type: 'UnknownOperation', message: operation }, { status: 400 });
  }
}

const norm = (value: string | null | undefined) => (value ?? '').replace(/\s+/g, ' ').trim();

function keySelect() {
  const select = PAGE.findSelect();
  if (select === null) {
    throw new Error('no key field');
  }
  return select;
}

/** Opens the key list and chooses the key `id` by its ARN. */
async function chooseKey(id: string) {
  keySelect().openDropdown();
  await waitFor(() => {
    expect(keySelect().findDropdown().findOptionByValue(keyArn(id))).not.toBeNull();
  });
  keySelect().selectOptionByValue(keyArn(id));
}

const keyInputs = () => screen.queryAllByRole('textbox', { name: 'Key' }) as HTMLInputElement[];
const valueInputs = () => screen.queryAllByRole('textbox', { name: 'Value - optional' }) as HTMLInputElement[];

/** One row per pair, typing its key and its value; an empty string leaves that field as it is. */
function addTagRows(rows: [string, string][]) {
  rows.forEach(([key, value], index) => {
    fireEvent.click(screen.getByRole('button', { name: 'Add tag' }));
    if (key !== '') fireEvent.change(keyInputs()[index] as HTMLElement, { target: { value: key } });
    if (value !== '') fireEvent.change(valueInputs()[index] as HTMLElement, { target: { value: value } });
  });
}

function description(element: HTMLElement): string {
  return (element.getAttribute('aria-describedby') ?? '')
    .split(' ')
    .map((id) => document.getElementById(id)?.textContent ?? '')
    .join(' ');
}

describe('Create topic, its key and tags (issue 681, T1)', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', answerKms);
    vi.mocked(api.createTopic).mockResolvedValue(ARN);
    vi.mocked(api.getTopic).mockResolvedValue({
      found: true,
      topic: { arn: ARN, fifo: false, contentBasedDeduplication: false },
    });
  });

  it('"Encryption key" starts on "No key" with its sentence and the field\'s description', async () => {
    open();
    await opened();
    const field = fieldByLabel('Encryption key');
    expect(norm(field.findDescription()?.getElement().textContent)).toBe(KEY_DESCRIPTION);
    expect(norm(keySelect().findTrigger().getElement().textContent)).toContain('No key');
    expect(norm(keySelect().findTrigger().getElement().textContent)).toContain(KEY_SENTENCE);
  });

  it('"Encryption key" has one accessible name, from its field label (no doubled name)', async () => {
    open();
    await opened();
    const named = screen.getAllByRole('button', { name: /Encryption key/ });
    expect(named).toHaveLength(1);
    expect(named[0]).toHaveAccessibleName(/^Encryption key\b(?!.*Encryption key)/s);
  });

  it('offers "No key" and the enabled symmetric keys only, each described', async () => {
    open();
    await opened();
    keySelect().openDropdown();
    await waitFor(() => {
      expect(keySelect().findDropdown().findOptionByValue(keyArn('beta'))).not.toBeNull();
    });
    const options = keySelect().findDropdown().findOptions();
    expect(options.map((option) => norm(option.findLabel()?.getElement().textContent))).toEqual([
      'No key',
      'alias/alpha',
      'alias/beta',
    ]);
    expect(norm(options[0]?.findDescription()?.getElement().textContent)).toBe(KEY_SENTENCE);
    expect(norm(options[1]?.findDescription()?.getElement().textContent)).toContain('SYMMETRIC_DEFAULT');
  });

  it('create with "No key" → no key is sent; with a key → its ARN', async () => {
    open();
    await opened();
    type('Name', 'orders');
    submit();
    await waitFor(() => {
      expect(api.createTopic).toHaveBeenCalledTimes(1);
    });
    expect(vi.mocked(api.createTopic).mock.calls[0]?.[1]).not.toHaveProperty('kmsKeyId');
    expect(vi.mocked(api.createTopic).mock.calls[0]?.[1]).not.toHaveProperty('tags');
    await waitFor(() => {
      expect(screen.getByText('Topic orders is ready')).toBeInTheDocument();
    });
  });

  it('a key chosen → CreateTopic gets its ARN; chosen and then "No key" again → none', async () => {
    open();
    await opened();
    type('Name', 'orders');
    await chooseKey('alpha');
    expect(norm(keySelect().findTrigger().getElement().textContent)).toContain('alias/alpha');
    submit();
    await waitFor(() => {
      expect(api.createTopic).toHaveBeenCalledTimes(1);
    });
    expect(vi.mocked(api.createTopic).mock.calls[0]?.[1]).toMatchObject({ kmsKeyId: keyArn('alpha') });
  });

  it('a key chosen and then "No key" again → no key is sent', async () => {
    open();
    await opened();
    type('Name', 'orders');
    await chooseKey('alpha');
    keySelect().openDropdown();
    keySelect().selectOptionByValue('');
    submit();
    await waitFor(() => {
      expect(api.createTopic).toHaveBeenCalledTimes(1);
    });
    expect(vi.mocked(api.createTopic).mock.calls[0]?.[1]).not.toHaveProperty('kmsKeyId');
  });

  it('tags "a" = "1" and "b" with no value → sent as tags with both, the empty value kept', async () => {
    open();
    await opened();
    type('Name', 'orders');
    addTagRows([
      ['a', '1'],
      ['b', ''],
    ]);
    submit();
    await waitFor(() => {
      expect(api.createTopic).toHaveBeenCalledTimes(1);
    });
    expect(vi.mocked(api.createTopic).mock.calls[0]?.[1]).toMatchObject({
      tags: [
        { key: 'a', value: '1' },
        { key: 'b', value: '' },
      ],
    });
  });

  it.each<[string, [string, string][], number, 'key' | 'value', string]>([
    ['a blank row', [['', '']], 0, 'key', 'Enter a key.'],
    ['a key of 129 characters', [['k'.repeat(129), 'v']], 0, 'key', 'A key can have up to 128 characters.'],
    ['a value of 257 characters', [['k', 'v'.repeat(257)]], 0, 'value', 'A value can have up to 256 characters.'],
    ['a key beginning "aws:"', [['aws:x', 'v']], 0, 'key', 'A key cannot begin with “aws:”.'],
    [
      'a key used twice',
      [
        ['a', '1'],
        ['a', '2'],
      ],
      1,
      'key',
      'This key is already used.',
    ],
  ])('%s → its message at its field, and nothing is sent', async (_, rows, row, where, message) => {
    open();
    await opened();
    type('Name', 'orders');
    addTagRows(rows);
    submit();
    const target = (where === 'key' ? keyInputs() : valueInputs())[row] as HTMLElement;
    await waitFor(() => {
      expect(description(target)).toContain(message);
    });
    expect(api.createTopic).not.toHaveBeenCalled();
  });

  it('fifty rows → "Add tag" is unavailable with the reason, the rows stay fifty', async () => {
    open();
    await opened();
    const add = screen.getByRole('button', { name: 'Add tag' });
    for (let row = 0; row < 50; row += 1) fireEvent.click(add);
    fireEvent.click(add);
    expect(keyInputs()).toHaveLength(50);
    expect(screen.getByRole('button', { name: 'Add tag' })).toHaveAttribute('aria-disabled', 'true');
    expect(within(screen.getByRole('main')).getByText('A topic can have up to 50 tags.')).toBeInTheDocument();
  });

  it('a 128-character key, a 256-character value and "AWS:x" are valid → the topic is created', async () => {
    open();
    await opened();
    type('Name', 'orders');
    addTagRows([
      ['k'.repeat(128), 'v'.repeat(256)],
      ['AWS:x', ''],
    ]);
    submit();
    await waitFor(() => {
      expect(api.createTopic).toHaveBeenCalledTimes(1);
    });
  });

  it('the emulator refuses the create → the form keeps the chosen key and the tags', async () => {
    vi.mocked(api.createTopic).mockRejectedValue(
      new RequestError({ kind: 'other', operation: 'CreateTopic', code: 'InvalidParameter', message: 'Refused' }),
    );
    open();
    await opened();
    type('Name', 'orders');
    await chooseKey('beta');
    addTagRows([['team', 'ops']]);
    submit();
    await waitFor(() => {
      expect(screen.getByText('InvalidParameter')).toBeInTheDocument();
    });
    expect(where()).toBe(CREATE_PATH);
    expect(norm(keySelect().findTrigger().getElement().textContent)).toContain('alias/beta');
    expect(keyInputs().map((input) => input.value)).toEqual(['team']);
    expect(valueInputs().map((input) => input.value)).toEqual(['ops']);
  });

  it('"Cancel" after only a key or a tag row → the discard dialog', async () => {
    open();
    await opened();
    await chooseKey('alpha');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(await screen.findByText('Discard what you entered?')).toBeInTheDocument();
  });
});
