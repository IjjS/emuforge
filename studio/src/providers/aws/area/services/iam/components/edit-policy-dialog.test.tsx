import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useRef, type ReactNode } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';

import type { AreaConnection } from '../../../components/emulator-line';
import { PageFlashContext, type FlashResult, type PageFlash } from '../../../components/page-flash';
import { AreaRootContext } from '../../../area-root';
import * as api from '../api';
import { EditPolicyDialog } from './edit-policy-dialog';

// Test criteria, "Unit s5 — providers/aws/area/services/iam/components/edit-policy-dialog.test.tsx" (issue 535).

vi.mock('../api', async (importOriginal) => {
  const real = await importOriginal<typeof import('../api')>();
  return { ...real, getPolicyDocument: vi.fn(), createPolicyVersion: vi.fn(), getPolicy: vi.fn() };
});

const getPolicyDocument = vi.mocked(api.getPolicyDocument);
const createPolicyVersion = vi.mocked(api.createPolicyVersion);

const ARN = 'arn:aws:iam::000000000000:policy/p-five';
const DOC_A =
  '{\n  "Version": "2012-10-17",\n  "Statement":  [{"Effect": "Allow", "Action": "s3:GetObject", "Resource": "*"}]\n}';
const DOC_B =
  '{"Version": "2012-10-17", "Statement": [{"Effect": "Allow", "Action": "s3:PutObject", "Resource": "*"}]}';
const CONNECTION: AreaConnection = { result: undefined, engineOrigin: 'http://127.0.0.1:8777' };

let client: QueryClient;
let shown: FlashResult[];
let onSaved: ReturnType<typeof vi.fn<(versionId: string) => void>>;
let onClose: ReturnType<typeof vi.fn<() => void>>;

function Holder({ children }: { children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null);
  const flash: PageFlash = {
    show: (result) => {
      shown.push(result);
    },
    handOver: () => undefined,
  };
  return (
    <AreaRootContext.Provider value={root}>
      <PageFlashContext.Provider value={flash}>
        <div ref={root}>{children}</div>
      </PageFlashContext.Provider>
    </AreaRootContext.Provider>
  );
}

/** The page the dialog is opened from. */
const PAGE_PATH = `/aws/iam/policies/details?arn=${encodeURIComponent(ARN)}`;

function open() {
  const dialog = (
    <Holder>
      <EditPolicyDialog
        policy={{ arn: ARN, name: 'p-five' }}
        connection={CONNECTION}
        onSaved={onSaved}
        onClose={onClose}
      />
    </Holder>
  );
  const router = createMemoryRouter([{ path: '*', element: dialog }], { initialEntries: [PAGE_PATH] });
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

beforeEach(() => {
  shown = [];
  onSaved = vi.fn();
  onClose = vi.fn();
  getPolicyDocument.mockReset();
  createPolicyVersion.mockReset();
  getPolicyDocument.mockResolvedValue({ kind: 'found', text: DOC_A, versionId: 'v5', isDefault: true });
});

async function field(): Promise<HTMLTextAreaElement> {
  const dialog = await screen.findByRole('dialog');
  return (await within(dialog).findByRole('textbox')) as HTMLTextAreaElement;
}

function save() {
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Save changes' }));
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

/** The focus is on the dialog's refusal, named by its words. */
async function expectRefusalFocused(words: RegExp) {
  const refused = await within(screen.getByRole('dialog')).findByRole('group', { name: words });
  await waitFor(() => {
    expect(refused).toHaveFocus();
  });
}

describe('"Edit" of a policy', () => {
  it('holds the default version’s document as the emulator returns it', async () => {
    open();

    expect((await field()).value).toBe(DOC_A);
    expect(getPolicyDocument).toHaveBeenCalledTimes(1);
    expect(getPolicyDocument.mock.calls[0]?.slice(1, 3)).toEqual([ARN, undefined]);
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('Edit p-five')).toBeTruthy();
    expect(dialog.textContent).toContain('Saving creates a new version and makes it the default.');
  });

  it('opens an empty editor when the default version has no document', async () => {
    getPolicyDocument.mockResolvedValue({ kind: 'no-document', versionId: 'v5', isDefault: true });
    open();

    expect(await field()).toHaveValue('');
    const dialog = within(screen.getByRole('dialog', { name: 'Edit p-five' }));
    expect(dialog.getByRole('button', { name: 'Save changes' })).toBeDisabled();
    expect(dialog.queryByText('The emulator holds no document for this policy version.')).toBeNull();
    fireEvent.click(dialog.getByRole('button', { name: 'Cancel' }));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('shows the message for a text that is not JSON and sends nothing', async () => {
    open();
    fireEvent.change(await field(), { target: { value: '{"Version": ' } });
    save();

    expect(await screen.findByText('Enter the policy as one JSON value.')).toBeTruthy();
    expect(createPolicyVersion).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  // Test criteria, "Unit s3 — …/edit-policy-dialog.test.tsx" (issue 852).
  describe('the JSON error', () => {
    const MALFORMED = '{\n  "Statement": [],\n  }';
    const SHIFTED = '{\n  "Statement": [],\n }';
    const CORRECTED = '{\n  "Statement": []\n  }';
    const SENTENCE = 'Enter the policy as one JSON value.';

    async function openEditor() {
      const router = open();
      const text = await field();
      const error = () =>
        createWrapper(screen.getByRole('dialog')).findFormField()?.findError()?.getElement().textContent;
      return {
        router,
        text,
        type: (value: string) => fireEvent.change(text, { target: { value } }),
        expectError: (message: string) => {
          expect(error()).toBe(message);
          expect(text).toHaveAttribute('aria-invalid', 'true');
        },
        expectNoError: () => {
          expect(error()).toBeUndefined();
          expect(text).not.toHaveAttribute('aria-invalid', 'true');
        },
      };
    }

    it('says where on "Save changes" and "Format JSON" alone, and follows the text between', async () => {
      const { text, type, expectError, expectNoError } = await openEditor();
      type(MALFORMED);
      expectNoError();
      save();
      expectError(`${SENTENCE} Line 3, column 3.`);
      expect(text).toHaveValue(MALFORMED);

      type(SHIFTED);
      expectError(SENTENCE);
      type(MALFORMED);
      expectError(SENTENCE);

      type(SHIFTED);
      fireEvent.click(screen.getByRole('button', { name: 'Format JSON' }));
      expect(text).toHaveValue(SHIFTED);
      expectError(`${SENTENCE} Line 3, column 2.`);
      type(MALFORMED);
      expectError(SENTENCE);
      save();
      expectError(`${SENTENCE} Line 3, column 3.`);

      type(CORRECTED);
      expectNoError();
      fireEvent.click(screen.getByRole('button', { name: 'Format JSON' }));
      expect(text).toHaveValue('{\n  "Statement": []\n}');
      expectNoError();
      type(MALFORMED);
      expectError(SENTENCE);
      expect(createPolicyVersion).not.toHaveBeenCalled();
    });

    // Test criteria, "Unit s3 — components/edit-policy-dialog.test.tsx" (issue 881, R4).
    it('comes whole into view on each save it stops, the same text again too, and leaves the focus', async () => {
      const { router, text, type } = await openEditor();
      type(TRAILING_COMMA);
      const view = modelScroll(text);
      const dialog = screen.getByRole('dialog', { name: 'Edit p-five' });
      const button = within(dialog).getByRole('button', { name: 'Save changes' });
      const { location } = router.state;

      for (const [attempt, shownBefore] of ATTEMPTS) {
        view.leaveError();
        text.focus();
        button.focus();
        expect(view.error(), attempt).toEqual({ text: shownBefore, inView: false });
        expect(view.take(), attempt).toEqual([]);

        save();
        expect(view.take(), attempt).toEqual([
          { ownError: true, text: TRAILING_COMMA_ERROR, block: 'center', focused: button },
        ]);
        expect(view.error(), attempt).toEqual({ text: TRAILING_COMMA_ERROR, inView: true });
        await savesEnded();
        expect(createPolicyVersion, attempt).not.toHaveBeenCalled();
        expect(onClose, attempt).not.toHaveBeenCalled();
        expect(screen.getByRole('dialog', { name: 'Edit p-five' }), attempt).toBe(dialog);
        expect(button, attempt).toHaveFocus();
        expect(text, attempt).toHaveValue(TRAILING_COMMA);
        expect(router.state.location, attempt).toEqual(location);
        expect(`${router.state.location.pathname}${router.state.location.search}`, attempt).toBe(PAGE_PATH);
      }
    });

    it('follows the text after a first save the service refused, before another save', async () => {
      createPolicyVersion.mockRejectedValue(
        new api.IamError({
          kind: 'other',
          operation: 'CreatePolicyVersion',
          code: 'MalformedPolicyDocument',
          message: 'Syntax errors in policy.',
        }),
      );
      const { type, expectError, expectNoError } = await openEditor();
      type(DOC_B);
      save();
      expect(await screen.findByText(/Syntax errors in policy\./)).toBeInTheDocument();
      await expectRefusalFocused(/Syntax errors in policy\./);
      expect(screen.getByRole('dialog')).toContainElement(screen.getByDisplayValue(/s3:PutObject/));
      expectNoError();

      type(MALFORMED);
      expectError(SENTENCE);
      expect(createPolicyVersion).toHaveBeenCalledTimes(1);
    });
  });

  it('sends one request for a valid text; a success reports the new version and closes', async () => {
    createPolicyVersion.mockResolvedValue('v6');
    open();
    fireEvent.change(await field(), { target: { value: DOC_B } });
    save();

    await waitFor(() => {
      expect(onClose).toHaveBeenCalledTimes(1);
    });
    expect(createPolicyVersion).toHaveBeenCalledTimes(1);
    expect(createPolicyVersion.mock.calls[0]?.slice(1, 3)).toEqual([ARN, DOC_B]);
    expect(onSaved).toHaveBeenCalledWith('v6');
    expect(shown).toEqual([[{ type: 'success', content: 'p-five saved as version v6, now the default.' }]]);
  });

  it('stays open on a refusal, with the code and message and what was typed', async () => {
    createPolicyVersion.mockRejectedValue(
      new api.IamError({
        kind: 'other',
        operation: 'CreatePolicyVersion',
        code: 'LimitExceeded',
        message: 'A managed policy can have up to 5 versions.',
      }),
    );
    open();
    fireEvent.change(await field(), { target: { value: DOC_B } });
    save();

    const dialog = screen.getByRole('dialog');
    await waitFor(() => {
      expect(dialog.textContent).toContain('LimitExceeded: A managed policy can have up to 5 versions.');
    });
    await expectRefusalFocused(/A managed policy can have up to 5 versions\./);
    expect(createPolicyVersion).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
    expect(shown).toEqual([]);
    expect((await field()).value).toBe(DOC_B);
  });

  describe('leaving with a changed text', () => {
    function editDialog(): HTMLElement {
      const dialog = screen.getAllByRole('dialog').find((d) => d.textContent?.includes('Edit p-five'));
      if (dialog === undefined) {
        throw new Error('the edit dialog is not open');
      }
      return dialog;
    }
    function pressEsc() {
      fireEvent.keyDown(within(editDialog()).getByRole('textbox'), { key: 'Escape', code: 'Escape', keyCode: 27 });
    }
    const ways: [string, () => void][] = [
      ['Esc', pressEsc],
      ['X', () => fireEvent.click(within(editDialog()).getByRole('button', { name: 'Close' }))],
      ['Cancel', () => fireEvent.click(within(editDialog()).getByRole('button', { name: 'Cancel' }))],
    ];

    it.each(ways)('%s with the text unchanged closes at once', async (_, leave) => {
      open();
      await field();
      leave();

      expect(onClose).toHaveBeenCalledTimes(1);
      expect(screen.queryByText('Discard what you entered?')).toBeNull();
    });

    it.each(ways)('%s with a changed text asks first; "Keep editing" keeps what was typed', async (_, leave) => {
      open();
      fireEvent.change(await field(), { target: { value: DOC_B } });
      leave();

      expect(await screen.findByText('Discard what you entered?')).toBeTruthy();
      expect(onClose).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole('button', { name: 'Keep editing' }));

      await waitFor(() => {
        expect(screen.queryByText('Discard what you entered?')).toBeNull();
      });
      expect(onClose).not.toHaveBeenCalled();
      expect((within(editDialog()).getByRole('textbox') as HTMLTextAreaElement).value).toBe(DOC_B);
    });

    it.each(ways)('%s with a changed text closes only on "Discard"', async (_, leave) => {
      open();
      fireEvent.change(await field(), { target: { value: DOC_B } });
      leave();

      fireEvent.click(await screen.findByRole('button', { name: 'Discard' }));

      expect(onClose).toHaveBeenCalledTimes(1);
      expect(createPolicyVersion).not.toHaveBeenCalled();
    });

    it('a text typed back to what it opened with closes at once', async () => {
      open();
      const text = await field();
      fireEvent.change(text, { target: { value: DOC_B } });
      fireEvent.change(text, { target: { value: DOC_A } });
      fireEvent.click(within(editDialog()).getByRole('button', { name: 'Cancel' }));

      expect(onClose).toHaveBeenCalledTimes(1);
      expect(screen.queryByText('Discard what you entered?')).toBeNull();
    });
  });
});
