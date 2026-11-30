import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { createMemoryRouter, RouterProvider, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { engineEndpoint } from '../../../../../../lib/aws/client-factory';
import { acceptEnginePath } from '../../../../../../lib/engine/engine-base';
import type { CheckResult } from '../../../../../../lib/engine/engine-client';
import { openPageAt } from '../../../../../../test/home-test-kit';
import AwsArea from '../../../index';

// "Create bucket" rendered inside the area's layout, as Studio's frame renders the area, against a fake engine behind
// the page's `fetch` (test-criteria.md, issue 256, "Unit — services/s3/pages/create-bucket-page.test.tsx").

// ---------------------------------------------------------------------------------------------------------------
// The fake engine.
// ---------------------------------------------------------------------------------------------------------------

interface Answer {
  status: number;
  body: string;
}

type EngineAnswer = Answer | 'network-error' | Promise<Answer>;

type Operation =
  'ListBuckets' | 'CreateBucket' | 'PutPublicAccessBlock' | 'PutBucketVersioning' | 'PutBucketEncryption';

interface Sent {
  operation: Operation | 'other';
  url: URL;
  body: string;
}

const xml = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function errorAnswer(status: number, code: string, message: string): Answer {
  return {
    status,
    body: `<?xml version="1.0" encoding="UTF-8"?><Error><Code>${xml(code)}</Code><Message>${xml(message)}</Message></Error>`,
  };
}

const OK: Answer = { status: 200, body: '' };

function listAnswer(names: string[]): Answer {
  return {
    status: 200,
    body: `<?xml version="1.0" encoding="UTF-8"?><ListAllMyBucketsResult><Buckets>${names
      .map((name) => `<Bucket><Name>${xml(name)}</Name><BucketRegion>us-east-1</BucketRegion></Bucket>`)
      .join('')}</Buckets></ListAllMyBucketsResult>`,
  };
}

/** The query's keys of a request (`/alpha?versioning` → `versioning`). */
function queryKeys(url: URL): string[] {
  return (url.search.slice(1) === '' ? [] : url.search.slice(1).split('&')).map((pair) =>
    decodeURIComponent(pair.split('=')[0] ?? ''),
  );
}

function operationOf(method: string, url: URL): Operation | 'other' {
  const keys = queryKeys(url);
  if (method === 'GET' && url.pathname === '/' && url.searchParams.get('x-id') === 'ListBuckets') {
    return 'ListBuckets';
  }
  if (method !== 'PUT' || url.pathname === '/') {
    return 'other';
  }
  if (keys.includes('publicAccessBlock')) {
    return 'PutPublicAccessBlock';
  }
  if (keys.includes('versioning')) {
    return 'PutBucketVersioning';
  }
  if (keys.includes('encryption')) {
    return 'PutBucketEncryption';
  }
  return keys.every((key) => key === 'x-id') ? 'CreateBucket' : 'other';
}

class FakeEngine {
  /** The buckets the emulator holds, names ascending. */
  buckets: string[] = [];
  /** Every AWS request, in the order sent. */
  readonly sent: Sent[] = [];
  /** The answer of each operation; by default the emulator's. */
  answers: Partial<Record<Operation, () => EngineAnswer>> = {};

  /** The channel path the engine sits behind on the page's origin (issue 503); `undefined` on loopback. */
  channelPath: string | undefined = undefined;
  /** The URL of every request it was sent, as sent. */
  readonly urls: string[] = [];
  /** The keys the emulator holds for the key field (issue 679, S1): each read by `ListKeys`, `ListAliases`, `DescribeKey`. */
  kmsKeys: KmsKey[] = [
    { id: 'alpha', spec: 'SYMMETRIC_DEFAULT', usage: 'ENCRYPT_DECRYPT', state: 'Enabled', aliases: ['alias/alpha'] },
    { id: 'rsa', spec: 'RSA_2048', usage: 'ENCRYPT_DECRYPT', state: 'Enabled', aliases: ['alias/rsa'] },
    { id: 'hmac', spec: 'HMAC_256', usage: 'GENERATE_VERIFY_MAC', state: 'Enabled', aliases: [] },
    { id: 'signing', spec: 'RSA_2048', usage: 'SIGN_VERIFY', state: 'Enabled', aliases: ['alias/signing'] },
    { id: 'off', spec: 'SYMMETRIC_DEFAULT', usage: 'ENCRYPT_DECRYPT', state: 'Disabled', aliases: ['alias/off'] },
  ];

  /** A status a case gives a KMS operation, by its name, in place of the emulator's answer. */
  kmsStatus: Partial<Record<string, number>> = {};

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
                KeyUsage: key.usage,
                KeyManager: 'CUSTOMER',
              },
            });
      default:
        return Response.json({ __type: 'UnknownOperation', message: operation }, { status: 400 });
    }
  }

  readonly fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const request = input instanceof Request ? input : new Request(String(input), init);
    this.urls.push(request.url);
    const url = new URL(request.url);
    if (this.channelPath !== undefined) {
      // Behind the channel the engine answers the inner path; anything else is not the engine's.
      if (url.origin !== window.location.origin || !url.pathname.startsWith(`${this.channelPath}/`)) {
        throw new TypeError('Failed to fetch');
      }
      url.pathname = url.pathname.slice(this.channelPath.length);
    }
    if (url.pathname === '/__emuforge/session') {
      return new Response(JSON.stringify({ token: 'token-1' }), { status: 200 });
    }
    const target = request.headers.get('x-amz-target');
    if (target !== null) {
      const body = JSON.parse((await request.text()) || '{}') as { KeyId?: string };
      const operation = target.split('.').at(-1) ?? '';
      const status = this.kmsStatus[operation];
      return status === undefined ? this.kms(operation, body) : new Response('', { status });
    }
    const operation = operationOf(request.method, url);
    this.sent.push({ operation, url, body: await request.text() });
    const answer = await Promise.race([
      Promise.resolve(this.answer(operation, url)),
      new Promise<never>((_, reject) => {
        request.signal.addEventListener('abort', () => {
          reject(new DOMException('The operation was aborted.', 'AbortError'));
        });
      }),
    ]);
    if (answer === 'network-error') {
      throw new TypeError('Failed to fetch');
    }
    return new Response(answer.body, { status: answer.status });
  };

  private answer(operation: Operation | 'other', url: URL): EngineAnswer {
    const given = operation === 'other' ? undefined : this.answers[operation];
    if (given !== undefined) {
      return given();
    }
    switch (operation) {
      case 'ListBuckets': {
        const size = Number(url.searchParams.get('max-buckets') ?? '1000');
        const prefix = url.searchParams.get('prefix') ?? '';
        return listAnswer(this.buckets.filter((name) => name.startsWith(prefix)).slice(0, size));
      }
      case 'other':
        return errorAnswer(400, 'InvalidRequest', `not in this fake: ${url.href}`);
      default:
        return OK;
    }
  }

  /** The operations sent so far, in order. */
  get operations(): string[] {
    return this.sent.map(({ operation }) => operation);
  }

  of(operation: Operation): Sent[] {
    return this.sent.filter((sent) => sent.operation === operation);
  }
}

// ---------------------------------------------------------------------------------------------------------------
// The area as Studio's frame renders it.
// ---------------------------------------------------------------------------------------------------------------

const EMULATOR_PORT = 9305;
const EMULATOR_ENDPOINT = `https://127.0.0.1:${String(EMULATOR_PORT)}`;

function connectedResult(): CheckResult {
  return { kind: 'connected', checkedAt: Date.now(), emulator: { port: EMULATOR_PORT, endpoint: EMULATOR_ENDPOINT } };
}

// Sessions and clients are held per engine endpoint for the life of the page, so each case has a port of its own.
let nextPort = 9400;
let engine: FakeEngine;
let engineOrigin: string;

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
      connection={{ result: connectedResult(), engineOrigin }}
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
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const CREATE_PATH = '/aws/s3/bucket/create';
const LIST_PATH = '/aws/s3/buckets';

async function open(path = CREATE_PATH) {
  const router = createMemoryRouter(
    [
      { path: '/', element: <p>Studio&apos;s Home</p> },
      { path: '/aws/*', element: <AreaWithStudioProps /> },
    ],
    { initialEntries: [path] },
  );
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  await screen.findByRole('heading', { level: 1, name: 'Create bucket' }, { timeout: 10_000 });
  return router;
}

// ---------------------------------------------------------------------------------------------------------------
// Readers and actions.
// ---------------------------------------------------------------------------------------------------------------

const SSE_S3 = 'Server-side encryption with Amazon S3 managed keys (SSE-S3)';
const SSE_KMS = 'Server-side encryption with AWS Key Management Service keys (SSE-KMS)';
const DSSE_KMS = 'Dual-layer server-side encryption with AWS Key Management Service (AWS KMS) keys (DSSE-KMS)';
const BLOCKS = ['BlockPublicAcls', 'IgnorePublicAcls', 'BlockPublicPolicy', 'RestrictPublicBuckets'];
const SECTIONS = [
  'General configuration',
  'Object Ownership',
  'Block Public Access settings for this bucket',
  'Bucket Versioning',
  'Tags - optional',
  'Default encryption',
  'Advanced settings',
];
const DEFAULT_KEY_SENTENCE = 'No key is sent. Objects put into the bucket report the key of alias/aws/s3.';

/** A key the fake emulator holds (issue 679, S1). */
interface KmsKey {
  id: string;
  spec: string;
  usage: string;
  state: 'Enabled' | 'Disabled';
  aliases: string[];
}

const keyArn = (id: string) => `arn:aws:kms:us-east-1:000000000000:key/${id}`;

function main(): HTMLElement {
  return screen.getByRole('main');
}

/** The form, which holds every section, field and button of the page below its \`h1\`. */
function theForm(): HTMLElement {
  const form = main().querySelector('form');
  expect(form).not.toBeNull();
  return form as HTMLElement;
}

/** The failure shown above the buttons, once there is one. */
async function findFailure(): Promise<HTMLElement> {
  return waitFor(() => {
    const alert = createWrapper(theForm()).findAlert();
    expect(alert).not.toBeNull();
    return alert?.getElement() as HTMLElement;
  });
}

function field(name: string): HTMLInputElement {
  return within(main()).getByRole('textbox', { name }) as HTMLInputElement;
}

function group(name: string): HTMLElement {
  return within(main()).getByRole('radiogroup', { name });
}

function radio(groupName: string, choice: string): HTMLInputElement {
  return within(group(groupName)).getByRole('radio', { name: choice }) as HTMLInputElement;
}

/** The label of the chosen item of the radio group `groupName`. */
function chosenLabel(groupName: string): string | undefined {
  const item = within(group(groupName))
    .getAllByRole('radio')
    .find((element) => (element as HTMLInputElement).checked);
  if (item === undefined) {
    return undefined;
  }
  const labelledBy = item.getAttribute('aria-labelledby') ?? '';
  return labelledBy
    .split(' ')
    .map((id) => document.getElementById(id)?.textContent ?? '')
    .join(' ')
    .trim();
}

function checkbox(name: string): HTMLInputElement {
  return within(main()).getByRole('checkbox', { name }) as HTMLInputElement;
}

function button(name: string): HTMLElement {
  return within(main()).getByRole('button', { name });
}

function type(element: HTMLElement, value: string) {
  fireEvent.change(element, { target: { value } });
}

function keys(): HTMLInputElement[] {
  return within(main()).queryAllByRole('textbox', { name: 'Key' }) as HTMLInputElement[];
}

function values(): HTMLInputElement[] {
  return within(main()).queryAllByRole('textbox', { name: 'Value - optional' }) as HTMLInputElement[];
}

/** The page's one select, the "AWS KMS key" field, shown with SSE-KMS or DSSE-KMS (issue 679, S1). */
function keySelect() {
  const select = createWrapper(main()).findSelect();
  if (select === null) {
    throw new Error('no AWS KMS key field');
  }
  return select;
}

/** Whether the "AWS KMS key" field is in the form. */
function kmsKeyShown(): boolean {
  return formField('AWS KMS key') !== undefined;
}

/** The text of the key field's trigger: the chosen key's alias, or "Default key" with its sentence. */
function keyText(): string {
  return (keySelect().findTrigger().getElement().textContent ?? '').replace(/\s+/g, ' ').trim();
}

/** Opens the key list and chooses the emulator's key `id`, by its ARN. */
async function chooseKey(id: string) {
  keySelect().openDropdown();
  await waitFor(() => {
    expect(keySelect().findDropdown().findOptionByValue(keyArn(id))).not.toBeNull();
  });
  keySelect().selectOptionByValue(keyArn(id));
}

function create() {
  fireEvent.click(button('Create bucket'));
}

/** The accessible description of `element`: its field's description and message. */
function description(element: HTMLElement): string {
  return (element.getAttribute('aria-describedby') ?? '')
    .split(' ')
    .map((id) => document.getElementById(id)?.textContent ?? '')
    .join(' ');
}

/** The items of the area's flash, each as its text. */
function flashItems(): string[] {
  const flashbar = createWrapper(document.body).findFlashbar();
  return (flashbar?.findItems() ?? []).map((item) => item.getElement().textContent ?? '');
}

/** Opens the form, types `name`, and leaves every other value as at start. */
async function openWithName(name = 'my-bucket') {
  const router = await open();
  type(field('Bucket name'), name);
  return router;
}

/** Waits until the list is shown at its route. */
async function expectList(router: Awaited<ReturnType<typeof open>>) {
  await waitFor(() => {
    expect(router.state.location.pathname).toBe(LIST_PATH);
  });
  await screen.findByRole('heading', { level: 1, name: /Buckets/ });
}

/** An answer held until the case lets it go. */
function held(): { answer: Promise<Answer>; release: (answer: Answer) => void } {
  let release: (answer: Answer) => void = () => undefined;
  const answer = new Promise<Answer>((resolve) => {
    release = resolve;
  });
  return { answer, release };
}

// ---------------------------------------------------------------------------------------------------------------

describe('the create form, as opened', () => {
  it('h1 with no description (issue 467, R3), the seven sections in order, every start value, the buttons; no request', async () => {
    await open();

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Create bucket');
    expect(headerDescription()).toBeNull();
    expect(within(theForm()).queryByText(/not in an AWS account/)).toBeNull();
    const headings = within(theForm())
      .getAllByRole('heading', { level: 2 })
      .map((heading) => heading.textContent.trim());
    expect(headings).toEqual(SECTIONS);

    const region = field('Region');
    expect(region.value).toBe('US East (N. Virginia) us-east-1');
    expect(region).toHaveAttribute('readonly');
    expect(description(region)).toContain('Studio creates buckets in this Region of the emulator.');
    expect(field('Bucket name').value).toBe('');
    expect(chosenLabel('Object Ownership')).toBe('Bucket owner enforced');
    for (const block of BLOCKS) {
      expect(checkbox(block).checked).toBe(true);
    }
    expect(chosenLabel('Bucket Versioning')).toBe('Disable');
    expect(keys()).toHaveLength(0);
    expect(chosenLabel('Encryption type')).toBe(SSE_S3);
    expect(kmsKeyShown()).toBe(false);
    expect(within(main()).queryByRole('radiogroup', { name: 'Bucket Key' })).toBeNull();
    const advanced = within(main()).getByRole('button', { name: 'Advanced settings' });
    expect(advanced).toHaveAttribute('aria-expanded', 'true');
    expect(chosenLabel('Object Lock')).toBe('Disable');
    expect(button('Cancel')).toBeInTheDocument();
    expect(button('Create bucket')).toBeInTheDocument();
    expect(engine.sent).toEqual([]);
  });

  it('?encryption=sse-kms → SSE-KMS, "AWS KMS key" empty, "Bucket Key" at "Enable"; ?encryption=other → as opened', async () => {
    await open(`${CREATE_PATH}?encryption=sse-kms`);
    expect(chosenLabel('Encryption type')).toBe(SSE_KMS);
    expect(keyText()).toContain('Default key');
    expect(within(main()).getByText(DEFAULT_KEY_SENTENCE)).toBeInTheDocument();
    expect(chosenLabel('Bucket Key')).toBe('Enable');
  });

  it('?encryption=other → SSE-S3, neither "AWS KMS key" nor "Bucket Key"', async () => {
    await open(`${CREATE_PATH}?encryption=other`);
    expect(chosenLabel('Encryption type')).toBe(SSE_S3);
    expect(kmsKeyShown()).toBe(false);
    expect(within(main()).queryByRole('radiogroup', { name: 'Bucket Key' })).toBeNull();
  });
});

describe('the create form, its fields', () => {
  it('DSSE-KMS → "AWS KMS key" shown, "Bucket Key" not; SSE-S3 → neither', async () => {
    await open();
    fireEvent.click(radio('Encryption type', DSSE_KMS));
    expect(kmsKeyShown()).toBe(true);
    expect(keyText()).toContain('Default key');
    expect(within(main()).queryByRole('radiogroup', { name: 'Bucket Key' })).toBeNull();
    fireEvent.click(radio('Encryption type', SSE_S3));
    expect(kmsKeyShown()).toBe(false);
    expect(within(main()).queryByRole('radiogroup', { name: 'Bucket Key' })).toBeNull();
  });

  // The limit of fifty tags is a case of the "Tags" container, from forty-nine given rows (`bucket-tags.test.tsx`).
  it('"Add tag" → "Key", "Value" and "Remove"; "Remove" → gone', async () => {
    await open();
    fireEvent.click(button('Add tag'));
    expect(keys()).toHaveLength(1);
    expect(values()).toHaveLength(1);
    fireEvent.click(button('Remove'));
    expect(keys()).toHaveLength(0);
    expect(within(main()).queryByRole('button', { name: 'Remove' })).toBeNull();
  });

  it('Object Lock "Enable" → versioning "Enable", not changeable, the sentence; "Disable" → changeable, still "Enable"', async () => {
    await open();
    fireEvent.click(radio('Object Lock', 'Enable'));
    expect(chosenLabel('Bucket Versioning')).toBe('Enable');
    expect(description(group('Bucket Versioning'))).toContain('Object Lock enables Bucket Versioning.');
    fireEvent.click(radio('Bucket Versioning', 'Disable'));
    expect(chosenLabel('Bucket Versioning')).toBe('Enable');

    fireEvent.click(radio('Object Lock', 'Disable'));
    expect(chosenLabel('Bucket Versioning')).toBe('Enable');
    expect(within(main()).queryByText('Object Lock enables Bucket Versioning.')).toBeNull();
    fireEvent.click(radio('Bucket Versioning', 'Disable'));
    expect(chosenLabel('Bucket Versioning')).toBe('Disable');
  });
});

describe('the create form, its messages', () => {
  it('an empty name → "Enter a bucket name." under the field, focus on it, no request; three spaces → the characters', async () => {
    await open();
    create();
    const name = field('Bucket name');
    await waitFor(() => {
      expect(description(name)).toContain('Enter a bucket name.');
    });
    expect(name).toHaveFocus();
    expect(engine.sent).toEqual([]);

    type(name, '   ');
    create();
    await waitFor(() => {
      expect(description(name)).toContain('Use only lowercase letters, digits, periods (.) and hyphens (-).');
    });
    expect(engine.sent).toEqual([]);
  });

  it('an invalid name and a tag with an empty key → both messages, focus on the name; name corrected → focus on the key', async () => {
    await open();
    type(field('Bucket name'), 'AB');
    fireEvent.click(button('Add tag'));
    create();
    await waitFor(() => {
      expect(description(field('Bucket name'))).toContain('The name must have 3 to 63 characters.');
    });
    expect(description(keys()[0] as HTMLElement)).toContain('Enter a key.');
    expect(field('Bucket name')).toHaveFocus();

    type(field('Bucket name'), 'my-bucket');
    create();
    await waitFor(() => {
      expect(keys()[0]).toHaveFocus();
    });
    expect(description(field('Bucket name'))).not.toContain('The name');
    expect(engine.sent).toEqual([]);
  });
});

describe('Block Public Access settings', () => {
  it('each setting is a checkbox named by its API name, with a description that claims only that the emulator stores it', async () => {
    await open();
    for (const name of BLOCKS) {
      expect(description(checkbox(name))).toContain('The emulator stores this setting for the bucket.');
    }
  });
});

describe('the create form, its requests', () => {
  it('a valid form, no such bucket → the name check, CreateBucket, the settings in order, then the list with the item', async () => {
    const router = await openWithName();
    fireEvent.click(checkbox('BlockPublicPolicy'));
    fireEvent.click(radio('Bucket Versioning', 'Enable'));
    fireEvent.click(radio('Encryption type', SSE_KMS));
    await chooseKey('alpha');
    create();

    await expectList(router);
    expect(engine.operations.slice(0, 5)).toEqual([
      'ListBuckets',
      'CreateBucket',
      'PutPublicAccessBlock',
      'PutBucketVersioning',
      'PutBucketEncryption',
    ]);
    const check = engine.of('ListBuckets')[0]?.url;
    expect(check?.searchParams.get('prefix')).toBe('my-bucket');
    expect(check?.searchParams.get('max-buckets')).toBe('1');
    expect(engine.of('CreateBucket')[0]?.url.pathname).toMatch(/^\/my-bucket\/?$/);
    await waitFor(() => {
      expect(flashItems()).toEqual(['Bucket “my-bucket” was created in the local emulator.']);
    });
  });

  it('the emulator already holds the name → the message under the field with focus, no CreateBucket', async () => {
    engine.buckets = ['my-bucket'];
    await openWithName();
    create();
    await waitFor(() => {
      expect(description(field('Bucket name'))).toContain('The emulator already holds a bucket named “my-bucket”.');
    });
    expect(field('Bucket name')).toHaveFocus();
    expect(engine.of('CreateBucket')).toEqual([]);
  });

  it('the field’s message is free text, the name it quotes included; the flash item shows the name as a name (issue 467, R6)', async () => {
    const long = 'a'.repeat(63);
    engine.buckets = [long];
    const router = await openWithName(long);
    create();
    await waitFor(() => {
      expect(description(field('Bucket name'))).toContain(`The emulator already holds a bucket named “${long}”.`);
    });
    expect(messageOf('Bucket name')).toBe(`The emulator already holds a bucket named “${long}”.`);
    const error = formField('Bucket name')?.findError()?.getElement();
    expect(kindsIn(error)).toEqual([['text', `The emulator already holds a bucket named “${long}”.`]]);

    engine.buckets = [];
    create();
    await expectList(router);
    await waitFor(() => {
      expect(flashItems()).toEqual([`Bucket “${long}” was created in the local emulator.`]);
    });
    const item = createWrapper(document.body).findFlashbar()?.findItems()[0]?.getElement();
    expect(kindsIn(item)).toEqual([
      ['text', 'Bucket “'],
      ['name', long],
      ['text', '” was created in the local emulator.'],
    ]);
    expect(document.querySelector('.aws-s3-break-anywhere')).toBeNull();
  });

  it('the name check fails with another code → the form keeps its values, "Checking the bucket name failed"; no CreateBucket', async () => {
    engine.answers.ListBuckets = () => errorAnswer(500, 'InternalError', 'the emulator broke');
    await openWithName();
    fireEvent.click(radio('Object Ownership', 'Object writer'));
    create();
    const alert = await findFailure();
    expect(alert).toHaveTextContent('Checking the bucket name failed');
    expect(alert).toHaveTextContent('InternalError: the emulator broke');
    expect(field('Bucket name').value).toBe('my-bucket');
    expect(chosenLabel('Object Ownership')).toBe('Object writer');
    expect(engine.of('CreateBucket')).toEqual([]);
    // Above the buttons.
    expect(alert.compareDocumentPosition(button('Cancel')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it.each<[string, () => EngineAnswer, string, string | undefined]>([
    [
      '501',
      () => errorAnswer(501, 'NotImplemented', 'not here'),
      'Not implemented by the emulator',
      'The emulator answered 501 Not Implemented for CreateBucket.',
    ],
    [
      'AccessDenied',
      () => errorAnswer(403, 'AccessDenied', 'no way'),
      'Access denied',
      'CreateBucket was refused: no way',
    ],
    [
      'EmulatorUnavailable',
      () => errorAnswer(503, 'EmulatorUnavailable', 'the emulator is not running'),
      'The emulator did not answer',
      'the emulator is not running',
    ],
    ['the network', () => 'network-error', 'The EmuForge engine at ', undefined],
    [
      'another code',
      () => errorAnswer(400, 'InvalidBucketName', 'bad name'),
      'Creating the bucket failed',
      'InvalidBucketName: bad name',
    ],
  ])('CreateBucket fails with %s → its failure, the values kept, no setting sent', async (_, answer, first, second) => {
    engine.answers.CreateBucket = answer;
    await openWithName();
    fireEvent.click(radio('Bucket Versioning', 'Enable'));
    create();

    const shown = await findFailure();
    const text = shown.textContent;
    expect(text).toContain(first);
    if (second !== undefined) {
      expect(text).toContain(second);
    } else {
      expect(text).toContain(`The EmuForge engine at ${engineOrigin} did not answer`);
    }
    const kind = first.startsWith('Not implemented') ? 'info' : 'error';
    expect(shown.outerHTML).toMatch(new RegExp(`type-${kind}`));
    expect(field('Bucket name').value).toBe('my-bucket');
    expect(chosenLabel('Bucket Versioning')).toBe('Enable');
    // The client may send a request again that the engine could not pass on; no setting is ever sent.
    expect(new Set(engine.operations)).toEqual(new Set(['ListBuckets', 'CreateBucket']));
  });

  it('CreateBucket succeeds and versioning fails → the list with the success item and one error item; encryption still sent', async () => {
    engine.answers.PutBucketVersioning = () => errorAnswer(400, 'MalformedXML', 'bad versioning');
    const router = await openWithName();
    fireEvent.click(radio('Bucket Versioning', 'Enable'));
    fireEvent.click(radio('Encryption type', DSSE_KMS));
    await chooseKey('alpha');
    create();

    await expectList(router);
    expect(engine.of('PutBucketEncryption')).toHaveLength(1);
    await waitFor(() => {
      expect(flashItems()).toHaveLength(2);
    });
    const [success, failure] = flashItems();
    expect(success).toBe('Bucket “my-bucket” was created in the local emulator.');
    expect(failure).toContain('Enabling Bucket Versioning failed');
    expect(failure).toContain('MalformedXML: bad versioning');
    expect(failure?.endsWith('The bucket was created without it.')).toBe(true);
  });

  it('all three settings fail → the success item and three error items, in the order sent', async () => {
    engine.answers.PutPublicAccessBlock = () => errorAnswer(400, 'A', 'a');
    engine.answers.PutBucketVersioning = () => errorAnswer(400, 'B', 'b');
    engine.answers.PutBucketEncryption = () => errorAnswer(400, 'C', 'c');
    const router = await openWithName();
    fireEvent.click(checkbox('RestrictPublicBuckets'));
    fireEvent.click(radio('Bucket Versioning', 'Enable'));
    fireEvent.click(radio('Encryption type', SSE_KMS));
    await chooseKey('alpha');
    create();

    await expectList(router);
    await waitFor(() => {
      expect(flashItems()).toHaveLength(4);
    });
    const items = flashItems();
    expect(items[0]).toBe('Bucket “my-bucket” was created in the local emulator.');
    expect(items[1]).toContain('Applying the Block Public Access settings failed');
    expect(items[2]).toContain('Enabling Bucket Versioning failed');
    expect(items[3]).toContain('Applying the default encryption failed');
    for (const item of items.slice(1)) {
      expect(item.endsWith('The bucket was created without it.')).toBe(true);
    }
  });

  it('while the requests are in flight → "Create bucket" disabled with progress, focus stays, a second press sends nothing', async () => {
    const check = held();
    engine.answers.ListBuckets = () => check.answer;
    const router = await openWithName();
    const submit = button('Create bucket');
    submit.focus();
    create();
    create();
    await waitFor(() => {
      expect(engine.of('ListBuckets')).toHaveLength(1);
    });
    const progress = button('Create bucket');
    expect(progress).toHaveAttribute('aria-disabled', 'true');
    expect(within(progress.parentElement as HTMLElement).getByText('Creating the bucket')).toBeInTheDocument();
    expect(progress).toHaveFocus();
    fireEvent.click(progress);
    expect(engine.of('ListBuckets')).toHaveLength(1);

    await act(async () => {
      check.release(listAnswer([]));
      await Promise.resolve();
    });
    await expectList(router);
    expect(engine.of('CreateBucket')).toHaveLength(1);
  });

  it('"Cancel", "Discard" → the list, and no request of the form was sent', async () => {
    const router = await openWithName();
    const dialog = await cancelAsks();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Discard' }));
    await expectList(router);
    expect(engine.of('CreateBucket')).toEqual([]);
    expect(engine.of('ListBuckets').some((sent) => sent.url.searchParams.get('prefix') === 'my-bucket')).toBe(false);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Issue 467: the `h1` has no description (R3), the name's rule before a submit (R4), "Cancel" asks (R7).
// ---------------------------------------------------------------------------------------------------------------

const NAME_RULE =
  '3 to 63 characters: lowercase letters (a-z), digits, periods (.) and hyphens (-). Begins and ends with a letter or digit.';
const DISCARD_HEADING = 'Discard what you entered?';

const PAGE = createWrapper(document.body);
const norm = (text: string | null | undefined) => (text ?? '').replace(/\s+/g, ' ').trim();

/** The `h1`'s description, or `null` when the header that holds the `h1` has none. */
function headerDescription(): string | null {
  const h1 = screen.getByRole('heading', { level: 1 });
  const header = PAGE.findAllHeaders().find((found) => found.getElement().contains(h1));
  expect(header).toBeDefined();
  const found = header?.findDescription();
  return found === null || found === undefined ? null : norm(found.getElement().textContent);
}

function formField(label: string) {
  return PAGE.findAllFormFields().find((found) => norm(found.findLabel()?.getElement().textContent) === label);
}

/** The constraint text under the field `label`; `undefined` when it shows none. */
function constraintOf(label: string): string | undefined {
  const constraint = formField(label)?.findConstraint();
  return constraint === null || constraint === undefined ? undefined : norm(constraint.getElement().textContent);
}

/** The message under the field `label`; `undefined` when it shows none. */
function messageOf(label: string): string | undefined {
  const error = formField(label)?.findError();
  return error === null || error === undefined ? undefined : norm(error.getElement().textContent);
}

/** The area's value elements inside `scope`, in order, each as its kind and its text (issue 467, R6). */
function kindsIn(scope: Element | null | undefined): [string, string][] {
  return [...(scope?.querySelectorAll('.aws-area-value') ?? [])].map((element) => [
    [...element.classList]
      .map((name) => /^aws-area-value-(address|name|fixed|text)$/.exec(name)?.[1])
      .find((kind) => kind !== undefined) ?? '',
    element.textContent,
  ]);
}

/** The dialog "Discard what you entered?" while it is shown, or `null`. */
function discardDialog(): HTMLElement | null {
  return screen.queryByRole('dialog', { name: DISCARD_HEADING });
}

/** "Cancel" on a form that differs: the dialog opens and the form stays. */
async function cancelAsks(): Promise<HTMLElement> {
  // As a press does: "Cancel" takes focus, then is clicked.
  button('Cancel').focus();
  fireEvent.click(button('Cancel'));
  const dialog = await waitFor(() => {
    const found = discardDialog();
    expect(found, `the dialog "${DISCARD_HEADING}"`).not.toBeNull();
    return found as HTMLElement;
  });
  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Create bucket');
  return dialog;
}

/** "Cancel" on a form that does not differ: the list at once, no dialog. */
async function cancelLeaves(router: Awaited<ReturnType<typeof open>>): Promise<void> {
  fireEvent.click(button('Cancel'));
  expect(discardDialog()).toBeNull();
  await expectList(router);
}

describe('the create form, issue 467', () => {
  it('as opened: under "Bucket name" its rule and no message; no constraint text under a tag’s "Key" or "Value", or under "AWS KMS key"', async () => {
    await open('/aws/s3/bucket/create?encryption=sse-kms');

    expect(headerDescription()).toBeNull();
    expect(constraintOf('Bucket name')).toBe(NAME_RULE);
    expect(messageOf('Bucket name')).toBeUndefined();
    fireEvent.click(button('Add tag'));
    await waitFor(() => {
      expect(keys()).toHaveLength(1);
    });
    expect(constraintOf('AWS KMS key')).toBeUndefined();
    for (const input of [keys()[0], values()[0], keySelect().findTrigger().getElement()]) {
      expect(description(input as HTMLElement)).not.toContain('characters');
    }
    // The rule is drawn once on the page, under "Bucket name".
    expect(within(main()).getAllByText(NAME_RULE)).toHaveLength(1);
    const constrained = PAGE.findAllFormFields()
      .filter((found) => found.findConstraint() !== null)
      .map((found) => norm(found.findLabel()?.getElement().textContent));
    expect(constrained).toEqual(['Bucket name']);
  });

  it('"Create bucket" with `a..b`: the message "The name cannot have two periods in a row." and the constraint text, both under the field', async () => {
    await openWithName('a..b');
    create();

    await waitFor(() => {
      expect(messageOf('Bucket name')).toBe('The name cannot have two periods in a row.');
    });
    expect(constraintOf('Bucket name')).toBe(NAME_RULE);
    expect(engine.sent).toEqual([]);
  });

  it.each<[string, string, string]>([
    ['', 'an empty name', 'Enter a bucket name.'],
    ['AB', 'a name of two characters', 'The name must have 3 to 63 characters.'],
    ['my_bucket', 'a name with an underscore', 'Use only lowercase letters, digits, periods (.) and hyphens (-).'],
    ['-abc', 'a name that begins with a hyphen', 'The name must begin and end with a letter or digit.'],
    ['192.168.0.1', 'a name formatted as an IP address', 'The name cannot be formatted as an IP address.'],
    ['xn--bucket', 'a name that begins with “xn--”', 'The name cannot begin with “xn--”.'],
    ['bucket--x-s3', 'a name that ends with “--x-s3”', 'The name cannot end with “--x-s3”.'],
  ])(
    '"Create bucket" with %j (%s): its message and the constraint text under "Bucket name", no request',
    async (name, _, message) => {
      await openWithName(name);
      create();

      await waitFor(() => {
        expect(messageOf('Bucket name')).toBe(message);
      });
      expect(constraintOf('Bucket name')).toBe(NAME_RULE);
      expect(engine.sent).toEqual([]);
    },
  );

  it('a name of 64 characters → the length message beside the constraint text, no request', async () => {
    await openWithName('a'.repeat(64));
    create();

    await waitFor(() => {
      expect(messageOf('Bucket name')).toBe('The name must have 3 to 63 characters.');
    });
    expect(constraintOf('Bucket name')).toBe(NAME_RULE);
    expect(engine.sent).toEqual([]);
  });

  it('a name of 63 characters with a digit, a period and a hyphen → CreateBucket for that name, then the list', async () => {
    const name = `b1.a-${'c'.repeat(58)}`;
    expect(name).toHaveLength(63);
    const router = await openWithName(name);
    create();

    await expectList(router);
    expect(engine.of('CreateBucket')).toHaveLength(1);
    expect(decodeURIComponent(engine.of('CreateBucket')[0]?.url.pathname ?? '')).toMatch(
      new RegExp(`^/${name.replaceAll('.', '\\.')}/?$`),
    );
  });

  it('the form filled, left by the list, and opened again → the form as at start, and nothing was created', async () => {
    const router = await openWithName('my-bucket');
    fireEvent.click(radio('Bucket Versioning', 'Enable'));

    await act(async () => {
      await router.navigate(LIST_PATH);
    });
    await screen.findByRole('heading', { level: 1, name: /Buckets/ });
    await act(async () => {
      await router.navigate(-1);
    });
    await screen.findByRole('heading', { level: 1, name: 'Create bucket' });

    expect(field('Bucket name').value).toBe('');
    expect(radio('Bucket Versioning', 'Disable').checked).toBe(true);
    expect(engine.of('CreateBucket')).toEqual([]);
  });

  it('"Cancel" with nothing changed: the list, no dialog; opened with ?encryption=sse-kms and nothing changed: the same', async () => {
    const first = await open();
    await cancelLeaves(first);
    cleanup();

    const second = await open('/aws/s3/bucket/create?encryption=sse-kms');
    expect(chosenLabel('Encryption type')).toBe(SSE_KMS);
    await cancelLeaves(second);
  });

  it('a name typed, "Cancel": the dialog; "Keep editing": the form with the name, focus on "Cancel"; "Cancel", "Discard": the list', async () => {
    const router = await openWithName('my-bucket');

    const dialog = await cancelAsks();
    expect(within(dialog).getByText('What you entered on this page is not kept.')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Keep editing' }));
    await waitFor(() => {
      expect(discardDialog()).toBeNull();
    });
    expect(field('Bucket name').value).toBe('my-bucket');
    await waitFor(() => {
      expect(document.activeElement).toBe(button('Cancel'));
    });
    expect(router.state.location.pathname).toBe(CREATE_PATH);

    const again = await cancelAsks();
    fireEvent.click(within(again).getByRole('button', { name: 'Discard' }));
    await expectList(router);
    expect(engine.of('CreateBucket')).toEqual([]);
  });

  it('one "Block Public Access" box cleared, "Cancel": the dialog; set again, "Cancel": the list, no dialog; "Add tag" with nothing typed, "Cancel": the dialog', async () => {
    const first = await open();
    fireEvent.click(checkbox('BlockPublicPolicy'));
    const dialog = await cancelAsks();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Keep editing' }));
    await waitFor(() => {
      expect(discardDialog()).toBeNull();
    });
    fireEvent.click(checkbox('BlockPublicPolicy'));
    expect(checkbox('BlockPublicPolicy').checked).toBe(true);
    await cancelLeaves(first);
    cleanup();

    await open();
    fireEvent.click(button('Add tag'));
    await waitFor(() => {
      expect(keys()).toHaveLength(1);
    });
    await cancelAsks();
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Issue 679, S1 and S3: the key is a choice of the emulator's keys; the tags are the area's tags field with S3's
// checks; the option sentences of section 8.
// ---------------------------------------------------------------------------------------------------------------

/** Adds one row per pair, typing its key and its value; an empty string leaves that field as it is. */
function addTagRows(rows: [string, string][]) {
  rows.forEach(([key, value], index) => {
    fireEvent.click(button('Add tag'));
    if (key !== '') type(keys()[index] as HTMLElement, key);
    if (value !== '') type(values()[index] as HTMLElement, value);
  });
}

/** The labels of the key field's options as the dropdown shows them, the fixed one first. */
function keyOptionLabels(): string[] {
  return (keySelect().findDropdown()?.findOptions() ?? []).map((option) =>
    norm(option.findLabel()?.getElement().textContent),
  );
}

describe('the create form, its key (issue 679, S1)', () => {
  it('SSE-KMS with "Default key" → PutBucketEncryption is aws:kms with no key sent; no key message', async () => {
    const router = await openWithName();
    fireEvent.click(radio('Encryption type', SSE_KMS));
    create();

    await expectList(router);
    const [encryption] = engine.of('PutBucketEncryption');
    expect(encryption?.body).toContain('<SSEAlgorithm>aws:kms</SSEAlgorithm>');
    expect(encryption?.body).not.toContain('KMSMasterKeyID');
    expect(document.body).not.toHaveTextContent('Enter a KMS key ARN.');
  });

  it('a key chosen → PutBucketEncryption has its ARN', async () => {
    const router = await openWithName();
    fireEvent.click(radio('Encryption type', SSE_KMS));
    await chooseKey('rsa');
    expect(keyText()).toContain('alias/rsa');

    create();
    await expectList(router);
    expect(engine.of('PutBucketEncryption')[0]?.body).toContain(`<KMSMasterKeyID>${keyArn('rsa')}</KMSMasterKeyID>`);
  });

  it('DSSE-KMS with a key → PutBucketEncryption is aws:kms:dsse with that ARN', async () => {
    const router = await openWithName();
    fireEvent.click(radio('Encryption type', DSSE_KMS));
    await chooseKey('alpha');

    create();
    await expectList(router);
    const body = engine.of('PutBucketEncryption')[0]?.body ?? '';
    expect(body).toContain('<SSEAlgorithm>aws:kms:dsse</SSEAlgorithm>');
    expect(body).toContain(`<KMSMasterKeyID>${keyArn('alpha')}</KMSMasterKeyID>`);
  });

  it('a key chosen, then SSE-S3 → PutBucketEncryption is not sent', async () => {
    const router = await openWithName();
    fireEvent.click(radio('Encryption type', SSE_KMS));
    await chooseKey('alpha');
    fireEvent.click(radio('Encryption type', SSE_S3));

    create();
    await expectList(router);
    expect(engine.of('PutBucketEncryption')).toEqual([]);
  });

  it('the options are every enabled key, the RSA, HMAC and signing ones included, and not the disabled one', async () => {
    await open();
    fireEvent.click(radio('Encryption type', SSE_KMS));
    keySelect().openDropdown();

    await waitFor(() => {
      expect(keyOptionLabels()).toContain('alias/signing');
    });
    expect(keyOptionLabels()).toEqual(['Default key', 'alias/alpha', 'alias/rsa', 'hmac', 'alias/signing']);
  });

  it('a key made in the emulator while the form is open → the key field, opened again, offers it', async () => {
    await open();
    fireEvent.click(radio('Encryption type', SSE_KMS));
    keySelect().openDropdown();
    await waitFor(() => {
      expect(keyOptionLabels()).toContain('alias/alpha');
    });
    expect(keyOptionLabels()).not.toContain('alias/late');
    keySelect().closeDropdown();

    engine.kmsKeys.push({
      id: 'late',
      spec: 'SYMMETRIC_DEFAULT',
      usage: 'ENCRYPT_DECRYPT',
      state: 'Enabled',
      aliases: ['alias/late'],
    });
    keySelect().openDropdown();

    await waitFor(() => {
      expect(keyOptionLabels()).toContain('alias/late');
    });
  });

  it('ListKeys answering 501 → "Not implemented by the emulator" with ListKeys at the field', async () => {
    engine.kmsStatus.ListKeys = 501;
    await open();
    fireEvent.click(radio('Encryption type', SSE_KMS));
    keySelect().openDropdown();

    await waitFor(() => {
      expect(keySelect().findDropdown()?.getElement()).toHaveTextContent(
        'Not implemented by the emulator. The emulator answered 501 Not Implemented for ListKeys.',
      );
    });
  });
});

describe('the create form, its tags (issue 679, S3)', () => {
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
  ])('%s → its message at its field, and no request', async (_, rows, row, where, message) => {
    await openWithName();
    addTagRows(rows);
    create();

    const target = where === 'key' ? keys()[row] : values()[row];
    await waitFor(() => {
      expect(description(target as HTMLElement)).toContain(message);
    });
    expect(engine.sent).toEqual([]);
  });

  it('a 128-character key, a 256-character value and "AWS:x" are valid → the bucket is created', async () => {
    const router = await openWithName();
    addTagRows([
      ['k'.repeat(128), 'v'.repeat(256)],
      ['AWS:x', ''],
    ]);
    create();

    await expectList(router);
    expect(engine.of('CreateBucket')).toHaveLength(1);
  });

  it('tags "a" = "1" and "b" with no value → CreateBucket sends both, in order', async () => {
    const router = await openWithName();
    addTagRows([
      ['a', '1'],
      ['b', ''],
    ]);
    create();

    await expectList(router);
    const body = engine.of('CreateBucket')[0]?.body ?? '';
    const first = body.indexOf('<Key>a</Key>');
    expect(first).toBeGreaterThan(-1);
    expect(body.indexOf('<Key>b</Key>')).toBeGreaterThan(first);
    expect(body).toContain('<Value>1</Value>');
  });

  it('fifty rows → "Add tag" unavailable with the reason; the rows stay fifty', async () => {
    await open();
    // One lookup of the button: finding it by role on each of fifty presses is what made the case slow.
    const add = button('Add tag');
    for (let row = 0; row < 49; row += 1) fireEvent.click(add);
    expect(add).not.toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(add);

    expect(keys()).toHaveLength(50);
    expect(button('Add tag')).toHaveAttribute('aria-disabled', 'true');
    expect(within(main()).getByText('A bucket can have up to 50 tags.')).toBeInTheDocument();
  });
});

describe('the create form, the option sentences (issue 679, section 8)', () => {
  it.each([
    ['Object Ownership', 'The emulator refuses a request that sets an ACL on the bucket.'],
    ['Object Ownership', 'The emulator records the bucket owner as preferred owner of its objects.'],
    ['Object Ownership', 'The emulator takes a request that sets an ACL on the bucket.'],
    ['Encryption type', "The bucket's default encryption reads AES256."],
    ['Encryption type', 'Objects report aws:kms and the chosen key.'],
    ['Encryption type', 'Objects report aws:kms:dsse and the chosen key.'],
    ['Bucket Versioning', 'The bucket is created with versioning off.'],
    ['Bucket Versioning', 'The emulator reports versioning as Enabled.'],
    ['Object Lock', 'The bucket has no Object Lock configuration.'],
    ['Object Lock', 'Versioning is turned on and cannot be suspended.'],
  ])('%s: "%s" is shown under its options', async (name, sentence) => {
    await open();
    expect(within(group(name)).getByText(sentence)).toBeInTheDocument();
  });

  it('Bucket Key: both sentences under SSE-KMS', async () => {
    await open();
    fireEvent.click(radio('Encryption type', SSE_KMS));
    expect(
      within(group('Bucket Key')).getByText("The bucket's encryption reads Bucket Key disabled."),
    ).toBeInTheDocument();
    expect(
      within(group('Bucket Key')).getByText("The bucket's encryption reads Bucket Key enabled."),
    ).toBeInTheDocument();
  });
});

describe('the create form, through Studio’s port (issue 503)', () => {
  const PAGE = 'https://name.test:8296';
  let restore: () => void;

  beforeEach(() => {
    restore = openPageAt(`${PAGE}/aws/s3/bucket/create`);
    acceptEnginePath('/__engine');
    engine.channelPath = '/__engine';
    engineOrigin = `${PAGE}/__engine`;
  });

  afterEach(() => {
    acceptEnginePath(undefined);
    restore();
  });

  it('CreateBucket answered 403 OriginNotAllowed with a message → the failure shown holds that message; every request at the channel', async () => {
    const message =
      'browser requests are served only from the page’s own origin; this request came with Host 127.0.0.1:8296; a forwarder must keep the browser’s Host';
    engine.answers.CreateBucket = () => errorAnswer(403, 'OriginNotAllowed', message);
    await openWithName();
    create();
    const alert = await findFailure();

    expect(alert).toHaveTextContent('Creating the bucket failed');
    expect(alert).toHaveTextContent(`OriginNotAllowed: ${message}`);
    expect(engine.operations).toEqual(['ListBuckets', 'CreateBucket']);
    expect(engine.urls.length).toBeGreaterThan(0);
    for (const url of engine.urls) {
      expect(url.startsWith(`${PAGE}/__engine/`)).toBe(true);
    }
    expect(engine.urls.filter((url) => url.includes('127.0.0.1'))).toEqual([]);
  });
});
