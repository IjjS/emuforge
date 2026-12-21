import {
  BadRequestException,
  GetEmailIdentityCommand,
  ListConfigurationSetsCommand,
  NotFoundException,
  PutEmailIdentityConfigurationSetAttributesCommand,
  PutEmailIdentityDkimAttributesCommand,
  PutEmailIdentityFeedbackAttributesCommand,
  SESv2Client,
  type GetEmailIdentityResponse,
} from '@aws-sdk/client-sesv2';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { preloadArea } from '../../../../../../test/area-preload';
import { identityPath } from '../paths';

const { AreaLayout } = await preloadArea(() => import('../../../area-layout'));

const name = 'Mixed+Sender@Example.test';
const setName = 'outside-set';
const tag = 'Preserved tag';
const initial: GetEmailIdentityResponse = {
  FeedbackForwardingStatus: true,
  DkimAttributes: { SigningEnabled: true, Tokens: ['Preserved DKIM token'] },
  Tags: [{ Key: 'Label', Value: tag }],
};
const variants = [
  {
    title: 'Edit feedback forwarding',
    label: 'Feedback forwarding',
    subject: 'feedback forwarding',
    operation: 'PutEmailIdentityFeedbackAttributes',
    member: 'EmailForwardingEnabled',
    Command: PutEmailIdentityFeedbackAttributesCommand,
    withValue: (value: boolean) => ({ ...initial, FeedbackForwardingStatus: value }),
  },
  {
    title: 'Edit DKIM signing',
    label: 'DKIM signing',
    subject: 'DKIM signing',
    operation: 'PutEmailIdentityDkimAttributes',
    member: 'SigningEnabled',
    Command: PutEmailIdentityDkimAttributesCommand,
    withValue: (value: boolean) => ({
      ...initial,
      DkimAttributes: { ...initial.DkimAttributes, SigningEnabled: value },
    }),
  },
] as const;
const config = {
  title: 'Edit default configuration set',
  label: 'Default configuration set',
  subject: 'the default configuration set',
  operation: 'PutEmailIdentityConfigurationSetAttributes',
  member: 'ConfigurationSetName',
  Command: PutEmailIdentityConfigurationSetAttributesCommand,
} as const;
const allSettings = [...variants, config];

type Write =
  | PutEmailIdentityFeedbackAttributesCommand
  | PutEmailIdentityDkimAttributesCommand
  | PutEmailIdentityConfigurationSetAttributesCommand;
const get =
  vi.fn<(input: GetEmailIdentityCommand['input'], signal: AbortSignal) => Promise<GetEmailIdentityResponse>>();
const listSets = vi.fn<(input: ListConfigurationSetsCommand['input']) => Promise<unknown>>();
const put = vi.fn<(command: Write, signal: AbortSignal) => Promise<unknown>>();

beforeEach(() => {
  get.mockReset().mockResolvedValue(initial);
  listSets.mockReset().mockResolvedValue({ ConfigurationSets: [setName] });
  put.mockReset().mockResolvedValue({});
  vi.stubGlobal('matchMedia', (media: string) => ({
    media,
    matches: false,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  type Command = GetEmailIdentityCommand | ListConfigurationSetsCommand | Write;
  vi.spyOn(
    SESv2Client.prototype as { send: (command: Command, options: { abortSignal: AbortSignal }) => Promise<unknown> },
    'send',
  ).mockImplementation((command, { abortSignal }) => {
    if (command instanceof GetEmailIdentityCommand) return get(command.input, abortSignal);
    if (command instanceof ListConfigurationSetsCommand) return listSets(command.input);
    return put(command, abortSignal);
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function hold<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const pending = new Promise<T>((accept, refuse) => {
    resolve = accept;
    reject = refuse;
  });
  return { pending, resolve, reject };
}

function open() {
  const client = new QueryClient();
  const engineOrigin = 'http://127.0.0.1:8310';
  const emulator = { port: 9310, endpoint: 'https://127.0.0.1:9310' };
  const onPageTitle = vi.fn();
  const onContentTarget = vi.fn();
  function area(generation: number, target: string, identity: string) {
    return (
      <QueryClientProvider client={client}>
        <MemoryRouter key={identity} initialEntries={[identityPath(identity)]}>
          <AreaLayout
            connection={{ engineOrigin, result: { kind: 'connected', emulator, target, checkedAt: 0 } }}
            targetGeneration={generation}
            headerSelector="header"
            onPageTitle={onPageTitle}
            onContentTarget={onContentTarget}
            routeChanges={0}
          />
        </MemoryRouter>
      </QueryClientProvider>
    );
  }

  const view = render(area(0, 'Original', name));
  return {
    client,
    replaceTarget: () => view.rerender(area(1, 'Replacement', name)),
    changeName: (next: string) => view.rerender(area(0, 'Original', next)),
  };
}

const button = (label: string) => screen.getByRole('button', { name: label });
const press = (label: string) => fireEvent.click(button(label));
const save = () => button('Save changes');
const flash = () => createWrapper().findFlashbar()?.getElement();

function expectUnchangedSave() {
  expect(save()).toHaveAttribute('aria-disabled', 'true');
  expect(save()).toHaveAccessibleDescription('Change the setting to save.');
  press('Save changes');
  expect(put).not.toHaveBeenCalled();
}

async function openEditor(title: string) {
  const trigger = await screen.findByRole('button', { name: title });
  act(() => trigger.focus());
  fireEvent.click(trigger);
  return { trigger, dialog: await screen.findByRole('dialog', { name: title }) };
}

function choice(label: string) {
  const selector = createWrapper()
    .findAllFormFields()
    .find((field) => field.findLabel()?.getElement().textContent === label)
    ?.findControl()
    ?.findSelect();
  if (selector == null) throw new Error(`Expected a selector for ${label}.`);
  return selector;
}

async function change(label: string, value: string) {
  await waitFor(() => expect(choice(label).findTrigger().getElement()).toBeInTheDocument());
  const selector = choice(label);
  act(() => selector.openDropdown());
  await waitFor(() => expect(selector.findDropdown().findOptionByValue(value)?.getElement()).toBeInTheDocument());
  act(() => selector.selectOptionByValue(value));
}

function detailValue(label: string) {
  return createWrapper()
    .findAllKeyValuePairs()
    .flatMap((pairs) => pairs.findItems())
    .find((item) => item.findLabel()?.getElement().textContent === label)
    ?.findValue()
    ?.getElement();
}

const refusals = {
  missing: () => new NotFoundException({ $metadata: { httpStatusCode: 404 }, message: 'The identity is gone' }),
  failed: () => new BadRequestException({ $metadata: { httpStatusCode: 400 }, message: 'Could not read this sender' }),
  unavailable: () => ({ $metadata: { httpStatusCode: 501 } }),
};

it('places the edit buttons alongside their settings and keeps the other actions in the page header', async () => {
  open();
  await screen.findByRole('button', { name: 'Edit DKIM signing' });
  function actions(heading: string) {
    const element = createWrapper()
      .findAllHeaders()
      .find((header) => header.findHeadingText().getElement().textContent === heading)
      ?.findActions()
      ?.getElement();
    if (element == null) throw new Error(`Expected actions for ${heading}.`);
    return within(element).getAllByRole('button');
  }

  expect(actions(name)).toEqual([button('Refresh'), button('Delete email identity'), button('Send test email')]);
  expect(actions('Settings')).toEqual([button(variants[0].title), button(config.title)]);
  expect(actions('DKIM')).toEqual([button(variants[1].title)]);
});

it.each(variants.flatMap((variant) => [true, false].map((starting) => ({ ...variant, starting }))))(
  'reads the latest $label and sends only its changed value when the fresh value is $starting',
  async ({ title, label, subject, member, Command, withValue, starting }) => {
    const fresh = hold<GetEmailIdentityResponse>();
    get
      .mockResolvedValueOnce(withValue(!starting))
      .mockReturnValueOnce(fresh.pending)
      .mockResolvedValue(withValue(!starting));
    open();
    const { dialog } = await openEditor(title);
    expect(dialog).toHaveTextContent('Loading email identity');
    expect(save()).toBeDisabled();
    await act(() => fresh.resolve(withValue(starting)));

    const previous = String(starting);
    const next = String(!starting);
    await waitFor(() =>
      expect(choice(label).findTrigger().getElement()).toHaveTextContent(starting ? 'Enabled' : 'Disabled'),
    );
    expectUnchangedSave();
    const selector = choice(label);
    act(() => selector.openDropdown());
    expect(selector.findDropdown().findOptionByValue('true')?.getElement()).toHaveTextContent(
      `Turn on ${subject} for this identity.`,
    );
    expect(selector.findDropdown().findOptionByValue('false')?.getElement()).toHaveTextContent(
      `Turn off ${subject} for this identity.`,
    );
    act(() => selector.selectOptionByValue(next));
    expect(save()).toBeEnabled();
    expect(save()).not.toHaveAttribute('aria-disabled');
    await change(label, previous);
    expectUnchangedSave();
    await change(label, next);
    press('Save changes');

    await waitFor(() => expect(flash()).toHaveTextContent(`${label} updated for ${name}.`));
    expect(put.mock.lastCall?.[0]).toBeInstanceOf(Command);
    expect(put.mock.lastCall?.[0].input).toStrictEqual({ EmailIdentity: name, [member]: !starting });
    await waitFor(() => expect(detailValue(label)).toHaveTextContent(!starting ? 'Enabled' : 'Disabled'));
    expect(detailValue(label === 'DKIM signing' ? 'Feedback forwarding' : 'DKIM signing')).toHaveTextContent('Enabled');
    expect(screen.getByText(tag)).toBeInTheDocument();
    expect(screen.getByText('Preserved DKIM token')).toBeInTheDocument();
    expect(get.mock.calls.map(([input]) => input)).toStrictEqual(Array(3).fill({ EmailIdentity: name }));
  },
);

it.each(variants)('keeps an absent fresh $label unavailable', async ({ title, label }) => {
  get.mockResolvedValueOnce(initial).mockResolvedValueOnce({});
  open();
  const { dialog } = await openEditor(title);
  expect(await within(dialog).findByText('This setting is unavailable.')).toBeInTheDocument();
  expect(save()).toBeDisabled();
  expect(within(dialog).queryByText(label)).not.toBeInTheDocument();
  expect(put).not.toHaveBeenCalled();
});

it.each([
  { start: undefined, next: setName },
  { start: 'not-listed', next: setName },
  { start: setName, next: undefined },
])('reads the current set, then sends only $next starting from $start', async ({ start, next }) => {
  const before = { ...initial, ...(start === undefined ? {} : { ConfigurationSetName: start }) };
  const after = { ...initial, ...(next === undefined ? {} : { ConfigurationSetName: next }) };
  get
    .mockResolvedValueOnce({ ...initial, ConfigurationSetName: 'Previous value' })
    .mockResolvedValueOnce(before)
    .mockResolvedValue(after);
  open();
  await openEditor(config.title);
  await waitFor(() => expect(choice(config.label).findTrigger().getElement()).toHaveTextContent(start ?? 'None'));
  const selector = choice(config.label);
  expectUnchangedSave();
  act(() => selector.openDropdown());
  await waitFor(() => expect(selector.findDropdown().findOptionByValue(setName)?.getElement()).toBeInTheDocument());
  expect(selector.findDropdown().findOptionByValue('')?.getElement()).toHaveTextContent(
    'Remove the default configuration set.',
  );
  if (start === 'not-listed') {
    expect(selector.findTrigger().getElement()).toHaveTextContent("Not in the emulator's list");
  }
  act(() => selector.selectOptionByValue(next ?? ''));
  if (start !== 'not-listed') {
    await change(config.label, start ?? '');
    expectUnchangedSave();
    await change(config.label, next ?? '');
  }
  press('Save changes');
  await waitFor(() => expect(flash()).toHaveTextContent(`Default configuration set updated for ${name}.`));
  expect(put.mock.lastCall?.[0]).toBeInstanceOf(config.Command);
  expect(put.mock.lastCall?.[0].input).toStrictEqual({
    EmailIdentity: name,
    ...(next === undefined ? {} : { ConfigurationSetName: next }),
  });
  await waitFor(() => expect(detailValue(config.label)).toHaveTextContent(next ?? '-'));
  expect(screen.getByText(tag)).toBeInTheDocument();
  expect(detailValue('Feedback forwarding')).toHaveTextContent('Enabled');
  expect(detailValue('DKIM signing')).toHaveTextContent('Enabled');
  expect(listSets.mock.calls.every(([input]) => input.PageSize === 25)).toBe(true);
  expect(get.mock.calls.map(([input]) => input)).toStrictEqual(Array(3).fill({ EmailIdentity: name }));
});

it.each(['failed', 'missing'] as const)('blocks stale actions when a fresh edit read has %s', async (outcome) => {
  const retry = hold<GetEmailIdentityResponse>();
  get.mockResolvedValueOnce(initial).mockRejectedValueOnce(refusals[outcome]()).mockReturnValueOnce(retry.pending);
  open();
  const { dialog } = await openEditor(variants[0].title);
  if (outcome === 'failed') {
    await within(dialog).findByText('Could not load email identity');
    expect(within(dialog).getByRole('alert')).toHaveTextContent('BadRequestException: Could not read this sender');
  } else {
    expect(await within(dialog).findByText(/was not found\./)).toBeInTheDocument();
  }
  expect(save()).toBeDisabled();
  for (const { title } of allSettings) expect(screen.queryByRole('button', { name: title })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Delete email identity' })).not.toBeInTheDocument();
  expect(screen.queryByText(tag)).not.toBeInTheDocument();
  if (outcome === 'failed') {
    press('Retry');
    expect(dialog).toHaveTextContent('Loading email identity');
    expect(screen.queryByText(tag)).not.toBeInTheDocument();
    await act(() => retry.resolve(initial));
    await waitFor(() => expect(choice(variants[0].label).findTrigger().getElement()).toHaveTextContent('Enabled'));
    expectUnchangedSave();
    press('Cancel');
    expect(screen.getByText(tag)).toBeInTheDocument();
    expect(button(variants[0].title)).toHaveFocus();
  } else {
    press('Cancel');
    expect(await screen.findByRole('link', { name: 'Back to email identities' })).toBeInTheDocument();
    expect(button('Refresh')).toHaveFocus();
  }
  expect(put).not.toHaveBeenCalled();
});

it.each([
  ...variants.map((setting) => ({
    ...setting,
    choiceValue: 'false',
    before: initial,
    after: setting.withValue(false),
    beforeText: 'Enabled',
    afterText: 'Disabled',
  })),
  {
    ...config,
    choiceValue: setName,
    before: { ...initial, ConfigurationSetName: 'previous-set' },
    after: { ...initial, ConfigurationSetName: 'read-back-set' },
    beforeText: 'previous-set',
    afterText: 'read-back-set',
  },
])('returns focus to $title during and after its successful save refresh', async (setting) => {
  const write = hold<unknown>();
  const refreshed = hold<GetEmailIdentityResponse>();
  get
    .mockResolvedValueOnce(setting.before)
    .mockResolvedValueOnce(setting.before)
    .mockReturnValueOnce(refreshed.pending);
  put.mockReturnValueOnce(write.pending);
  open();
  const { dialog, trigger } = await openEditor(setting.title);
  await change(setting.label, setting.choiceValue);
  const primary = save();
  act(() => primary.focus());
  fireEvent.click(primary);
  expect(primary).toHaveFocus();
  expect(put).toHaveBeenCalledOnce();

  await act(() => write.resolve({}));
  await screen.findByText('Refreshing email identity. Showing details from before the save.');
  expect(dialog).not.toBeInTheDocument();
  expect(trigger).toHaveFocus();
  for (const { title } of allSettings) expect(button(title)).toHaveAttribute('aria-disabled', 'true');
  fireEvent.click(trigger);
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Delete email identity' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Send test email' })).not.toBeInTheDocument();
  expect(screen.queryByText('Loading email identity')).not.toBeInTheDocument();
  expect(detailValue(setting.label)).toHaveTextContent(setting.beforeText);
  expect(detailValue(setting.label)).not.toHaveTextContent(setting.afterText);
  expect(flash()).toHaveTextContent(`${setting.label} updated for ${name}.`);

  await act(() => refreshed.resolve(setting.after));
  await waitFor(() => expect(detailValue(setting.label)).toHaveTextContent(setting.afterText));
  expect(
    screen.queryByText('Refreshing email identity. Showing details from before the save.'),
  ).not.toBeInTheDocument();
  expect(button(setting.title)).toBe(trigger);
  expect(trigger).toHaveFocus();
  expect(trigger).not.toHaveAttribute('aria-disabled');
  expect(put).toHaveBeenCalledOnce();
});

it.each(['missing', 'failed', 'unavailable'] as const)(
  'keeps the save result when fresh detail is %s and older reads finish last',
  async (outcome) => {
    const oldDetail = hold<GetEmailIdentityResponse>();
    const oldEditor = hold<GetEmailIdentityResponse>();
    const freshDetail = hold<GetEmailIdentityResponse>();
    get
      .mockResolvedValueOnce(initial)
      .mockReturnValueOnce(oldDetail.pending)
      .mockReturnValueOnce(oldEditor.pending)
      .mockResolvedValueOnce(initial)
      .mockResolvedValueOnce(initial)
      .mockReturnValueOnce(freshDetail.pending);
    const { client } = open();
    await screen.findByText(tag);
    act(() => {
      void client.refetchQueries({ type: 'active' });
    });
    await waitFor(() => expect(get).toHaveBeenCalledTimes(2));
    await openEditor(variants[0].title);
    await waitFor(() => expect(get).toHaveBeenCalledTimes(3));
    press('Cancel');
    press('Refresh');
    await screen.findByText(tag);
    const { trigger } = await openEditor(variants[0].title);
    await change(variants[0].label, 'false');
    press('Save changes');
    await screen.findByText('Refreshing email identity. Showing details from before the save.');
    expect(trigger).toHaveFocus();
    await waitFor(() => expect(flash()).toHaveTextContent(`Feedback forwarding updated for ${name}.`));
    await act(() => freshDetail.reject(refusals[outcome]()));
    if (outcome === 'missing') await screen.findByRole('link', { name: 'Back to email identities' });
    else await screen.findByText('Could not load email identity');
    if (outcome === 'unavailable') {
      expect(button('Refresh')).toBeDisabled();
      expect(document.activeElement?.closest('h1')).toBe(screen.getByRole('heading', { level: 1, name }));
    } else {
      expect(button('Refresh')).toHaveFocus();
    }
    for (const { title } of allSettings) expect(screen.queryByRole('button', { name: title })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete email identity' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Send test email' })).not.toBeInTheDocument();
    expect(screen.queryByText(tag)).not.toBeInTheDocument();

    await act(() => {
      oldDetail.resolve({ ConfigurationSetName: 'Old detail' });
      oldEditor.resolve({ ConfigurationSetName: 'Old editor' });
    });
    expect(get.mock.calls[1]?.[1].aborted).toBe(true);
    expect(get.mock.calls[2]?.[1].aborted).toBe(true);
    expect(screen.queryByText('Old detail')).not.toBeInTheDocument();
    expect(screen.queryByText('Old editor')).not.toBeInTheDocument();
    expect(flash()).toHaveTextContent(`Feedback forwarding updated for ${name}.`);
  },
);

it.each(allSettings)(
  'guards a pending $label write, retains the choice and explains a refusal and a 501',
  async (setting) => {
    const request = hold<unknown>();
    put.mockReturnValueOnce(request.pending).mockRejectedValueOnce({ $metadata: { httpStatusCode: 501 } });
    open();
    const { dialog } = await openEditor(setting.title);
    const desired = setting === config ? setName : 'false';
    await change(setting.label, desired);
    const primary = save();
    act(() => primary.focus());
    fireEvent.click(primary);
    expect(primary).toHaveAttribute('aria-disabled', 'true');
    expect(primary).toHaveFocus();
    fireEvent.click(primary);
    fireEvent.keyDown(primary, { key: 'Escape', code: 'Escape', keyCode: 27 });
    expect(put).toHaveBeenCalledOnce();
    expect(dialog).toBeInTheDocument();

    const reason =
      setting === config ? 'The selected configuration set was removed' : 'The identity change was refused';
    await act(() => request.reject(new NotFoundException({ $metadata: { httpStatusCode: 404 }, message: reason })));
    await within(dialog).findByText(`Could not update ${setting.subject}`);
    expect(dialog).toHaveTextContent(`NotFoundException: ${reason}`);
    expect(choice(setting.label).findTrigger().getElement()).toHaveTextContent(
      setting === config ? setName : 'Disabled',
    );
    expect(flash()).toBeUndefined();
    expect(save()).toBeEnabled();

    press('Save changes');
    await within(dialog).findByText('Not implemented by the emulator');
    expect(dialog).toHaveTextContent(`501 Not Implemented for ${setting.operation}.`);
    expect(save()).toBeDisabled();
    press('Save changes');
    expect(put).toHaveBeenCalledTimes(2);
    press('Cancel');
    expect(button(setting.title)).toHaveAttribute('aria-disabled', 'true');
  },
);

it.each(allSettings.flatMap((setting) => ['Cancel', 'Escape'].map((dismiss) => ({ ...setting, dismiss }))))(
  'dismisses $title via $dismiss and returns focus without writing',
  async ({ title, label, dismiss }) => {
    const fresh = hold<GetEmailIdentityResponse>();
    get.mockResolvedValueOnce(initial).mockReturnValueOnce(fresh.pending);
    open();
    const { dialog, trigger } = await openEditor(title);
    expect(trigger).toBeInTheDocument();
    expect(trigger).toHaveAttribute('aria-disabled', 'true');
    expect(dialog).toHaveTextContent('Loading email identity');
    await act(() => fresh.resolve(initial));
    await change(label, label === config.label ? setName : 'false');
    const cancel = within(dialog).getByRole('button', { name: 'Cancel' });
    if (dismiss === 'Cancel') fireEvent.click(cancel);
    else {
      act(() => cancel.focus());
      fireEvent.keyDown(cancel, { key: 'Escape', code: 'Escape', keyCode: 27 });
    }
    await waitFor(() => expect(trigger).toHaveFocus());
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(put).not.toHaveBeenCalled();
  },
);

it('restores the same trigger when an edit is dismissed before its read finishes', async () => {
  const fresh = hold<GetEmailIdentityResponse>();
  get.mockResolvedValueOnce(initial).mockReturnValueOnce(fresh.pending);
  open();
  const { dialog, trigger } = await openEditor(variants[0].title);
  expect(dialog).toHaveTextContent('Loading email identity');
  press('Cancel');
  expect(trigger).toHaveFocus();
  expect(trigger).toHaveAttribute('aria-disabled', 'true');
  fireEvent.click(trigger);
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  await act(() => fresh.resolve({ ...initial, FeedbackForwardingStatus: false }));
  await waitFor(() => expect(detailValue(variants[0].label)).toHaveTextContent('Disabled'));
  expect(trigger).toHaveFocus();
  expect(trigger).not.toHaveAttribute('aria-disabled');
  expect(put).not.toHaveBeenCalled();
});

it.each(allSettings)('drops an unfinished $label write on target replacement', async (setting) => {
  const request = hold<unknown>();
  put.mockReturnValueOnce(request.pending);
  const { replaceTarget } = open();
  await openEditor(setting.title);
  await change(setting.label, setting === config ? setName : 'false');
  press('Save changes');
  expect(put).toHaveBeenCalledOnce();
  replaceTarget();
  await screen.findByRole('button', { name: setting.title });
  await act(() => request.resolve({}));
  expect(put.mock.lastCall?.[1].aborted).toBe(true);
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(flash()).toHaveTextContent('The target is now Replacement.');
  expect(flash()).not.toHaveTextContent('updated for');
});

it('drops an open editor when the identity name changes', async () => {
  const { changeName } = open();
  await openEditor(variants[0].title);
  await change(variants[0].label, 'false');
  changeName('next.test');
  await screen.findByRole('heading', { name: 'next.test', level: 1 });
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(put).not.toHaveBeenCalled();
});

it('offers no settings writes on the initial loading, missing or failed detail', async () => {
  const first = hold<GetEmailIdentityResponse>();
  get.mockReturnValueOnce(first.pending).mockRejectedValueOnce(refusals.failed());
  open();
  function noActions() {
    for (const { title } of allSettings) expect(screen.queryByRole('button', { name: title })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete email identity' })).not.toBeInTheDocument();
  }
  await screen.findByText('Loading email identity');
  noActions();
  await act(() => first.reject(refusals.missing()));
  await screen.findByRole('link', { name: 'Back to email identities' });
  noActions();
  press('Refresh');
  await screen.findByText('Could not load email identity');
  noActions();
});
