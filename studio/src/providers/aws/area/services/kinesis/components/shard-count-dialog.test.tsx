import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useRef, useState } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';

import { RequestError } from '../../../../../../lib/aws/request';
import { AreaRootContext } from '../../../area-root';
import { UPDATE_OPERATIONS, updateShardCount } from '../update-api';
import { ShardCountDialog } from './shard-count-dialog';

vi.mock('../update-api', async (load) => ({
  ...(await load<typeof import('../update-api')>()),
  updateShardCount: vi.fn(),
}));

const update = vi.mocked(updateShardCount);
const endpoint = 'http://127.0.0.1:8310';
const name = 'orders';
const title = 'Change shard count';
const operation = UPDATE_OPERATIONS.updateShardCount;
const rule = '2 to 6. The stream has 3 open; the emulator takes from half to double that.';

beforeEach(() => {
  update.mockReset().mockResolvedValue(undefined);
});

async function open(count = 3) {
  const saved = vi.fn();
  function Area() {
    const root = useRef<HTMLDivElement>(null);
    const [visible, setVisible] = useState(true);
    return (
      <div ref={root}>
        <AreaRootContext value={root}>
          <button onClick={() => setVisible(true)}>Open</button>
          {visible && (
            <ShardCountDialog
              name={name}
              endpoint={endpoint}
              open={count}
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
  if (field === undefined) throw new Error('Missing shard count field');
  return {
    dialog,
    wrapper,
    field,
    save: within(dialog).getByRole('button', { name: 'Save' }),
    enter: (value: string) => fireEvent.change(field, { target: { value } }),
  };
}

it('starts from the count read and enables Save for a different target within the range', async () => {
  const { wrapper, field, save, enter } = await open();
  expect(field).toHaveValue('3');
  expect(wrapper.findFormField()?.findConstraint()?.getElement()).toHaveTextContent(rule);
  expect(save).toBeDisabled();
  enter('6');
  expect(save).toBeEnabled();
  for (const value of ['3', '1', '7', '']) {
    enter(value);
    expect(save).toBeDisabled();
    fireEvent.click(save);
    if (value !== '3') expect(wrapper.findFormField()?.findError()?.getElement()).toHaveTextContent(rule);
  }
  expect(update).not.toHaveBeenCalled();
});

it('shows the range for a stream with one open shard', async () => {
  const { wrapper, field, save } = await open(1);
  expect(field).toHaveValue('1');
  expect(wrapper.findFormField()?.findConstraint()?.getElement()).toHaveTextContent(
    '1 to 2. The stream has 1 open; the emulator takes from half to double that.',
  );
  expect(save).toBeDisabled();
});

it('asks for the target count and reports the result after success', async () => {
  const { save, enter, saved } = await open();
  enter('6');
  fireEvent.click(save);
  await waitFor(() => expect(saved).toHaveBeenCalledExactlyOnceWith('The shard count of orders is changing to 6.'));
  expect(update).toHaveBeenCalledExactlyOnceWith(endpoint, name, 6, expect.any(AbortSignal));
});

it.each(['ResourceInUseException', 'InvalidArgumentException'])(
  'keeps the input on %s and shows the refusal',
  async (code) => {
    const message = 'The shard change was refused.';
    update.mockRejectedValueOnce(new RequestError({ kind: 'other', operation, code, message }));
    const { field, save, enter, saved } = await open();
    enter('6');
    fireEvent.click(save);
    await waitFor(() => {
      const alert = createWrapper().findModal()?.findContent().findAlert();
      expect(alert?.findHeader()?.getElement().textContent).toBe(`${operation} failed`);
      expect(alert?.findContent().getElement()).toHaveTextContent(`${code}: ${message}`);
    });
    expect(field).toHaveValue('6');
    expect(saved).not.toHaveBeenCalled();
  },
);

it('shows a 501 and leaves Save unavailable', async () => {
  update.mockRejectedValueOnce(new RequestError({ kind: 'not-implemented', operation }));
  const { save, enter, saved } = await open();
  enter('6');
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
  '%s closes without saving and reopening restores the count',
  async (via) => {
    const { dialog, enter } = await open();
    enter('6');
    if (via === 'Escape') {
      fireEvent.keyDown(within(dialog).getByRole('button', { name: 'Cancel' }), {
        key: 'Escape',
        code: 'Escape',
        keyCode: 27,
      });
    } else fireEvent.click(within(dialog).getByRole('button', { name: via }));
    await waitFor(() => expect(dialog).not.toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'Open' }));
    expect(controls(await screen.findByRole('dialog', { name: title })).field).toHaveValue('3');
    expect(update).not.toHaveBeenCalled();
  },
);
