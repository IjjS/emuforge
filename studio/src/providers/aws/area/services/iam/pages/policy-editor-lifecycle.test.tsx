import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { CheckResult } from '../../../../../../lib/engine/engine-client';
import AwsArea from '../../../index';
import * as api from '../api';

vi.mock('../api', async (importOriginal) => {
  const real = await importOriginal<typeof import('../api')>();
  return { ...real, getPolicy: vi.fn(), getPolicyDocument: vi.fn(), createPolicyVersion: vi.fn() };
});

const ARN = 'arn:aws:iam::000000000000:policy/p-edit';
const ORIGIN = 'http://127.0.0.1:8333';
const INITIAL = '{\n  "Statement": []\n}';
const DRAFT = ' { "Statement": [{"Effect":"Allow"}] } ';
const QUESTION = 'Discard what you entered?';
const MISSING = 'This policy no longer exists. You can’t save these changes.';

const getPolicy = vi.mocked(api.getPolicy);
const getPolicyDocument = vi.mocked(api.getPolicyDocument);
const createPolicyVersion = vi.mocked(api.createPolicyVersion);

function connected(port = 9333): CheckResult {
  return {
    kind: 'connected',
    checkedAt: Date.now(),
    emulator: { port, endpoint: `https://127.0.0.1:${port}` },
  };
}

function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  function area(result: CheckResult, targetGeneration: number) {
    return (
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={[`/aws/iam/policies/details?arn=${encodeURIComponent(ARN)}`]}>
          <AwsArea
            connection={{ result, engineOrigin: ORIGIN }}
            headerSelector="#top-bar"
            onContentTarget={() => undefined}
            onPageTitle={() => undefined}
            routeChanges={0}
            targetGeneration={targetGeneration}
          />
        </MemoryRouter>
      </QueryClientProvider>
    );
  }
  const { rerender } = render(area(connected(), 0));
  return {
    client,
    connection: (result: CheckResult, targetGeneration = 0) => rerender(area(result, targetGeneration)),
  };
}

beforeEach(() => {
  vi.stubGlobal('fetch', () => Promise.reject(new TypeError('no network in this test')));
  vi.stubGlobal('matchMedia', (query: string) => ({
    media: query,
    matches: false,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  getPolicy.mockReset().mockResolvedValue({
    kind: 'found',
    policy: { arn: ARN, name: 'p-edit', type: 'Customer managed', defaultVersionId: 'v1' },
    versions: { kind: 'read', items: [{ id: 'v1', isDefault: true }] },
    entities: { kind: 'read', items: [] },
  });
  getPolicyDocument.mockReset().mockResolvedValue({
    kind: 'found',
    text: INITIAL,
    versionId: 'v1',
    isDefault: true,
  });
  createPolicyVersion.mockReset();
});

afterEach(() => vi.unstubAllGlobals());

function editor() {
  return screen.findByRole('dialog', { name: 'Edit p-edit' });
}

function field(dialog: HTMLElement) {
  return within(dialog).findByRole('textbox', { name: 'Policy document' });
}

async function edit() {
  fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
  return field(await editor());
}

function escape(element: HTMLElement) {
  fireEvent.keyDown(element, { key: 'Escape', code: 'Escape', keyCode: 27 });
}

function backdrop(dialog: HTMLElement) {
  fireEvent.mouseDown(dialog);
  fireEvent.click(dialog);
}

function close(dialog: HTMLElement) {
  fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
}

function cancel(dialog: HTMLElement) {
  fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
}

function expectDraft(input: HTMLElement) {
  expect(input).toHaveValue(DRAFT);
}

function deferredRead<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((finish, fail) => {
    resolve = finish;
    reject = fail;
  });
  return { promise, resolve, reject };
}

describe('managed policy editor dismissal', () => {
  const methods = [
    {
      name: 'Cancel',
      dismiss: cancel,
      answer: (question: HTMLElement) => within(question).getByRole('button', { name: 'Keep editing' }).click(),
    },
    {
      name: 'Escape',
      dismiss: (dialog: HTMLElement) => escape(within(dialog).getByRole('textbox')),
      answer: (question: HTMLElement) => escape(within(question).getByRole('button', { name: 'Keep editing' })),
    },
    { name: 'Close', dismiss: close, answer: close },
    { name: 'backdrop', dismiss: backdrop, answer: backdrop },
  ];

  it.each(methods)('$name closes an unchanged editor directly', async ({ dismiss }) => {
    setup();
    expect(await edit()).toHaveValue(INITIAL);
    dismiss(await editor());
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(createPolicyVersion).not.toHaveBeenCalled();
  });

  it.each(methods)(
    '$name asks before discarding, then restores the draft and field focus',
    async ({ dismiss, answer }) => {
      setup();
      const input = await edit();
      const dialog = await editor();
      fireEvent.change(input, { target: { value: DRAFT } });
      dismiss(dialog);
      const question = await screen.findByRole('dialog', { name: QUESTION });
      expect(question).toHaveTextContent('What you entered in this dialog is not kept.');
      expect(dialog).toBeInTheDocument();
      expect(dialog).toContainElement(input);
      expectDraft(input);
      expect(question.contains(document.activeElement)).toBe(true);

      act(() => answer(question));
      expect(await editor()).toBe(dialog);
      expect(await field(dialog)).toBe(input);
      expectDraft(input);
      expect(input).toHaveFocus();
      expect(question).not.toBeInTheDocument();

      dismiss(dialog);
      const discard = within(await screen.findByRole('dialog', { name: QUESTION })).getByRole('button', {
        name: 'Discard',
      });
      fireEvent.click(discard);
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(createPolicyVersion).not.toHaveBeenCalled();
    },
  );

  it('keeps the original refusal mounted under the question and restores focus to the draft', async () => {
    setup();
    const input = await edit();
    const dialog = await editor();
    fireEvent.change(input, { target: { value: DRAFT } });
    createPolicyVersion.mockRejectedValueOnce(
      new api.IamError({
        kind: 'other',
        operation: 'CreatePolicyVersion',
        code: 'LimitExceeded',
        message: 'The policy already has five versions.',
      }),
    );
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }));
    const refusal = await within(dialog).findByRole('group', {
      name: /LimitExceeded: The policy already has five versions/,
    });
    expect(refusal).toHaveFocus();

    cancel(dialog);
    const question = await screen.findByRole('dialog', { name: QUESTION });
    expect(dialog).toContainElement(refusal);
    expect(question.contains(document.activeElement)).toBe(true);
    fireEvent.click(within(question).getByRole('button', { name: 'Keep editing' }));

    expect(dialog).toContainElement(refusal);
    expectDraft(input);
    expect(input).toHaveFocus();
    expect(createPolicyVersion).toHaveBeenCalledOnce();
  });

  it('keeps the editor open during save through all four dismissal paths', async () => {
    setup();
    createPolicyVersion.mockReturnValue(new Promise(() => undefined));
    fireEvent.change(await edit(), { target: { value: DRAFT } });
    const dialog = await editor();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }));
    expect(await within(dialog).findByRole('button', { name: 'Cancel' })).toBeDisabled();
    for (const { dismiss } of methods) {
      dismiss(dialog);
      expect(screen.getAllByRole('dialog')).toEqual([dialog]);
    }
    expectDraft(await field(dialog));
    expect(createPolicyVersion).toHaveBeenCalledOnce();
  });
});

describe('managed policy editor rereads', () => {
  it.each(['parent first', 'child first'])(
    'retains the draft until discard, even when the policy goes missing (%s)',
    async (order) => {
      const page = setup();
      fireEvent.change(await edit(), { target: { value: DRAFT } });
      const dialog = await editor();
      const save = within(dialog).getByRole('button', { name: 'Save changes' });
      const failedParent = deferredRead<api.PolicyRead>();
      getPolicy.mockReturnValueOnce(failedParent.promise);
      let readParent!: Promise<void>;
      act(() => {
        readParent = page.client.refetchQueries({ predicate: ({ queryKey }) => queryKey.includes('policy') });
      });
      expectDraft(await field(dialog));
      expect(within(dialog).queryByText(MISSING)).toBeNull();
      expect(save).toBeEnabled();
      await act(async () => {
        failedParent.reject(
          new api.IamError({ kind: 'emulator-did-not-answer', operation: 'GetPolicy', message: 'lost connection' }),
        );
        await readParent;
      });
      expectDraft(await field(dialog));
      expect(within(dialog).queryByText(MISSING)).toBeNull();
      expect(save).toBeEnabled();

      const missingParent = deferredRead<api.PolicyRead>();
      const missingChildren = deferredRead<api.ManagedDocumentRead>();
      getPolicy.mockReturnValueOnce(missingParent.promise);
      getPolicyDocument.mockReturnValue(missingChildren.promise);
      page.connection({ kind: 'engine-unreachable', checkedAt: Date.now(), lastEmulatorPort: 9333 });
      const parentReads = getPolicy.mock.calls.length;
      page.connection(connected());
      await waitFor(() => expect(getPolicy).toHaveBeenCalledTimes(parentReads + 1));
      let readChildren!: Promise<void>;
      act(() => {
        readChildren = page.client.refetchQueries({ predicate: ({ queryKey }) => queryKey.includes('managed') });
      });
      expectDraft(await field(dialog));
      expect(within(dialog).queryByText(MISSING)).toBeNull();

      if (order === 'child first') {
        await act(async () => {
          missingChildren.resolve({ kind: 'not-found' });
          await readChildren;
        });
        expectDraft(await field(dialog));
        expect(within(dialog).queryByText(MISSING)).toBeNull();
        expect(save).toBeEnabled();
      }
      missingParent.resolve({ kind: 'not-found' });
      expect(await within(dialog).findByText(MISSING)).toBeInTheDocument();
      expectDraft(await field(dialog));
      expect(save).toBeDisabled();

      if (order === 'parent first') {
        await act(async () => {
          missingChildren.resolve({ kind: 'not-found' });
          await readChildren;
        });
        expect(within(dialog).getByText(MISSING)).toBeInTheDocument();
        expectDraft(await field(dialog));
        expect(save).toBeDisabled();
      }

      cancel(dialog);
      const question = within(await screen.findByRole('dialog', { name: QUESTION }));
      fireEvent.click(question.getByRole('button', { name: 'Keep editing' }));
      const reopened = await editor();
      expectDraft(await field(reopened));
      expect(within(reopened).getByRole('button', { name: 'Save changes' })).toBeDisabled();
      cancel(reopened);
      fireEvent.click(
        within(await screen.findByRole('dialog', { name: QUESTION })).getByRole('button', { name: 'Discard' }),
      );
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(screen.getByText('Policy not found')).toBeInTheDocument();
      expect(document.body).toHaveTextContent(`The emulator holds no policy with ARN ${ARN}.`);
      expect(createPolicyVersion).not.toHaveBeenCalled();
    },
  );

  it('resets an open draft when the emulator target changes', async () => {
    const page = setup();
    fireEvent.change(await edit(), { target: { value: DRAFT } });
    getPolicyDocument.mockResolvedValue({ kind: 'found', text: '{}', versionId: 'v1', isDefault: true });
    page.connection(connected(9334), 1);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(await edit()).toHaveValue('{}');
    expect(createPolicyVersion).not.toHaveBeenCalled();
  });
});
