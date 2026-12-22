import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { useRef, useState } from 'react';
import { expect, it, vi } from 'vitest';

import { RequestError } from '../../../../../lib/aws/request';
import { AreaRootContext } from '../../area-root';
import { BUS_SETTINGS_OPERATIONS, updateBusDescription } from './bus-settings-api';
import { EditDescriptionDialog } from './components/edit-description-dialog';

vi.mock('./bus-settings-api', async (load) => ({
  ...(await load<typeof import('./bus-settings-api')>()),
  updateBusDescription: vi.fn(),
}));

it('announces each refused description change and does not reannounce it while editing', async () => {
  const operation = BUS_SETTINGS_OPERATIONS.update;
  const message = 'The event bus cannot be edited.';
  const failure = new RequestError({ kind: 'other', operation, code: 'ResourceNotFoundException', message });
  vi.mocked(updateBusDescription).mockRejectedValue(failure);
  function Area() {
    const root = useRef<HTMLDivElement>(null);
    const [open, show] = useState(true);
    return (
      <div ref={root}>
        <AreaRootContext value={root}>
          {open && (
            <EditDescriptionDialog
              endpoint="http://127.0.0.1:8314"
              name="orders"
              description="Old"
              onSaved={vi.fn()}
              onUnavailable={vi.fn()}
              onDismiss={() => show(false)}
            />
          )}
        </AreaRootContext>
      </div>
    );
  }
  render(<Area />);
  const dialog = await screen.findByRole('dialog');
  const input = createWrapper(dialog).findTextarea()?.findNativeTextarea().getElement();
  if (!input) throw new Error('Missing description field.');
  fireEvent.change(input, { target: { value: 'My draft' } });
  const scope = within(dialog);
  const submit = scope.getByRole('button', { name: 'Save' });
  let focused = 0;
  dialog.addEventListener('focusin', ({ target }) => {
    if (target instanceof HTMLElement && target.getAttribute('role') === 'group') focused++;
  });
  for (const count of [1, 2]) {
    await act(async () => fireEvent.click(submit));
    const refusal = scope.getByRole('group', { name: /UpdateEventBus failed.*The event bus cannot be edited/ });
    expect(refusal).toHaveFocus();
    expect(scope.queryByRole('alert')).not.toBeInTheDocument();
    expect(input).toHaveValue('My draft');
    input.focus();
    fireEvent.change(input, { target: { value: 'Still editing' } });
    fireEvent.change(input, { target: { value: 'My draft' } });
    expect(input).toHaveFocus();
    expect(focused).toBe(count);
    expect(updateBusDescription).toHaveBeenCalledTimes(count);
  }
  fireEvent.click(scope.getByRole('button', { name: 'Cancel' }));
  expect(dialog).not.toBeInTheDocument();
});
