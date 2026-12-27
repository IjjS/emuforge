import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';

import { engineEndpoint } from '../../../../../../lib/aws/client-factory';
import type { CheckResult } from '../../../../../../lib/engine/engine-client';
import type { AreaConnection } from '../../../components/emulator-line';
import AwsArea from '../../../index';
import * as api from '../api';
import type { IamFailure, NewPolicy } from '../api';
import { POLICY_SKELETON } from '../document-text';

// Test criteria, "Unit s5 — providers/aws/area/services/iam/pages/create-policy-page.test.tsx" (issue 535). The page is
// rendered inside the area's layout, as Studio's frame renders it, with IAM's calls answered by the case.

vi.mock('../api', async (importOriginal) => {
  const real = await importOriginal<typeof import('../api')>();
  return { ...real, createPolicy: vi.fn(), getPolicy: vi.fn(), getPolicyDocument: vi.fn(), listPolicies: vi.fn() };
});

const createPolicy = vi.mocked(api.createPolicy);
const getPolicy = vi.mocked(api.getPolicy);
const getPolicyDocument = vi.mocked(api.getPolicyDocument);
const listPolicies = vi.mocked(api.listPolicies);

const NEW_ARN = 'arn:aws:iam::000000000000:policy/p-new';
const DOC_A =
  '{\n  "Version": "2012-10-17",\n  "Statement":  [{"Effect": "Allow", "Action": "s3:GetObject", "Resource": "*"}]\n}';
const NAME_CONSTRAINT = '1 to 128 characters: letters (A-Z, a-z), digits and the characters + = , . @ _ -.';

const EMULATOR_PORT = 9313;
const EMULATOR_ENDPOINT = `https://127.0.0.1:${String(EMULATOR_PORT)}`;

function connectedResult(): CheckResult {
  return { kind: 'connected', checkedAt: Date.now(), emulator: { port: EMULATOR_PORT, endpoint: EMULATOR_ENDPOINT } };
}

let nextPort = 9350;
let connection: AreaConnection;
let client: QueryClient;

function Area() {
  const { pathname } = useLocation();
  return (
    <AwsArea
      headerSelector="#top-bar"
      onPageTitle={() => undefined}
      onContentTarget={() => undefined}
      routeChanges={pathname.length}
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
  vi.stubGlobal('fetch', () => Promise.reject(new TypeError('no network in this test')));
  vi.stubGlobal('matchMedia', matchMedia);
  nextPort += 1;
  connection = { result: connectedResult(), engineOrigin: engineEndpoint(nextPort) };
  createPolicy.mockReset();
  getPolicy.mockReset();
  getPolicyDocument.mockReset();
  listPolicies.mockReset();
  createPolicy.mockResolvedValue(NEW_ARN);
  getPolicy.mockImplementation((_endpoint, arn) =>
    Promise.resolve({
      kind: 'found',
      policy: { name: 'p-new', arn, type: 'Customer managed', defaultVersionId: 'v1' },
      versions: { kind: 'read', items: [{ id: 'v1', isDefault: true }] },
      entities: { kind: 'read', items: [] },
    }),
  );
  getPolicyDocument.mockResolvedValue({ kind: 'found', text: DOC_A, versionId: 'v1', isDefault: true });
  listPolicies.mockResolvedValue({ policies: [] });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function open() {
  const router = createMemoryRouter([{ path: '/aws/*', element: <Area /> }], {
    initialEntries: ['/aws/iam/policies/create'],
  });
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

async function opened() {
  await screen.findByRole('heading', { level: 1, name: 'Create policy' }, { timeout: 10_000 });
}

function nameField(): HTMLInputElement {
  return screen.getByRole('textbox', { name: 'Policy name' }) as HTMLInputElement;
}

function descriptionField(): HTMLTextAreaElement {
  return screen.getByRole('textbox', { name: /Description/ }) as HTMLTextAreaElement;
}

function documentField(): HTMLTextAreaElement {
  return screen.getByRole('textbox', { name: 'Policy document' }) as HTMLTextAreaElement;
}

function type(field: HTMLElement, value: string) {
  fireEvent.change(field, { target: { value } });
}

function pathField() {
  return screen.getByRole('textbox', { name: 'Path' });
}

function tagEditor() {
  const editor = createWrapper(document.body).findAttributeEditor();
  if (editor === null) throw new Error('Missing tags field');
  return editor;
}

function addTag(key: string, value: string) {
  fireEvent.click(screen.getByRole('button', { name: 'Add tag' }));
  const editor = tagEditor();
  const row = editor.findRow(editor.findRows().length);
  const inputs = row?.getElement().querySelectorAll('input');
  if (inputs?.[0] === undefined || inputs[1] === undefined) throw new Error('Missing tag inputs');
  type(inputs[0], key);
  type(inputs[1], value);
}

function submit() {
  fireEvent.click(screen.getByRole('button', { name: 'Create policy' }));
}

/** What of the form's alert takes the focus. */
function refusal(): Element | null | undefined {
  return createWrapper(document.body)
    .findForm()
    ?.findContent()
    ?.findAlert()
    ?.getElement()
    .querySelector('[tabindex="-1"]');
}

function cancel() {
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
}

/** The draft of issue 885, whose fault is its last sign, and the whole error a submit gives it. */
const TRAILING_COMMA = '{"Statement": [],}';
const TRAILING_COMMA_ERROR = 'Enter the policy as one JSON value. Line 1, column 18.';

/** The two submits of a case: each with the document's error already shown before it. */
const ATTEMPTS = [
  ['first', undefined],
  ['again, the error out of view and nothing edited', TRAILING_COMMA_ERROR],
] as const;

/**
 * Models the scroll around `field` from here on, for jsdom lays nothing out: a view of 400 px, at the top of what it
 * scrolls, where the error the field names as its own stands from 900 to 920 px and everything else at the top. What
 * is brought into view is moved to the view's middle and noted: whether it is that error, its text at that moment,
 * where it is asked to be put, and what has the focus.
 */
function modelScroll(field: HTMLElement) {
  const [viewHeight, errorTop, errorHeight] = [400, 900, 20];
  const reveals: { ownError: boolean; text: string | null; block: unknown; focused: Element | null }[] = [];
  let scrolled = 0;
  const ownError = () => {
    const described = (field.getAttribute('aria-describedby') ?? '').split(' ');
    return createWrapper(document.body)
      .findAllFormFields()
      .flatMap((formField) => formField.findError()?.getElement() ?? [])
      .find((error) => described.some((id) => document.getElementById(id)?.contains(error)));
  };
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    return ownError()?.contains(this) ? new DOMRect(0, errorTop - scrolled, 300, errorHeight) : new DOMRect();
  });
  const original = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollIntoView');
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
    configurable: true,
    value(this: HTMLElement, options?: ScrollIntoViewOptions) {
      const isOwnError = ownError()?.contains(this) === true;
      scrolled = isOwnError ? errorTop + errorHeight / 2 - viewHeight / 2 : 0;
      reveals.push({
        ownError: isOwnError,
        text: this.textContent,
        block: options?.block,
        focused: document.activeElement,
      });
    },
  });
  onTestFinished(() => {
    if (original === undefined) {
      Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView');
    } else {
      Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', original);
    }
  });
  return {
    /** What was brought into view since the last call. */
    take: () => reveals.splice(0),
    /** Scrolls back to the top, away from the error. */
    leaveError: () => {
      scrolled = 0;
    },
    /** The field's own error: its text, and whether the whole of it is in the view. */
    error: () => {
      const error = ownError();
      const box = error?.getBoundingClientRect();
      return {
        text: error?.textContent,
        inView: box !== undefined && box.top >= 0 && box.bottom <= viewHeight,
      };
    },
  };
}

/** Waits for the end of every save begun, which counts as begun from the click on: what was sent is known then. */
async function savesEnded() {
  await waitFor(() => {
    expect(client.isMutating()).toBe(0);
  });
}

describe('"Create policy"', () => {
  it('shows the name’s and the description’s constraint texts from the start, and the document starts with the skeleton', async () => {
    open();
    await opened();

    expect(screen.getByText(NAME_CONSTRAINT)).toBeTruthy();
    expect(screen.getByText('Up to 1000 characters.')).toBeTruthy();
    expect(screen.getByRole('heading', { level: 2, name: 'Policy document' })).toBeInTheDocument();
    expect(documentField().value).toBe(POLICY_SKELETON);
    expect(screen.getByRole('button', { name: 'Format JSON' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Copy document' })).toBeEnabled();
    expect(nameField().value).toBe('');
    expect(descriptionField().value).toBe('');
    expect(pathField()).toHaveValue('');
    expect(screen.getByText("Begins and ends with /. Empty: the emulator's own, /.")).toBeInTheDocument();
    expect(tagEditor().findRows()).toHaveLength(0);
  });

  it.each([
    ['an empty name', '', 'Enter a policy name.'],
    ['a name of 129 characters', 'a'.repeat(129), 'The name can have up to 128 characters.'],
    ['a name with a space', 'p bad', 'The name can have only letters, digits and the characters + = , . @ _ -.'],
  ])('shows the message of %s at its field and sends nothing', async (_case, name, message) => {
    open();
    await opened();
    type(nameField(), name);
    submit();

    expect(await screen.findByText(message)).toBeTruthy();
    expect(createPolicy).not.toHaveBeenCalled();
  });

  it('accepts a name of 128 characters', async () => {
    open();
    await opened();
    type(nameField(), 'a'.repeat(128));
    submit();

    await waitFor(() => {
      expect(createPolicy).toHaveBeenCalledTimes(1);
    });
  });

  it('shows the message of a description of 1001 characters and sends nothing', async () => {
    open();
    await opened();
    type(nameField(), 'p-new');
    type(descriptionField(), 'd'.repeat(1001));
    submit();

    expect(await screen.findByText('The description can have up to 1000 characters.')).toBeTruthy();
    expect(createPolicy).not.toHaveBeenCalled();
  });

  it('shows the message of a text that is not JSON and sends nothing', async () => {
    open();
    await opened();
    type(nameField(), 'p-new');
    type(documentField(), '{"Version": ');
    submit();

    expect(await screen.findByText('Enter the policy as one JSON value.')).toBeTruthy();
    expect(createPolicy).not.toHaveBeenCalled();
  });

  // Test criteria, "Unit s3 — …/create-policy-page.test.tsx" (issue 852).
  describe('the JSON error', () => {
    const MALFORMED = '{\n  "Statement": [],\n  }';
    const SHIFTED = '{\n  "Statement": [],\n }';
    const CORRECTED = '{\n  "Statement": []\n  }';
    const SENTENCE = 'Enter the policy as one JSON value.';

    const errors = () =>
      createWrapper(document.body)
        .findAllFormFields()
        .flatMap((field) => field.findError()?.getElement().textContent ?? []);

    function expectError(message: string) {
      expect(errors()).toEqual([message]);
      expect(documentField()).toHaveAttribute('aria-invalid', 'true');
    }

    function expectNoError() {
      expect(errors()).toEqual([]);
      expect(documentField()).not.toHaveAttribute('aria-invalid', 'true');
    }

    it('says where on "Create policy", with the focus on the document, and "Format JSON" alone, and follows the text between', async () => {
      open();
      await opened();
      type(nameField(), 'p-new');
      type(documentField(), MALFORMED);
      expectNoError();
      nameField().focus();
      submit();
      expectError(`${SENTENCE} Line 3, column 3.`);
      expect(documentField()).toHaveFocus();
      expect(documentField()).toHaveValue(MALFORMED);

      type(documentField(), SHIFTED);
      expectError(SENTENCE);
      type(documentField(), MALFORMED);
      expectError(SENTENCE);

      type(documentField(), SHIFTED);
      fireEvent.click(screen.getByRole('button', { name: 'Format JSON' }));
      expect(documentField()).toHaveValue(SHIFTED);
      expectError(`${SENTENCE} Line 3, column 2.`);
      type(documentField(), MALFORMED);
      expectError(SENTENCE);
      nameField().focus();
      submit();
      expectError(`${SENTENCE} Line 3, column 3.`);
      expect(documentField()).toHaveFocus();

      type(documentField(), CORRECTED);
      expectNoError();
      fireEvent.click(screen.getByRole('button', { name: 'Format JSON' }));
      expect(documentField()).toHaveValue('{\n  "Statement": []\n}');
      expectNoError();
      type(documentField(), MALFORMED);
      expectError(SENTENCE);
      expect(createPolicy).not.toHaveBeenCalled();
    });

    it('follows the text after a first submit the service refused, before another submit', async () => {
      createPolicy.mockRejectedValue(
        new api.IamError({
          kind: 'other',
          operation: 'CreatePolicy',
          code: 'MalformedPolicyDocument',
          message: 'Syntax errors in policy.',
        }),
      );
      open();
      await opened();
      type(nameField(), 'p-new');
      type(documentField(), DOC_A);
      submit();
      expect(await screen.findByText(/Syntax errors in policy\./)).toBeInTheDocument();
      expectNoError();

      type(documentField(), MALFORMED);
      expectError(SENTENCE);
      expect(createPolicy).toHaveBeenCalledTimes(1);
    });
  });

  // Test criteria, "Unit s3 — pages/create-policy-page.test.tsx" (issue 881, R4).
  it('brings the document’s whole error into view on each submit it stops, the same text again too', async () => {
    const router = open();
    await opened();
    type(nameField(), 'p-new');
    type(documentField(), TRAILING_COMMA);
    const view = modelScroll(documentField());
    const { location } = router.state;

    for (const [attempt, shown] of ATTEMPTS) {
      view.leaveError();
      nameField().focus();
      expect(view.error(), attempt).toEqual({ text: shown, inView: false });
      expect(view.take(), attempt).toEqual([]);

      submit();
      expect(view.take(), attempt).toEqual([
        { ownError: true, text: TRAILING_COMMA_ERROR, block: 'center', focused: documentField() },
      ]);
      expect(view.error(), attempt).toEqual({ text: TRAILING_COMMA_ERROR, inView: true });
      await savesEnded();
      expect(createPolicy, attempt).not.toHaveBeenCalled();
      expect(documentField(), attempt).toHaveFocus();
      expect(documentField(), attempt).toHaveValue(TRAILING_COMMA);
      expect(nameField(), attempt).toHaveValue('p-new');
      expect(router.state.location, attempt).toEqual(location);
      expect(router.state.location.pathname, attempt).toBe('/aws/iam/policies/create');
    }
  });

  it('focuses the first field to correct: name, path, description, document, tag; the document’s error comes into view in its turn alone', async () => {
    open();
    await opened();
    type(pathField(), 'team/');
    type(descriptionField(), 'd'.repeat(1001));
    type(documentField(), TRAILING_COMMA);
    addTag('aws:team', '');
    const view = modelScroll(documentField());

    submit();
    expect(nameField()).toHaveFocus();
    type(nameField(), 'p-new');
    submit();
    expect(pathField()).toHaveFocus();
    type(pathField(), '/team/');
    submit();
    expect(descriptionField()).toHaveFocus();
    type(descriptionField(), 'made in studio');
    expect(view.take()).toEqual([]);

    submit();
    expect(documentField()).toHaveFocus();
    expect(view.take().map(({ ownError, text }) => [ownError, text])).toEqual([[true, TRAILING_COMMA_ERROR]]);
    type(documentField(), DOC_A);
    submit();
    expect(
      tagEditor().findRow(1)?.findField(1)?.findControl()?.findInput()?.findNativeInput().getElement(),
    ).toHaveFocus();
    expect(view.take()).toEqual([]);
    expect(createPolicy).not.toHaveBeenCalled();
  });

  it('shows each field its message when several are wrong at once', async () => {
    open();
    await opened();
    type(descriptionField(), 'd'.repeat(1001));
    type(documentField(), 'not json');
    submit();

    expect(await screen.findByText('Enter a policy name.')).toBeTruthy();
    expect(screen.getByText('The description can have up to 1000 characters.')).toBeTruthy();
    expect(screen.getByText('Enter the policy as one JSON value. Line 1, column 2.')).toBeTruthy();
    expect(createPolicy).not.toHaveBeenCalled();
  });

  it('sends one request with the name and the text as typed, and no description when it is empty', async () => {
    open();
    await opened();
    type(nameField(), 'p-new');
    type(documentField(), DOC_A);
    submit();

    await waitFor(() => {
      expect(createPolicy).toHaveBeenCalledTimes(1);
    });
    const sent = createPolicy.mock.calls[0]?.[1] as NewPolicy;
    expect(sent).toEqual({ name: 'p-new', document: DOC_A });
  });

  it('sends a path and two tags in order, including an empty value', async () => {
    open();
    await opened();
    type(nameField(), 'p-new');
    type(pathField(), '/team/');
    addTag('team', 'studio');
    addTag('owner', '');
    submit();

    await waitFor(() => expect(createPolicy).toHaveBeenCalledTimes(1));
    expect(createPolicy.mock.calls[0]?.[1]).toEqual({
      name: 'p-new',
      document: POLICY_SKELETON,
      path: '/team/',
      tags: [
        { key: 'team', value: 'studio' },
        { key: 'owner', value: '' },
      ],
    });
  });

  it.each(['team/', '/team'])('rejects the path %s without sending a request', async (path) => {
    open();
    await opened();
    type(nameField(), 'p-new');
    type(pathField(), path);
    submit();

    expect(screen.getByText('Begin and end the path with /.')).toBeInTheDocument();
    expect(pathField()).toHaveFocus();
    expect(createPolicy).not.toHaveBeenCalled();
  });

  it.each([
    ['team', '', 1, 'This key is already used.'],
    ['aws:team', '', 1, 'A key cannot begin with “aws:”.'],
    ['x'.repeat(129), '', 1, 'A key can have up to 128 characters.'],
    ['owner', 'x'.repeat(257), 2, 'A value can have up to 256 characters.'],
  ])('rejects an invalid tag without sending a request (%s, %s)', async (key, value, column, message) => {
    open();
    await opened();
    type(nameField(), 'p-new');
    addTag('team', 'studio');
    addTag(key, value);
    submit();

    const field = tagEditor().findRow(2)?.findField(column);
    expect(field?.findError()?.getElement()).toHaveTextContent(message);
    expect(field?.getElement().querySelector('input')).toHaveFocus();
    expect(createPolicy).not.toHaveBeenCalled();
  });

  it('disables Add tag and explains the policy limit at 50 rows', async () => {
    open();
    await opened();
    for (let index = 1; index <= 50; index += 1) {
      addTag(`key-${String(index)}`, '');
    }

    expect(tagEditor().findRows()).toHaveLength(50);
    expect(screen.getByRole('button', { name: 'Add tag' })).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByText('A policy can have up to 50 tags.')).toBeInTheDocument();
  });

  it('sends the description when it is not empty', async () => {
    open();
    await opened();
    type(nameField(), 'p-new');
    type(descriptionField(), 'made in studio');
    submit();

    await waitFor(() => {
      expect(createPolicy).toHaveBeenCalledTimes(1);
    });
    expect(createPolicy.mock.calls[0]?.[1]).toEqual({
      name: 'p-new',
      description: 'made in studio',
      document: POLICY_SKELETON,
    });
  });

  it('formats and copies without submitting, then submits the entered document and all chosen details', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    open();
    await opened();
    type(nameField(), 'p-new');
    type(pathField(), '/team/');
    type(descriptionField(), 'made in studio');
    addTag('team', 'studio');
    type(documentField(), '{"Statement":[]}');
    fireEvent.click(screen.getByRole('button', { name: 'Format JSON' }));
    expect(documentField()).toHaveValue('{\n  "Statement": []\n}');
    fireEvent.click(screen.getByRole('button', { name: 'Copy document' }));
    expect(await screen.findByText('Document copied')).toBeInTheDocument();
    expect(writeText).toHaveBeenCalledExactlyOnceWith('{\n  "Statement": []\n}');
    expect(createPolicy).not.toHaveBeenCalled();

    type(documentField(), DOC_A);
    submit();

    await waitFor(() => expect(createPolicy).toHaveBeenCalledTimes(1));
    expect(createPolicy.mock.calls[0]?.[1]).toEqual({
      name: 'p-new',
      path: '/team/',
      description: 'made in studio',
      document: DOC_A,
      tags: [{ key: 'team', value: 'studio' }],
    });
  });

  it('says "Creating the policy" with the button unavailable while in flight, and sends nothing more', async () => {
    createPolicy.mockImplementation(() => new Promise(() => undefined));
    open();
    await opened();
    type(nameField(), 'p-new');
    submit();

    const button = await screen.findByRole('button', { name: /Creating the policy/ });
    expect(button).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(button);
    expect(createPolicy).toHaveBeenCalledTimes(1);
  });

  it('opens the new policy’s page with "Policy {name} created." on success', async () => {
    const router = open();
    await opened();
    type(nameField(), 'p-new');
    submit();

    expect(await screen.findByText('Policy p-new created.')).toBeTruthy();
    expect(router.state.location.pathname).toBe('/aws/iam/policies/details');
    expect(new URLSearchParams(router.state.location.search).get('arn')).toBe(NEW_ARN);
    expect(await screen.findByRole('heading', { level: 2, name: 'Policy details' })).toBeTruthy();
  });

  it.each<[string, IamFailure, string]>([
    [
      'a refusal',
      { kind: 'other', operation: 'CreatePolicy', code: 'EntityAlreadyExists', message: 'p-new exists' },
      'EntityAlreadyExists: p-new exists',
    ],
    [
      'not implemented',
      { kind: 'not-implemented', operation: 'CreatePolicy' },
      'The emulator answered 501 Not Implemented for CreatePolicy.',
    ],
    [
      'access denied',
      { kind: 'access-denied', operation: 'CreatePolicy', message: 'not allowed' },
      'CreatePolicy was refused: not allowed',
    ],
    [
      'the emulator not answering',
      { kind: 'emulator-did-not-answer', operation: 'CreatePolicy', message: 'timed out' },
      'The emulator did not answer',
    ],
    ['the engine not answering', { kind: 'engine-did-not-answer', operation: 'CreatePolicy' }, 'did not answer'],
  ])('keeps the form with %s in its words', async (_case, failure, words) => {
    createPolicy.mockRejectedValue(new api.IamError(failure));
    const router = open();
    await opened();
    type(nameField(), 'p-new');
    type(documentField(), DOC_A);
    submit();

    await waitFor(() => {
      expect(screen.getByRole('main').textContent).toContain(words);
    });
    await waitFor(() => {
      expect(document.activeElement).toBe(refusal());
    });
    expect(router.state.location.pathname).toBe('/aws/iam/policies/create');
    expect(nameField().value).toBe('p-new');
    expect(documentField().value).toBe(DOC_A);
    expect(createPolicy).toHaveBeenCalledTimes(1);
  });

  it('a refused create: the form stays with the code and the message of the failure and the name, the description and the document as typed', async () => {
    createPolicy.mockRejectedValue(
      new api.IamError({
        kind: 'other',
        operation: 'CreatePolicy',
        code: 'MalformedPolicyDocument',
        message: 'Syntax errors in policy.',
      }),
    );
    const router = open();
    await opened();
    type(nameField(), 'p-refused');
    type(descriptionField(), 'made in studio');
    type(documentField(), DOC_A);
    submit();

    await waitFor(() => {
      expect(
        createWrapper(document.body).findForm()?.findContent()?.findAlert()?.findContent().getElement().textContent,
      ).toContain('MalformedPolicyDocument: Syntax errors in policy.');
    });
    expect(document.activeElement).toBe(refusal());
    expect(router.state.location.pathname).toBe('/aws/iam/policies/create');
    expect(screen.getByRole('heading', { level: 1, name: 'Create policy' })).toBeInTheDocument();
    expect(nameField().value).toBe('p-refused');
    expect(descriptionField().value).toBe('made in studio');
    expect(documentField().value).toBe(DOC_A);
    expect(createPolicy).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(/Policy p-refused created\./)).toBeNull();
  });

  it('leads to the list at once on "Cancel" with nothing changed', async () => {
    const router = open();
    await opened();
    cancel();

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/aws/iam/policies');
    });
    expect(screen.queryByText('Discard what you entered?')).toBeNull();
  });

  it('asks "Discard what you entered?" with a field changed: "Keep editing" keeps the form, "Discard" leads to the list and sends nothing', async () => {
    const router = open();
    await opened();
    type(nameField(), 'p-typed');
    type(descriptionField(), 'kept');
    cancel();

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Discard what you entered?')).toBeTruthy();
    expect(within(dialog).getByText('What you entered on this page is not kept.')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Keep editing' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    expect(nameField().value).toBe('p-typed');
    expect(descriptionField().value).toBe('kept');
    expect(router.state.location.pathname).toBe('/aws/iam/policies/create');

    cancel();
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Discard' }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/aws/iam/policies');
    });
    expect(createPolicy).not.toHaveBeenCalled();
  });

  it('asks too when only the document changed', async () => {
    open();
    await opened();
    type(documentField(), DOC_A);
    cancel();

    expect(await screen.findByText('Discard what you entered?')).toBeTruthy();
  });

  it('does not ask for a name typed and removed again', async () => {
    const router = open();
    await opened();
    type(nameField(), 'p-x');
    type(nameField(), '');
    cancel();

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/aws/iam/policies');
    });
    expect(screen.queryByText('Discard what you entered?')).toBeNull();
  });
});
