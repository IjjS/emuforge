import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useRef, useState } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';

import { RequestError, type RequestFailure } from '../../../../../../lib/aws/request';
import { AreaRootContext } from '../../../area-root';
import { deregisterConsumer } from '../consumer-api';
import { DeregisterConsumerDialog } from './deregister-consumer-dialog';

vi.mock('../consumer-api', async (load) => ({
  ...(await load<typeof import('../consumer-api')>()),
  deregisterConsumer: vi.fn(),
}));

const deregister = vi.mocked(deregisterConsumer);
const engineOrigin = 'http://127.0.0.1:8308';
const connection = { engineOrigin, result: undefined };
const consumerArn = 'arn:aws:kinesis:us-east-1:000000000000:stream/orders/consumer/app-1:1234';
const operation = 'DeregisterStreamConsumer';

beforeEach(() => {
  deregister.mockReset().mockResolvedValue(undefined);
});

async function open() {
  const onDeregistered = vi.fn();

  function Area() {
    const root = useRef<HTMLDivElement>(null);
    const [visible, setVisible] = useState(false);
    return (
      <div ref={root}>
        <AreaRootContext value={root}>
          <button onClick={() => setVisible(true)}>Open confirmation</button>
          {visible && (
            <DeregisterConsumerDialog
              streamName="orders"
              consumerName="app-1"
              consumerArn={consumerArn}
              connection={connection}
              onDeregistered={onDeregistered}
              onDismiss={() => setVisible(false)}
            />
          )}
        </AreaRootContext>
      </div>
    );
  }

  render(<Area />);
  const opener = screen.getByRole('button', { name: 'Open confirmation' });
  opener.focus();
  fireEvent.click(opener);
  const dialog = await screen.findByRole('dialog', { name: 'Deregister consumer app-1?' });
  const cancel = within(dialog).getByRole('button', { name: 'Cancel' });
  const action = within(dialog).getByRole('button', { name: 'Deregister' });
  return { dialog, cancel, action, opener, onDeregistered };
}

it('asks to deregister the named consumer from the named stream without a field', async () => {
  const { dialog, cancel, action } = await open();
  expect(dialog).toHaveTextContent('Consumer app-1 is removed from stream orders in your local emulator.');
  expect(within(dialog).queryByRole('textbox')).not.toBeInTheDocument();
  expect(cancel).toBeEnabled();
  expect(action).toBeEnabled();
  expect(deregister).not.toHaveBeenCalled();
});

it('sends the given ARN and tells the caller which consumer was deregistered', async () => {
  const { action, onDeregistered } = await open();
  fireEvent.click(action);
  expect(deregister).toHaveBeenCalledExactlyOnceWith(engineOrigin, consumerArn, expect.any(AbortSignal));
  await waitFor(() => expect(onDeregistered).toHaveBeenCalledExactlyOnceWith('app-1'));
});

it('keeps the dialog open with the not-found code and message as received', async () => {
  deregister.mockRejectedValueOnce(
    new RequestError({
      kind: 'other',
      operation,
      code: 'ResourceNotFoundException',
      message: 'The consumer no longer exists.',
    }),
  );
  const { dialog, action, onDeregistered } = await open();
  fireEvent.click(action);
  expect(await within(dialog).findByText('DeregisterStreamConsumer failed')).toBeVisible();
  expect(dialog).toHaveTextContent('ResourceNotFoundException: The consumer no longer exists.');
  expect(action).toBeEnabled();
  expect(onDeregistered).not.toHaveBeenCalled();
});

it('shows that the operation is not implemented and disables deregistration after a 501', async () => {
  deregister.mockRejectedValueOnce(new RequestError({ kind: 'not-implemented', operation }));
  const { dialog, action, onDeregistered } = await open();
  fireEvent.click(action);
  expect(await within(dialog).findByText('Not implemented by the emulator')).toBeVisible();
  expect(dialog).toHaveTextContent('501 Not Implemented for DeregisterStreamConsumer');
  expect(action).toBeDisabled();
  expect(onDeregistered).not.toHaveBeenCalled();
});

it.each(['Cancel', 'Escape'])(
  'blocks dismissal during the request, then dismisses with %s and restores focus',
  async (method) => {
    let refuse!: (error: RequestError) => void;
    deregister.mockReturnValueOnce(
      new Promise((_resolve, reject) => {
        refuse = reject;
      }),
    );
    const { dialog, cancel, action, opener, onDeregistered } = await open();
    const close = within(dialog).getByRole('button', { name: 'Close dialog' });
    const escape = () => fireEvent.keyDown(close, { key: 'Escape', code: 'Escape', keyCode: 27 });
    fireEvent.click(action);
    const primary = createWrapper()
      .findModal()
      ?.findFooter()
      ?.findAllButtons()
      .find((button) => button.getElement() === action);
    expect(primary?.findLoadingIndicator()?.getElement()).toBeVisible();
    expect(primary?.isDisabled()).toBe(true);
    expect(cancel).toBeDisabled();
    fireEvent.click(cancel);
    expect(dialog).toBeVisible();
    escape();
    expect(dialog).toBeVisible();
    fireEvent.click(close);
    expect(dialog).toBeVisible();

    await act(async () => {
      refuse(new RequestError({ kind: 'other', operation, code: 'ResourceNotFoundException' }));
    });
    expect(cancel).toBeEnabled();
    if (method === 'Cancel') fireEvent.click(cancel);
    else escape();
    expect(dialog).not.toBeInTheDocument();
    await waitFor(() => expect(opener).toHaveFocus());
    expect(onDeregistered).not.toHaveBeenCalled();
  },
);

it.each<{ failure: RequestFailure; header: string }>([
  {
    failure: { kind: 'emulator-did-not-answer', operation, message: 'Start the local emulator.' },
    header: 'The emulator did not answer',
  },
  {
    failure: { kind: 'engine-did-not-answer', operation },
    header: `The EmuForge engine at ${engineOrigin} did not answer`,
  },
])('shows the shared connectivity state for $failure.kind', async ({ failure, header }) => {
  deregister.mockRejectedValueOnce(new RequestError(failure));
  const { dialog, action } = await open();
  fireEvent.click(action);
  const alert = await waitFor(() => {
    const alert = createWrapper(dialog).findAlert()?.getElement();
    expect(alert).toHaveTextContent(header);
    return alert;
  });
  expect(alert).toHaveTextContent('DeregisterStreamConsumer got no answer.');
  if (failure.kind === 'emulator-did-not-answer') expect(alert).toHaveTextContent(failure.message);
});
