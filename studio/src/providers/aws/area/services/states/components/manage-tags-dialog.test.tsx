import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useRef, useState, type ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { RequestError, type RequestFailure } from '../../../../../../lib/aws/request';
import { AreaRootContext } from '../../../area-root';
import { saveMachineTags, type TagWriteOperation } from '../machine-api';
import { ManageTagsDialog } from './manage-tags-dialog';

function must<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw new Error('Expected an element');
  return value;
}

vi.mock('../machine-api', async (importOriginal) => {
  const real = await importOriginal<typeof import('../machine-api')>();
  return { ...real, saveMachineTags: vi.fn() };
});

const ui = createWrapper();
const ENGINE = 'http://127.0.0.1:8630';
const ARN = 'arn:aws:states:us-east-1:000000000000:stateMachine:orders';

function Root({ children }: { children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null);
  return (
    <AreaRootContext.Provider value={root}>
      <div ref={root}>{children}</div>
    </AreaRootContext.Provider>
  );
}

/** The dialog as the page holds it: a 501 kept for the next opening, closed and opened again by "Manage tags". */
async function renderDialog(initialTags: Record<string, string>) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const saved = vi.fn();
  function Page() {
    const [open, setOpen] = useState(true);
    const [unavailable, setUnavailable] = useState<TagWriteOperation>();
    return (
      <>
        <button
          onClick={() => {
            setOpen(true);
          }}
        >
          Manage tags
        </button>
        {open && (
          <ManageTagsDialog
            endpoint={ENGINE}
            arn={ARN}
            initialTags={initialTags}
            unavailable={unavailable}
            onUnavailable={setUnavailable}
            onSaved={saved}
            onDismiss={() => {
              setOpen(false);
            }}
          />
        )}
      </>
    );
  }
  render(
    <Root>
      <QueryClientProvider client={client}>
        <Page />
      </QueryClientProvider>
    </Root>,
  );
  await waitFor(() => must(modal().findContent().findAttributeEditor()).getElement());
  return { saved };
}

function modal() {
  const found = ui.findModal();
  if (found === null) throw new Error('Expected the dialog');
  return found;
}
function editor() {
  const found = modal().findContent().findAttributeEditor();
  if (found === null) throw new Error('Expected the tag editor');
  return found;
}
const input = (row: number, column: number) =>
  must(must(must(must(editor().findRow(row)).findField(column)).findControl()).findInput())
    .findNativeInput()
    .getElement();
const saveButton = () => must(must(modal().findFooter()).findAllButtons()[1]).getElement();
const cancelButton = () => must(must(modal().findFooter()).findAllButtons()[0]).getElement();
const contentText = () => modal().findContent().getElement().textContent ?? '';
function typeInto(row: number, column: number, value: string) {
  fireEvent.change(input(row, column), { target: { value } });
}

beforeEach(() => {
  vi.mocked(saveMachineTags).mockReset();
});

describe('Manage tags', () => {
  it("opens with the machine's tags in the area's tag editor", async () => {
    await renderDialog({ a: '1', b: '2' });
    expect(input(1, 1)).toHaveValue('a');
    expect(input(1, 2)).toHaveValue('1');
    expect(input(2, 1)).toHaveValue('b');
    expect(input(2, 2)).toHaveValue('2');
  });

  it.each([
    ['an empty key', '', '', 'Enter a key of 1 to 128 characters.'],
    ['a key of 129 characters', 'k'.repeat(129), '', 'Enter a key of 1 to 128 characters.'],
    ['a value of 257 characters', 'v', 'x'.repeat(257), 'Enter a value of up to 256 characters.'],
    ['a key twice', 'a', '', 'Enter a unique tag key.'],
  ])('%s gives its error and sends nothing', async (_, key, value, error) => {
    await renderDialog({ a: '1' });
    editor().findAddButton().click();
    typeInto(2, 1, key);
    typeInto(2, 2, value);
    fireEvent.click(saveButton());
    await waitFor(() => {
      expect(contentText()).toContain(error);
    });
    expect(saveMachineTags).not.toHaveBeenCalled();
  });

  it('51 tags read from the emulator give the limit error and nothing is sent', async () => {
    const tags = Object.fromEntries(Array.from({ length: 51 }, (_, index) => [`k${String(index)}`, '']));
    await renderDialog(tags);
    fireEvent.click(saveButton());
    await waitFor(() => {
      expect(contentText()).toContain('You can add up to 50 tags.');
    });
    expect(saveMachineTags).not.toHaveBeenCalled();
  });

  it('a key starting aws: gives no error and is sent', async () => {
    vi.mocked(saveMachineTags).mockResolvedValue(undefined);
    const { saved } = await renderDialog({});
    editor().findAddButton().click();
    typeInto(1, 1, 'aws:team');
    fireEvent.click(saveButton());
    await waitFor(() => {
      expect(saved).toHaveBeenCalled();
    });
    expect(vi.mocked(saveMachineTags).mock.calls[0]?.slice(0, 3)).toEqual([
      ENGINE,
      ARN,
      { remove: [], put: { 'aws:team': '' } },
    ]);
  });

  it('saves a key removed, one changed and one added: the removed key to untag, the others to tag', async () => {
    vi.mocked(saveMachineTags).mockResolvedValue(undefined);
    const { saved } = await renderDialog({ a: '1', b: '2' });
    must(must(editor().findRow(1)).findRemoveButton()).click();
    typeInto(1, 2, '3');
    editor().findAddButton().click();
    typeInto(2, 1, 'c');
    fireEvent.click(saveButton());
    await waitFor(() => {
      expect(saved).toHaveBeenCalledTimes(1);
    });
    expect(vi.mocked(saveMachineTags).mock.calls[0]?.slice(0, 3)).toEqual([
      ENGINE,
      ARN,
      { remove: ['a'], put: { b: '3', c: '' } },
    ]);
  });

  it('with nothing changed sends nothing and says so', async () => {
    const { saved } = await renderDialog({ a: '1' });
    fireEvent.click(saveButton());
    await waitFor(() => {
      expect(contentText()).toContain('Nothing has changed.');
    });
    expect(saveMachineTags).not.toHaveBeenCalled();
    expect(saved).not.toHaveBeenCalled();
  });

  it.each(['UntagResource', 'TagResource'] as const)(
    'refused by %s: stays open with the operation and the reason, what was entered kept',
    async (operation) => {
      const failure: RequestFailure = { kind: 'other', operation, code: 'ResourceNotFound', message: 'Gone away' };
      vi.mocked(saveMachineTags).mockRejectedValue(new RequestError(failure));
      const { saved } = await renderDialog({ a: '1' });
      if (operation === 'UntagResource') must(must(editor().findRow(1)).findRemoveButton()).click();
      else typeInto(1, 2, 'changed');
      fireEvent.click(saveButton());
      await waitFor(() => {
        expect(contentText()).toContain(`${operation} failed`);
      });
      expect(contentText()).toContain('ResourceNotFound');
      expect(contentText()).toContain('Gone away');
      expect(saved).not.toHaveBeenCalled();
      if (operation === 'TagResource') expect(input(1, 2)).toHaveValue('changed');
      else expect(editor().findRows()).toHaveLength(0);
    },
  );

  it('a TagResource refusal after the untag says the removed tags were saved', async () => {
    vi.mocked(saveMachineTags).mockRejectedValue(
      new RequestError({ kind: 'other', operation: 'TagResource', code: 'Boom', message: 'No' }),
    );
    await renderDialog({ a: '1', b: '2' });
    must(must(editor().findRow(1)).findRemoveButton()).click();
    typeInto(1, 2, '3');
    fireEvent.click(saveButton());
    await waitFor(() => {
      expect(contentText()).toContain('The removed tags were saved. The added and changed tags were not.');
    });
  });

  it.each(['UntagResource', 'TagResource'] as const)(
    '(501) %s: open with what was entered, Save disabled, the operation named; opened again it stays so',
    async (operation) => {
      vi.mocked(saveMachineTags).mockRejectedValue(new RequestError({ kind: 'not-implemented', operation }));
      const { saved } = await renderDialog({ a: '1' });
      if (operation === 'UntagResource') must(must(editor().findRow(1)).findRemoveButton()).click();
      else typeInto(1, 2, 'changed');
      fireEvent.click(saveButton());
      await waitFor(() => {
        expect(contentText()).toContain('Not implemented by the emulator');
      });
      expect(contentText()).toContain(`501 Not Implemented for ${operation}`);
      expect(saveButton()).toBeDisabled();
      if (operation === 'TagResource') expect(input(1, 2)).toHaveValue('changed');
      expect(saved).not.toHaveBeenCalled();
      expect(screen.getByRole('button', { name: 'Manage tags' })).toBeInTheDocument();

      fireEvent.click(cancelButton());
      await waitFor(() => {
        expect(ui.findModal()).toBeNull();
      });
      fireEvent.click(screen.getByRole('button', { name: 'Manage tags' }));
      await waitFor(() => {
        expect(ui.findModal()?.findContent().getElement().textContent).toContain(
          `501 Not Implemented for ${operation}`,
        );
      });
      expect(saveButton()).toBeDisabled();
      typeInto(1, 2, 'again');
      fireEvent.click(saveButton());
      expect(saveMachineTags).toHaveBeenCalledTimes(1);
    },
  );
});
