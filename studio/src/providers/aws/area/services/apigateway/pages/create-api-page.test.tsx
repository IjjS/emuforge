import { APIGatewayClient, CreateRestApiCommand, GetRestApisCommand } from '@aws-sdk/client-api-gateway';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useRef } from 'react';
import { MemoryRouter, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AreaRootContext } from '../../../area-root';
import { AreaFlash } from '../../../components/area-flash';
import { PageFlashContext, type PageFlash } from '../../../components/page-flash';
import { apisPath, createApiPath, restApiPath, v2ApiPath } from '../format';
import { SCREENS } from '../screens/create-api';

const endpoint = 'http://127.0.0.1:9684';
const handOver = vi.fn<PageFlash['handOver']>();
const sent = vi.fn<(path: string) => void>();
const answers = new Map<string, () => Response | Promise<Response>>();

beforeEach(() => {
  sent.mockClear();
  handOver.mockClear();
  answers.clear();
  vi.stubGlobal('fetch', (input: Request | string) => {
    const { pathname } = new URL(input instanceof Request ? input.url : input);
    if (pathname === '/__emuforge/session') return Promise.resolve(Response.json({ token: 'test-session' }));
    sent(pathname);
    return Promise.resolve(answers.get(pathname)?.() ?? Response.json({}));
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function FormArea() {
  const root = useRef<HTMLDivElement>(null);
  const { pathname } = useLocation();
  const Page = SCREENS.find((entry) => entry.paths.includes(pathname))?.Page;
  return (
    <div ref={root}>
      <AreaRootContext.Provider value={root}>
        <PageFlashContext.Provider value={{ handOver, show: vi.fn() }}>
          {Page ? <Page connection={{ result: undefined, engineOrigin: endpoint }} params={{}} /> : <p>{pathname}</p>}
        </PageFlashContext.Provider>
      </AreaRootContext.Provider>
    </div>
  );
}

function openForm() {
  const { container } = render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={[createApiPath]}>
        <FormArea />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return createWrapper(container);
}

type FormWrapper = ReturnType<typeof openForm>;

function chooseKind(form: FormWrapper, kind: 'REST' | 'HTTP') {
  const option = form.findTiles()?.findInputByValue(kind);
  expect(option).toBeTruthy();
  act(() => option?.click());
}

function enterName(form: FormWrapper, name: string) {
  const input = form.findInput();
  expect(input).toBeTruthy();
  act(() => input?.setInputValue(name));
}

function submit() {
  fireEvent.click(screen.getByRole('button', { name: 'Create API' }));
}

async function findAlert(form: FormWrapper) {
  return waitFor(
    () => {
      const alert = form.findAlert()?.getElement();
      expect(alert).toBeVisible();
      return alert;
    },
    { mutationObserverOptions: { childList: true, subtree: true, characterData: true } },
  );
}

function findFlashes() {
  const call = handOver.mock.calls[0];
  if (!call) return null;
  const [path, result] = call;
  const { container } = render(
    <AreaFlash
      result={{ id: 1, visit: 1, path, items: result.map((item, index) => ({ key: String(index), item })) }}
      onDismiss={vi.fn()}
      onAnnounce={vi.fn()}
    />,
  );
  return createWrapper(container).findFlashbar();
}

function formField(form: FormWrapper, label: string) {
  return form.findAllFormFields().find((field) => field.findLabel()?.getElement().textContent === label);
}

it('asks for the kind first, shows described choices and omits the stage when No stage is chosen', async () => {
  answers.set('/v2/apis', () => Response.json({ apiId: 'http-id', name: 'Local' }));
  const form = openForm();
  expect(form.findInput()).toBeNull();
  expect(form.findRadioGroup()).toBeNull();
  expect(formField(form, 'Kind of API')?.findLabel()?.getElement()).toHaveTextContent('Kind of API');
  const kinds = form.findTiles();
  expect(kinds?.findItemByValue('REST')?.getElement()).toHaveTextContent(
    'Resources and methods, with a Lambda function',
  );
  expect(kinds?.findItemByValue('HTTP')?.getElement()).toHaveTextContent(
    'Routes with a Lambda function or an HTTP endpoint',
  );

  chooseKind(form, 'REST');
  expect(formField(form, 'Name')?.findConstraint()?.getElement()).toHaveTextContent('1 to 512 characters.');
  expect(formField(form, 'Endpoint type')?.findLabel()?.getElement()).toHaveTextContent('Endpoint type');
  const endpointTypes = form.findRadioGroup()?.findButtons();
  expect(endpointTypes?.map((option) => option.findDescription()?.getElement().textContent)).toEqual([
    "The API's own default when none is given.",
    'Meant for callers in the same Region.',
    'Meant to be reached from inside a VPC.',
  ]);

  chooseKind(form, 'HTTP');
  expect(formField(form, 'Name')?.findConstraint()?.getElement()).toHaveTextContent('1 to 128 characters.');
  expect(formField(form, '$default stage')?.findLabel()?.getElement()).toHaveTextContent('$default stage');
  const stageChoice = form.findRadioGroup();
  const [createStage, skipStage] = stageChoice?.findButtons() ?? [];
  expect(createStage?.findLabel().getElement()).toHaveTextContent('Create the $default stage');
  expect(createStage?.findDescription()?.getElement()).toHaveTextContent('with auto-deploy on');
  expect(skipStage?.findLabel().getElement()).toHaveTextContent('No stage');
  expect(skipStage?.findDescription()?.getElement()).toHaveTextContent('No stage is created');
  expect(stageChoice?.findInputByValue('create')?.getElement()).toBeChecked();
  act(() => stageChoice?.findInputByValue('skip')?.click());
  expect(stageChoice?.findInputByValue('skip')?.getElement()).toBeChecked();

  enterName(form, 'Local');
  submit();
  await waitFor(() => expect(handOver).toHaveBeenCalledTimes(1));
  expect(sent.mock.calls).toEqual([['/v2/apis']]);
});

it.each([
  ['REST', '/restapis', { id: 'rest-id', name: 'Local' }, restApiPath('rest-id')],
  ['HTTP', '/v2/apis', { apiId: 'http-id', name: 'Local' }, v2ApiPath('http-id')],
] as const)('hands a created %s API and its result to its detail page', async (kind, command, body, path) => {
  answers.set(command, () => Response.json(body));
  const form = openForm();
  chooseKind(form, kind);
  enterName(form, 'Local');
  submit();
  await waitFor(() => expect(handOver).toHaveBeenCalledTimes(1));
  expect(handOver.mock.calls[0]?.[0]).toBe(path);
  expect(findFlashes()?.findItemsByType('success')[0]?.findContent()?.getElement()).toHaveTextContent(
    'API Local created.',
  );
});

it.each([
  {
    status: 400,
    code: 'BadRequestException',
    reason: 'CreateStage failed. BadRequestException: Stage refused',
  },
  {
    status: 501,
    code: 'NotImplementedException',
    reason: 'Not implemented by the emulator. The emulator answered 501 Not Implemented for CreateStage. Stage refused',
  },
])('hands over the created HTTP API with the reason for a $status stage refusal', async ({ status, code, reason }) => {
  answers.set('/v2/apis', () => Response.json({ apiId: 'http-id', name: 'Local' }));
  answers.set('/v2/apis/http-id/stages', () =>
    Response.json({ message: 'Stage refused' }, { status, headers: { 'x-amzn-errortype': code } }),
  );
  const form = openForm();
  chooseKind(form, 'HTTP');
  enterName(form, 'Local');
  submit();
  await waitFor(() => expect(handOver).toHaveBeenCalledTimes(1));
  expect(handOver.mock.calls[0]?.[0]).toBe(v2ApiPath('http-id'));
  const flashes = findFlashes();
  expect(flashes?.findItems()).toHaveLength(2);
  expect(flashes?.findItemsByType('success')[0]?.findContent()?.getElement()).toHaveTextContent('API Local created.');
  expect(flashes?.findItemsByType('warning')[0]?.findContent()?.getElement()).toHaveTextContent(
    `API Local created, but stage $default was not: ${reason}`,
  );
});

describeCreateFailures('REST', '/restapis', 'CreateRestApi');
describeCreateFailures('HTTP', '/v2/apis', 'CreateApi');

function describeCreateFailures(kind: 'REST' | 'HTTP', command: string, operation: string) {
  it.each([
    {
      status: 501,
      code: 'NotImplementedException',
      message: 'Unimplemented',
      title: 'Not implemented by the emulator',
    },
    { status: 403, code: 'AccessDeniedException', message: 'Denied by the engine', title: 'Access denied' },
    {
      status: 503,
      code: 'EmulatorUnavailable',
      message: 'The emulator is offline',
      title: 'The emulator did not answer',
    },
    { status: 400, code: 'BadRequestException', message: 'A different refusal', title: `${operation} failed` },
  ])('keeps the %s request refusal on the form', async ({ status, code, message, title }) => {
    answers.set(command, () => Response.json({ message }, { status, headers: { 'x-amzn-errortype': code } }));
    const form = openForm();
    chooseKind(form, kind);
    enterName(form, 'Local');
    submit();
    const alert = await findAlert(form);
    expect(alert).toHaveTextContent(title);
    expect(alert).toHaveTextContent(operation);
    if (status !== 501) expect(alert).toHaveTextContent(message);
    expect(form.findInput()?.getInputValue()).toBe('Local');
    expect(screen.getByRole('button', { name: 'Create API' }).hasAttribute('disabled')).toBe(status === 501);
    expect(handOver).not.toHaveBeenCalled();
  });

  it(`shows when the engine cannot answer ${operation}`, async () => {
    answers.set(command, () => Promise.reject(new TypeError('failed to fetch')));
    const form = openForm();
    chooseKind(form, kind);
    enterName(form, 'Local');
    submit();
    const alert = await findAlert(form);
    expect(alert).toHaveTextContent(`The EmuForge engine at ${endpoint} did not answer`);
    expect(alert).toHaveTextContent(operation);
    expect(form.findInput()?.getInputValue()).toBe('Local');
    expect(handOver).not.toHaveBeenCalled();
  });
}

it('leaves for APIs when Cancel is pressed on the unchanged form', () => {
  openForm();
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(screen.getByText(apisPath)).toBeVisible();
});

it('confirms Cancel on a changed form and keeps entries until Discard', async () => {
  const form = openForm();
  chooseKind(form, 'REST');
  enterName(form, 'Local');
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  await waitFor(() =>
    expect(form.findModal()?.findHeader().getElement()).toHaveTextContent('Discard what you entered?'),
  );
  const keep = form.findModal()?.findFooter()?.findAllButtons()[0];
  expect(keep?.getElement()).toHaveTextContent('Keep editing');
  act(() => keep?.click());
  await waitFor(() => expect(form.findModal()).toBeNull());
  expect(form.findInput()?.getInputValue()).toBe('Local');
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  await waitFor(() => expect(form.findModal()).not.toBeNull());
  const discard = form.findModal()?.findFooter()?.findAllButtons()[1];
  expect(discard?.getElement()).toHaveTextContent('Discard');
  act(() => discard?.click());
  expect(await screen.findByText(apisPath)).toBeVisible();
  expect(sent).not.toHaveBeenCalled();
});

it('disables Create API while the request is sending', async () => {
  let resolve!: (response: Response) => void;
  const pending = new Promise<Response>((done) => {
    resolve = done;
  });
  answers.set('/restapis', () => pending);
  const form = openForm();
  chooseKind(form, 'REST');
  enterName(form, 'Local');
  submit();
  await waitFor(() => expect(sent).toHaveBeenCalledTimes(1));
  const button = screen.getByRole('button', { name: 'Create API' });
  expect(button).toHaveAttribute('aria-disabled', 'true');
  fireEvent.click(button);
  resolve(Response.json({ id: 'rest-id', name: 'Local' }));
  await waitFor(() => expect(handOver).toHaveBeenCalledTimes(1));
  expect(sent).toHaveBeenCalledTimes(1);
});

const original = { id: 'original', name: 'Orders', description: 'Order methods' };
const second = { id: 'later', name: 'Later API' };

function copyForm() {
  const form = openForm();
  const user = userEvent.setup();
  const copyField = () => formField(form, 'Copy from');
  const openCopy = async () => {
    const field = copyField();
    const select = field && createWrapper(field.getElement()).findSelect();
    if (!select) throw new Error('Missing Copy from');
    await user.click(select.findTrigger().getElement());
    return select;
  };
  return {
    chooseKind: (kind: 'REST' | 'HTTP') => chooseKind(form, kind),
    copyField,
    openCopy,
    alert: () => findAlert(form),
    submit: () => {
      enterName(form, 'New API');
      submit();
    },
    user,
  };
}

it('offers Nothing and pages of REST APIs with their IDs and descriptions, read again on opening', async () => {
  const send = vi
    .spyOn(APIGatewayClient.prototype, 'send')
    .mockResolvedValueOnce({ items: [original], position: 'page-2' } as never)
    .mockResolvedValueOnce({ items: [second] } as never)
    .mockResolvedValueOnce({ items: [second] } as never);
  const form = copyForm();
  await form.chooseKind('REST');
  expect(send).not.toHaveBeenCalled();
  expect(form.copyField()?.findDescription()?.getElement()).toHaveTextContent(
    'The new API starts with the resources and methods of the chosen API.',
  );
  const select = await form.openCopy();
  expect(select.findTrigger().getElement()).toHaveTextContent('Nothing');
  expect(select.findDropdown().findOptionByValue('')?.getElement()).toHaveTextContent(
    'Nothing is sent. The API starts with its root resource.',
  );
  await waitFor(() =>
    expect(select.findDropdown().findOptionByValue(original.id)?.getElement()).toHaveTextContent(
      'Ordersoriginal · Order methods',
    ),
  );
  await form.user.click(screen.getByRole('button', { name: 'Load more' }));
  await waitFor(() =>
    expect(select.findDropdown().findOptionByValue(second.id)?.getElement()).toHaveTextContent('Later APIlater'),
  );
  expect(send.mock.calls[0]?.[0]).toBeInstanceOf(GetRestApisCommand);
  expect(send.mock.calls[1]?.[0]?.input).toMatchObject({ position: 'page-2' });
  select.selectOptionByValue(second.id);
  await form.openCopy();
  await waitFor(() => expect(select.findDropdown().findOptionByValue(second.id)).not.toBeNull());
  expect(select.findDropdown().findOptionByValue(original.id)).toBeNull();
  expect(send.mock.calls[2]?.[0]?.input).toMatchObject({ position: undefined });
});

it('removes Copy from for HTTP, keeps the tags, and starts at Nothing again for REST', async () => {
  vi.spyOn(APIGatewayClient.prototype, 'send').mockResolvedValue({ items: [original] } as never);
  const form = copyForm();
  await form.chooseKind('REST');
  const select = await form.openCopy();
  await waitFor(() => expect(select.findDropdown().findOptionByValue(original.id)).not.toBeNull());
  select.selectOptionByValue(original.id);
  fireEvent.click(screen.getByRole('button', { name: 'Add tag' }));
  fireEvent.change(screen.getByRole('textbox', { name: 'Key' }), { target: { value: 'purpose' } });
  await form.chooseKind('HTTP');
  expect(form.copyField()).toBeUndefined();
  expect(screen.getByRole('textbox', { name: 'Key' })).toHaveValue('purpose');
  await form.chooseKind('REST');
  expect(form.copyField()?.getElement()).toHaveTextContent('Nothing');
});

describe.each(['REST', 'HTTP'] as const)('%s API tag validation', (kind) => {
  it.each([
    ['a duplicate key', 'team', '', 1, 'This key is already used.'],
    ['an aws: key', 'aws:team', '', 1, 'A key cannot begin with “aws:”.'],
    ['a 129-character key', 'x'.repeat(129), '', 1, 'A key can have up to 128 characters.'],
    ['a 257-character value', 'owner', 'x'.repeat(257), 2, 'A value can have up to 256 characters.'],
  ])('rejects %s on submit', async (_case, key, value, column, message) => {
    const form = openForm();
    const user = userEvent.setup();
    chooseKind(form, kind);
    enterName(form, 'Local');
    const add = screen.getByRole('button', { name: 'Add tag' });
    await user.click(add);
    fireEvent.change(screen.getByRole('textbox', { name: 'Key' }), { target: { value: 'team' } });
    await user.click(add);

    const row = form.findAttributeEditor()?.findRow(2);
    if (!row) throw new Error('Missing second tag row');
    const fields = within(row.getElement());
    fireEvent.change(fields.getByRole('textbox', { name: 'Key' }), { target: { value: key } });
    fireEvent.change(fields.getByRole('textbox', { name: 'Value - optional' }), { target: { value } });
    await user.click(screen.getByRole('button', { name: 'Create API' }));

    const invalid = row.findField(column);
    expect(invalid?.findError()?.getElement()).toHaveTextContent(message);
    expect(invalid?.getElement().querySelector('input')).toHaveFocus();
    expect(sent).not.toHaveBeenCalled();
  });
});

it('explains the 50 tag limit and disables Add tag at the limit', async () => {
  const form = copyForm();
  await form.chooseKind('REST');
  const add = screen.getByRole('button', { name: 'Add tag' });
  expect(add).toBeEnabled();
  for (let row = 0; row < 50; row += 1) fireEvent.click(add);
  expect(screen.getAllByRole('textbox', { name: 'Key' })).toHaveLength(50);
  expect(add).toHaveAttribute('aria-disabled', 'true');
  fireEvent.click(add);
  expect(screen.getAllByRole('textbox', { name: 'Key' })).toHaveLength(50);
  expect(screen.getByText('An API can have up to 50 tags.')).toBeVisible();
});

it.each([
  [
    { name: 'AccessDeniedException', $fault: 'client', message: 'Listing denied', $metadata: { httpStatusCode: 403 } },
    'GetRestApis',
  ],
  [{ $metadata: { httpStatusCode: 501 } }, 'Not implemented by the emulator'],
])('shows a rejected REST API list in Copy from and still creates with Nothing', async (error, expected) => {
  const send = vi
    .spyOn(APIGatewayClient.prototype, 'send')
    .mockRejectedValueOnce(error)
    .mockResolvedValueOnce({ id: 'new-api' } as never);
  const form = copyForm();
  await form.chooseKind('REST');
  const select = await form.openCopy();
  await waitFor(() => expect(select.findStatusIndicator()?.getElement()).toHaveTextContent(expected));
  expect(select.findStatusIndicator()?.getElement()).toHaveTextContent('GetRestApis');
  expect(select.findErrorRecoveryButton()?.getElement()).toHaveTextContent('Retry');
  await form.user.keyboard('{Escape}');
  await form.submit();
  await waitFor(() => expect(handOver).toHaveBeenCalledOnce());
  const request = send.mock.calls[1]?.[0];
  expect(request).toBeInstanceOf(CreateRestApiCommand);
  expect(request?.input).not.toHaveProperty('cloneFrom');
});

it('retains the source and shows the operation, code and reason if the source is gone', async () => {
  const send = vi
    .spyOn(APIGatewayClient.prototype, 'send')
    .mockResolvedValueOnce({ items: [original] } as never)
    .mockRejectedValueOnce({
      name: 'NotFoundException',
      $fault: 'client',
      message: 'Source API no longer exists.',
      $metadata: { httpStatusCode: 404 },
    });
  const form = copyForm();
  await form.chooseKind('REST');
  const select = await form.openCopy();
  await waitFor(() => expect(select.findDropdown().findOptionByValue(original.id)).not.toBeNull());
  select.selectOptionByValue(original.id);
  await form.submit();
  const alert = await form.alert();
  expect(alert).toHaveTextContent('CreateRestApi');
  expect(alert).toHaveTextContent('NotFoundException');
  expect(alert).toHaveTextContent('Source API no longer exists.');
  expect(select.findTrigger().getElement()).toHaveTextContent(original.name);
  expect(send.mock.calls[1]?.[0]?.input).toMatchObject({ cloneFrom: original.id });
  expect(handOver).not.toHaveBeenCalled();
});
