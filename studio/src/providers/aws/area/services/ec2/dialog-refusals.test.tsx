import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useRef, type ReactNode } from 'react';
import { MemoryRouter } from 'react-router';
import { beforeEach, expect, it, vi } from 'vitest';

import { RequestError } from '../../../../../lib/aws/request';
import { AreaRootContext } from '../../area-root';
import { PageFlashContext } from '../../components/page-flash';
import { usePageSignal } from '../../components/use-token-listing';
import type { Instance } from './api';
import { DeleteGroupDialog } from './components/delete-group-dialog';
import { InstanceAttributeEditor } from './components/instance-attribute-editor';
import { InstanceTagEditor } from './components/instance-tag-editor';
import { InstanceUserDataEditor } from './components/instance-user-data-editor';
import { deleteSecurityGroup } from './group-api';
import { modifyInstanceAttribute } from './instance-attribute-api';
import { useInstanceAttributeWrites } from './instance-attribute-queries';
import { changeInstanceContent, getInstanceUserData } from './instance-content-api';
import { useInstanceContentChange } from './instance-content-queries';
import { VolumePage } from './pages/volume-page';
import { attachVolume, deleteVolume, detachVolume, getVolume, listVolumeInstances, type Volume } from './volume-api';

vi.mock('./group-api', { spy: true });
vi.mock('./instance-attribute-api', { spy: true });
vi.mock('./instance-content-api', { spy: true });
vi.mock('./volume-api', { spy: true });

const endpoint = 'http://127.0.0.1:8537';
const connection = { engineOrigin: endpoint, result: undefined };
const instance: Instance = { id: 'i-local', state: 'stopped', tags: [], volumes: [], groups: [] };
const tag = { key: 'Name', value: 'local' };
const tags = [tag];
const volume: Volume = {
  id: 'vol-local',
  zone: 'us-east-1a',
  state: 'available',
  attachments: [],
};
const target = { instanceId: instance.id, device: '/dev/sdf' };
const detail = 'InvalidParameterValue: The change was refused.';

function refusal(operation: string) {
  return new RequestError({
    kind: 'other',
    operation,
    code: 'InvalidParameterValue',
    message: 'The change was refused.',
  });
}

function Area({ children }: { children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null);
  return (
    <AreaRootContext value={root}>
      <div ref={root}>{children}</div>
    </AreaRootContext>
  );
}

function show(children: ReactNode) {
  const client = new QueryClient();
  const flash = { show: vi.fn(), handOver: vi.fn() };
  const tree = () => (
    <QueryClientProvider client={client}>
      <PageFlashContext value={flash}>
        <MemoryRouter>
          <Area>{children}</Area>
        </MemoryRouter>
      </PageFlashContext>
    </QueryClientProvider>
  );
  const view = render(tree());
  return { flash, rerender: () => view.rerender(tree()) };
}

function Editors() {
  const signal = usePageSignal();
  const writes = useInstanceContentChange(endpoint, instance.id, signal);
  const attributes = useInstanceAttributeWrites(endpoint, instance.id, signal);
  return (
    <>
      <InstanceAttributeEditor
        kind="protection"
        instance={instance}
        connection={connection}
        writes={attributes}
        value={false}
        readFailure={undefined}
      />
      <InstanceTagEditor endpoint={endpoint} tags={tags} writes={writes} />
      <InstanceUserDataEditor instance={instance} connection={connection} writes={writes} />
    </>
  );
}

function modalContent() {
  const content = createWrapper(document.body).findModal()?.findContent();
  if (content === undefined) throw new Error('Missing dialog');
  return content;
}

async function expectRefusal(dialog: HTMLElement, heading: string, message = detail) {
  const controls = within(dialog);
  await waitFor(() => {
    expect(
      controls.getByRole('group', { name: (name) => name.includes(heading) && name.includes(message) }),
    ).toHaveFocus();
  });
  expect(controls.queryByRole('alert')).not.toBeInTheDocument();
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(getInstanceUserData).mockResolvedValue({ kind: 'text', text: 'original' });
  vi.mocked(listVolumeInstances).mockResolvedValue({ items: [{ id: instance.id, name: 'Local', devices: [] }] });
});

it.each([
  { action: 'Attach volume', send: vi.mocked(attachVolume), operation: 'AttachVolume' },
  { action: 'Detach volume', send: vi.mocked(detachVolume), operation: 'DetachVolume' },
  { action: 'Delete volume', send: vi.mocked(deleteVolume), operation: 'DeleteVolume' },
])('announces each $action refusal from the volume page', async ({ action, send, operation }) => {
  vi.mocked(getVolume).mockResolvedValue({
    found: true,
    volume:
      action === 'Detach volume'
        ? { ...volume, state: 'in-use', attachments: [{ ...target, state: 'attached' }] }
        : volume,
  });
  send.mockRejectedValue(refusal(operation));
  const { rerender, flash } = show(<VolumePage connection={connection} params={{ id: volume.id }} />);
  fireEvent.click(await screen.findByRole('button', { name: action }));
  const dialog = await screen.findByRole('dialog');
  const controls = within(dialog);
  const content = modalContent();
  const select = content.findSelect();
  if (select !== null) {
    act(() => select.openDropdown());
    await waitFor(() => expect(select.findDropdown().findOptionByValue(instance.id)).not.toBeNull());
    act(() => select.selectOptionByValue(instance.id));
  }
  const field = content.findInput()?.findNativeInput().getElement();
  const draft = action === 'Attach volume' ? target.device : volume.id;
  if (field) fireEvent.change(field, { target: { value: draft } });

  for (let attempt = 1; attempt <= 2; attempt += 1) {
    fireEvent.click(controls.getByRole('button', { name: action }));
    await expectRefusal(dialog, `${action} failed`);
    expect(send).toHaveBeenCalledTimes(attempt);
    if (field) expect(field).toHaveValue(draft);
    const cancel = controls.getByRole('button', { name: 'Cancel' });
    cancel.focus();
    rerender();
    expect(cancel).toHaveFocus();
  }
  expect(flash.show).not.toHaveBeenCalled();
  fireEvent.click(controls.getByRole('button', { name: 'Cancel' }));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});

it.each([
  {
    trigger: 'Change termination protection',
    action: 'Save changes',
    operation: 'ModifyInstanceAttribute',
    heading: 'Change termination protection failed',
    send: vi.mocked(modifyInstanceAttribute),
    prepare: (dialog: HTMLElement) => {
      const field = within(dialog).getByRole('checkbox', { name: 'Enable termination protection' });
      fireEvent.click(field);
      return () => expect(field).toBeChecked();
    },
  },
  {
    trigger: 'Edit tag Name',
    action: 'Save changes',
    operation: 'CreateTags',
    heading: 'Edit tag failed',
    send: vi.mocked(changeInstanceContent),
    prepare: (dialog: HTMLElement) => {
      const field = within(dialog).getByRole('textbox', { name: 'Value' });
      fireEvent.change(field, { target: { value: 'draft' } });
      return () => expect(field).toHaveValue('draft');
    },
  },
  {
    trigger: 'Delete tag Name',
    action: 'Delete tag',
    operation: 'DeleteTags',
    heading: 'Delete tag failed',
    send: vi.mocked(changeInstanceContent),
    prepare: (dialog: HTMLElement) => {
      const field = within(dialog).getByRole('textbox');
      fireEvent.change(field, { target: { value: 'delete' } });
      return () => expect(field).toHaveValue('delete');
    },
  },
  {
    trigger: 'Edit user data',
    action: 'Save changes',
    operation: 'ModifyInstanceAttribute',
    heading: 'Edit user data failed',
    send: vi.mocked(changeInstanceContent),
    prepare: async (dialog: HTMLElement) => {
      const field = await within(dialog).findByRole('textbox', { name: 'User data' });
      fireEvent.change(field, { target: { value: 'draft' } });
      return () => expect(field).toHaveValue('draft');
    },
  },
])(
  'announces each refusal from $trigger and keeps its draft',
  async ({ trigger, action, operation, heading, send, prepare }) => {
    send.mockRejectedValue(refusal(operation));
    const { rerender, flash } = show(<Editors />);
    fireEvent.click(screen.getByRole('button', { name: trigger }));
    const dialog = await screen.findByRole('dialog');
    const controls = within(dialog);
    const expectDraft = await prepare(dialog);

    for (let attempt = 1; attempt <= 2; attempt += 1) {
      fireEvent.click(controls.getByRole('button', { name: action }));
      await expectRefusal(dialog, heading);
      expect(send).toHaveBeenCalledTimes(attempt);
      expectDraft();
      expect(flash.show).toHaveBeenLastCalledWith([expect.objectContaining({ announcedInDialog: true })]);
      const cancel = controls.getByRole('button', { name: 'Cancel' });
      cancel.focus();
      rerender();
      expect(cancel).toHaveFocus();
    }
    fireEvent.click(controls.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  },
);

it.each([
  {
    failure: refusal('DeleteSecurityGroup'),
    heading: 'Deleting security group local failed',
    message: detail,
  },
  {
    failure: new RequestError({ kind: 'not-implemented', operation: 'DeleteSecurityGroup' }),
    heading: 'Not implemented by the emulator',
    message: 'The emulator answered 501 Not Implemented for DeleteSecurityGroup.',
  },
])('announces a security group deletion refusal including $heading', async ({ failure, heading, message }) => {
  vi.mocked(deleteSecurityGroup).mockRejectedValue(failure);
  const onDismiss = vi.fn();
  const { rerender } = show(
    <DeleteGroupDialog
      group={{ id: 'sg-local', name: 'local' }}
      connection={connection}
      onDeleted={vi.fn()}
      onDismiss={onDismiss}
    />,
  );
  const dialog = await screen.findByRole('dialog');
  const controls = within(dialog);
  const field = controls.getByRole('textbox');
  fireEvent.change(field, { target: { value: 'delete' } });
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    fireEvent.click(controls.getByRole('button', { name: 'Delete' }));
    await expectRefusal(dialog, heading, message);
    expect(deleteSecurityGroup).toHaveBeenCalledTimes(attempt);
    expect(field).toHaveValue('delete');
    field.focus();
    rerender();
    expect(field).toHaveFocus();
  }
  fireEvent.click(controls.getByRole('button', { name: 'Cancel' }));
  expect(onDismiss).toHaveBeenCalledOnce();
});
