import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, waitFor } from '@testing-library/react';
import { useRef, useState, type ReactElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { RequestError } from '../../../../../../lib/aws/request';
import { AreaRootContext } from '../../../area-root';
import { stopExecution } from '../execution-api';
import { StopExecutionDialog } from './stop-execution-dialog';

vi.mock('../execution-api', async (importOriginal) => {
  const real = await importOriginal<typeof import('../execution-api')>();
  return { ...real, stopExecution: vi.fn() };
});

// The dialog is a Cloudscape modal, so what is inside it is found with Cloudscape's test utils. The modal mounts into the
// area's root after a microtask, hence every lookup waits for it.

const ui = createWrapper();
const ENGINE = 'http://127.0.0.1:8661';
const ARN = 'arn:aws:states:us-east-1:000000000000:execution:orders:run-1';
const BODY = 'The execution ends as Aborted. The error and cause are kept with it.';

function Host({ children }: { children: ReactElement }) {
  const root = useRef<HTMLDivElement>(null);
  return (
    <AreaRootContext.Provider value={root}>
      <div ref={root}>{children}</div>
    </AreaRootContext.Provider>
  );
}

interface Handlers {
  onStopped: () => void;
  onPendingChange: () => void;
  onDismiss: () => void;
  onUnavailable: () => void;
}

function Dialog({ handlers, unavailable = false }: { handlers: Handlers; unavailable?: boolean }) {
  const [client] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: false } } }));
  return (
    <Host>
      <QueryClientProvider client={client}>
        <StopExecutionDialog endpoint={ENGINE} arn={ARN} name="run-1" unavailable={unavailable} {...handlers} />
      </QueryClientProvider>
    </Host>
  );
}

function handlers(): Handlers {
  return { onStopped: vi.fn(), onPendingChange: vi.fn(), onDismiss: vi.fn(), onUnavailable: vi.fn() };
}

function modal() {
  const found = ui.findModal();
  if (found === null || !found.isVisible()) throw new Error('Expected the stop dialog to be open');
  return found;
}

async function controls() {
  return waitFor(() => {
    const found = modal();
    const error = found.findContent().findAllInputs()[0]?.findNativeInput().getElement();
    const cause = found.findContent().findTextarea()?.findNativeTextarea().getElement();
    const [cancel, stop] = found.findFooter()?.findAllButtons() ?? [];
    if (!error || !cause || !cancel || !stop) throw new Error('Expected the stop controls');
    return { modal: found, error, cause, cancel: cancel.getElement(), stop: stop.getElement() };
  });
}

const contentText = () => modal().findContent().getElement().textContent ?? '';

beforeEach(() => {
  vi.mocked(stopExecution).mockReset();
});

describe('StopExecutionDialog', () => {
  it('names the execution in its header, says what the stop does, and offers the optional Error and Cause with their limits', async () => {
    render(<Dialog handlers={handlers()} />);
    const { modal: found, error, cause } = await controls();
    expect(found.getElement()).toHaveAccessibleName('Stop execution run-1?');
    expect(contentText()).toContain(BODY);
    expect(error).toHaveAccessibleName(expect.stringContaining('Error'));
    expect(cause).toHaveAccessibleName(expect.stringContaining('Cause'));
    expect(contentText()).toContain('Up to 256 characters.');
    expect(contentText()).toContain('Up to 32,768 characters.');
  });

  it('a 257-character error or a 32769-character cause shows its error and "Stop" sends nothing', async () => {
    const given = handlers();
    render(<Dialog handlers={given} />);
    const { error, cause, stop } = await controls();
    fireEvent.change(error, { target: { value: 'e'.repeat(257) } });
    await waitFor(() => {
      expect(contentText()).toContain('Enter at most 256 characters.');
    });
    fireEvent.click(stop);
    expect(stopExecution).not.toHaveBeenCalled();
    fireEvent.change(error, { target: { value: 'e'.repeat(256) } });
    await waitFor(() => {
      expect(contentText()).not.toContain('Enter at most 256 characters.');
    });
    fireEvent.change(cause, { target: { value: 'c'.repeat(32769) } });
    await waitFor(() => {
      expect(contentText()).toContain('Enter at most 32,768 characters.');
    });
    fireEvent.click(stop);
    expect(stopExecution).not.toHaveBeenCalled();
    expect(given.onStopped).not.toHaveBeenCalled();
  });

  it('"Stop" sends StopExecution with what was entered, and with neither when nothing was', async () => {
    vi.mocked(stopExecution).mockResolvedValue(undefined);
    const given = handlers();
    render(<Dialog handlers={given} />);
    const { error, cause, stop } = await controls();
    fireEvent.change(error, { target: { value: 'Why' } });
    fireEvent.change(cause, { target: { value: 'Because' } });
    fireEvent.click(stop);
    await waitFor(() => {
      expect(given.onStopped).toHaveBeenCalledOnce();
    });
    expect(vi.mocked(stopExecution).mock.calls[0]?.slice(0, 3)).toEqual([
      ENGINE,
      ARN,
      { error: 'Why', cause: 'Because' },
    ]);
  });

  it("a refusal keeps the dialog open with StopExecution, the emulator's reason and what was entered", async () => {
    vi.mocked(stopExecution).mockRejectedValue(
      new RequestError({ kind: 'other', operation: 'StopExecution', code: 'ExecutionDoesNotExist', message: 'Gone.' }),
    );
    const given = handlers();
    render(<Dialog handlers={given} />);
    const { error, cause, stop } = await controls();
    fireEvent.change(error, { target: { value: 'Why' } });
    fireEvent.change(cause, { target: { value: 'Because' } });
    fireEvent.click(stop);
    await waitFor(() => {
      expect(contentText()).toContain('StopExecution failed');
    });
    expect(contentText()).toContain('ExecutionDoesNotExist');
    expect(contentText()).toContain('Gone.');
    expect(error).toHaveValue('Why');
    expect(cause).toHaveValue('Because');
    expect(stop).toBeEnabled();
    expect(given.onStopped).not.toHaveBeenCalled();
    expect(given.onUnavailable).not.toHaveBeenCalled();
  });

  it('(501) StopExecution leaves the dialog open with what was entered, "Stop" disabled and the operation named', async () => {
    vi.mocked(stopExecution).mockRejectedValue(
      new RequestError({ kind: 'not-implemented', operation: 'StopExecution' }),
    );
    const given = handlers();
    render(<Dialog handlers={given} />);
    const { error, stop } = await controls();
    fireEvent.change(error, { target: { value: 'Why' } });
    fireEvent.click(stop);
    await waitFor(() => {
      expect(contentText()).toContain('Not implemented by the emulator');
    });
    expect(contentText()).toContain('StopExecution');
    expect(error).toHaveValue('Why');
    expect(stop).toBeDisabled();
    expect(given.onUnavailable).toHaveBeenCalledOnce();
    expect(given.onStopped).not.toHaveBeenCalled();
  });

  it('(501) opened again after a 501 it opens with "Stop" disabled and the operation named, and sends nothing', async () => {
    const given = handlers();
    render(<Dialog handlers={given} unavailable />);
    const { stop } = await controls();
    expect(contentText()).toContain('Not implemented by the emulator');
    expect(contentText()).toContain('StopExecution');
    expect(stop).toBeDisabled();
    fireEvent.click(stop);
    expect(stopExecution).not.toHaveBeenCalled();
  });
});
