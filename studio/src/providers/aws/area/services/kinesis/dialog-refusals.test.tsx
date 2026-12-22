import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { useRef, useState } from 'react';
import { expect, it, vi } from 'vitest';

import { RequestError } from '../../../../../lib/aws/request';
import { AreaRootContext } from '../../area-root';
import { DeregisterConsumerDialog } from './components/deregister-consumer-dialog';
import { DeletePolicyDialog } from './components/policy-dialogs';
import { RetentionDialog } from './components/retention-dialog';
import { CONSUMER_OPERATIONS, deregisterConsumer } from './consumer-api';
import { POLICY_OPERATIONS, deleteResourcePolicy } from './policy-api';
import { UPDATE_OPERATIONS, increaseRetention } from './update-api';

vi.mock('./consumer-api', async (load) => ({
  ...(await load<typeof import('./consumer-api')>()),
  deregisterConsumer: vi.fn(),
}));
vi.mock('./policy-api', async (load) => ({
  ...(await load<typeof import('./policy-api')>()),
  deleteResourcePolicy: vi.fn(),
}));
vi.mock('./update-api', async (load) => ({
  ...(await load<typeof import('./update-api')>()),
  increaseRetention: vi.fn(),
}));

const endpoint = 'http://127.0.0.1:8310';
const stream = 'orders';
const arn = `arn:aws:kinesis:us-east-1:000000000000:stream/${stream}`;

it.each([
  ['Save', UPDATE_OPERATIONS.increaseRetention, increaseRetention, '48'],
  ['Deregister', CONSUMER_OPERATIONS.deregisterConsumer, deregisterConsumer, undefined],
  ['Delete policy', POLICY_OPERATIONS.delete, deleteResourcePolicy, stream],
] as const)(
  'announces repeated %s refusals without reannouncing on render',
  async (action, operation, request, draft) => {
    vi.mocked(request)
      .mockReset()
      .mockRejectedValue(
        new RequestError({
          kind: 'other',
          operation,
          code: 'ResourceInUseException',
          message: 'Stream change was refused.',
        }),
      );
    function Area({ revision }: { revision: number }) {
      const root = useRef<HTMLDivElement>(null);
      const [open, show] = useState(true);
      const onDismiss = () => show(false);
      const props = { name: stream, endpoint, onDismiss, onSaved: vi.fn() };
      return (
        <div ref={root} data-revision={revision}>
          <AreaRootContext value={root}>
            {open &&
              (action === 'Save' ? (
                <RetentionDialog {...props} hours={24} />
              ) : action === 'Delete policy' ? (
                <DeletePolicyDialog {...props} arn={arn} unavailableReason={undefined} />
              ) : (
                <DeregisterConsumerDialog
                  streamName={stream}
                  consumerName="app"
                  consumerArn={`${arn}/consumer/app:1234`}
                  connection={{ engineOrigin: endpoint, result: undefined }}
                  onDeregistered={vi.fn()}
                  onDismiss={onDismiss}
                />
              ))}
          </AreaRootContext>
        </div>
      );
    }
    const view = render(<Area revision={1} />);
    const dialog = await screen.findByRole('dialog');
    const scope = within(dialog);
    const field = createWrapper(dialog).findInput()?.findNativeInput().getElement();
    if (draft !== undefined) {
      if (!field) throw new Error('Missing the retention or confirmation field.');
      fireEvent.change(field, { target: { value: draft } });
    }
    const submit = scope.getByRole('button', { name: action });
    let focused = 0;
    dialog.addEventListener('focusin', ({ target }) => {
      if (target instanceof HTMLElement && target.getAttribute('role') === 'group') focused++;
    });
    for (const count of [1, 2]) {
      await act(async () => fireEvent.click(submit));
      const refusal = scope.getByRole('group', { name: (name) => name.includes(`${operation} failed`) });
      expect(refusal).toHaveFocus();
      expect(refusal).toHaveAccessibleName(
        expect.stringContaining('ResourceInUseException: Stream change was refused.'),
      );
      if (field) expect(field).toHaveValue(draft);
      expect(request).toHaveBeenCalledTimes(count);
      expect(focused).toBe(count);
      submit.focus();
      view.rerender(<Area revision={count + 1} />);
      expect(submit).toHaveFocus();
      expect(focused).toBe(count);
    }
    fireEvent.click(scope.getByRole('button', { name: 'Cancel' }));
    expect(dialog).not.toBeInTheDocument();
  },
);
