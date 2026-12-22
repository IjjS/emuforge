import createWrapper from '@cloudscape-design/components/test-utils/dom';
import ModalWrapper from '@cloudscape-design/components/test-utils/dom/modal';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useRef, type ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { AreaRootContext } from '../../../area-root';
import { PageFlashContext } from '../../../components/page-flash';
import * as api from '../api';
import { AttachPoliciesDialog } from './attach-policies-dialog';
import { EditPolicyDialog } from './edit-policy-dialog';
import { EditSummaryDialog } from './edit-summary-dialog';
import { EditTrustPolicyDialog } from './edit-trust-policy-dialog';
import { InlinePolicyDialog } from './inline-policy-dialog';

vi.mock('../api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api')>()),
  listPolicies: vi.fn(),
  attachRolePolicies: vi.fn(),
  getRolePolicyDocument: vi.fn(),
  putRolePolicy: vi.fn(),
  updateTrustPolicy: vi.fn(),
  getPolicyDocument: vi.fn(),
  createPolicyVersion: vi.fn(),
  updateRole: vi.fn(),
}));

const ROLE = 'worker-role';
const FIRST: api.Policy = {
  name: 'first-policy',
  arn: 'arn:aws:iam::000000000000:policy/first-policy',
  type: 'Customer managed',
};
const SECOND: api.Policy = {
  name: 'second-policy',
  arn: 'arn:aws:iam::000000000000:policy/second-policy',
  type: 'Customer managed',
};
const INITIAL_DOCUMENT = '{"Version":"2012-10-17","Statement":[]}';
const DRAFT = '{}';
const ORIGIN = 'http://127.0.0.1:8537';
const CONNECTION = { result: undefined, engineOrigin: ORIGIN };
const DETAIL = 'The emulator refused this change.';
const CODE = 'InvalidInput';

function refuse(operation: string) {
  return new api.IamError({ kind: 'other', operation, code: CODE, message: DETAIL });
}

function Area({ children }: { children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null);
  return (
    <AreaRootContext value={root}>
      <PageFlashContext value={{ show: vi.fn(), handOver: vi.fn() }}>
        <div ref={root}>{children}</div>
      </PageFlashContext>
    </AreaRootContext>
  );
}

function open(children: ReactNode) {
  const client = new QueryClient();
  render(
    <QueryClientProvider client={client}>
      <Area>{children}</Area>
    </QueryClientProvider>,
  );
  return screen.findByRole('dialog');
}

function announcement(dialog: HTMLElement) {
  const region = new ModalWrapper(dialog)
    .findContent()
    .find('.aws-area-dialog-refusal-announcer[aria-live="polite"][aria-atomic="true"]')
    ?.getElement();
  if (region === undefined) throw new Error('The IAM dialog has no refusal live region.');
  return region;
}

async function submit(dialog: HTMLElement, region: HTMLElement, action: string, heading: string) {
  fireEvent.click(within(dialog).getByRole('button', { name: action }));
  await waitFor(() => {
    const alert = createWrapper(dialog).findAlert();
    expect(alert?.findHeader()?.getElement()).toHaveTextContent(heading);
    expect(alert?.findContent().getElement()).toHaveTextContent(`${CODE}: ${DETAIL}`);
    expect(region).toHaveTextContent(heading);
    expect(region).toHaveTextContent(`${CODE}: ${DETAIL}`);
  });
  expect(announcement(dialog)).toBe(region);
  expect(region.childNodes).toHaveLength(1);
  expect(within(dialog).queryByRole('alert')).not.toBeInTheDocument();
  return region.firstChild;
}

async function discard(dialog: HTMLElement) {
  fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
  const question = await screen.findByRole('dialog', { name: 'Discard what you entered?' });
  fireEvent.click(within(question).getByRole('button', { name: 'Discard' }));
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(api.listPolicies).mockResolvedValue({ policies: [FIRST, SECOND] });
  vi.mocked(api.getRolePolicyDocument).mockResolvedValue({ kind: 'found', text: INITIAL_DOCUMENT });
  vi.mocked(api.getPolicyDocument).mockResolvedValue({
    kind: 'found',
    text: INITIAL_DOCUMENT,
    versionId: 'v1',
    isDefault: true,
  });
  vi.mocked(api.putRolePolicy).mockRejectedValue(refuse('PutRolePolicy'));
  vi.mocked(api.updateTrustPolicy).mockRejectedValue(refuse('UpdateAssumeRolePolicy'));
  vi.mocked(api.createPolicyVersion).mockRejectedValue(refuse('CreatePolicyVersion'));
  vi.mocked(api.updateRole).mockRejectedValue(refuse('UpdateRole'));
});

describe('IAM dialog refusals', () => {
  it.each([false, true])(
    'announces an attachment refusal and retains the refused choice (partial=%s)',
    async (partial) => {
      const onClose = vi.fn();
      vi.mocked(api.attachRolePolicies).mockResolvedValue({
        attached: partial ? [FIRST] : [],
        failed: {
          policy: SECOND,
          failure: { kind: 'other', operation: 'AttachRolePolicy', code: CODE, message: DETAIL },
        },
      });
      const dialog = await open(
        <AttachPoliciesDialog role={ROLE} attached={new Set()} connection={CONNECTION} onClose={onClose} />,
      );
      const region = announcement(dialog);
      expect(region).toBeEmptyDOMElement();
      const first = await within(dialog).findByRole('checkbox', { name: FIRST.name });
      const second = within(dialog).getByRole('checkbox', { name: SECOND.name });
      if (partial) fireEvent.click(first);
      fireEvent.click(second);

      await submit(dialog, region, 'Attach', `${SECOND.name} was not attached.`);
      if (partial) {
        expect(region).toHaveTextContent('1 attached before it.');
        expect(first).not.toBeChecked();
      }
      expect(second).toBeChecked();
      fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
      expect(onClose).toHaveBeenCalledOnce();
    },
  );

  it.each([
    {
      mode: { kind: 'add', held: [] } as const,
      action: 'Add policy',
      heading: `Adding inline-policy to ${ROLE} failed`,
    },
    {
      mode: { kind: 'edit', name: 'inline-policy' } as const,
      action: 'Save changes',
      heading: 'Saving inline-policy failed',
    },
  ])('announces the inline policy refusal and keeps the draft ($action)', async ({ mode, action, heading }) => {
    const onClose = vi.fn();
    const dialog = await open(<InlinePolicyDialog role={ROLE} mode={mode} connection={CONNECTION} onClose={onClose} />);
    const editor = await within(dialog).findByRole('textbox', { name: 'Policy document' });
    const region = announcement(dialog);
    expect(region).toBeEmptyDOMElement();
    const name = within(dialog).queryByRole('textbox', { name: 'Policy name' });
    if (name !== null) fireEvent.change(name, { target: { value: 'inline-policy' } });
    fireEvent.change(editor, { target: { value: DRAFT } });

    await submit(dialog, region, action, heading);
    expect(editor).toHaveValue(DRAFT);
    if (name !== null) expect(name).toHaveValue('inline-policy');
    await discard(dialog);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('announces two identical trust policy refusals and keeps the editor usable', async () => {
    const onClose = vi.fn();
    const dialog = await open(
      <EditTrustPolicyDialog role={ROLE} document={INITIAL_DOCUMENT} engineOrigin={ORIGIN} onClose={onClose} />,
    );
    const editor = within(dialog).getByRole('textbox', { name: 'Trust policy' });
    const region = announcement(dialog);
    expect(region).toBeEmptyDOMElement();
    fireEvent.change(editor, { target: { value: DRAFT } });

    const heading = `Saving the trust policy of ${ROLE} failed`;
    const first = await submit(dialog, region, 'Save changes', heading);
    expect(editor).toHaveValue(DRAFT);
    const second = await submit(dialog, region, 'Save changes', heading);
    expect(second).not.toBe(first);
    expect(second?.textContent).toBe(first?.textContent);
    expect(vi.mocked(api.updateTrustPolicy).mock.calls.map(([, , document]) => document)).toEqual([DRAFT, DRAFT]);

    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    const question = await screen.findByRole('dialog', { name: 'Discard what you entered?' });
    fireEvent.click(within(question).getByRole('button', { name: 'Keep editing' }));
    const reopened = await screen.findByRole('dialog', { name: 'Edit trust policy' });
    const reopenedEditor = within(reopened).getByRole('textbox', { name: 'Trust policy' });
    expect(reopenedEditor).toHaveValue(DRAFT);
    expect(announcement(reopened)).toBeEmptyDOMElement();
    fireEvent.change(reopenedEditor, { target: { value: INITIAL_DOCUMENT } });
    expect(reopenedEditor).toHaveValue(INITIAL_DOCUMENT);
    fireEvent.click(within(reopened).getByRole('button', { name: 'Cancel' }));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('announces a managed policy refusal and keeps the draft', async () => {
    const onClose = vi.fn();
    const dialog = await open(
      <EditPolicyDialog policy={FIRST} connection={CONNECTION} onSaved={vi.fn()} onClose={onClose} />,
    );
    const editor = await within(dialog).findByRole('textbox', { name: 'Policy document' });
    const region = announcement(dialog);
    expect(region).toBeEmptyDOMElement();
    fireEvent.change(editor, { target: { value: DRAFT } });

    await submit(dialog, region, 'Save changes', 'Saving the policy failed');
    expect(editor).toHaveValue(DRAFT);
    await discard(dialog);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('announces a summary refusal and keeps the description', async () => {
    const onClose = vi.fn();
    const dialog = await open(
      <EditSummaryDialog role={{ name: ROLE, tags: [] }} engineOrigin={ORIGIN} onClose={onClose} />,
    );
    const description = within(dialog).getByRole('textbox', { name: 'Description' });
    const region = announcement(dialog);
    expect(region).toBeEmptyDOMElement();
    fireEvent.change(description, { target: { value: 'Changed description' } });

    await submit(dialog, region, 'Save changes', `Updating ${ROLE} failed`);
    expect(description).toHaveValue('Changed description');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(onClose).toHaveBeenCalledOnce();
  });
});
