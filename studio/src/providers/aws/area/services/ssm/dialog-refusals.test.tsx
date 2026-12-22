import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { cloneElement, useRef, type ReactElement, type ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { RequestError } from '../../../../../lib/aws/request';
import { AreaRootContext } from '../../area-root';
import { PageFlashContext } from '../../components/page-flash';
import { DELETE_PARAMETER, DELETE_PARAMETERS, deleteParameter, deleteParameters } from './api';
import { DeleteControl } from './components/delete/delete-control';
import { ParameterResourcePolicies } from './components/policies/policies';
import { ParameterTags } from './components/tags/tags';
import { LabelDialog } from './components/versions/label-dialog';
import * as resources from './resource-api';
import { LABEL_PARAMETER_VERSION, addVersionLabels } from './version-api';

vi.mock('./api', async (original) => ({
  ...(await original<typeof import('./api')>()),
  deleteParameter: vi.fn(),
  deleteParameters: vi.fn(),
}));
vi.mock('./resource-api', async (original) => ({
  ...(await original<typeof import('./resource-api')>()),
  listResourcePolicies: vi.fn(),
  listParameterTags: vi.fn(),
  putResourcePolicy: vi.fn(),
  addParameterTag: vi.fn(),
}));
vi.mock('./version-api', async (original) => ({
  ...(await original<typeof import('./version-api')>()),
  addVersionLabels: vi.fn(),
}));

const CONNECTION = { result: undefined, engineOrigin: 'http://127.0.0.1:8537' };
const NAME = '/local/parameter';
const DETAIL = 'Local policy denied this operation.';
const show = vi.fn();

function refusal(operation: string) {
  return new RequestError({ kind: 'access-denied', operation, message: DETAIL });
}

function Area({ children }: { children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null);
  return (
    <div ref={root}>
      <AreaRootContext value={root}>
        <PageFlashContext value={{ show, handOver: vi.fn() }}>{children}</PageFlashContext>
      </AreaRootContext>
    </div>
  );
}

function open(content: ReactElement) {
  const client = new QueryClient();
  const area = () => (
    <QueryClientProvider client={client}>
      <Area>{cloneElement(content)}</Area>
    </QueryClientProvider>
  );
  const view = render(area());
  return () => view.rerender(area());
}

function expand() {
  const section = createWrapper().findExpandableSection();
  if (section === null) throw new Error('Missing resource section.');
  fireEvent.click(section.findExpandButton().getElement());
}

async function repeat(dialog: HTMLElement, action: string, operation: string, rerender: () => void) {
  const submit = within(dialog).getByRole('button', { name: action });
  const name = (label: string) =>
    label.startsWith('Access denied') && label.includes(operation) && label.includes(DETAIL);
  const focused: HTMLElement[] = [];
  dialog.addEventListener('focusin', ({ target }) => {
    if (target instanceof HTMLElement && target.matches('[role="group"][tabindex="-1"]')) focused.push(target);
  });
  fireEvent.click(submit);
  const first = await waitFor(() => {
    const refusal = within(dialog).getByRole('group', { name });
    expect(refusal).toHaveFocus();
    return refusal;
  });
  expect(focused).toEqual([first]);
  const cancel = within(dialog).getByRole('button', { name: 'Cancel' });
  act(() => cancel.focus());
  rerender();
  expect(cancel).toHaveFocus();
  expect(focused).toEqual([first]);
  fireEvent.click(submit);
  const second = await waitFor(() => {
    const refusal = within(dialog).getByRole('group', { name });
    expect(refusal).toHaveFocus();
    return refusal;
  });
  expect(focused).toEqual([first, second]);
  expect(within(dialog).queryByRole('alert')).toBeNull();
  fireEvent.click(cancel);
}

beforeEach(() => vi.resetAllMocks());

describe('Systems Manager open dialog refusals', () => {
  it('announces repeated policy refusals and keeps the policy document usable', async () => {
    vi.mocked(resources.listResourcePolicies).mockResolvedValue([]);
    vi.mocked(resources.putResourcePolicy).mockImplementation(async () => {
      throw refusal(resources.PUT_RESOURCE_POLICY);
    });
    const rerender = open(
      <ParameterResourcePolicies
        connection={CONNECTION}
        name={NAME}
        arn="arn:aws:ssm:us-east-1:000000000000:parameter/local/parameter"
      />,
    );
    expand();
    fireEvent.click(await screen.findByRole('button', { name: 'Create resource policy' }));
    const dialog = await screen.findByRole('dialog');
    const document = within(dialog).getByRole('textbox', { name: 'Policy document' });
    fireEvent.change(document, { target: { value: '{}' } });
    await repeat(dialog, 'Save resource policy', resources.PUT_RESOURCE_POLICY, rerender);
    expect(resources.putResourcePolicy).toHaveBeenCalledTimes(2);
    expect(resources.putResourcePolicy).toHaveBeenLastCalledWith(
      expect.any(String),
      expect.any(String),
      '{}',
      undefined,
      expect.any(AbortSignal),
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('announces repeated tag refusals and keeps the key and value', async () => {
    vi.mocked(resources.listParameterTags).mockResolvedValue([]);
    vi.mocked(resources.addParameterTag).mockImplementation(async () => {
      throw refusal(resources.ADD_TAGS);
    });
    const rerender = open(<ParameterTags connection={CONNECTION} name={NAME} />);
    expand();
    fireEvent.click(await screen.findByRole('button', { name: 'Add tag' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Key' }), { target: { value: 'project' } });
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Value' }), { target: { value: 'local' } });
    await repeat(dialog, 'Add tag', resources.ADD_TAGS, rerender);
    expect(resources.addParameterTag).toHaveBeenCalledTimes(2);
    expect(resources.addParameterTag).toHaveBeenLastCalledWith(
      expect.any(String),
      NAME,
      { Key: 'project', Value: 'local' },
      expect.any(AbortSignal),
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('announces repeated label refusals and keeps the label draft', async () => {
    vi.mocked(addVersionLabels).mockRejectedValue(refusal(LABEL_PARAMETER_VERSION));
    const onClose = vi.fn();
    const rerender = open(
      <LabelDialog
        connection={CONNECTION}
        name={NAME}
        version={{ Version: 1 }}
        mode="add"
        onApplied={vi.fn()}
        onClose={onClose}
      />,
    );
    const dialog = await screen.findByRole('dialog');
    const labels = within(dialog).getByRole('textbox', { name: 'Labels' });
    fireEvent.change(labels, { target: { value: 'stable, candidate' } });
    await repeat(dialog, 'Add labels', LABEL_PARAMETER_VERSION, rerender);
    expect(labels).toHaveValue('stable, candidate');
    expect(addVersionLabels).toHaveBeenCalledTimes(2);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it.each([
    { names: [NAME], word: NAME, operation: DELETE_PARAMETER, remove: deleteParameter },
    { names: [NAME, '/local/other'], word: 'delete', operation: DELETE_PARAMETERS, remove: deleteParameters },
  ])('announces repeated $operation refusals in the open dialog only', async ({ names, word, operation, remove }) => {
    vi.mocked(remove).mockRejectedValue(refusal(operation));
    const rerender = open(<DeleteControl connection={CONNECTION} names={names} />);
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: word } });
    await repeat(dialog, 'Delete', operation, rerender);
    expect(remove).toHaveBeenCalledTimes(2);
    expect(show.mock.calls).toHaveLength(2);
    for (const [items] of show.mock.calls) {
      expect(items).toContainEqual(expect.objectContaining({ type: 'error', announcedInDialog: true }));
    }
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('keeps a partially confirmed bulk deletion in page feedback', async () => {
    const names = Array.from({ length: 11 }, (_, index) => `/local/parameter-${String(index)}`);
    vi.mocked(deleteParameters)
      .mockResolvedValueOnce({ $metadata: {}, DeletedParameters: names.slice(0, 10) })
      .mockRejectedValueOnce(refusal(DELETE_PARAMETERS));
    open(<DeleteControl connection={CONNECTION} names={names} />);
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: 'delete' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    const [items] = show.mock.lastCall ?? [];
    expect(items).toContainEqual(expect.objectContaining({ header: 'Deleted parameters' }));
    expect(items).toContainEqual(expect.objectContaining({ header: 'Deletion not confirmed' }));
    const error = items.find((item: { header?: unknown }) => item.header === 'Access denied');
    expect(error).toBeDefined();
    expect(error).not.toHaveProperty('announcedInDialog');
  });

  it('keeps an unavailable deletion in page feedback after the dialog closes', async () => {
    vi.mocked(deleteParameter).mockRejectedValue(
      new RequestError({ kind: 'not-implemented', operation: DELETE_PARAMETER }),
    );
    open(<DeleteControl connection={CONNECTION} names={[NAME]} />);
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: NAME } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(show).toHaveBeenCalledWith([expect.objectContaining({ header: 'Not implemented by the emulator' })]);
    expect(show.mock.calls[0]?.[0]?.[0]).not.toHaveProperty('announcedInDialog');
  });
});
