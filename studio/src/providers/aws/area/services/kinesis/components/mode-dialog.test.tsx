import type { StreamMode } from '@aws-sdk/client-kinesis';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useRef, useState } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';

import { RequestError } from '../../../../../../lib/aws/request';
import { AreaRootContext } from '../../../area-root';
import { UPDATE_OPERATIONS, updateStreamMode } from '../update-api';
import { ModeDialog } from './mode-dialog';

vi.mock('../update-api', async (load) => ({
  ...(await load<typeof import('../update-api')>()),
  updateStreamMode: vi.fn(),
}));

const update = vi.mocked(updateStreamMode);
const endpoint = 'http://127.0.0.1:8310';
const arn = 'arn:aws:kinesis:us-east-1:000000000000:stream/orders';
const title = 'Change mode';
const operation = UPDATE_OPERATIONS.updateStreamMode;

beforeEach(() => {
  update.mockReset().mockResolvedValue(undefined);
});

function modeInput(value: StreamMode) {
  const input = createWrapper().findModal()?.findContent().findRadioGroup()?.findInputByValue(value)?.getElement();
  if (input === undefined) throw new Error(`Missing mode input ${value}`);
  return input;
}

async function open(mode: StreamMode = 'PROVISIONED') {
  const saved = vi.fn();
  function Area() {
    const root = useRef<HTMLDivElement>(null);
    const [visible, setVisible] = useState(true);
    return (
      <div ref={root}>
        <AreaRootContext value={root}>
          <button onClick={() => setVisible(true)}>Open</button>
          {visible && (
            <ModeDialog
              name="orders"
              endpoint={endpoint}
              arn={arn}
              mode={mode}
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
  return {
    dialog,
    saved,
    save: within(dialog).getByRole('button', { name: 'Save' }),
    provisioned: modeInput('PROVISIONED'),
    onDemand: modeInput('ON_DEMAND'),
  };
}

it('describes both modes and enables Save only for the other mode', async () => {
  const { dialog, provisioned, onDemand, save } = await open();
  const options = createWrapper(dialog).findRadioGroup()?.findButtons() ?? [];
  expect(options).toHaveLength(2);
  const provisionedOption = options.find((option) => option.findNativeInput().getElement() === provisioned);
  const onDemandOption = options.find((option) => option.findNativeInput().getElement() === onDemand);
  if (!provisionedOption || !onDemandOption) throw new Error('Missing mode option');
  expect(within(provisionedOption.findLabel().getElement()).getByText('Provisioned')).toBeInTheDocument();
  expect(provisionedOption.findDescription()?.getElement().textContent).toBe('You set the number of shards.');
  expect(within(onDemandOption.findLabel().getElement()).getByText('On-demand')).toBeInTheDocument();
  expect(onDemandOption.findDescription()?.getElement().textContent).toBe('The emulator sets the number of shards.');
  expect(provisioned).toBeChecked();
  expect(save).toBeDisabled();
  fireEvent.click(onDemand);
  expect(save).toBeEnabled();
  fireEvent.click(provisioned);
  expect(save).toBeDisabled();
});

it.each([
  { from: 'PROVISIONED', to: 'ON_DEMAND', label: 'On-demand' },
  { from: 'ON_DEMAND', to: 'PROVISIONED', label: 'Provisioned' },
] as const)('changes $from to $to with the ARN read and reports success', async ({ from, to, label }) => {
  const { saved, save } = await open(from);
  fireEvent.click(modeInput(to));
  fireEvent.click(save);
  await waitFor(() => expect(saved).toHaveBeenCalledExactlyOnceWith(`The mode of orders is changing to ${label}.`));
  expect(update).toHaveBeenCalledExactlyOnceWith(endpoint, arn, to, expect.any(AbortSignal));
});

it.each(['ResourceInUseException', 'InvalidArgumentException'])(
  'keeps the choice on %s and shows the refusal',
  async (code) => {
    const message = 'The mode change was refused.';
    update.mockRejectedValueOnce(new RequestError({ kind: 'other', operation, code, message }));
    const { onDemand, save, saved } = await open();
    fireEvent.click(onDemand);
    fireEvent.click(save);
    await waitFor(() => {
      const alert = createWrapper().findModal()?.findContent().findAlert();
      expect(alert?.findHeader()?.getElement().textContent).toBe(`${operation} failed`);
      expect(alert?.findContent().getElement()).toHaveTextContent(`${code}: ${message}`);
    });
    expect(onDemand).toBeChecked();
    expect(saved).not.toHaveBeenCalled();
  },
);

it('shows a 501 and leaves Save unavailable', async () => {
  update.mockRejectedValueOnce(new RequestError({ kind: 'not-implemented', operation }));
  const { onDemand, save, saved } = await open();
  fireEvent.click(onDemand);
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
  '%s closes without saving and reopening restores the mode',
  async (via) => {
    const { dialog, onDemand } = await open();
    fireEvent.click(onDemand);
    if (via === 'Escape') {
      fireEvent.keyDown(within(dialog).getByRole('button', { name: 'Cancel' }), {
        key: 'Escape',
        code: 'Escape',
        keyCode: 27,
      });
    } else fireEvent.click(within(dialog).getByRole('button', { name: via }));
    await waitFor(() => expect(dialog).not.toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'Open' }));
    await screen.findByRole('dialog', { name: title });
    expect(modeInput('PROVISIONED')).toBeChecked();
    expect(update).not.toHaveBeenCalled();
  },
);
