import { fireEvent, render, screen, within } from '@testing-library/react';
import { useRef, useState } from 'react';
import { expect, it, vi } from 'vitest';

import type { RequestFailure } from '../../../../../lib/aws/request';
import { AreaRootContext } from '../../area-root';
import type { FlashItem } from '../../components/page-flash';
import { AccessDialog } from './components/access/access-dialog';
import { ActionNotice } from './components/access/action-notice';
import { LabelActionError } from './components/labels/label-action-error';
import { LabelDialog } from './components/labels/label-controls';
import { LifecycleDialog } from './components/lifecycle/lifecycle-dialog';

const message = 'The emulator refused the change.';
const heading = 'The change failed.';

it.each([
  ['Edit key policy', 'PutKeyPolicy', 'access'],
  ['Create grant', 'CreateGrant', 'access'],
  ['Disable key', 'DisableKey', 'lifecycle'],
  ['Edit tag', 'TagResource', 'label'],
  ['Reassign alias', 'UpdateAlias', 'label'],
] as const)('keeps the working focus announcement in %s', async (title, operation, renderer) => {
  const onDismiss = vi.fn();
  const name = renderer === 'access' ? `${operation} failed` : heading;
  function Case({ revision }: { revision: number }) {
    const root = useRef<HTMLDivElement>(null);
    const [failure, setFailure] = useState<FlashItem>();
    const [requestFailure, setRequestFailure] = useState<RequestFailure>();
    const onSubmit = () => {
      setFailure({ type: 'error', header: heading, content: message });
      setRequestFailure({ kind: 'other', operation, code: 'Refused', message });
    };
    const props = { title, pending: false, disabled: false, onSubmit, onDismiss };
    const field = <input aria-label="Draft" defaultValue="original" />;
    return (
      <AreaRootContext value={root}>
        <div ref={root} data-revision={revision}>
          {renderer === 'access' && (
            <AccessDialog {...props} submitLabel="Submit">
              {field}
              {requestFailure !== undefined && (
                <ActionNotice endpoint={undefined} focusOnFailure failure={requestFailure} />
              )}
            </AccessDialog>
          )}
          {renderer === 'lifecycle' && (
            <LifecycleDialog {...props} submitLabel="Submit" blockedReason={undefined} failure={failure}>
              {field}
            </LifecycleDialog>
          )}
          {renderer === 'label' && (
            <LabelDialog {...props} submit="Submit">
              {field}
              <LabelActionError failure={failure} />
            </LabelDialog>
          )}
        </div>
      </AreaRootContext>
    );
  }

  const view = render(<Case revision={1} />);
  const dialog = within(await screen.findByRole('dialog'));
  const input = dialog.getByRole('textbox', { name: 'Draft' });
  fireEvent.change(input, { target: { value: 'draft' } });
  const submit = dialog.getByRole('button', { name: 'Submit' });
  expect(dialog.queryByRole('alert')).toBeNull();
  for (const attempt of [1, 2]) {
    submit.focus();
    fireEvent.click(submit);
    const alert = dialog.getByRole('alert');
    expect(alert).toHaveTextContent(name);
    expect(alert).toHaveTextContent(message);
    expect(alert === document.activeElement || alert.contains(document.activeElement)).toBe(true);
    expect(dialog.getAllByRole('alert')).toHaveLength(1);
    input.focus();
    view.rerender(<Case revision={attempt + 1} />);
    expect(input).toHaveFocus();
    expect(input).toHaveValue('draft');
  }
  fireEvent.click(dialog.getByRole('button', { name: 'Cancel' }));
  expect(onDismiss).toHaveBeenCalledOnce();
});
