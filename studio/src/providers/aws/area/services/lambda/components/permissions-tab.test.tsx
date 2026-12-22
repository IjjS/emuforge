import Flashbar from '@cloudscape-design/components/flashbar';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useRef, useState } from 'react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { RequestError, type RequestFailure, UNREADABLE_ANSWER } from '../../../../../../lib/aws/request';
import { AreaRootContext } from '../../../area-root';
import { PageFlashContext, type FlashResult } from '../../../components/page-flash';
import {
  addFunctionPermission,
  readFunctionPolicy,
  removeFunctionPermission,
  type FunctionPolicy,
} from '../policy-api';
import { useFunctionPolicy } from '../policy-queries';
import { PermissionsTab } from './permissions-tab';

vi.mock('../policy-api', async (original) => ({
  ...(await original<typeof import('../policy-api')>()),
  readFunctionPolicy: vi.fn(),
  addFunctionPermission: vi.fn(),
  removeFunctionPermission: vi.fn(),
}));

const read = vi.mocked(readFunctionPolicy);
const add = vi.mocked(addFunctionPermission);
const remove = vi.mocked(removeFunctionPermission);
const endpoint = 'http://127.0.0.1:8319';
const name = 'orders';
const empty = 'This function has no resource-based policy.';
const resource = 'arn:aws:lambda:us-east-1:000000000000:function:orders';
const statement = {
  Sid: 'Invoke',
  Effect: 'Allow',
  Principal: '*',
  Action: 'lambda:InvokeFunction',
  Resource: resource,
};
const existing = (revisionId: string, ...statements: (typeof statement)[]): FunctionPolicy => ({
  kind: 'present',
  revisionId,
  statements,
});

beforeEach(() => {
  vi.resetAllMocks();
  read.mockResolvedValue({ kind: 'absent' });
  add.mockResolvedValue(undefined);
  remove.mockResolvedValue(undefined);
});

afterEach(() => vi.unstubAllGlobals());

function Page() {
  const root = useRef<HTMLDivElement>(null);
  const [messages, show] = useState<FlashResult>();
  return (
    <AreaRootContext.Provider value={root}>
      <PageFlashContext.Provider value={{ show, handOver: () => undefined }}>
        <div ref={root}>
          <Flashbar items={messages ?? []} />
          <Policy />
        </div>
      </PageFlashContext.Provider>
    </AreaRootContext.Provider>
  );
}

function Policy() {
  const policy = useFunctionPolicy({ endpoint, name, active: true, ready: true, scope: 'test', verified: true });
  return <PermissionsTab name={name} connection={{ engineOrigin: endpoint, result: undefined }} policy={policy} />;
}

function open() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <Page />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const button = (name: string) => screen.getByRole('button', { name });

async function openAdd() {
  fireEvent.click(button('Add permission'));
  return screen.findByRole('dialog', { name: 'Add permission' });
}

async function openRemove(id: string) {
  fireEvent.click(button(`Remove permission ${id}`));
  return screen.findByRole('dialog', { name: 'Remove permission' });
}

const textbox = (dialog: HTMLElement, name: string) => within(dialog).getByRole('textbox', { name });

function setText(dialog: HTMLElement, name: string, value: string) {
  fireEvent.change(textbox(dialog, name), { target: { value } });
}

function select(dialog: HTMLElement, label: string) {
  const field = createWrapper(dialog)
    .findAllFormFields()
    .find((field) => field.findLabel()?.getElement().textContent === label);
  const select = field?.findControl()?.findSelect();
  if (!select) throw new Error(`Expected a Select for ${label}.`);
  return select;
}

function choose(dialog: HTMLElement, label: string, value: string) {
  const choice = select(dialog, label);
  choice.openDropdown();
  choice.selectOptionByValue(value);
}

function pressEscape(dialog: HTMLElement) {
  const close = within(dialog).getByRole('button', { name: 'Close' });
  close.focus();
  fireEvent.keyDown(close, { key: 'Escape', code: 'Escape', keyCode: 27 });
}

function modalButton(dialog: HTMLElement, name: string) {
  return within(dialog).getByRole('button', { name });
}

function fillRequired(dialog: HTMLElement, id = 'local', principal = 'events.amazonaws.com') {
  setText(dialog, 'Statement ID', id);
  setText(dialog, 'Principal', principal);
}

function requestError(failure: RequestFailure) {
  return new RequestError(failure);
}

function hold<T>() {
  let resolve!: (result: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

it('distinguishes loading, unreadable policy, failed read and verified absence', async () => {
  const waiting = hold<FunctionPolicy>();
  read.mockReturnValueOnce(waiting.promise);
  open();
  await screen.findByText('Loading policy');
  expect(button('Add permission')).toBeDisabled();
  await act(async () => waiting.resolve({ kind: 'absent' }));
  await screen.findByText(empty);
  expect(button('Add permission')).toBeEnabled();
  read.mockRejectedValueOnce(requestError({ kind: 'other', operation: 'GetPolicy', code: UNREADABLE_ANSWER }));
  fireEvent.click(button('Refresh policy'));
  await screen.findByText('Studio could not read the policy document.');
  expect(button('Add permission')).toBeDisabled();
  read.mockRejectedValueOnce(
    requestError({ kind: 'other', operation: 'GetPolicy', code: 'BadRequest', message: 'Policy read refused.' }),
  );
  fireEvent.click(button('Retry'));
  await screen.findByText('Could not load policy.');
  expect(screen.getByText('Policy read refused.', { exact: false })).toBeInTheDocument();
  expect(button('Add permission')).toBeDisabled();
  fireEvent.click(button('Retry'));
  await screen.findByText(empty);
  expect(button('Add permission')).toBeEnabled();
  expect(add).not.toHaveBeenCalled();
});

it('shows all statement values and condition entries as text', async () => {
  const root = 'arn:aws:iam::000000000001:root';
  const sourceArn = 'arn:aws:events:us-east-1:000000000001:rule/orders-*';
  const writeText = vi.fn<(text: string) => Promise<void>>(() => Promise.resolve());
  vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
  const markup = '<img src="https://example.com/condition">';
  read.mockResolvedValue({
    kind: 'present',
    revisionId: 'external-revision',
    statements: [
      { ...statement, Sid: 'account', Principal: { AWS: root } },
      {
        ...statement,
        Sid: 'service',
        Principal: { Service: ['events.amazonaws.com', 's3.amazonaws.com'] },
        Condition: {
          ArnLike: { 'AWS:SourceArn': sourceArn },
          StringEquals: { 'AWS:SourceAccount': '000000000001', 'aws:PrincipalOrgID': markup },
          Bool: { 'lambda:InvokedViaFunctionUrl': 'false' },
        },
      },
      { ...statement, Sid: 'all', Effect: 'Deny' },
    ],
  });
  open();
  await screen.findByRole('heading', { name: 'account' });
  const cards = createWrapper().findAllContainers();
  const account = cards.find((card) => card.findHeader()?.getElement().textContent?.includes('account'))?.getElement();
  const service = cards.find((card) => card.findHeader()?.getElement().textContent?.includes('service'))?.getElement();
  const wildcard = cards.find((card) => card.findHeader()?.getElement().textContent?.includes('all'))?.getElement();
  expect(account).toHaveTextContent(`AWS${root}`);
  expect(account).toHaveTextContent(resource);
  expect(account).toHaveTextContent('lambda:InvokeFunction');
  expect(account).toHaveTextContent('None');
  for (const value of [
    'Service',
    'events.amazonaws.com',
    's3.amazonaws.com',
    'StringEquals',
    'AWS:SourceAccount',
    '000000000001',
    'aws:PrincipalOrgID',
    markup,
    'Bool',
    'lambda:InvokedViaFunctionUrl',
    'false',
  ]) {
    expect(service).toHaveTextContent(value);
  }
  expect(service?.querySelector('img')).toBeNull();
  expect(service).toHaveTextContent(sourceArn);
  expect(screen.queryByRole('button', { name: 'Copy AWS:SourceAccount' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Copy lambda:InvokedViaFunctionUrl' })).toBeNull();
  fireEvent.click(button('Copy AWS:SourceArn'));
  expect(await screen.findByText('AWS:SourceArn copied')).toBeInTheDocument();
  expect(writeText).toHaveBeenCalledExactlyOnceWith(sourceArn);
  expect(wildcard).toHaveTextContent('Deny');
  expect(wildcard).toHaveTextContent('Principal*');
});

it('opens with defaults, constraints, guidance and described options, then returns focus on Cancel and Escape', async () => {
  open();
  await screen.findByText(empty);
  const opener = button('Add permission');
  opener.focus();
  const dialog = await openAdd();
  expect(textbox(dialog, 'Statement ID')).toHaveValue('');
  expect(textbox(dialog, 'Principal')).toHaveValue('');
  expect(textbox(dialog, 'Action')).toHaveValue('lambda:InvokeFunction');
  expect(within(dialog).getByText('Enter an account ID, IAM ARN, service principal or *.')).toBeInTheDocument();
  expect(within(dialog).getByText('Enter an ARN or ARN pattern.')).toBeInTheDocument();
  expect(within(dialog).getByText('Conditions (optional)')).toBeInTheDocument();
  for (const [label, descriptions] of [
    ['Function URL auth type', ['Require the URL auth type to be NONE.', 'Require the URL auth type to be AWS_IAM.']],
    [
      'Invoked via function URL',
      ['Require invocation through a function URL.', 'Require invocation without a function URL.'],
    ],
  ] as const) {
    const choice = select(dialog, label);
    expect(choice.findTrigger().getElement()).toHaveTextContent('No condition');
    choice.openDropdown();
    for (const description of ['Leave this condition out.', ...descriptions]) {
      expect(within(dialog).getByText(description)).toBeInTheDocument();
    }
    choice.selectOptionByValue('omit');
  }
  fireEvent.click(modalButton(dialog, 'Cancel'));
  await waitFor(() => expect(opener).toHaveFocus());
  pressEscape(await openAdd());
  await waitFor(() => expect(opener).toHaveFocus());
  expect(add).not.toHaveBeenCalled();
});

it('validates required values and each constraint, and accepts both valid length boundaries', async () => {
  open();
  await screen.findByText(empty);
  const dialog = await openAdd();
  const submit = modalButton(dialog, 'Add permission');
  setText(dialog, 'Action', '');
  fireEvent.click(submit);
  for (const message of ['Enter a statement ID.', 'Enter a principal.', 'Enter an action.']) {
    expect(within(dialog).getByText(message)).toBeInTheDocument();
  }
  fillRequired(dialog);
  setText(dialog, 'Action', 'lambda:GetFunction');
  const constraints = [
    [
      'Statement ID',
      '1 to 100 characters. Use English letters, digits, hyphens or underscores.',
      ['bad.id', 'i'.repeat(101)],
    ],
    ['Source account', 'Use exactly 12 digits.', ['00000000001', '0000000000001', 'abc000000001']],
    [
      'Event source token',
      '1 to 256 characters. Use English letters, digits, periods, hyphens or underscores.',
      ['bad/token', 't'.repeat(257)],
    ],
    [
      'Principal organization ID',
      '12 to 34 characters. Start with o- followed by 10 to 32 lowercase English letters or digits.',
      ['o-short', `o-${'0'.repeat(33)}`, 'o-ABCDEFGHIJ'],
    ],
  ] as const;
  for (const [label, constraint, invalid] of constraints) {
    expect(within(dialog).getByText(constraint)).toBeInTheDocument();
    for (const value of invalid) {
      setText(dialog, label, value);
      fireEvent.click(submit);
      expect(within(dialog).getAllByText(constraint)).toHaveLength(2);
      expect(add).not.toHaveBeenCalled();
    }
    setText(dialog, label, label === 'Statement ID' ? 'x' : '');
  }
  for (const [id, token, org] of [
    ['x', 't', 'o-0123456789'],
    [`a-_${'i'.repeat(97)}`, `.-_${'t'.repeat(253)}`, `o-${'0'.repeat(32)}`],
  ] as const) {
    const active = screen.queryByRole('dialog') ?? (await openAdd());
    fillRequired(active, id);
    setText(active, 'Source account', '000000000001');
    setText(active, 'Event source token', token);
    setText(active, 'Principal organization ID', org);
    fireEvent.click(modalButton(active, 'Add permission'));
    await screen.findByText(`Added statement ${id}.`);
    await waitFor(() => expect(button('Add permission')).toBeEnabled());
    expect(add).toHaveBeenLastCalledWith(
      endpoint,
      name,
      expect.objectContaining({
        StatementId: id,
        SourceAccount: '000000000001',
        EventSourceToken: token,
        PrincipalOrgID: org,
      }),
      undefined,
      expect.any(AbortSignal),
    );
  }
});

it('submits exactly supplied optional text and independently chosen URL values', async () => {
  open();
  await screen.findByText(empty);
  const required = { StatementId: 'local', Principal: 'events.amazonaws.com', Action: 'lambda:InvokeFunction' };
  const text = [
    ['Source ARN', 'SourceArn', 'arn:aws:events:us-east-1:000000000001:rule/orders-*'],
    ['Source account', 'SourceAccount', '000000000001'],
    ['Event source token', 'EventSourceToken', 'token.1-a_b'],
    ['Principal organization ID', 'PrincipalOrgID', 'o-0123456789'],
  ] as const;
  async function submit(configure: (dialog: HTMLElement) => void, fields: object) {
    const count = add.mock.calls.length;
    const dialog = await openAdd();
    fillRequired(dialog);
    configure(dialog);
    fireEvent.click(modalButton(dialog, 'Add permission'));
    await waitFor(() => expect(add).toHaveBeenCalledTimes(count + 1));
    expect(add).toHaveBeenLastCalledWith(
      endpoint,
      name,
      { ...required, ...fields },
      undefined,
      expect.any(AbortSignal),
    );
    await waitFor(() => expect(button('Add permission')).toBeEnabled());
  }
  await submit(() => undefined, {});
  for (const [label, key, value] of text) {
    await submit((dialog) => setText(dialog, label, value), { [key]: value });
  }
  await submit(
    (dialog) => {
      for (const [label, , value] of text) setText(dialog, label, value);
      setText(dialog, 'Action', 'lambda:GetFunction');
      choose(dialog, 'Function URL auth type', 'AWS_IAM');
      choose(dialog, 'Invoked via function URL', 'false');
    },
    {
      ...Object.fromEntries(text.map(([, key, value]) => [key, value])),
      Action: 'lambda:GetFunction',
      FunctionUrlAuthType: 'AWS_IAM',
      InvokedViaFunctionUrl: false,
    },
  );
  await submit(
    (dialog) => {
      choose(dialog, 'Function URL auth type', 'NONE');
      choose(dialog, 'Invoked via function URL', 'true');
      choose(dialog, 'Invoked via function URL', 'omit');
    },
    { FunctionUrlAuthType: 'NONE' },
  );
  await submit(
    (dialog) => {
      choose(dialog, 'Function URL auth type', 'AWS_IAM');
      choose(dialog, 'Invoked via function URL', 'true');
      choose(dialog, 'Function URL auth type', 'omit');
    },
    { InvokedViaFunctionUrl: true },
  );
});

it('confirms a case-distinct removal, keeps focus while pending, and sends each successful write once', async () => {
  read.mockResolvedValue(existing('rev-1', statement, { ...statement, Sid: 'invoke' }));
  open();
  await screen.findByRole('heading', { name: 'invoke' });
  let dialog = await openRemove('invoke');
  expect(dialog).toHaveTextContent('Remove statement invoke from the resource-based policy of orders?');
  fireEvent.click(modalButton(dialog, 'Cancel'));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  dialog = await openRemove('Invoke');
  expect(dialog).toHaveTextContent('Remove statement Invoke from the resource-based policy of orders?');
  pressEscape(dialog);
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(remove).not.toHaveBeenCalled();

  const removing = hold<undefined>();
  remove.mockReturnValueOnce(removing.promise);
  dialog = await openRemove('invoke');
  const confirm = modalButton(dialog, 'Remove permission');
  confirm.focus();
  fireEvent.click(confirm);
  await waitFor(() => expect(confirm).toHaveAttribute('aria-disabled', 'true'));
  expect(confirm).toHaveFocus();
  fireEvent.click(confirm);
  expect(remove).toHaveBeenCalledExactlyOnceWith(endpoint, name, 'invoke', 'rev-1', expect.any(AbortSignal));
  read.mockResolvedValue(existing('rev-2', statement));
  await act(async () => removing.resolve(undefined));
  await screen.findByText('Removed statement invoke.');
  await waitFor(() => expect(button('Add permission')).toBeEnabled());

  const adding = hold<undefined>();
  add.mockReturnValueOnce(adding.promise);
  dialog = await openAdd();
  fillRequired(dialog, 'again');
  const submit = modalButton(dialog, 'Add permission');
  submit.focus();
  fireEvent.click(submit);
  await waitFor(() => expect(submit).toHaveAttribute('aria-disabled', 'true'));
  expect(submit).toHaveFocus();
  fireEvent.click(submit);
  expect(add).toHaveBeenCalledTimes(1);
  await act(async () => adding.resolve(undefined));
  await screen.findByText('Added statement again.');
  expect(screen.queryByRole('dialog')).toBeNull();
});

it.each(['Cancel', 'Close', 'Escape'])(
  'keeps a refused add editable, including after %s and a refresh',
  async (dismiss) => {
    read.mockResolvedValue(existing('old-rev', statement));
    add.mockRejectedValueOnce(
      requestError({
        kind: 'other',
        operation: 'AddPermission',
        code: 'PreconditionFailedException',
        message: 'Required a newer revision.',
      }),
    );
    open();
    await screen.findByRole('heading', { name: 'Invoke' });
    const dialog = await openAdd();
    fillRequired(dialog, 'retained');
    setText(dialog, 'Source account', '000000000001');
    choose(dialog, 'Invoked via function URL', 'false');
    fireEvent.click(modalButton(dialog, 'Add permission'));
    await within(dialog).findByText('Could not add permission.');
    expect(within(dialog).getByText('PreconditionFailedException')).toBeInTheDocument();
    expect(dialog).toHaveTextContent('Required a newer revision.');
    expect(textbox(dialog, 'Principal')).toBeEnabled();
    expect(screen.queryByText('Added statement retained.')).toBeNull();
    setText(dialog, 'Principal', '*');
    if (dismiss === 'Escape') pressEscape(dialog);
    else fireEvent.click(modalButton(dialog, dismiss));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(button('Add permission')).toBeDisabled();
    read.mockResolvedValue(existing('fresh-rev', { ...statement, Sid: 'external' }));
    fireEvent.click(button('Refresh policy'));
    await screen.findByRole('heading', { name: 'external' });
    const reopened = await openAdd();
    expect(textbox(reopened, 'Statement ID')).toHaveValue('retained');
    expect(textbox(reopened, 'Principal')).toHaveValue('*');
    expect(textbox(reopened, 'Source account')).toHaveValue('000000000001');
    expect(select(reopened, 'Invoked via function URL').findTrigger().getElement()).toHaveTextContent('False');
    expect(add).toHaveBeenCalledTimes(1);
    fireEvent.click(modalButton(reopened, 'Add permission'));
    await screen.findByText('Added statement retained.');
    expect(add).toHaveBeenLastCalledWith(
      endpoint,
      name,
      {
        StatementId: 'retained',
        Principal: '*',
        Action: 'lambda:InvokeFunction',
        SourceAccount: '000000000001',
        InvokedViaFunctionUrl: false,
      },
      'fresh-rev',
      expect.any(AbortSignal),
    );
    await waitFor(() => expect(button('Add permission')).toBeEnabled());
    const cleared = await openAdd();
    expect(textbox(cleared, 'Statement ID')).toHaveValue('');
  },
);

it.each([
  ['ResourceConflictException', 'The statement ID is already in use.'],
  ['InvalidParameterValueException', 'The principal was refused.'],
])('reports add refusal %s while preserving the draft', async (code, message) => {
  add.mockRejectedValue(requestError({ kind: 'other', operation: 'AddPermission', code, message }));
  open();
  await screen.findByText(empty);
  const dialog = await openAdd();
  fillRequired(dialog);
  const submit = modalButton(dialog, 'Add permission');
  fireEvent.click(submit);
  const notice = await within(dialog).findByRole('group', { name: 'Could not add permission.' });
  expect(notice).toHaveFocus();
  expect(notice).toHaveTextContent(code);
  expect(notice).toHaveTextContent(message);
  submit.focus();
  fireEvent.click(submit);
  await waitFor(() => expect(notice).toHaveFocus());
  expect(add).toHaveBeenCalledTimes(2);
  expect(textbox(dialog, 'Principal')).toHaveValue('events.amazonaws.com');
  expect(textbox(dialog, 'Principal')).toBeEnabled();
  expect(screen.queryByText('Added statement local.')).toBeNull();
});

it.each([
  ['ResourceNotFoundException', 'No such statement.'],
  ['PreconditionFailedException', 'The displayed revision is stale.'],
])('reports removal refusal %s and requires a new confirmation', async (code, message) => {
  read.mockResolvedValue(existing('rev-1', statement));
  remove.mockRejectedValueOnce(requestError({ kind: 'other', operation: 'RemovePermission', code, message }));
  open();
  await screen.findByRole('heading', { name: 'Invoke' });
  const dialog = await openRemove('Invoke');
  fireEvent.click(modalButton(dialog, 'Remove permission'));
  const notice = await within(dialog).findByRole('group', { name: 'Could not remove permission.' });
  expect(notice).toHaveFocus();
  expect(notice).toHaveTextContent(code);
  expect(notice).toHaveTextContent(message);
  expect(modalButton(dialog, 'Remove permission')).toBeDisabled();
  expect(screen.queryByText('Removed statement Invoke.')).toBeNull();
  fireEvent.click(modalButton(dialog, 'Cancel'));
  read.mockResolvedValue(existing('rev-2', { ...statement, Sid: 'other' }));
  fireEvent.click(button('Refresh policy'));
  await screen.findByRole('heading', { name: 'other' });
  expect(remove).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole('dialog')).toBeNull();
  const current = await openRemove('other');
  fireEvent.click(modalButton(current, 'Remove permission'));
  await screen.findByText('Removed statement other.');
  expect(remove).toHaveBeenLastCalledWith(endpoint, name, 'other', 'rev-2', expect.any(AbortSignal));
});

it.each(['GetPolicy', 'GetFunction'])(
  'names an unsupported %s and keeps policy actions visible and disabled',
  async (operation) => {
    read.mockRejectedValue(requestError({ kind: 'not-implemented', operation }));
    open();
    await screen.findByText('Not implemented by the emulator');
    expect(screen.getByText(new RegExp(operation))).toBeInTheDocument();
    expect(button('Refresh policy')).toBeDisabled();
    expect(button('Add permission')).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
  },
);

it.each(['AddPermission', 'RemovePermission'])(
  'names an unsupported write %s and disables only the affected write',
  async (operation) => {
    read.mockResolvedValue(existing('rev-1', statement));
    const adding = operation === 'AddPermission';
    (adding ? add : remove).mockRejectedValue(requestError({ kind: 'not-implemented', operation }));
    open();
    await screen.findByRole('heading', { name: 'Invoke' });
    const dialog = adding ? await openAdd() : await openRemove('Invoke');
    const action = adding ? 'Add permission' : 'Remove permission';
    if (adding) fillRequired(dialog);
    fireEvent.click(modalButton(dialog, action));
    await within(dialog).findByText('Not implemented by the emulator');
    expect(dialog).toHaveTextContent(operation);
    expect(modalButton(dialog, action)).toBeDisabled();
    fireEvent.click(modalButton(dialog, 'Cancel'));
    expect(button(adding ? 'Add permission' : 'Remove permission Invoke')).toBeDisabled();
    expect(button(adding ? 'Remove permission Invoke' : 'Add permission')).toBeEnabled();
    expect(button('Refresh policy')).toBeEnabled();
  },
);

it.each([
  [
    { kind: 'access-denied', operation: 'AddPermission', message: 'Session denied permission to change this policy.' },
    /Session denied permission/,
  ],
  [{ kind: 'engine-did-not-answer', operation: 'AddPermission' }, /The EmuForge engine at .* did not answer/],
  [
    { kind: 'emulator-did-not-answer', operation: 'AddPermission', message: 'Reconnect the local emulator.' },
    /The emulator did not answer/,
  ],
] satisfies [RequestFailure, RegExp][])('shows the area failure and recovery for %j', async (failure, text) => {
  add.mockRejectedValue(requestError(failure));
  open();
  await screen.findByText(empty);
  const dialog = await openAdd();
  fillRequired(dialog);
  fireEvent.click(modalButton(dialog, 'Add permission'));
  await within(dialog).findByText('Could not add permission.');
  expect(dialog).toHaveTextContent(text);
  if (failure.kind !== 'access-denied') {
    expect(within(dialog).getByRole('link', { name: 'Connection status' })).toBeInTheDocument();
  }
  expect(textbox(dialog, 'Statement ID')).toHaveValue('local');
  expect(screen.queryByText('Added statement local.')).toBeNull();
});
