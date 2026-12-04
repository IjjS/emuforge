import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { engineEndpoint } from '../../../../../../lib/aws/client-factory';
import type { RequestFailure } from '../../../../../../lib/aws/request';
import { AreaRootContext } from '../../../area-root';
import { PageFlashContext, type FlashResult, type PageFlash } from '../../../components/page-flash';
import type { ConfigurationChange, LambdaFunction } from '../api';
import type { ChangeCallbacks, FunctionChange } from '../queries';
import { EditVariablesDialog } from './edit-variables-dialog';

// "Edit" of "Environment variables" (issue 516, test criteria "Unit s3 — components/edit-variables-dialog.test.tsx"). The
// dialog is opened from a stand-in "Edit" of this file, as the tab opens it; the save's hook is a stand-in that holds
// each change until the case answers it (the request it stands for is `api.test.ts`'s).

interface HeldChange {
  input: ConfigurationChange;
  callbacks: ChangeCallbacks | undefined;
  answer: (failure?: RequestFailure) => void;
}

const held = vi.hoisted(() => ({ changes: [] as unknown[] }));

function useStandInChange(): FunctionChange<ConfigurationChange> {
  const [isPending, setPending] = useState(false);
  return {
    isPending,
    error: undefined,
    reset: () => undefined,
    mutate: (input, callbacks) => {
      if (isPending) {
        return;
      }
      setPending(true);
      held.changes.push({
        input,
        callbacks,
        answer: (failure?: RequestFailure) => {
          setPending(false);
          if (failure === undefined) {
            callbacks?.onSuccess?.();
          } else {
            callbacks?.onError?.(failure);
          }
        },
      });
    },
  };
}

vi.mock('../queries', async (original) => ({
  ...(await original<typeof import('../queries')>()),
  useUpdateFunctionConfiguration: () => useStandInChange(),
}));

const changes = () => held.changes as HeldChange[];

const ORDERS: LambdaFunction = {
  name: 'orders',
  durable: false,
  environment: [
    { key: 'EXTRA', value: 'x' },
    { key: 'GREETING', value: 'hello-1' },
  ],
  url: { kind: 'none' },
};

let shown: FlashResult[];
let endpoint: string;

function Opener({ fn, ready }: { fn: LambdaFunction; ready: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        id="edit"
        onClick={() => {
          setOpen(true);
        }}
      >
        Edit
      </button>
      {open && (
        <EditVariablesDialog
          fn={fn}
          name={fn.name}
          engineOrigin={endpoint}
          ready={ready}
          onClose={() => {
            setOpen(false);
            document.getElementById('edit')?.focus();
          }}
        />
      )}
    </>
  );
}

function renderDialog({ fn = ORDERS, ready = true }: { fn?: LambdaFunction; ready?: boolean } = {}) {
  const flash: PageFlash = {
    show: (result) => {
      shown.push(result);
    },
    handOver: () => undefined,
  };
  const root = { current: null as HTMLDivElement | null };
  const client = new QueryClient();
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <AreaRootContext.Provider value={root}>
          <PageFlashContext.Provider value={flash}>
            <div
              ref={(element) => {
                root.current = element;
              }}
            >
              <Opener fn={fn} ready={ready} />
            </div>
          </PageFlashContext.Provider>
        </AreaRootContext.Provider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  held.changes = [];
  shown = [];
  endpoint = engineEndpoint(++port);
  keyState = 'Enabled';
  keysUnavailable = false;
  beforeListKeys = undefined;
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = input instanceof Request ? input : new Request(input, init);
    if (new URL(request.url).pathname === '/__emuforge/session')
      return Response.json({ token: 'test-lambda-keys-session' });
    const operation = request.headers.get('x-amz-target')?.split('.').at(-1);
    if (operation === 'ListAliases') return Response.json({ Aliases: [] });
    if (operation === 'ListKeys') {
      const response = beforeListKeys?.();
      if (response !== undefined) await response;
      return keysUnavailable
        ? new Response(null, { status: 501 })
        : Response.json({ Keys: [{ KeyId: 'starting' }, { KeyId: 'replacement' }] });
    }
    if (operation === 'DescribeKey') {
      const { KeyId } = (await request.json()) as { KeyId: string };
      return Response.json({
        KeyMetadata: {
          Arn: keyArn(KeyId),
          KeyId,
          KeyState: KeyId === 'starting' ? keyState : 'Enabled',
          KeySpec: 'SYMMETRIC_DEFAULT',
        },
      });
    }
    throw new Error(`Unexpected operation ${operation}`);
  });
});

let port = 9845;
let keyState: 'Enabled' | 'Disabled';
let keysUnavailable: boolean;
let beforeListKeys: (() => Promise<void>) | undefined;
const keyArn = (id: string) => `arn:aws:kms:us-east-1:000000000000:key/${id}`;

afterEach(() => vi.unstubAllGlobals());

async function openDialog(): Promise<HTMLElement> {
  fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
  return screen.findByRole('dialog', { name: 'Edit environment variables' });
}

const norm = (text: string | null | undefined) => (text ?? '').replace(/\s+/g, ' ').trim();

function editor(dialog: HTMLElement) {
  const found = createWrapper(dialog).findAttributeEditor();
  if (found === null) throw new Error('No rows');
  return found;
}

/** The native input of row `row` (from 1), column `column` (1 the key, 2 the value). */
function input(dialog: HTMLElement, row: number, column: 1 | 2): HTMLInputElement {
  const element = editor(dialog)
    .findRow(row)
    ?.findField(column)
    ?.findControl()
    ?.findInput()
    ?.findNativeInput()
    .getElement();
  if (element === undefined) throw new Error(`No input at ${String(row)}, ${String(column)}`);
  return element;
}

/** Each row's key and value as typed. */
function rows(dialog: HTMLElement): [string, string][] {
  return editor(dialog)
    .findRows()
    .map((_, index) => [input(dialog, index + 1, 1).value, input(dialog, index + 1, 2).value]);
}

/** Each row's message at its key, '' for none. */
function keyErrors(dialog: HTMLElement): string[] {
  return editor(dialog)
    .findRows()
    .map((row) => norm(row.findField(1)?.findError()?.getElement().textContent));
}

function type(dialog: HTMLElement, row: number, column: 1 | 2, value: string) {
  fireEvent.change(input(dialog, row, column), { target: { value } });
}

function addRow(dialog: HTMLElement) {
  fireEvent.click(editor(dialog).findAddButton().getElement());
}

function removeRow(dialog: HTMLElement, row: number) {
  const remove = editor(dialog).findRow(row)?.findRemoveButton()?.getElement();
  if (remove === undefined) throw new Error(`No "Remove" in row ${String(row)}`);
  fireEvent.click(remove);
}

function button(dialog: HTMLElement, name: string): HTMLElement {
  return within(dialog).getByRole('button', { name });
}

describe('the dialog "Edit environment variables"', () => {
  it('opened: a row per variable of the last read, in its order (by key, the read’s own)', async () => {
    renderDialog();
    const dialog = await openDialog();

    expect(rows(dialog)).toEqual([
      ['EXTRA', 'x'],
      ['GREETING', 'hello-1'],
    ]);
  });

  it('a changed key does not move its row and an added row is the last: each row stays where it was typed', async () => {
    renderDialog();
    const dialog = await openDialog();

    type(dialog, 1, 1, 'ZZZ');
    addRow(dialog);
    type(dialog, 3, 1, 'AAA');
    type(dialog, 3, 2, '0');

    expect(rows(dialog)).toEqual([
      ['ZZZ', 'x'],
      ['GREETING', 'hello-1'],
      ['AAA', '0'],
    ]);
  });

  it('rows the form refuses: the message at the key, focus on the first such key, nothing sent', async () => {
    renderDialog();
    const dialog = await openDialog();
    addRow(dialog);
    type(dialog, 3, 2, 'no key');
    addRow(dialog);
    type(dialog, 4, 1, 'GREETING');

    fireEvent.click(button(dialog, 'Save'));

    expect(keyErrors(dialog)).toEqual(['', '', 'Enter a key.', 'This key is already used.']);
    expect(document.activeElement).toBe(input(dialog, 3, 1));
    expect(changes()).toEqual([]);
  });

  it('"Save": one request with the whole map of the rows only; answered: closes, the Flashbar, focus on "Edit"', async () => {
    renderDialog();
    const dialog = await openDialog();
    type(dialog, 2, 2, 'hello-2');
    removeRow(dialog, 1);
    addRow(dialog);
    type(dialog, 2, 1, 'NEW');
    type(dialog, 2, 2, '');

    fireEvent.click(button(dialog, 'Save'));

    expect(changes().map(({ input: sent }) => sent)).toEqual([
      {
        variables: [
          { key: 'GREETING', value: 'hello-2' },
          { key: 'NEW', value: '' },
        ],
      },
    ]);
    act(() => {
      changes()[0]?.answer();
    });
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    expect(shown).toEqual([[{ type: 'success', content: 'Environment variables of orders saved.' }]]);
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Edit' }));
  });

  it('each row’s "Remove" is named by its key: "Remove {key}", "Remove" for a row without a key; it reads "Remove"', async () => {
    renderDialog();
    const dialog = await openDialog();
    addRow(dialog);

    const removes = editor(dialog)
      .findRows()
      .map((row) => row.findRemoveButton()?.getElement());
    expect(removes.map((remove) => remove?.getAttribute('aria-label'))).toEqual([
      'Remove EXTRA',
      'Remove GREETING',
      'Remove',
    ]);
    expect(removes.map((remove) => norm(remove?.textContent))).toEqual(['Remove', 'Remove', 'Remove']);
    expect(within(dialog).getByRole('button', { name: 'Remove EXTRA' })).toBe(removes[0]);
  });

  it('"Add variable" adds a row; "Remove" removes its row; every row removed and "Save": an empty map is sent', async () => {
    renderDialog();
    const dialog = await openDialog();

    addRow(dialog);
    expect(rows(dialog)).toEqual([
      ['EXTRA', 'x'],
      ['GREETING', 'hello-1'],
      ['', ''],
    ]);
    removeRow(dialog, 1);
    expect(rows(dialog)).toEqual([
      ['GREETING', 'hello-1'],
      ['', ''],
    ]);
    removeRow(dialog, 2);
    removeRow(dialog, 1);
    expect(rows(dialog)).toEqual([]);

    fireEvent.click(button(dialog, 'Save'));

    expect(changes().map(({ input: sent }) => sent)).toEqual([{ variables: [] }]);
  });

  it('focuses and announces the refusal while keeping the rows as typed, in their places', async () => {
    renderDialog();
    const dialog = await openDialog();
    addRow(dialog);
    type(dialog, 3, 1, 'AWS_REGION');
    type(dialog, 3, 2, 'x');
    const save = button(dialog, 'Save');
    save.focus();
    fireEvent.click(save);

    const message =
      'Lambda was unable to configure your environment variables because the environment variables you have provided contains reserved keys that are currently not supported for modification. Reserved keys used in this request: AWS_REGION';
    act(() => {
      changes()[0]?.answer({
        kind: 'other',
        operation: 'UpdateFunctionConfiguration',
        code: 'InvalidParameterValueException',
        message,
      });
    });

    expect(screen.getByRole('dialog', { name: 'Edit environment variables' })).toBe(dialog);
    const alert = createWrapper(dialog).findAlert();
    expect(within(dialog).getByRole('alert')).toContainElement(document.activeElement as HTMLElement);
    expect(norm(alert?.findHeader()?.getElement().textContent)).toBe('UpdateFunctionConfiguration failed');
    expect(norm(alert?.findContent().getElement().textContent)).toBe(`InvalidParameterValueException: ${message}`);
    expect(rows(dialog)).toEqual([
      ['EXTRA', 'x'],
      ['GREETING', 'hello-1'],
      ['AWS_REGION', 'x'],
    ]);
    expect(shown).toEqual([]);
  });

  it.each(['Cancel', 'Escape', 'the close control'])('%s: nothing sent, focus on "Edit"', async (how) => {
    renderDialog();
    const dialog = await openDialog();

    if (how === 'Cancel') {
      fireEvent.click(button(dialog, 'Cancel'));
    } else if (how === 'Escape') {
      fireEvent.keyDown(input(dialog, 1, 1), { key: 'Escape', keyCode: 27 });
    } else {
      fireEvent.click(button(dialog, 'Close'));
    }

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    expect(changes()).toEqual([]);
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Edit' }));
  });

  it('while a save is in flight "Save" is unavailable and a second press sends nothing', async () => {
    renderDialog();
    const dialog = await openDialog();

    fireEvent.click(button(dialog, 'Save'));
    expect(changes()).toHaveLength(1);

    const save = within(dialog).getByRole('button', { name: /^Sav/ });
    expect(save.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(save);
    expect(changes()).toHaveLength(1);
  });
});

function keyField(dialog: HTMLElement) {
  const field = createWrapper(dialog)
    .findAllFormFields()
    .find((entry) => norm(entry.findLabel()?.getElement().textContent) === 'Encryption key');
  if (field === undefined) throw new Error('No encryption key field');
  return field;
}

function keyPicker(dialog: HTMLElement) {
  const picker = keyField(dialog).findControl()?.findSelect();
  if (picker == null) throw new Error('No encryption key picker');
  return picker;
}

describe('the variables’ encryption key', () => {
  it('starts on the current key, and omits it when only a variable changes', async () => {
    renderDialog({ fn: { ...ORDERS, kmsKeyArn: keyArn('starting') } });
    const dialog = await openDialog();
    await waitFor(() => expect(keyPicker(dialog).findTrigger().getElement()).toHaveTextContent(/^starting$/));
    type(dialog, 2, 2, 'new-value');
    fireEvent.click(button(dialog, 'Save'));
    expect(changes()[0]?.input).toEqual({
      variables: [
        { key: 'EXTRA', value: 'x' },
        { key: 'GREETING', value: 'new-value' },
      ],
    });
  });

  it('shows Default key with its description when no key is configured, and submits a chosen ARN', async () => {
    renderDialog();
    const dialog = await openDialog();
    const picker = keyPicker(dialog);
    expect(picker.findTrigger().getElement()).toHaveTextContent("Default keyThe function's key is removed.");
    picker.openDropdown();
    await waitFor(() => expect(picker.findDropdown().findOptionByValue(keyArn('replacement'))).not.toBeNull());
    picker.selectOptionByValue(keyArn('replacement'));
    fireEvent.click(button(dialog, 'Save'));
    expect(changes()[0]?.input.kmsKeyArn).toBe(keyArn('replacement'));
  });

  it('sends an empty ARN when Default key replaces the configured key', async () => {
    renderDialog({ fn: { ...ORDERS, kmsKeyArn: keyArn('starting') } });
    const dialog = await openDialog();
    const picker = keyPicker(dialog);
    picker.openDropdown();
    picker.selectOptionByValue('');
    fireEvent.click(button(dialog, 'Save'));
    expect(changes()[0]?.input.kmsKeyArn).toBe('');
  });

  it('shows a failed held key read in the encryption key field', async () => {
    keysUnavailable = true;
    renderDialog({ fn: { ...ORDERS, kmsKeyArn: keyArn('starting') } });
    const dialog = await openDialog();
    const field = within(keyField(dialog).getElement());
    expect(await field.findByText('Not implemented by the emulator')).toBeVisible();
    expect(
      field.getByText(
        'The emulator answered 501 Not Implemented for ListKeys, so Studio cannot show the encryption key.',
      ),
    ).toBeVisible();
    expect(field.getByRole('button', { name: 'Retry' })).toBeVisible();
    expect(keyPicker(dialog).findTrigger().getElement()).toHaveTextContent(keyArn('starting'));
    expect(field.queryByText("Not in the emulator's list")).toBeNull();
  });

  it.each([true, false])('recovers the encryption key after Retry (Retry keeps focus: %s)', async (keepFocus) => {
    keysUnavailable = true;
    renderDialog({ fn: { ...ORDERS, kmsKeyArn: keyArn('starting') } });
    const dialog = await openDialog();
    const retry = await within(keyField(dialog).getElement()).findByRole('button', { name: 'Retry' });
    const trigger = keyPicker(dialog).findTrigger().getElement();
    let release: () => void = () => undefined;
    const response = new Promise<void>((resolve) => {
      release = resolve;
    });
    beforeListKeys = vi.fn(() => response);
    keysUnavailable = false;

    const user = userEvent.setup();
    retry.focus();
    await user.keyboard('{Enter}');
    await waitFor(() => expect(beforeListKeys).toHaveBeenCalledTimes(1));
    expect(retry).toHaveFocus();
    if (!keepFocus) await user.tab();
    const expectedFocus = keepFocus ? trigger : document.activeElement;
    if (!keepFocus) {
      expect(retry).not.toHaveFocus();
      expect(expectedFocus).not.toBe(document.body);
    }

    release();
    await waitFor(() => expect(retry).not.toBeInTheDocument());
    expect(expectedFocus).toHaveFocus();
    expect(trigger).toHaveTextContent(/^starting$/);
  });

  it('holds a disabled key as missing, without sending it', async () => {
    keyState = 'Disabled';
    renderDialog({ fn: { ...ORDERS, kmsKeyArn: keyArn('starting') } });
    const dialog = await openDialog();
    const trigger = keyPicker(dialog).findTrigger().getElement();
    await waitFor(() => expect(trigger).toHaveTextContent("Not in the emulator's list"));
    expect(trigger).toHaveTextContent(keyArn('starting'));
    fireEvent.click(button(dialog, 'Save'));
    expect(changes()[0]?.input).not.toHaveProperty('kmsKeyArn');
  });

  it('refuses a one-character variable name before saving', async () => {
    renderDialog();
    const dialog = await openDialog();
    type(dialog, 1, 1, 'X');
    fireEvent.click(button(dialog, 'Save'));

    expect(keyErrors(dialog)).toEqual(['A name has at least two characters.', '']);
    expect(changes()).toEqual([]);
  });
});
