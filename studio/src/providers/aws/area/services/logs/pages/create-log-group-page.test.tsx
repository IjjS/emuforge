import ContentLayout from '@cloudscape-design/components/content-layout';
import Header from '@cloudscape-design/components/header';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, waitFor, within } from '@testing-library/react';
import { useRef } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { beforeEach, expect, it, vi } from 'vitest';

import { aws, buttonIn, modal as openModal, modalButton } from '../logs-test-utils.test';
import { kmsKeyChoices, type KmsKeyChoice } from '../../../components/kms-key-choices';
import { requestFailure, RequestError } from '../../../../../../lib/aws/request';
import { AreaRootContext } from '../../../area-root';
import { PageFlashContext, type PageFlash } from '../../../components/page-flash';
import { PageResourcesContext } from '../../../components/page-resources';
import { CREATE_LOG_GROUP_PATH, LOG_GROUPS_PATH } from '../format';
import { createLogGroup, putRetentionPolicy } from '../group-create-api';
import { CreateLogGroupPage } from './create-log-group-page';

vi.mock('../../../components/kms-key-choices', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../components/kms-key-choices')>();
  return { ...real, kmsKeyChoices: vi.fn() };
});
vi.mock('../group-create-api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../group-create-api')>()),
  createLogGroup: vi.fn(),
  putRetentionPolicy: vi.fn(),
}));

const ENGINE = 'http://127.0.0.1:8309';
const NAME = '/app#new';
const GROUP_PATH = '/aws/logs/log-groups/group/%2Fapp%23new';
const DAYS = [1, 3, 5, 7, 14, 30, 60, 90, 120, 150, 180, 365, 400, 545, 731, 1096, 1827, 2192, 2557, 2922, 3288, 3653];
const KEYS: KmsKeyChoice[] = [
  {
    id: 'alpha',
    arn: 'arn:aws:kms:us-east-1:000000000000:key/alpha',
    aliases: ['alias/alpha'],
    spec: 'SYMMETRIC_DEFAULT',
  },
  { id: 'rsa', arn: 'arn:aws:kms:us-east-1:000000000000:key/rsa', aliases: ['alias/rsa'], spec: 'RSA_2048' },
];
const keySource = vi.mocked(kmsKeyChoices);
const create = vi.mocked(createLogGroup);
const put = vi.mocked(putRetentionPolicy);
const show = vi.fn<PageFlash['show']>();
const handOver = vi.fn<PageFlash['handOver']>();
const resources = vi.fn();

beforeEach(() => {
  vi.resetAllMocks();
  create.mockResolvedValue({ $metadata: {} });
  put.mockResolvedValue({ $metadata: {} });
  keySource.mockImplementation((endpoint, narrowing) => ({
    key: ['test', 'kms', narrowing?.spec],
    endpoint,
    operation: 'ListKeys',
    filtering: 'local',
    readAgainOnOpen: true,
    read: () => Promise.resolve({ items: KEYS }),
    optionOf: (key) => ({
      value: key.arn,
      label: key.aliases[0] ?? key.id,
      description: [...key.aliases, key.spec].join(' · '),
    }),
  }));
});

function FormInArea() {
  const root = useRef<HTMLDivElement>(null);
  return (
    <AreaRootContext.Provider value={root}>
      <PageResourcesContext.Provider value={resources}>
        <PageFlashContext.Provider value={{ show, handOver }}>
          <div ref={root}>
            <CreateLogGroupPage connection={{ engineOrigin: ENGINE, result: undefined }} params={{}} />
          </div>
        </PageFlashContext.Provider>
      </PageResourcesContext.Provider>
    </AreaRootContext.Provider>
  );
}

function open() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={[CREATE_LOG_GROUP_PATH]}>
        <Routes>
          <Route path={CREATE_LOG_GROUP_PATH} element={<FormInArea />} />
          <Route path={LOG_GROUPS_PATH} element={<ContentLayout header={<Header variant="h1">Log groups</Header>} />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const page = createWrapper(document.body);

function expectLogGroupsPage() {
  const heading = page.findContentLayout()?.findHeader()?.findHeader()?.findHeadingText().getElement();
  expect(heading).toBeVisible();
  expect(heading?.textContent).toBe('Log groups');
}

function required<T>(control: T | null | undefined, label: string): T {
  if (control === null || control === undefined) throw new Error(`Control "${label}" was not found.`);
  return control;
}

function field(label: string) {
  const found = page.findAllFormFields().find((item) => item.findLabel()?.getElement().textContent === label);
  if (found === undefined) throw new Error(`Field "${label}" was not found.`);
  return found;
}

function nativeInput(control: Element) {
  return required(createWrapper(control).findInput(), 'Input').findNativeInput().getElement();
}

const nameInput = () => nativeInput(field('Log group name').getElement());
const select = (label: string) => required(createWrapper(field(label).getElement()).findSelect(), label);
const submitButton = () => required(buttonIn(page.findForm()?.findActions(), 'Create log group'), 'Create log group');

function nameGroup(name: string) {
  fireEvent.change(nameInput(), { target: { value: name } });
}

function choose(label: string, value: string) {
  const control = select(label);
  act(() => control.openDropdown());
  act(() => control.selectOptionByValue(value));
}

async function chooseKey(value: string) {
  const control = select('KMS key');
  act(() => control.openDropdown());
  await waitFor(() => expect(control.findDropdown().findOptionByValue(value)).not.toBeNull());
  act(() => control.selectOptionByValue(value));
}

function addTag(key: string, value: string) {
  const editor = required(page.findAttributeEditor(), 'Tags');
  act(() => required(editor.findAddButton(), 'Add tag').click());
  const [keyInput, valueInput] = required(editor.findRows().at(-1), 'Last tag row').findFields();
  fireEvent.change(nativeInput(required(keyInput, 'Tag key').getElement()), { target: { value: key } });
  fireEvent.change(nativeInput(required(valueInput, 'Tag value').getElement()), { target: { value } });
}

function fill() {
  nameGroup(NAME);
  choose('Log class', 'INFREQUENT_ACCESS');
  choose('Retention', '7');
  act(() => required(page.findCheckbox(), 'Deletion protection').findNativeInput().click());
  addTag('team', 'core');
}

function expectFormKept() {
  expect(nameInput()).toHaveValue(NAME);
  expect(select('Log class').findTrigger().getElement()).toHaveTextContent('Infrequent Access');
  expect(select('Retention').findTrigger().getElement()).toHaveTextContent('7 days');
  expect(required(page.findCheckbox(), 'Deletion protection').findNativeInput().getElement()).toBeChecked();
  const [key, value] = required(
    required(page.findAttributeEditor(), 'Tags').findRows()[0],
    'First tag row',
  ).findFields();
  expect(nativeInput(required(key, 'Tag key').getElement())).toHaveValue('team');
  expect(nativeInput(required(value, 'Tag value').getElement())).toHaveValue('core');
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

const submit = () => fireEvent.click(submitButton());
const cancel = () => fireEvent.click(required(buttonIn(page.findForm()?.findActions(), 'Cancel'), 'Cancel'));
const expectSuccess = () =>
  expect(handOver).toHaveBeenCalledWith(GROUP_PATH, [{ type: 'success', content: `Log group ${NAME} created.` }]);

function refusal(operation: 'CreateLogGroup' | 'PutRetentionPolicy', message: string) {
  return new RequestError({ kind: 'other', code: 'InvalidParameterException', operation, message });
}

const connectionFailures = [
  {
    failure: { kind: 'engine-did-not-answer' },
    header: `The EmuForge engine at ${ENGINE} did not answer`,
    detail: '',
  },
  {
    failure: { kind: 'emulator-did-not-answer', message: 'The emulator request timed out.' },
    header: 'The emulator did not answer',
    detail: ' The emulator request timed out.',
  },
] as const;

it('opens with the name constraint, the four described classes, Never expire and protection off', () => {
  open();
  expect(resources).toHaveBeenCalledWith({ word: 'log groups' });
  expect(field('Log group name').findConstraint()?.getElement()).toHaveTextContent(
    '1 to 512 characters. Use letters, digits and . - _ / #. The name cannot start with aws/.',
  );
  const logClass = select('Log class');
  expect(logClass.findTrigger().getElement()).toHaveTextContent('Standard');
  expect(select('Retention').findTrigger().getElement()).toHaveTextContent('Never expire');
  expect(required(page.findCheckbox(), 'Deletion protection').findNativeInput().getElement()).not.toBeChecked();
  act(() => logClass.openDropdown());
  const classes = logClass.findDropdown();
  expect(classes.findOptions()).toHaveLength(4);
  for (const [value, label, description] of [
    ['STANDARD', 'Standard', 'Log events can be put, read and searched.'],
    [
      'INFREQUENT_ACCESS',
      'Infrequent Access',
      'Log events can be put. The emulator refuses to read or search them in this class.',
    ],
    ['DELIVERY', 'Delivery', 'Log events can be put. The emulator refuses to read or search them in this class.'],
    ['ESSENTIALS', 'Essentials', 'Log events can be put. The emulator refuses to read or search them in this class.'],
  ] as const) {
    const option = classes.findOptionByValue(value);
    expect(option?.findLabel().getElement()).toHaveTextContent(label);
    expect(option?.findDescription()?.getElement()).toHaveTextContent(description);
  }
});

it('offers all 23 retention choices in the form with a distinct description each', () => {
  open();
  const retention = select('Retention');
  act(() => retention.openDropdown());
  const dropdown = retention.findDropdown();
  expect(dropdown.findOptions()).toHaveLength(23);
  const descriptions = ['', ...DAYS.map(String)].map(
    (value) => dropdown.findOptionByValue(value)?.findDescription()?.getElement().textContent,
  );
  expect(descriptions.every(Boolean)).toBe(true);
  expect(new Set(descriptions).size).toBe(23);
});

it('creates with Never expire in one call and hands over the success to the new group', async () => {
  open();
  nameGroup(NAME);
  submit();
  await waitFor(expectSuccess);
  expect(create).toHaveBeenCalledExactlyOnceWith(
    ENGINE,
    { logGroupName: NAME, logGroupClass: 'STANDARD' },
    expect.any(AbortSignal),
  );
  expect(put).not.toHaveBeenCalled();
});

it('waits for creation, then puts seven days before handing over the result', async () => {
  const creation = deferred<Awaited<ReturnType<typeof createLogGroup>>>();
  const retention = deferred<Awaited<ReturnType<typeof putRetentionPolicy>>>();
  create.mockReturnValueOnce(creation.promise);
  put.mockReturnValueOnce(retention.promise);

  open();
  fill();
  submit();
  expect(create).toHaveBeenCalledExactlyOnceWith(
    ENGINE,
    {
      logGroupName: NAME,
      logGroupClass: 'INFREQUENT_ACCESS',
      deletionProtectionEnabled: true,
      tags: { team: 'core' },
    },
    expect.any(AbortSignal),
  );
  expect(put).not.toHaveBeenCalled();
  expect(handOver).not.toHaveBeenCalled();

  await act(() => creation.resolve({ $metadata: {} }));
  expect(put).toHaveBeenCalledExactlyOnceWith(ENGINE, NAME, 7, expect.any(AbortSignal));
  expect(handOver).not.toHaveBeenCalled();

  await act(() => retention.resolve({ $metadata: {} }));
  expectSuccess();
});

it('reports a refused create with its operation and leaves all fields as entered', async () => {
  create.mockRejectedValueOnce(refusal('CreateLogGroup', 'A group by that name already exists.'));
  open();
  fill();
  submit();
  await waitFor(() =>
    expect(show).toHaveBeenCalledWith([expect.objectContaining({ type: 'error', header: 'CreateLogGroup failed' })]),
  );
  const item = show.mock.lastCall?.[0][0];
  const { getByText } = render(<>{item?.content}</>);
  expect(getByText(/A group by that name already exists\./)).toBeVisible();
  expectFormKept();
  expect(put).not.toHaveBeenCalled();
  expect(handOver).not.toHaveBeenCalled();
});

it('hands over the partial result and the retention refusal after creating the group', async () => {
  put.mockRejectedValueOnce(refusal('PutRetentionPolicy', 'Retention could not be stored.'));
  open();
  fill();
  submit();
  await waitFor(() =>
    expect(handOver).toHaveBeenCalledWith(GROUP_PATH, [
      { type: 'warning', content: `Log group ${NAME} created, but its retention was not set.` },
      expect.objectContaining({ type: 'error', header: 'PutRetentionPolicy failed' }),
    ]),
  );
  const item = handOver.mock.lastCall?.[1][1];
  const { getByText } = render(<>{item?.content}</>);
  expect(getByText(/Retention could not be stored\./)).toBeVisible();
});

it.each(connectionFailures)(
  'keeps the form when CreateLogGroup fails with $failure.kind',
  async ({ failure, header, detail }) => {
    create.mockRejectedValueOnce(new RequestError({ ...failure, operation: 'CreateLogGroup' }));
    open();
    fill();
    submit();

    await waitFor(() => expect(show).toHaveBeenCalledTimes(1));
    const item = show.mock.lastCall?.[0][0];
    expect(item?.type).toBe('error');
    const { container } = render(
      <>
        <div>{item?.header}</div>
        <div>{item?.content}</div>
      </>,
    );
    expect(container).toHaveTextContent(header);
    expect(container).toHaveTextContent(`CreateLogGroup failed.${detail}`);
    expectFormKept();
    expect(submitButton()).toBeEnabled();
    expect(put).not.toHaveBeenCalled();
    expect(handOver).not.toHaveBeenCalled();
  },
);

it.each(connectionFailures)(
  'hands over the partial create when PutRetentionPolicy fails with $failure.kind',
  async ({ failure, header, detail }) => {
    put.mockRejectedValueOnce(new RequestError({ ...failure, operation: 'PutRetentionPolicy' }));
    open();
    fill();
    submit();

    await waitFor(() =>
      expect(handOver).toHaveBeenCalledExactlyOnceWith(GROUP_PATH, [
        { type: 'warning', content: `Log group ${NAME} created, but its retention was not set.` },
        expect.objectContaining({ type: 'error' }),
      ]),
    );
    const item = handOver.mock.lastCall?.[1][1];
    const { container } = render(
      <>
        <div>{item?.header}</div>
        <div>{item?.content}</div>
      </>,
    );
    expect(container).toHaveTextContent(header);
    expect(container).toHaveTextContent(`PutRetentionPolicy failed.${detail}`);
    expect(show).not.toHaveBeenCalled();
  },
);

it('keeps the filled form and disables the action if CreateLogGroup answers 501', async () => {
  create.mockRejectedValueOnce(new RequestError({ kind: 'not-implemented', operation: 'CreateLogGroup' }));
  open();
  fill();
  submit();
  await waitFor(() =>
    expect(show).toHaveBeenCalledWith([
      {
        type: 'info',
        header: 'Not implemented by the emulator',
        content: 'The emulator answered 501 Not Implemented for CreateLogGroup.',
      },
    ]),
  );
  expect(submitButton()).toBeDisabled();
  expectFormKept();
  expect(put).not.toHaveBeenCalled();
  expect(handOver).not.toHaveBeenCalled();
});

it('hands over the partial result with the operation when retention answers 501', async () => {
  put.mockRejectedValueOnce(new RequestError({ kind: 'not-implemented', operation: 'PutRetentionPolicy' }));
  open();
  fill();
  submit();
  await waitFor(() =>
    expect(handOver).toHaveBeenCalledWith(GROUP_PATH, [
      { type: 'warning', content: `Log group ${NAME} created, but its retention was not set.` },
      {
        type: 'info',
        header: 'Not implemented by the emulator',
        content: 'The emulator answered 501 Not Implemented for PutRetentionPolicy.',
      },
    ]),
  );
});

it('reports an invalid name and an invalid tag on their fields without sending a request', () => {
  open();
  nameGroup('aws/forbidden');
  submit();
  expect(field('Log group name').findError()?.getElement()).toHaveTextContent('The name cannot start with aws/.');
  expect(create).not.toHaveBeenCalled();

  nameGroup(NAME);
  addTag('aws:team', 'core');
  submit();
  const error = page.findAttributeEditor()?.findRows().at(-1)?.findField(1)?.findError()?.getElement();
  expect(error).toBeVisible();
  expect(error).toHaveTextContent('A key cannot begin with “aws:”.');
  expect(create).not.toHaveBeenCalled();
  expect(put).not.toHaveBeenCalled();
});

it('cancels an untouched form immediately', () => {
  open();
  cancel();
  expectLogGroupsPage();
  expect(aws().findModal()?.getElement() ?? null).not.toBeInTheDocument();
  expect(create).not.toHaveBeenCalled();
});

it('offers to discard edits, keeps them on request and discards without sending anything', async () => {
  open();
  fill();
  cancel();
  const dialog = await openModal('Discard what you entered?');
  fireEvent.click(modalButton(dialog, 'Keep editing'));
  await waitFor(() => expect(dialog.getElement()).not.toBeInTheDocument());
  expectFormKept();

  cancel();
  const reopened = await openModal('Discard what you entered?');
  fireEvent.click(modalButton(reopened, 'Discard'));
  expectLogGroupsPage();
  expect(create).not.toHaveBeenCalled();
  expect(put).not.toHaveBeenCalled();
});

it('creates in the class Essentials', async () => {
  open();
  nameGroup(NAME);
  choose('Log class', 'ESSENTIALS');
  submit();
  await waitFor(expectSuccess);
  expect(create).toHaveBeenCalledExactlyOnceWith(
    ENGINE,
    { logGroupName: NAME, logGroupClass: 'ESSENTIALS' },
    expect.any(AbortSignal),
  );
});

it('starts "KMS key" on "No key" with its sentence and offers every enabled key whatever its spec', async () => {
  open();
  expect(field('KMS key').findDescription()?.getElement()).toHaveTextContent(
    "The key's policy must let CloudWatch Logs use the key, or the emulator refuses it.",
  );
  const control = select('KMS key');
  expect(control.findTrigger().getElement()).toHaveTextContent('No key');
  act(() => control.openDropdown());
  await waitFor(() => expect(control.findDropdown().findOptionByValue(KEYS[0]?.arn ?? '')).not.toBeNull());
  const dropdown = control.findDropdown();
  expect(dropdown.findOptions().map((option) => option.getElement().getAttribute('data-value'))).toEqual([
    '',
    ...KEYS.map(({ arn }) => arn),
  ]);
  expect(dropdown.findOptionByValue('')?.findDescription()?.getElement()).toHaveTextContent(
    'No key is sent. The group reports no key.',
  );
  expect(keySource).toHaveBeenCalledWith(ENGINE);
  expect(keySource.mock.calls.every(([, narrowing]) => narrowing === undefined)).toBe(true);
});

it('sends no kmsKeyId for "No key" and the key\'s ARN for a chosen key', async () => {
  open();
  nameGroup(NAME);
  submit();
  await waitFor(expectSuccess);
  expect(create.mock.calls[0]?.[1]).not.toHaveProperty('kmsKeyId');

  create.mockClear();
  handOver.mockClear();
  document.body.innerHTML = '';
  open();
  nameGroup(NAME);
  await chooseKey(KEYS[1]?.arn ?? '');
  submit();
  await waitFor(expectSuccess);
  expect(create).toHaveBeenCalledExactlyOnceWith(
    ENGINE,
    { logGroupName: NAME, logGroupClass: 'STANDARD', kmsKeyId: KEYS[1]?.arn },
    expect.any(AbortSignal),
  );
});

it('sends the tags with an empty value kept', async () => {
  open();
  nameGroup(NAME);
  addTag('a', '1');
  addTag('b', '');
  submit();
  await waitFor(expectSuccess);
  expect(create).toHaveBeenCalledExactlyOnceWith(
    ENGINE,
    { logGroupName: NAME, logGroupClass: 'STANDARD', tags: { a: '1', b: '' } },
    expect.any(AbortSignal),
  );
});

it.each([
  [
    'a key used twice',
    [
      ['a', '1'],
      ['a', '2'],
    ],
    'This key is already used.',
  ],
  ['an aws: key', [['aws:x', '1']], 'A key cannot begin with “aws:”.'],
  ['a key of 129 characters', [['k'.repeat(129), '']], 'A key can have up to 128 characters.'],
  ['a value of 257 characters', [['team', 'v'.repeat(257)]], 'A value can have up to 256 characters.'],
] as const)('refuses %s at its row and sends nothing', (_label, rows, message) => {
  open();
  nameGroup(NAME);
  for (const [key, value] of rows) addTag(key, value);
  submit();
  const errors = (page.findAttributeEditor()?.findRows() ?? []).flatMap((row) =>
    [0, 1].flatMap(
      (at) =>
        row
          .findField(at + 1)
          ?.findError()
          ?.getElement().textContent ?? [],
    ),
  );
  expect(errors).toEqual([message]);
  expect(create).not.toHaveBeenCalled();
  expect(put).not.toHaveBeenCalled();
});

it('holds "Add tag" back at the 50th tag and says why', () => {
  open();
  const editor = required(page.findAttributeEditor(), 'Tags');
  const add = required(editor.findAddButton(), 'Add tag');
  for (let at = 0; at < 50; at += 1) act(() => add.click());
  expect(editor.findRows()).toHaveLength(50);
  expect(add.getElement()).toHaveAttribute('aria-disabled', 'true');
  expect(editor.getElement()).toHaveTextContent('A log group can have up to 50 tags.');
});

it('keeps the key, the class and the tags when the emulator refuses the create', async () => {
  create.mockRejectedValueOnce(refusal('CreateLogGroup', 'The key is refused.'));
  open();
  nameGroup(NAME);
  choose('Log class', 'ESSENTIALS');
  await chooseKey(KEYS[0]?.arn ?? '');
  addTag('team', 'core');
  submit();
  await waitFor(() =>
    expect(show).toHaveBeenCalledWith([expect.objectContaining({ type: 'error', header: 'CreateLogGroup failed' })]),
  );
  expect(select('Log class').findTrigger().getElement()).toHaveTextContent('Essentials');
  expect(select('KMS key').findTrigger().getElement()).toHaveTextContent('alias/alpha');
  const [key, value] = required(
    required(page.findAttributeEditor(), 'Tags').findRows()[0],
    'First tag row',
  ).findFields();
  expect(nativeInput(required(key, 'Tag key').getElement())).toHaveValue('team');
  expect(nativeInput(required(value, 'Tag value').getElement())).toHaveValue('core');
  expect(handOver).not.toHaveBeenCalled();
});

function deniedBy(name: string, message: string) {
  const answer = { name, message, $fault: 'client', $metadata: { httpStatusCode: 400 } };
  return new RequestError(requestFailure('CreateLogGroup', answer));
}

it('also shows the emulator\'s message at the "KMS key" field and focuses it when a chosen key is refused with AccessDeniedException', async () => {
  const message = 'The key policy does not allow CloudWatch Logs to use it.';
  create.mockRejectedValueOnce(deniedBy('AccessDeniedException', message));
  open();
  nameGroup(NAME);
  await chooseKey(KEYS[0]?.arn ?? '');
  submit();
  await waitFor(() => expect(show).toHaveBeenCalled());
  await waitFor(() => expect(field('KMS key').findError()?.getElement()).toHaveTextContent(message));
  await waitFor(() => expect(select('KMS key').findTrigger().getElement()).toHaveFocus());
  expect(show).toHaveBeenCalledWith([
    expect.objectContaining({ type: 'error', header: 'Access denied', content: expect.stringContaining(message) }),
  ]);
});

it('matches the refusal on its code only, and only with a key chosen', async () => {
  create.mockRejectedValueOnce(deniedBy('AccessDenied', 'The key policy does not allow it.'));
  open();
  nameGroup(NAME);
  submit();
  await waitFor(() => expect(show).toHaveBeenCalled());
  expect(field('KMS key').findError()).toBeNull();
  show.mockClear();
  create.mockRejectedValueOnce(refusal('CreateLogGroup', 'access denied to the key'));
  await chooseKey(KEYS[0]?.arn ?? '');
  submit();
  await waitFor(() => expect(show).toHaveBeenCalled());
  expect(field('KMS key').findError()).toBeNull();
});

it('names the "KMS key" select once, from its field label', () => {
  open();
  const trigger = select('KMS key').findTrigger().getElement();
  expect(trigger.getAttribute('aria-label') ?? '').not.toContain('KMS key');
  expect(within(document.body).getByRole('button', { name: /^KMS key\b/ })).toBe(trigger);
  expect(within(document.body).queryByRole('button', { name: /KMS key.*KMS key/ })).toBeNull();
});
