import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useRef, type ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { RequestError } from '../../../../../lib/aws/request';
import { AreaRootContext } from '../../area-root';
import type { AreaConnection } from '../../components/emulator-line';
import { LifecycleDialog } from './components/lifecycle/lifecycle-dialog';
import { useLifecycleAction, type LifecycleAction } from './components/lifecycle/use-lifecycle-action';
import { ChangeDialog } from './components/rotation-replication/change-dialog';
import { PolicyEditor } from './components/versions-policy/policy-editor';
import { ResourcePolicy } from './components/versions-policy/resource-policy';
import { StageDialog } from './components/versions-policy/stage-dialog';
import { DELETE_SECRET, UPDATE_SECRET, deleteSecret, updateSecret } from './lifecycle-api';
import * as policy from './versions-policy-api';

vi.mock('./lifecycle-api', async (original) => ({
  ...(await original<typeof import('./lifecycle-api')>()),
  updateSecret: vi.fn(),
  deleteSecret: vi.fn(),
}));
vi.mock('./versions-policy-api', async (original) => ({
  ...(await original<typeof import('./versions-policy-api')>()),
  getResourcePolicy: vi.fn(),
  validateResourcePolicy: vi.fn(),
  putResourcePolicy: vi.fn(),
  deleteResourcePolicy: vi.fn(),
  updateSecretVersionStage: vi.fn(),
}));

const ORIGIN = 'http://127.0.0.1:8537';
const CONNECTION: AreaConnection = {
  engineOrigin: ORIGIN,
  result: { kind: 'connected', checkedAt: 1, emulator: { port: 9308, endpoint: 'https://127.0.0.1:9308' } },
};
const NAME = 'local-secret';
const DETAIL = 'Local policy refused the operation.';
const denied = (operation: string) => new RequestError({ kind: 'access-denied', operation, message: DETAIL });
const unsupported = (operation: string) => new RequestError({ kind: 'not-implemented', operation });

function Area({ children }: { children: (action: LifecycleAction) => ReactNode }) {
  const root = useRef<HTMLDivElement>(null);
  const action = useLifecycleAction(CONNECTION);
  return (
    <div ref={root}>
      <AreaRootContext value={root}>{children(action)}</AreaRootContext>
    </div>
  );
}

function open(children: (action: LifecycleAction) => ReactNode) {
  const client = new QueryClient();
  const area = () => (
    <QueryClientProvider client={client}>
      <Area>{children}</Area>
    </QueryClientProvider>
  );
  const view = render(area());
  return { rerender: () => view.rerender(area()) };
}

function click(dialog: HTMLElement, name: string) {
  fireEvent.click(within(dialog).getByRole('button', { name }));
}

async function announced(dialog: HTMLElement, heading: string, detail: string) {
  const refusal = await waitFor(() => {
    const feedback = within(dialog).getByRole('group', {
      name: (name) => name.startsWith(heading) && name.includes(detail),
    });
    expect(feedback).toHaveFocus();
    return feedback;
  });
  expect(within(dialog).queryByRole('alert')).toBeNull();
  return refusal;
}

async function repeat(dialog: HTMLElement, action: string, rerender: () => void) {
  const focused: HTMLElement[] = [];
  dialog.addEventListener('focusin', ({ target }) => {
    if (target instanceof HTMLElement && target.matches('[role="group"][tabindex="-1"]')) focused.push(target);
  });
  click(dialog, action);
  const first = await announced(dialog, 'Access denied', DETAIL);
  expect(focused).toEqual([first]);
  const cancel = within(dialog).getByRole('button', { name: 'Cancel' });
  cancel.focus();
  rerender();
  expect(cancel).toHaveFocus();
  expect(focused).toEqual([first]);
  click(dialog, action);
  const second = await announced(dialog, 'Access denied', DETAIL);
  expect(focused).toEqual([first, second]);
}

beforeEach(() => vi.resetAllMocks());

describe('Secrets Manager open dialog refusals', () => {
  it('announces repeated lifecycle refusals and preserves the description', async () => {
    const onClose = vi.fn();
    vi.mocked(updateSecret).mockRejectedValue(denied(UPDATE_SECRET));
    const view = open((action) => (
      <LifecycleDialog
        edit={{ kind: 'description' }}
        action={action}
        connection={CONNECTION}
        name={NAME}
        details={{ $metadata: {}, Description: 'Original' }}
        onClose={onClose}
        onSuccess={vi.fn()}
      />
    ));
    const dialog = await screen.findByRole('dialog');
    const draft = within(dialog).getByRole('textbox', { name: 'Description' });
    fireEvent.change(draft, { target: { value: 'Changed' } });
    await repeat(dialog, 'Save changes', view.rerender);
    expect(draft).toHaveValue('Changed');
    expect(updateSecret).toHaveBeenCalledTimes(2);
    click(dialog, 'Cancel');
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('announces the unavailable lifecycle operation', async () => {
    vi.mocked(deleteSecret).mockRejectedValue(unsupported(DELETE_SECRET));
    open((action) => (
      <LifecycleDialog
        edit={{ kind: 'schedule' }}
        action={action}
        connection={CONNECTION}
        name={NAME}
        details={{ $metadata: {} }}
        onClose={vi.fn()}
        onSuccess={vi.fn()}
      />
    ));
    const dialog = await screen.findByRole('dialog');
    click(dialog, 'Schedule deletion');
    await announced(dialog, 'Not implemented by the emulator', DELETE_SECRET);
    expect(within(dialog).getByRole('button', { name: 'Schedule deletion' })).toBeDisabled();
  });

  it.each([false, true])('announces change refusals and permits dismissal (unavailable=%s)', async (unavailable) => {
    const onClose = vi.fn();
    const title = unavailable ? 'Add replica' : 'Rotate now';
    const operation = unavailable ? 'ReplicateSecretToRegions' : 'RotateSecret';
    const send = vi.fn().mockRejectedValue(unavailable ? unsupported(operation) : denied(operation));
    const view = open((action) => (
      <ChangeDialog
        action={action}
        connection={CONNECTION}
        title={title}
        operation={operation}
        submit={title}
        result="Rotation requested."
        onClose={onClose}
        onSaved={vi.fn()}
        send={send}
      >
        Change this secret?
      </ChangeDialog>
    ));
    const dialog = await screen.findByRole('dialog');
    if (unavailable) {
      click(dialog, title);
      await announced(dialog, 'Not implemented by the emulator', operation);
      expect(within(dialog).getByRole('button', { name: title })).toBeDisabled();
    } else {
      await repeat(dialog, title, view.rerender);
      expect(send).toHaveBeenCalledTimes(2);
    }
    click(dialog, 'Cancel');
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('announces policy validation and save refusals and retains the draft through discard', async () => {
    const onClose = vi.fn();
    vi.mocked(policy.validateResourcePolicy)
      .mockRejectedValueOnce(denied(policy.VALIDATE_RESOURCE_POLICY))
      .mockResolvedValue({ $metadata: {}, PolicyValidationPassed: true });
    vi.mocked(policy.putResourcePolicy).mockRejectedValue(denied(policy.PUT_RESOURCE_POLICY));
    const view = open((action) => (
      <PolicyEditor
        action={action}
        connection={CONNECTION}
        name={NAME}
        arn={undefined}
        initial=""
        onClose={onClose}
        onSaved={vi.fn()}
      />
    ));
    const dialog = await screen.findByRole('dialog');
    const draft = within(dialog).getByRole('textbox', { name: 'Policy document' });
    fireEvent.change(draft, { target: { value: '{}' } });
    click(dialog, 'Validate policy');
    await announced(dialog, 'Access denied', policy.VALIDATE_RESOURCE_POLICY);
    click(dialog, 'Validate policy');
    await within(dialog).findByText('Policy validation passed.');
    await repeat(dialog, 'Save policy', view.rerender);
    expect(draft).toHaveValue('{}');
    click(dialog, 'Cancel');
    const discard = await screen.findByRole('dialog', { name: 'Discard what you entered?' });
    click(discard, 'Discard');
    expect(onClose).toHaveBeenCalledOnce();
  });

  it.each([policy.VALIDATE_RESOURCE_POLICY, policy.PUT_RESOURCE_POLICY])(
    'announces an unavailable %s from the policy editor',
    async (operation) => {
      vi.mocked(policy.validateResourcePolicy).mockResolvedValue({ $metadata: {}, PolicyValidationPassed: true });
      open((action) => (
        <PolicyEditor
          action={action}
          connection={CONNECTION}
          name={NAME}
          arn={undefined}
          initial="{}"
          onClose={vi.fn()}
          onSaved={vi.fn()}
        />
      ));
      const dialog = await screen.findByRole('dialog');
      if (operation === policy.PUT_RESOURCE_POLICY) {
        vi.mocked(policy.putResourcePolicy).mockRejectedValue(unsupported(operation));
        click(dialog, 'Validate policy');
        await within(dialog).findByText('Policy validation passed.');
        click(dialog, 'Save policy');
      } else {
        vi.mocked(policy.validateResourcePolicy).mockRejectedValue(unsupported(operation));
        click(dialog, 'Validate policy');
      }
      await announced(dialog, 'Not implemented by the emulator', operation);
      expect(within(dialog).getByRole('textbox', { name: 'Policy document' })).toHaveValue('{}');
    },
  );

  it('announces the remove-policy confirmation refusal', async () => {
    vi.mocked(policy.getResourcePolicy).mockResolvedValue({ $metadata: {}, ResourcePolicy: '{}' });
    vi.mocked(policy.deleteResourcePolicy).mockRejectedValue(denied(policy.DELETE_RESOURCE_POLICY));
    const view = open((action) => (
      <ResourcePolicy
        action={action}
        connection={CONNECTION}
        endpoint={ORIGIN}
        name={NAME}
        arn={undefined}
        open
        scheduled={false}
        onOpen={vi.fn()}
        onSaved={vi.fn()}
      />
    ));
    const remove = await screen.findByRole('button', { name: 'Remove resource policy' });
    fireEvent.click(remove);
    const dialog = await screen.findByRole('dialog');
    await repeat(dialog, 'Remove resource policy', view.rerender);
    click(dialog, 'Cancel');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it.each([false, true])(
    'announces a staging write refusal and keeps the label (unavailable=%s)',
    async (unavailable) => {
      const operation = policy.UPDATE_SECRET_VERSION_STAGE;
      vi.mocked(policy.updateSecretVersionStage).mockRejectedValue(
        unavailable ? unsupported(operation) : denied(operation),
      );
      const onClose = vi.fn();
      const view = open((action) => (
        <StageDialog
          action={action}
          connection={CONNECTION}
          name={NAME}
          edit={{ kind: 'add', version: 'v1', existing: [] }}
          onClose={onClose}
          onSaved={vi.fn()}
        />
      ));
      const dialog = await screen.findByRole('dialog');
      const label = within(dialog).getByRole('textbox', { name: 'Staging label' });
      fireEvent.change(label, { target: { value: 'APP' } });
      if (unavailable) {
        click(dialog, 'Add staging label');
        await announced(dialog, 'Not implemented by the emulator', operation);
        expect(within(dialog).getByRole('button', { name: 'Add staging label' })).toBeDisabled();
      } else {
        await repeat(dialog, 'Add staging label', view.rerender);
        expect(policy.updateSecretVersionStage).toHaveBeenCalledTimes(2);
      }
      expect(label).toHaveValue('APP');
      click(dialog, 'Cancel');
      expect(onClose).toHaveBeenCalledOnce();
    },
  );
});
