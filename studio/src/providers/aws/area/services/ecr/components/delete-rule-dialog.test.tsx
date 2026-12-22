import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { useRef, useState } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';

import { RequestError } from '../../../../../../lib/aws/request';
import { AreaRootContext } from '../../../area-root';
import { DELETE_RULE, deleteRule, type RuleDelete } from '../rules-api';
import { DeleteRuleDialog } from './delete-rule-dialog';

vi.mock('../rules-api', async (original) => ({
  ...(await original<typeof import('../rules-api')>()),
  deleteRule: vi.fn(),
}));

const drop = vi.mocked(deleteRule);
const endpoint = 'http://127.0.0.1:8314';
const name = 'Delete pull through cache rule?';
const prefix = 'team/app/';

beforeEach(() => drop.mockReset());

async function open(target = prefix) {
  const onDeleted = vi.fn();
  const onSubmitting = vi.fn();
  const onUnavailable = vi.fn();
  const dismissed = vi.fn();

  function Area() {
    const root = useRef<HTMLDivElement>(null);
    const [visible, setVisible] = useState(true);
    return (
      <AreaRootContext.Provider value={root}>
        <div ref={root}>
          {visible && (
            <DeleteRuleDialog
              endpoint={endpoint}
              prefix={target}
              onDeleted={onDeleted}
              onSubmitting={onSubmitting}
              onUnavailable={onUnavailable}
              onDismiss={() => {
                dismissed();
                setVisible(false);
              }}
            />
          )}
        </div>
      </AreaRootContext.Provider>
    );
  }

  render(
    <QueryClientProvider client={new QueryClient()}>
      <Area />
    </QueryClientProvider>,
  );
  const dialog = await screen.findByRole('dialog', { name });
  const body = within(dialog);
  const field = body.getByRole('textbox', { name: 'ECR repository prefix' });
  const action = body.getByRole('button', { name: 'Delete rule' });
  const type = (value: string) => fireEvent.change(field, { target: { value } });
  const confirm = () => {
    type(target);
    fireEvent.click(action);
  };
  return { dialog, body, field, action, type, confirm, onDeleted, onSubmitting, onUnavailable, dismissed };
}

it.each([prefix, 'ROOT'])('requires %s exactly and reports deletion once', async (target) => {
  let finish!: (result: RuleDelete) => void;
  drop.mockReturnValueOnce(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  const { dialog, action, field, type, confirm, onSubmitting, onDeleted } = await open(target);
  expect(dialog).toHaveTextContent(`Type ${target} to delete this rule.`);
  expect(dialog).toHaveTextContent('This removes the rule from your local emulator.');
  expect(dialog).toHaveTextContent('Any referenced secret or role will remain.');
  expect(action).toBeDisabled();
  for (const wrong of ['', target === 'ROOT' ? 'root' : 'Team/app/', ` ${target}`, `${target} `, target.slice(0, -1)]) {
    type(wrong);
    expect(action).toBeDisabled();
    fireEvent.keyDown(field, { key: 'Enter' });
  }
  expect(drop).not.toHaveBeenCalled();
  expect(onSubmitting).not.toHaveBeenCalled();
  confirm();
  fireEvent.click(action);
  fireEvent.keyDown(field, { key: 'Enter' });
  expect(action).toBeDisabled();
  expect(drop).toHaveBeenCalledExactlyOnceWith(endpoint, target, expect.any(AbortSignal));
  expect(onSubmitting).toHaveBeenCalledTimes(1);
  expect(onDeleted).not.toHaveBeenCalled();
  await act(async () => finish({ kind: 'deleted' }));
  expect(onDeleted).toHaveBeenCalledExactlyOnceWith(target);
});

it.each(['Cancel', 'Escape', 'Close dialog'])('dismisses through %s without deleting', async (method) => {
  const { dialog, body, field, type, dismissed } = await open();
  type(prefix);
  if (method === 'Escape') fireEvent.keyDown(field, { key: 'Escape', code: 'Escape', keyCode: 27 });
  else fireEvent.click(body.getByRole('button', { name: method }));
  expect(dialog).not.toBeInTheDocument();
  expect(dismissed).toHaveBeenCalledTimes(1);
  expect(drop).not.toHaveBeenCalled();
});

it('names the missing rule and allows dismissal to refresh', async () => {
  drop.mockResolvedValueOnce({ kind: 'not-found' });
  const { action, body, confirm, dismissed, onDeleted } = await open();
  confirm();
  expect(
    await body.findByRole('group', { name: (name) => name.includes(`Rule ${prefix} not found`) }),
  ).toHaveTextContent(`Rule ${prefix} not found`);
  expect(body.getByText('Close this dialog, then refresh the list.')).toBeInTheDocument();
  expect(action).toBeDisabled();
  fireEvent.click(body.getByRole('button', { name: 'Cancel' }));
  expect(dismissed).toHaveBeenCalledTimes(1);
  expect(onDeleted).not.toHaveBeenCalled();
});

it('keeps exact input and renders a literal refusal with the operation', async () => {
  drop.mockRejectedValueOnce(
    new RequestError({ kind: 'other', operation: DELETE_RULE, code: 'ServerException', message: '<refused>' }),
  );
  const { action, body, field, confirm, onDeleted } = await open();
  confirm();
  const alert = await body.findByRole('group', { name: (name) => name.includes(DELETE_RULE) });
  expect(alert).toHaveFocus();
  expect(alert).toHaveTextContent(DELETE_RULE);
  expect(alert).toHaveTextContent('ServerException: <refused>');
  expect(field).toHaveValue(prefix);
  expect(action).toBeEnabled();
  expect(onDeleted).not.toHaveBeenCalled();
});

it('reports the 501 and disables confirmation', async () => {
  drop.mockRejectedValueOnce(new RequestError({ kind: 'not-implemented', operation: DELETE_RULE }));
  const { action, body, confirm, onUnavailable, onDeleted } = await open();
  confirm();
  const alert = await body.findByRole('group', { name: /Not implemented by the emulator/ });
  expect(alert).toHaveFocus();
  expect(alert).toHaveTextContent('Not implemented by the emulator');
  expect(alert).toHaveTextContent(DELETE_RULE);
  expect(action).toBeDisabled();
  expect(onUnavailable).toHaveBeenCalledTimes(1);
  expect(onDeleted).not.toHaveBeenCalled();
});
