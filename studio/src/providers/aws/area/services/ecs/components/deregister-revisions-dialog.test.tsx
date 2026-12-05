import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useRef, useState } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';

import { AreaRootContext } from '../../../area-root';
import * as api from '../definition-change-api';
import { DeregisterRevisionsDialog } from './deregister-revisions-dialog';

vi.mock('../definition-change-api', () => ({ deregisterRevision: vi.fn(), deleteRevisions: vi.fn() }));

const ENGINE = 'http://127.0.0.1:8311';
const BODY =
  'marked inactive in the local emulator. An inactive revision can be deleted; it cannot be made active again.';

beforeEach(() => {
  vi.resetAllMocks();
});

async function open(values = ['web:3']) {
  const onAnswered = vi.fn();
  const onDismiss = vi.fn();

  function Area() {
    const root = useRef<HTMLDivElement>(null);
    const [revisions, setRevisions] = useState<readonly string[]>();
    return (
      <div ref={root}>
        <AreaRootContext value={root}>
          <button onClick={() => setRevisions(values)}>Open deregistration</button>
          <DeregisterRevisionsDialog
            revisions={revisions}
            connection={{ result: undefined, engineOrigin: ENGINE }}
            onAnswered={onAnswered}
            onDismiss={() => {
              setRevisions(undefined);
              onDismiss();
            }}
          />
        </AreaRootContext>
      </div>
    );
  }

  render(
    <QueryClientProvider client={new QueryClient()}>
      <Area />
    </QueryClientProvider>,
  );
  const opener = screen.getByRole('button', { name: 'Open deregistration' });
  opener.focus();
  fireEvent.click(opener);
  const dialog = await screen.findByRole('dialog');
  const modal = createWrapper(document.body).findModal();
  if (!modal) throw new Error('Expected an open modal');
  const cancel = within(dialog).getByRole('button', { name: 'Cancel' });
  const confirm = within(dialog).getByRole('button', { name: 'Deregister' });
  return { dialog, modal, cancel, confirm, opener, onAnswered, onDismiss };
}

function escape(element: HTMLElement) {
  fireEvent.keyDown(element, { key: 'Escape', code: 'Escape', keyCode: 27 });
}

it('asks to deregister one revision without a confirmation field', async () => {
  const { dialog, modal, cancel, confirm } = await open();
  expect(dialog).toHaveAccessibleName('Deregister revision web:3?');
  expect(modal.findContent().getElement()).toHaveTextContent(`The revision is ${BODY}`);
  expect(within(dialog).queryByRole('textbox')).not.toBeInTheDocument();
  expect(cancel).toBeEnabled();
  expect(confirm).toBeEnabled();
});

it('names the count and lists the chosen revisions for a batch', async () => {
  const { dialog, modal } = await open(['web:3', 'web:2', 'web:1']);
  expect(dialog).toHaveAccessibleName('Deregister 3 revisions?');
  expect(modal.findContent().getElement()).toHaveTextContent(`The revisions are ${BODY}`);
  expect(
    within(dialog)
      .getAllByRole('listitem')
      .map((item) => item.textContent),
  ).toEqual(['web:3', 'web:2', 'web:1']);
});

it('shows a name with leading spaces with its exact identity', async () => {
  const { dialog, modal } = await open([' web:3']);
  expect(dialog).toHaveAccessibleName('Deregister revision \\u0020web:3?');
  expect(modal.findHeader().getElement().textContent).toContain(' web:3 (\\u0020web:3)');
});

it('keeps focus in the dialog and blocks dismissal and another confirm until the request answers', async () => {
  let answer = () => {};
  vi.mocked(api.deregisterRevision).mockImplementation(
    () =>
      new Promise<void>((resolve) => {
        answer = resolve;
      }),
  );
  const { dialog, modal, cancel, confirm, opener, onAnswered, onDismiss } = await open();
  confirm.focus();
  fireEvent.click(confirm);

  expect(api.deregisterRevision).toHaveBeenCalledExactlyOnceWith(ENGINE, 'web', 3, expect.any(AbortSignal));
  expect(cancel).toBeDisabled();
  expect(confirm).toHaveAttribute('aria-disabled', 'true');
  expect(confirm).toHaveFocus();
  fireEvent.click(confirm);
  fireEvent.click(cancel);
  escape(confirm);
  fireEvent.click(modal.findDismissButton().getElement());
  expect(dialog).toBeVisible();
  expect(confirm).toHaveFocus();
  expect(onDismiss).not.toHaveBeenCalled();
  expect(onAnswered).not.toHaveBeenCalled();
  expect(api.deregisterRevision).toHaveBeenCalledTimes(1);

  answer();
  await waitFor(() => {
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
  });
  expect(onAnswered).toHaveBeenCalledExactlyOnceWith({ deregistered: ['web:3'], failures: [] });
});

it.each(['Cancel', 'Esc', 'Close'])('dismisses via %s before confirming without sending anything', async (via) => {
  const { cancel, confirm, modal, onDismiss, onAnswered } = await open();
  confirm.focus();
  if (via === 'Esc') {
    escape(confirm);
  } else {
    fireEvent.click(via === 'Cancel' ? cancel : modal.findDismissButton().getElement());
  }

  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(onDismiss).toHaveBeenCalledOnce();
  expect(onAnswered).not.toHaveBeenCalled();
  expect(api.deregisterRevision).not.toHaveBeenCalled();
});
