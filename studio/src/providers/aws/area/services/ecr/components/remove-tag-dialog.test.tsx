import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useRef, useState } from 'react';
import { expect, it, vi } from 'vitest';

import { AreaRootContext } from '../../../area-root';
import type { FlashItem } from '../../../components/page-flash';
import { RemoveTagDialog } from './remove-tag-dialog';

const digest = 'sha256:abcd';

function openDialog(onlyTag: boolean, feedback?: FlashItem) {
  const confirm = vi.fn();

  function Area() {
    const root = useRef<HTMLDivElement>(null);
    const [open, setOpen] = useState(false);
    const [pending, setPending] = useState(false);
    return (
      <AreaRootContext.Provider value={root}>
        <div ref={root}>
          <button onClick={() => setOpen(true)}>Remove tag two</button>
          {open && (
            <RemoveTagDialog
              digest={digest}
              tag="two"
              onlyTag={onlyTag}
              pending={pending}
              unavailable={false}
              feedback={feedback}
              onDismiss={() => setOpen(false)}
              onConfirm={() => {
                confirm();
                setPending(true);
              }}
            />
          )}
        </div>
      </AreaRootContext.Provider>
    );
  }

  const { container } = render(<Area />);
  const opener = screen.getByRole('button', { name: 'Remove tag two' });
  opener.focus();
  fireEvent.click(opener);
  return { container, opener, confirm };
}

it('confirms removing one of multiple tags without a typed word and keeps focus during the request', async () => {
  const { container, confirm } = openDialog(false);
  const dialog = await screen.findByRole('dialog', { name: 'Remove tag two?' });
  expect(dialog).toHaveTextContent(
    `The tag is removed from image ${digest} in your local emulator. The image keeps its other tags.`,
  );
  expect(within(dialog).queryByRole('textbox')).not.toBeInTheDocument();
  const button = within(dialog).getByRole('button', { name: 'Remove tag' });
  expect(button).toBeEnabled();
  button.focus();
  fireEvent.click(button);
  expect(
    createWrapper(container).findModal()?.findFooter()?.findAllButtons().at(-1)?.findLoadingIndicator()?.getElement(),
  ).toBeInTheDocument();
  expect(button).toHaveFocus();
  fireEvent.click(button);
  expect(confirm).toHaveBeenCalledTimes(1);
});

it('warns when the image will be deleted and requires the exact confirmation', async () => {
  const { confirm } = openDialog(true);
  const dialog = await screen.findByRole('dialog');
  expect(dialog).toHaveTextContent(
    "It is the image's only tag, so the image is deleted with it. This cannot be undone.",
  );
  const field = within(dialog).getByRole('textbox', { name: 'To confirm, type delete.' });
  const button = within(dialog).getByRole('button', { name: 'Remove tag' });
  for (const value of ['', 'Delete', ' delete', 'delet']) {
    fireEvent.change(field, { target: { value } });
    expect(button).toBeDisabled();
  }
  fireEvent.change(field, { target: { value: 'delete' } });
  expect(button).toBeEnabled();
  fireEvent.click(button);
  expect(confirm).toHaveBeenCalledTimes(1);
});

it.each(['Cancel', 'Escape', 'Close dialog'])(
  'dismisses with %s and returns focus without a request',
  async (control) => {
    const { opener, confirm } = openDialog(false);
    const dialog = await screen.findByRole('dialog');
    if (control === 'Escape') {
      const cancel = within(dialog).getByRole('button', { name: 'Cancel' });
      cancel.focus();
      fireEvent.keyDown(cancel, { key: 'Escape', code: 'Escape', keyCode: 27 });
    } else {
      fireEvent.click(within(dialog).getByRole('button', { name: control }));
    }
    await waitFor(() => expect(dialog).not.toBeInTheDocument());
    expect(opener).toHaveFocus();
    expect(confirm).not.toHaveBeenCalled();
  },
);

it.each([
  'Tag two no longer names this image. Nothing was removed.',
  'ImageTagDoesNotMatchDigest: Tag was refused.',
  'The emulator did not report the tag as removed.',
])('keeps the dialog open and renders feedback: %s', async (content) => {
  openDialog(false, { type: 'error', content });
  const dialog = await screen.findByRole('dialog');
  expect(within(dialog).getByRole('group', { name: content })).toHaveTextContent(content);
});
