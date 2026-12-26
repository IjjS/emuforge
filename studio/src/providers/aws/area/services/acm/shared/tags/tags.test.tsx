import { ACMClient } from '@aws-sdk/client-acm';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { preloadArea } from '../../../../../../../test/area-preload';
import { connectedTo, FakeEngine, present, renderApp } from '../../../../../../../test/home-test-kit';
import { certificatePath } from '../../paths';

await preloadArea(() => import('../../../../index'));

const ARN = 'arn:aws:acm:us-east-1:000000000000:certificate/tagged/%2F';

type Request = (input: unknown, signal: AbortSignal) => Promise<unknown>;
const requests = {
  DescribeCertificate: vi.fn<Request>(),
  ListCertificateDomainValidations: vi.fn<Request>(),
  ListTagsForCertificate: vi.fn<Request>(),
  AddTagsToCertificate: vi.fn<Request>(),
  RemoveTagsFromCertificate: vi.fn<Request>(),
};
const {
  DescribeCertificate: describeRequest,
  ListTagsForCertificate: tags,
  AddTagsToCertificate: add,
  RemoveTagsFromCertificate: remove,
} = requests;

beforeEach(() => {
  vi.stubGlobal('matchMedia', (media: string) => ({
    media,
    matches: false,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  const engine = new FakeEngine();
  engine.healthAnswers = [connectedTo('local')];
  vi.stubGlobal('fetch', engine.fetch);
  for (const [operation, request] of Object.entries(requests)) {
    request.mockReset().mockRejectedValue(new Error(`Unexpected ${operation}`));
  }
  describeRequest.mockResolvedValue(described());
  requests.ListCertificateDomainValidations.mockResolvedValue({ DomainValidationSummaryList: [] });
  tags.mockResolvedValue(held({ stage: 'local', team: 'one' }));
  vi.spyOn(
    ACMClient.prototype as unknown as {
      send: (command: { input: unknown }, options: { abortSignal: AbortSignal }) => Promise<unknown>;
    },
    'send',
  ).mockImplementation((command, { abortSignal }) => {
    const operation = command.constructor.name.replace(/Command$/, '') as keyof typeof requests;
    return requests[operation](command.input, abortSignal);
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function described(Status = 'ISSUED') {
  return { Certificate: { CertificateArn: ARN, Status } };
}

function held(record: Record<string, string | undefined>) {
  return { Tags: Object.entries(record).map(([Key, Value]) => ({ Key, ...(Value !== undefined && { Value }) })) };
}

function refusal(status: number, name: string, message: string) {
  return { name, message, $fault: 'client', $metadata: { httpStatusCode: status } };
}

function hold() {
  let resolve!: (value: unknown) => void;
  const promise = new Promise<unknown>((settle) => {
    resolve = settle;
  });
  return { promise, resolve };
}

const inputs = (request: ReturnType<typeof vi.fn<Request>>) => request.mock.calls.map(([input]) => input);
const results = () => createWrapper().findFlashbar()?.findItemsByType('success') ?? [];
const result = () => present(results()[0]?.findContent(), 'result').getElement();
const findUpdated = () =>
  waitFor(() => expect(results()[0]?.findContent()?.getElement()).toHaveTextContent('Tags updated.'));
const dialog = () => present(createWrapper().findModal(), 'dialog');
const closed = () => waitFor(() => expect(createWrapper().findModal()).toBeNull());

/** Wait for the open dialog of that heading. */
async function findDialog(header: string) {
  await waitFor(() => expect(createWrapper().findModal()?.findHeader().getElement()).toHaveTextContent(header));
}

/** Wait for the dialog's alert of that heading, and return its content. */
async function findRefusal(title: string) {
  const alert = () => createWrapper().findModal()?.findContent().findAlert();
  await waitFor(() => expect(alert()?.findHeader()?.getElement()).toHaveTextContent(title));
  return present(alert(), 'refusal').findContent().getElement();
}

const findUnsupported = async (operation: string) =>
  expect(await findRefusal('Not implemented by the emulator')).toHaveTextContent(
    `The emulator answered 501 Not Implemented for ${operation}.`,
  );

/** Wait for the state the dialog shows in place of its fields when its read fails. */
const findReadState = (text: string) =>
  waitFor(() =>
    expect(createWrapper().findModal()?.findContent().findStatusIndicator()?.getElement()).toHaveTextContent(text),
  );

async function button(name: string | RegExp) {
  await waitFor(() => expect(createWrapper().findModal()).not.toBeNull());
  return within(dialog().getElement()).findByRole('button', { name });
}

async function press(name: string | RegExp) {
  fireEvent.click(await button(name));
}

async function escape() {
  const inside = await button('Cancel');
  inside.focus();
  fireEvent.keyDown(inside, { key: 'Escape', code: 'Escape', keyCode: 27 });
}

const failures: readonly [string, unknown, readonly [string, string], readonly string[]][] = [
  [
    'a denial',
    refusal(403, 'AccessDeniedException', 'Denied locally'),
    ['Access denied', 'Denied locally'],
    ['Access denied', 'Denied locally'],
  ],
  [
    'a refusal',
    refusal(400, 'ValidationException', 'Input refused'),
    ['Could not load', 'ValidationException: Input refused'],
    ['ValidationException: Input refused'],
  ],
  [
    'a silent engine',
    new TypeError('network'),
    ['The EmuForge engine did not answer.', 'Reconnect to the engine and retry.'],
    ['Reconnect to the engine and retry.'],
  ],
  [
    'a silent emulator',
    refusal(503, 'EmulatorUnavailable', 'Stopped'),
    ['The emulator did not answer.', 'Start the local emulator and retry.'],
    ['Start the local emulator and retry.'],
  ],
];

const box = (name: string) => screen.findByRole('textbox', { name });
const setText = async (name: string, value: string) => fireEvent.change(await box(name), { target: { value } });
const editButton = () => screen.getByRole('button', { name: /^Edit tags/ });

/** The content of the page's container of that heading, or `undefined` while it is not shown. */
function container(title: string) {
  return createWrapper()
    .findAllContainers()
    .find((each) => each.findHeader()?.findHeader()?.findHeadingText().getElement().textContent === title)
    ?.findContent();
}

const status = () =>
  container('Details')
    ?.findKeyValuePairs()
    ?.findItems()
    .find((item) => item.findLabel()?.getElement().textContent === 'Status')
    ?.findValue()
    ?.getElement();

function tagsTable() {
  const table = createWrapper()
    .findAllTables()
    .find((each) => each.findHeaderSlot()?.findHeader()?.findHeadingText().getElement().textContent === 'Tags');
  return present(table, 'tags table');
}

/** The tags the section shows, once they are read. */
async function shown() {
  await waitFor(() => expect(tagsTable().findLoadingText()).toBeNull());
  const table = tagsTable();
  return Object.fromEntries(
    table
      .findRows()
      .map((_, index) => [1, 2].map((column) => table.findBodyCell(index + 1, column)?.getElement().textContent)),
  ) as Record<string, string>;
}

async function openPage() {
  renderApp(certificatePath(ARN));
  await waitFor(() => expect(container('Details')).toBeDefined());
  await shown();
}

async function openEditor() {
  fireEvent.click(editButton());
  await findDialog('Edit tags');
}

async function openRemoval(key: string) {
  fireEvent.click(await screen.findByRole('button', { name: `Remove tag ${key}` }));
  await findDialog('Remove tag');
}

it('sends only the changed keys of the latest tags, with blank rows dropped and values optional', async () => {
  await openPage();
  // Changed outside Studio after the page read them.
  tags.mockResolvedValue(held({ stage: 'shared', team: 'two', outside: '' }));
  add.mockResolvedValue({});
  await openEditor();
  expect(await box('Value of stage')).toHaveValue('shared');
  expect(await box('Value of outside')).toHaveValue('');
  expect(await box('Key 2')).toHaveAttribute('readonly');
  expect(await button(/^Save tags/)).toHaveAttribute('aria-disabled', 'true');

  await setText('Value of team', 'three');
  await box('Key 3');
  await press('Add tag');
  await press('Add tag');
  await press('Add tag');
  await setText('Key 4', 'alone');
  await setText('Key 6', 'valued');
  await setText('Value 6', 'yes');
  await press('Save tags');
  await findUpdated();
  expect(inputs(add)).toStrictEqual([
    {
      CertificateArn: ARN,
      Tags: [{ Key: 'team', Value: 'three' }, { Key: 'alone' }, { Key: 'valued', Value: 'yes' }],
    },
  ]);
  expect(remove).not.toHaveBeenCalled();
});

it('overwrites a value with an empty one, and has nothing to save when it is typed back', async () => {
  add.mockResolvedValue({});
  await openPage();
  await openEditor();
  await setText('Value of team', 'other');
  await setText('Value of team', 'one');
  await press(/^Save tags/);
  expect(add).not.toHaveBeenCalled();
  await setText('Value of team', '');
  await press('Save tags');
  await findUpdated();
  expect(inputs(add)).toStrictEqual([{ CertificateArn: ARN, Tags: [{ Key: 'team', Value: '' }] }]);
});

it.each([
  ['', 'value', 'Enter a key.'],
  ['team', '', 'This key is already used.'],
  ['aws:team', '', 'A key cannot begin with “aws:”.'],
])('does not send the key “%s” with the value “%s”', async (key, value, message) => {
  await openPage();
  await openEditor();
  await box('Key 1');
  await press('Add tag');
  await setText('Key 3', key);
  await setText('Value 3', value);
  await press('Save tags');
  const editor = present(dialog().findContent().findAttributeEditor(), 'tag editor');
  expect(editor.findRow(3)?.findField(1)?.findError()?.getElement()).toHaveTextContent(message);
  expect(await box('Key 3')).toHaveFocus();
  expect(add).not.toHaveBeenCalled();
});

it('removes by key alone in a call of its own, keeping what was saved when that is refused', async () => {
  add.mockResolvedValue({});
  remove.mockRejectedValueOnce(refusal(400, 'ValidationException', 'Not now')).mockResolvedValue({});
  await openPage();
  await openEditor();
  await setText('Value of team', 'two');
  tags.mockResolvedValue(held({ stage: 'local', team: 'two' }));
  await press('Save tags');
  await findUpdated();
  expect(await shown()).toEqual({ stage: 'local', team: 'two' });

  await openRemoval('stage');
  expect(dialog().findContent().getElement()).toHaveTextContent(`Remove tag stage from ${ARN} in your local emulator?`);
  expect(remove).not.toHaveBeenCalled();
  await press('Remove tag');
  await findRefusal('Could not remove the tag.');
  expect(result()).toHaveTextContent('Tags updated.');
  expect(await shown()).toEqual({ stage: 'local', team: 'two' });

  tags.mockResolvedValue(held({ team: 'two' }));
  await press('Remove tag');
  await closed();
  expect(await shown()).toEqual({ team: 'two' });
  expect(add).toHaveBeenCalledTimes(1);
  expect(inputs(remove)).toStrictEqual([
    { CertificateArn: ARN, Tags: [{ Key: 'stage' }] },
    { CertificateArn: ARN, Tags: [{ Key: 'stage' }] },
  ]);
});

describe('loading the tags to edit', () => {
  it.each(failures)('shows %s, lets nothing be saved and recovers on Retry', async (_, error, texts) => {
    await openPage();
    tags.mockRejectedValueOnce(error);
    await openEditor();
    await findReadState(texts[0]);
    const alert = within(dialog().getElement()).getByRole('alert');
    for (const text of texts) expect(alert).toHaveTextContent(text);
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(await button('Save tags')).toBeDisabled();
    fireEvent.submit(present(dialog().find('form'), 'form').getElement());
    expect(add).not.toHaveBeenCalled();
    await press('Retry');
    expect(await box('Value of team')).toHaveValue('one');
  });

  it('names a read the emulator does not implement', async () => {
    await openPage();
    tags.mockRejectedValue(refusal(501, 'NotImplemented', 'No'));
    await openEditor();
    await findReadState('Not implemented by the emulator');
    expect(dialog().findContent().getElement()).toHaveTextContent('501 Not Implemented for ListTagsForCertificate');
    expect(await button('Save tags')).toBeDisabled();
  });
});

const writes = [
  {
    name: 'saving',
    operation: 'AddTagsToCertificate',
    request: add,
    submit: 'Save tags',
    failed: 'Could not update tags.',
    opener: editButton,
    fill: async () => {
      await openEditor();
      await setText('Value of team', 'changed');
    },
    kept: async () => expect(await box('Value of team')).toHaveValue('changed'),
  },
  {
    name: 'removing',
    operation: 'RemoveTagsFromCertificate',
    request: remove,
    submit: 'Remove tag',
    failed: 'Could not remove the tag.',
    opener: () => screen.getByRole('button', { name: /^Remove tag team/ }),
    fill: () => openRemoval('team'),
    kept: () => Promise.resolve(expect(dialog().findContent().getElement()).toHaveTextContent('Remove tag team from')),
  },
] as const;

describe.each(writes)('$name', ({ operation, request, submit, failed, opener, fill, kept }) => {
  it('is sent once while pending, keeping focus and the tags shown', async () => {
    const answer = hold();
    request.mockReturnValue(answer.promise);
    await openPage();
    await fill();
    const send = await button(submit);
    send.focus();
    fireEvent.click(send);
    fireEvent.click(send);
    await waitFor(() => expect(request).toHaveBeenCalledTimes(1));
    expect(send).toHaveFocus();
    await kept();
    expect(await shown()).toEqual({ stage: 'local', team: 'one' });
    expect(results()).toHaveLength(0);
    await act(() => answer.resolve({}));
    await findUpdated();
    expect(request).toHaveBeenCalledTimes(1);
  });

  it.each(failures)('shows %s, keeps what was entered and sends it again', async (_, error, _read, texts) => {
    request.mockRejectedValueOnce(error).mockResolvedValue({});
    await openPage();
    await fill();
    await press(submit);
    const refused = await findRefusal(failed);
    for (const text of [operation, ...texts]) expect(refused).toHaveTextContent(text);
    await kept();
    await press(submit);
    await findUpdated();
    expect(inputs(request)[1]).toStrictEqual(inputs(request)[0]);
  });

  it('stays unavailable under its operation once the emulator answers 501', async () => {
    request.mockRejectedValue(refusal(501, 'NotImplemented', 'No'));
    await openPage();
    await fill();
    await press(submit);
    await findUnsupported(operation);
    await press('Cancel');
    await closed();
    expect(opener()).toHaveAttribute('aria-disabled', 'true');
    expect(opener()).toHaveAccessibleDescription(`${operation} is not implemented by the emulator.`);
    fireEvent.click(opener());
    expect(createWrapper().findModal()).toBeNull();
    expect(request).toHaveBeenCalledTimes(1);
  });

  it.each(['Cancel', 'Escape'])('writes nothing on %s and gives focus back', async (way) => {
    await openPage();
    opener().focus();
    await fill();
    await (way === 'Cancel' ? press('Cancel') : escape());
    await closed();
    await waitFor(() => expect(opener()).toHaveFocus());
    expect(request).not.toHaveBeenCalled();
  });
});

describe.each(['tags', 'certificate'] as const)('with the %s answering first', (first) => {
  it.each([
    ['an added tag', { stage: 'local', team: 'one', added: 'new' }],
    ['an overwritten tag', { stage: 'local', team: 'new' }],
    ['a removed tag', { stage: 'local' }],
  ])('keeps the receipt and the current rows of %s', async (change, after) => {
    add.mockResolvedValue({});
    remove.mockResolvedValue({});
    await openPage();
    if (change === 'a removed tag') {
      await openRemoval('team');
    } else {
      await openEditor();
      if (change === 'an added tag') {
        await box('Key 1');
        await press('Add tag');
        await setText('Key 3', 'added');
        await setText('Value 3', 'new');
      } else {
        await setText('Value of team', 'new');
      }
    }
    const [tagRead, detailRead] = [hold(), hold()];
    tags.mockReturnValueOnce(tagRead.promise);
    describeRequest.mockReturnValueOnce(detailRead.promise);
    await press(change === 'a removed tag' ? 'Remove tag' : 'Save tags');
    await findUpdated();
    await closed();
    const answers = [() => tagRead.resolve(held(after)), () => detailRead.resolve(described('REREAD'))];
    if (first === 'certificate') answers.reverse();
    for (const answer of answers) await act(() => answer());
    expect(await shown()).toEqual(after);
    await waitFor(() => expect(status()?.textContent).toBe('REREAD'));
    expect(result()).toHaveTextContent('Tags updated.');
    expect(editButton()).toHaveFocus();
  });
});
