import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useRef, useState } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';

import { RequestError } from '../../../../../../lib/aws/request';
import { AreaRootContext } from '../../../area-root';
import { decreaseRetention, increaseRetention, UPDATE_OPERATIONS } from '../update-api';
import { RetentionDialog } from './retention-dialog';

vi.mock('../update-api', async (load) => ({
  ...(await load<typeof import('../update-api')>()),
  decreaseRetention: vi.fn(),
  increaseRetention: vi.fn(),
}));

const increase = vi.mocked(increaseRetention);
const decrease = vi.mocked(decreaseRetention);
const endpoint = 'http://127.0.0.1:8310';
const name = 'orders';
const title = 'Edit retention';
const rule = '24 to 8760 hours.';

beforeEach(() => {
  increase.mockReset().mockResolvedValue(undefined);
  decrease.mockReset().mockResolvedValue(undefined);
});

async function open(hours = 24) {
  const saved = vi.fn();
  function Area() {
    const root = useRef<HTMLDivElement>(null);
    const [visible, setVisible] = useState(true);
    return (
      <div ref={root}>
        <AreaRootContext value={root}>
          <button onClick={() => setVisible(true)}>Open</button>
          {visible && (
            <RetentionDialog
              name={name}
              endpoint={endpoint}
              hours={hours}
              onSaved={saved}
              onDismiss={() => setVisible(false)}
            />
          )}
        </AreaRootContext>
      </div>
    );
  }

  render(<Area />);
  const dialog = await screen.findByRole('dialog', { name: title });
  return { ...controls(dialog), saved };
}

function controls(dialog: HTMLElement) {
  const wrapper = createWrapper(dialog);
  const field = wrapper.findInput()?.findNativeInput().getElement();
  if (field === undefined) throw new Error('Missing retention field');
  return {
    dialog,
    wrapper,
    field,
    save: within(dialog).getByRole('button', { name: 'Save' }),
    enter: (value: string) => fireEvent.change(field, { target: { value } }),
  };
}

it('starts from the hours read and enables Save for a valid change only', async () => {
  const { wrapper, field, save, enter } = await open();
  expect(field).toHaveValue('24');
  expect(wrapper.findFormField()?.findConstraint()?.getElement()).toHaveTextContent(rule);
  expect(save).toBeDisabled();
  enter('48');
  expect(save).toBeEnabled();
  for (const value of ['24', '23', '9000', '']) {
    enter(value);
    expect(save).toBeDisabled();
    fireEvent.click(save);
    if (value !== '24') expect(wrapper.findFormField()?.findError()?.getElement()).toHaveTextContent(rule);
  }
  expect(increase).not.toHaveBeenCalled();
  expect(decrease).not.toHaveBeenCalled();
});

it.each([
  { hours: 24, next: 48, request: increase },
  { hours: 72, next: 36, request: decrease },
])('saves a change from $hours to $next once and reports success', async ({ hours, next, request }) => {
  let resolve!: () => void;
  const reply = new Promise<void>((settle) => {
    resolve = settle;
  });
  request.mockReturnValueOnce(reply);
  const { field, save, enter, saved } = await open(hours);
  enter(String(next));
  fireEvent.click(save);
  expect(
    createWrapper()
      .findModal()
      ?.findFooter()
      ?.findAllButtons()
      .some((button) => button.findLoadingIndicator() !== null),
  ).toBe(true);
  fireEvent.click(save);
  const form = field.form;
  if (form === null) throw new Error('Missing retention form');
  fireEvent.submit(form);
  expect(request).toHaveBeenCalledExactlyOnceWith(endpoint, name, next, expect.any(AbortSignal));
  await act(async () => resolve());
  expect(saved).toHaveBeenCalledExactlyOnceWith(`Retention of ${name} set to ${next} hours.`);
});

const commands = [
  { hours: 24, next: 48, request: increase, operation: UPDATE_OPERATIONS.increaseRetention },
  { hours: 72, next: 36, request: decrease, operation: UPDATE_OPERATIONS.decreaseRetention },
];

it.each(
  commands.flatMap((command) =>
    ['ResourceInUseException', 'ValidationException'].map((code) => ({ ...command, code })),
  ),
)('keeps $operation open on $code with the value entered', async ({ hours, next, request, operation, code }) => {
  const message = 'This retention change was refused.';
  request.mockRejectedValueOnce(new RequestError({ kind: 'other', operation, code, message }));
  const { field, save, enter, saved } = await open(hours);
  enter(String(next));
  fireEvent.click(save);
  await waitFor(() => {
    const alert = createWrapper().findModal()?.findContent().findAlert();
    expect(alert?.findHeader()?.getElement().textContent).toBe(`${operation} failed`);
    expect(alert?.findContent().getElement()).toHaveTextContent(`${code}: ${message}`);
  });
  expect(field).toHaveValue(String(next));
  expect(saved).not.toHaveBeenCalled();
});

it.each(commands)('disables Save after $operation answers 501', async ({ hours, next, request, operation }) => {
  request.mockRejectedValueOnce(new RequestError({ kind: 'not-implemented', operation }));
  const { save, enter, saved } = await open(hours);
  enter(String(next));
  fireEvent.click(save);
  await waitFor(() => {
    const alert = createWrapper().findModal()?.findContent().findAlert();
    expect(alert?.findHeader()?.getElement().textContent).toBe('Not implemented by the emulator');
    expect(alert?.findContent().getElement()).toHaveTextContent(operation);
  });
  expect(save).toBeDisabled();
  expect(saved).not.toHaveBeenCalled();
});

it.each(['Cancel', 'Escape', 'Close dialog'])(
  '%s closes without saving and reopening restores the hours',
  async (via) => {
    const { dialog, enter } = await open();
    enter('48');
    if (via === 'Escape') {
      fireEvent.keyDown(within(dialog).getByRole('button', { name: 'Cancel' }), {
        key: 'Escape',
        code: 'Escape',
        keyCode: 27,
      });
    } else fireEvent.click(within(dialog).getByRole('button', { name: via }));
    await waitFor(() => expect(dialog).not.toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'Open' }));
    const reopened = controls(await screen.findByRole('dialog', { name: title }));
    expect(reopened.field).toHaveValue('24');
    expect(increase).not.toHaveBeenCalled();
    expect(decrease).not.toHaveBeenCalled();
  },
);
