import { DeleteRepositoryCreationTemplateCommand } from '@aws-sdk/client-ecr';
import { act, fireEvent, renderHook, screen, waitFor, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

import {
  announced,
  defer,
  ENDPOINT,
  openDetail,
  page,
  PREFIX,
  refused,
  required,
  send,
  sendOther,
} from '../pages/template-page-support.test';
import { TEMPLATES_PATH, templatePath } from '../template-paths';
import { useTemplate } from '../template-queries';

vi.mock('../../../../../../lib/aws/client-factory', () => ({ createAwsClient: vi.fn() }));

const template = { prefix: PREFIX, description: 'Existing template' };
const writes = () => send.mock.calls.filter(([command]) => command instanceof DeleteRepositoryCreationTemplateCommand);
const returned = { repositoryCreationTemplate: template };

async function open() {
  send.mockResolvedValueOnce(page([template]));
  const app = openDetail();
  const opener = await screen.findByRole('button', { name: 'Delete' });
  opener.focus();
  fireEvent.click(opener);
  const dialog = await screen.findByRole('dialog', { name: `Delete template ${PREFIX}?` });
  const modal = required(app.wrapper.findModal());
  expect(modal.getElement()).toContainElement(dialog);
  const fields = within(dialog);
  const field = fields.getByRole('textbox', { name: 'Prefix' });
  const action = fields.getByRole('button', { name: 'Delete' });
  const type = (value: string) => fireEvent.change(field, { target: { value } });
  const confirm = () => {
    type(PREFIX);
    action.focus();
    fireEvent.click(action);
  };
  return { ...app, opener, dialog, modal, fields, field, action, type, confirm };
}

it('requires the exact stored prefix without case folding, an extra slash or a partial entry', async () => {
  const { dialog, field, action, type } = await open();
  expect(dialog).toHaveTextContent(`Type ${PREFIX} to delete this repository creation template.`);
  expect(dialog).toHaveTextContent('This removes the stored template.');
  for (const wrong of ['', 'Team/cache', 'team/cache/', 'team']) {
    type(wrong);
    expect(action).toBeDisabled();
    fireEvent.click(action);
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(writes()).toHaveLength(0);
  }
  type(PREFIX);
  expect(action).toBeEnabled();
});

it.each(['Cancel', 'Escape', 'Close dialog'])('dismisses with %s, restores focus, and opens blank', async (control) => {
  const { opener, dialog, modal, fields, type } = await open();
  type(PREFIX);
  if (control === 'Escape') {
    fireEvent.keyDown(fields.getByRole('textbox'), { key: 'Escape', code: 'Escape', keyCode: 27 });
  } else if (control === 'Close dialog') {
    expect(modal.findDismissButton()?.getElement()).toHaveAccessibleName(control);
    fireEvent.click(required(modal.findDismissButton()).getElement());
  } else {
    fireEvent.click(fields.getByRole('button', { name: 'Cancel' }));
  }
  await waitFor(() => expect(dialog).not.toBeInTheDocument());
  expect(opener).toHaveFocus();
  expect(writes()).toHaveLength(0);
  fireEvent.click(opener);
  const reopened = await screen.findByRole('dialog', { name: `Delete template ${PREFIX}?` });
  expect(within(reopened).getByRole('textbox', { name: 'Prefix' })).toHaveValue('');
  expect(within(reopened).getByRole('button', { name: 'Delete' })).toBeDisabled();
});

it.each([
  ['missing', refused('TemplateNotFoundException', 'The template disappeared.'), 'The template disappeared.'],
  ['denied', refused('AccessDeniedException', 'Delete is denied.'), 'Delete is denied.'],
  ['refused', refused('ServerException', 'Delete failed on the target.'), 'Delete failed on the target.'],
  ['engine', new TypeError('failed to fetch'), 'The engine is not answering'],
  ['emulator', refused('EmulatorUnavailable', 'The emulator is offline.', 502), 'The emulator is not answering'],
  ['unavailable', refused('NotImplemented', 'Delete unavailable.', 501), 'Not implemented by the emulator'],
] as const)('keeps %s feedback inside the dialog without a success result', async (kind, failure, reason) => {
  const app = await open();
  send.mockRejectedValueOnce(failure);
  app.confirm();
  const feedback = await app.fields.findByRole('group', { name: /DeleteRepositoryCreationTemplate/ });
  expect(feedback).toHaveFocus();
  expect(feedback).toHaveTextContent('DeleteRepositoryCreationTemplate');
  expect(feedback).toHaveTextContent(reason);
  if (kind === 'engine') expect(feedback).toHaveTextContent('Check the engine connection.');
  if (kind === 'emulator') {
    expect(feedback).toHaveTextContent('The emulator is offline.');
    expect(feedback).toHaveTextContent('Check the emulator in Connection status.');
  }
  const back = app.fields.queryByRole('link', { name: 'Back to repository creation templates' });
  if (kind === 'missing') {
    expect(back).toHaveAttribute('href', TEMPLATES_PATH);
    expect(app.action).toBeDisabled();
  } else {
    expect(back).not.toBeInTheDocument();
  }
  if (kind === 'unavailable') {
    expect(app.action).toBeDisabled();
    expect(feedback).toHaveTextContent('Delete unavailable.');
  } else if (kind !== 'missing') {
    expect(app.action).toBeEnabled();
  }
  expect(app.field).toHaveValue(PREFIX);
  expect(app.router.state.location.pathname).toBe(templatePath(PREFIX));
  expect(app.container).not.toHaveTextContent('Deleted template');
  expect(writes().map(([command]) => command.input)).toEqual([{ prefix: PREFIX }]);

  if (kind === 'missing') {
    send.mockResolvedValueOnce(page());
    fireEvent.click(required(back));
    expect(app.router.state.location.pathname).toBe(TEMPLATES_PATH);
    await screen.findByText('No repository creation templates');
  } else if (kind === 'unavailable') {
    fireEvent.click(app.fields.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(app.opener).toHaveAttribute('aria-disabled', 'true'));
  }
});

it.each(['old first', 'fresh first', 'fresh fails'])(
  'sends one delete, retains pending focus, and keeps one result when %s',
  async (order) => {
    const app = await open();
    const old = defer();
    const deletion = defer();
    const fresh = defer();
    send.mockReturnValueOnce(old.pending).mockReturnValueOnce(deletion.pending).mockReturnValueOnce(fresh.pending);
    renderHook(() => useTemplate(ENDPOINT, PREFIX), { wrapper: app.queryScope });
    await waitFor(() => expect(send).toHaveBeenCalledTimes(2));

    app.confirm();
    expect(app.action).toHaveFocus();
    expect(app.modal.findFooter()?.findAllButtons().at(-1)?.findLoadingIndicator()?.getElement()).toBeInTheDocument();
    fireEvent.click(app.action);
    fireEvent.keyDown(app.field, { key: 'Enter' });
    expect(writes().map(([command]) => command.input)).toEqual([{ prefix: PREFIX }]);
    await act(async () => deletion.resolve(returned));
    await waitFor(() => expect(send).toHaveBeenCalledTimes(4));
    expect(send.mock.calls[1]?.[1].abortSignal.aborted).toBe(true);
    expect(send.mock.calls[3]?.[0].input).toEqual({ maxResults: 25 });
    expect(app.router.state.location.pathname).toBe(TEMPLATES_PATH);
    const flash = await announced(`Deleted template ${PREFIX}.`);
    const finishOld = () => act(async () => old.resolve(page()));
    if (order === 'old first') {
      await finishOld();
      expect(screen.getByText('Loading repository creation templates')).toBeVisible();
      expect(screen.queryByText(/template .+ not found/)).not.toBeInTheDocument();
    }
    await act(async () => {
      if (order === 'fresh fails') fresh.reject(refused('AccessDeniedException', 'Fresh list denied.'));
      else fresh.resolve(page([{ prefix: 'remaining' }]));
    });
    if (order !== 'old first') await finishOld();
    if (order === 'fresh fails') expect(await screen.findByText(/Fresh list denied/)).toBeVisible();
    else expect(await screen.findByRole('link', { name: 'remaining' })).toBeVisible();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByText(/template .+ not found/)).not.toBeInTheDocument();
    expect(await announced(`Deleted template ${PREFIX}.`)).toBe(flash);
  },
);

it.each(['leave', 'retarget'])('ignores a late delete after %s', async (change) => {
  const app = await open();
  const deletion = defer();
  send.mockReturnValueOnce(deletion.pending);
  sendOther.mockResolvedValueOnce(page([{ prefix: PREFIX, description: 'The new target detail' }]));

  app.confirm();
  expect(writes()).toHaveLength(1);
  if (change === 'retarget') {
    app.retarget();
    await screen.findByText('The new target detail');
  } else {
    await app.navigate('/');
    expect(screen.getByRole('heading', { name: 'Home' })).toBeVisible();
  }
  expect(writes()[0]?.[1].abortSignal.aborted).toBe(true);
  await act(async () => deletion.resolve(returned));
  expect(app.router.state.location.pathname).toBe(change === 'leave' ? '/' : templatePath(PREFIX));
  expect(app.container).not.toHaveTextContent('Deleted template');
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});
