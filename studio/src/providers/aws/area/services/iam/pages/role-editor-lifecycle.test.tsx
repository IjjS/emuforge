import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { AreaConnection } from '../../../components/emulator-line';
import AwsArea from '../../../index';
import * as api from '../api';

vi.mock('../api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api')>()),
  getRole: vi.fn(),
  getRolePolicyDocument: vi.fn(),
  putRolePolicy: vi.fn(),
  updateTrustPolicy: vi.fn(),
}));

const ROLE = 'team-role';
const POLICY = 'held';
const DOCUMENT = '{\n    "Version": "2012-10-17",\n    "Statement": []\n}';
const DRAFT = '{"Statement":[{"Effect":"Allow"}]}';
const ORIGIN = 'http://127.0.0.1:8537';
const TARGET = { port: 9537, endpoint: 'https://127.0.0.1:9537' };
const MISSING = 'This role no longer exists. You can’t save these changes.';
const CONNECTED: AreaConnection = {
  engineOrigin: ORIGIN,
  result: { kind: 'connected', checkedAt: 1, emulator: TARGET },
};
const OFFLINE: AreaConnection = {
  engineOrigin: ORIGIN,
  result: { kind: 'emulator-unreachable', reason: 'not_started', checkedAt: 2, emulator: TARGET, message: '' },
};
const FOUND: api.RoleRead = {
  kind: 'found',
  role: { name: ROLE, path: '/', trustPolicy: encodeURIComponent(DOCUMENT), tags: [] },
  policies: { kind: 'read', items: [{ kind: 'inline', name: POLICY }], truncated: false },
};

const EDITORS = [
  {
    title: 'Add inline policy',
    opener: 'Add inline policy',
    field: 'Policy document',
    save: 'Add policy',
    pending: 'Adding',
  },
  {
    title: 'Edit held',
    opener: 'Edit inline policy',
    field: 'Policy document',
    save: 'Save changes',
    pending: 'Saving changes',
  },
  {
    title: 'Edit trust policy',
    opener: 'Edit trust policy',
    field: 'Trust policy',
    save: 'Save changes',
    pending: 'Saving changes',
  },
] as const;

type Editor = (typeof EDITORS)[number];

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal('matchMedia', (media: string) => ({
    media,
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  vi.mocked(api.getRole).mockResolvedValue(FOUND);
  vi.mocked(api.getRolePolicyDocument).mockResolvedValue({ kind: 'found', text: DOCUMENT });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((accept, refuse) => {
    resolve = accept;
    reject = refuse;
  });
  return { promise, resolve, reject };
}

function show(editor: Editor) {
  const client = new QueryClient();
  function page(connection: AreaConnection, targetGeneration: number) {
    const tab = editor.field === 'Trust policy' ? '?tab=trust' : '';
    return (
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={[`/aws/iam/roles/details/${ROLE}${tab}`]}>
          <AwsArea
            connection={connection}
            headerSelector="#top-bar"
            routeChanges={0}
            targetGeneration={targetGeneration}
            onPageTitle={() => undefined}
            onContentTarget={() => undefined}
          />
        </MemoryRouter>
      </QueryClientProvider>
    );
  }
  const view = render(page(CONNECTED, 0));
  return {
    client,
    setConnection: (connection: AreaConnection, generation = 0) => {
      view.rerender(page(connection, generation));
    },
  };
}

async function openEditor(editor: Editor) {
  if (editor.title === 'Edit held') {
    fireEvent.click(await screen.findByRole('radio', { name: POLICY }));
  }
  fireEvent.click(await screen.findByRole('button', { name: editor.opener }));
  const dialog = await screen.findByRole('dialog', { name: editor.title });
  const field = await within(dialog).findByRole('textbox', { name: editor.field });
  return { dialog, field };
}

function enterDraft(editor: Editor, dialog: HTMLElement, field: HTMLElement) {
  if (editor.title === 'Add inline policy') {
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Policy name' }), { target: { value: 'fresh' } });
  }
  fireEvent.change(field, { target: { value: DRAFT } });
}

function escape(element: HTMLElement) {
  fireEvent.keyDown(element, { key: 'Escape', code: 'Escape', keyCode: 27 });
}

const DISMISS: readonly [string, (dialog: HTMLElement, field: HTMLElement) => void][] = [
  ['Cancel', (dialog) => fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))],
  ['Escape', (_, field) => escape(field)],
  ['Close', (dialog) => fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }))],
  [
    'backdrop',
    () => {
      const overlay = createWrapper(document.body).findModal()?.getElement();
      if (overlay === undefined) {
        throw new Error('The open editor has no modal backdrop.');
      }
      fireEvent.mouseDown(overlay);
      fireEvent.click(overlay);
    },
  ],
];

function question() {
  return screen.findByRole('dialog', { name: 'Discard what you entered?' });
}

async function editorClosed(editor: Editor) {
  await waitFor(() => {
    expect(screen.queryByRole('dialog', { name: editor.title })).not.toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: 'Discard what you entered?' })).not.toBeInTheDocument();
  });
}

describe.each(EDITORS)('$title lifecycle', (editor) => {
  it.each(DISMISS)('%s closes an untouched draft and asks before discarding an edited draft', async (kind, dismiss) => {
    show(editor);
    const untouched = await openEditor(editor);
    dismiss(untouched.dialog, untouched.field);
    await editorClosed(editor);

    const { dialog, field } = await openEditor(editor);
    enterDraft(editor, dialog, field);
    dismiss(dialog, field);
    const asked = await question();
    expect(asked).toHaveTextContent('What you entered in this dialog is not kept.');
    const answer = kind === 'Escape' || kind === 'backdrop' ? 'Close' : 'Keep editing';
    fireEvent.click(within(asked).getByRole('button', { name: answer }));
    expect(field).toHaveValue(DRAFT);
    expect(field).toHaveFocus();
    expect(screen.queryByRole('dialog', { name: 'Discard what you entered?' })).not.toBeInTheDocument();

    dismiss(dialog, field);
    fireEvent.click(within(await question()).getByRole('button', { name: 'Discard' }));
    await editorClosed(editor);
    expect(api.putRolePolicy).not.toHaveBeenCalled();
    expect(api.updateTrustPolicy).not.toHaveBeenCalled();
  });

  it('blocks every dismissal while the write is pending', async () => {
    const write = deferred<undefined>();
    const save = editor.field === 'Trust policy' ? api.updateTrustPolicy : api.putRolePolicy;
    vi.mocked(save).mockReturnValue(write.promise);
    show(editor);
    const { dialog, field } = await openEditor(editor);
    enterDraft(editor, dialog, field);
    fireEvent.click(within(dialog).getByRole('button', { name: editor.save }));

    expect(await within(dialog).findByText(editor.pending)).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Cancel' })).toBeDisabled();
    for (const [, dismiss] of DISMISS) {
      dismiss(dialog, field);
      expect(dialog).toBeInTheDocument();
      expect(screen.queryByRole('dialog', { name: 'Discard what you entered?' })).not.toBeInTheDocument();
    }
    expect(save).toHaveBeenCalledTimes(1);
    write.resolve(undefined);
    await editorClosed(editor);
  });

  it.each([false, true])(
    'retains the draft through failed reads and a missing role after reconnect (parent first=%s)',
    async (parentFirst) => {
      const { client, setConnection } = show(editor);
      const { dialog, field } = await openEditor(editor);
      enterDraft(editor, dialog, field);

      const failed = deferred<api.RoleRead>();
      vi.mocked(api.getRole).mockReturnValueOnce(failed.promise);
      fireEvent.click(screen.getByRole('button', { name: 'Refresh role' }));
      await waitFor(() => expect(api.getRole).toHaveBeenCalledTimes(2));
      expect(field).toHaveValue(DRAFT);
      expect(within(dialog).queryByText(MISSING)).not.toBeInTheDocument();
      await act(async () => {
        failed.reject(new api.IamError({ kind: 'other', operation: 'GetRole', code: 'ServiceFailure' }));
      });
      await waitFor(() => {
        expect(
          client.getQueryCache().findAll({ predicate: ({ queryKey }) => queryKey.includes('role') })[0]?.state.status,
        ).toBe('error');
      });
      expect(field).toHaveValue(DRAFT);
      expect(within(dialog).getByRole('button', { name: editor.save })).toBeEnabled();
      expect(within(dialog).queryByText(MISSING)).not.toBeInTheDocument();

      const parent = deferred<api.RoleRead>();
      const child = deferred<api.InlineDocumentRead>();
      vi.mocked(api.getRole).mockReturnValueOnce(parent.promise);
      vi.mocked(api.getRolePolicyDocument).mockReturnValue(child.promise);
      setConnection(OFFLINE);
      setConnection(CONNECTED);
      await waitFor(() => expect(api.getRole).toHaveBeenCalledTimes(3));
      if (editor.title === 'Edit held') {
        void client.invalidateQueries({
          predicate: ({ queryKey }) => queryKey.includes('document') && queryKey.includes('inline'),
        });
        await waitFor(() => expect(api.getRolePolicyDocument).toHaveBeenCalledTimes(2));
      }
      if (!parentFirst) {
        await act(async () => {
          child.resolve({ kind: 'not-found' });
        });
        expect(field).toHaveValue(DRAFT);
        expect(within(dialog).queryByText(MISSING)).not.toBeInTheDocument();
      }
      parent.resolve({ kind: 'not-found' });
      expect(await within(dialog).findByText(MISSING)).toBeInTheDocument();
      expect(within(dialog).getByRole('button', { name: editor.save })).toBeDisabled();
      if (parentFirst) {
        await act(async () => {
          child.resolve({ kind: 'not-found' });
        });
      }
      expect(field).toHaveValue(DRAFT);

      fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
      fireEvent.click(within(await question()).getByRole('button', { name: 'Keep editing' }));
      expect(field).toHaveValue(DRAFT);
      expect(field).toHaveFocus();
      fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
      fireEvent.click(within(await question()).getByRole('button', { name: 'Discard' }));
      expect(await screen.findByText('Role not found')).toBeInTheDocument();
      expect(api.putRolePolicy).not.toHaveBeenCalled();
      expect(api.updateTrustPolicy).not.toHaveBeenCalled();
    },
  );

  it('clears the draft when the emulator target changes', async () => {
    const { setConnection } = show(editor);
    const { dialog, field } = await openEditor(editor);
    enterDraft(editor, dialog, field);

    setConnection(
      {
        ...CONNECTED,
        result: { kind: 'connected', checkedAt: 2, emulator: { port: 9538, endpoint: 'https://127.0.0.1:9538' } },
      },
      1,
    );

    await editorClosed(editor);
    const newEditor = await openEditor(editor);
    expect(newEditor.field).not.toHaveValue(DRAFT);
    expect(api.putRolePolicy).not.toHaveBeenCalled();
    expect(api.updateTrustPolicy).not.toHaveBeenCalled();
  });
});
