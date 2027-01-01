import { act, render, screen, waitFor } from '@testing-library/react';
import { useRef } from 'react';
import { expect, it } from 'vitest';

import { useFocusAfterDialog } from './use-focus-after-dialog';

interface PanelProps {
  open?: boolean;
  row?: number;
  disabled?: boolean;
}

function Panel({ open = false, row = 0, disabled = false }: PanelProps) {
  const section = useRef<HTMLDivElement>(null);
  const heading = useFocusAfterDialog(open, section);
  return (
    <>
      <button>Refresh</button>
      <div ref={section}>
        <h2>
          <span ref={heading} tabIndex={-1}>
            Rows
          </span>
        </h2>
        <button key={row} aria-label="Remove first" disabled={disabled}>
          Remove
        </button>
        <button aria-label="Remove second">Remove</button>
      </div>
      {open && <input aria-label="In dialog" />}
    </>
  );
}

const button = (name: string) => screen.getByRole('button', { name });
const nextFrame = () => act(() => new Promise<void>((done) => requestAnimationFrame(() => done())));

/** Opens the dialog from the first row and puts the focus in it, as a modal does. */
function openFromFirst() {
  const { rerender } = render(<Panel />);
  const opener = button('Remove first');
  act(() => opener.focus());
  rerender(<Panel open />);
  act(() => screen.getByRole('textbox').focus());
  return { opener, show: (props: PanelProps) => rerender(<Panel {...props} />) };
}

it('returns the focus to the opener, or to the button that replaced it', async () => {
  const { opener, show } = openFromFirst();
  show({});
  await waitFor(() => expect(opener).toHaveFocus());

  show({ open: true });
  act(() => screen.getByRole('textbox').focus());
  show({ row: 1 });
  expect(opener).not.toBeInTheDocument();
  await waitFor(() => expect(button('Remove first')).toHaveFocus());
});

it('falls back to the heading, not to another row, while the opener or its replacement is disabled', async () => {
  const { show } = openFromFirst();
  show({ row: 1, disabled: true });
  await waitFor(() => expect(screen.getByText('Rows')).toHaveFocus());

  show({ row: 1 });
  await nextFrame();
  expect(screen.getByText('Rows')).toHaveFocus();
});

it('leaves a focus that has moved on, and a dialog opened again, alone', async () => {
  const { show } = openFromFirst();
  show({ disabled: true });
  act(() => button('Refresh').focus());
  await nextFrame();
  expect(button('Refresh')).toHaveFocus();

  show({ open: true });
  show({ disabled: true });
  show({ open: true });
  act(() => button('Refresh').blur());
  await nextFrame();
  expect(document.body).toHaveFocus();
});
