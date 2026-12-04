import {
  DescribeRepositoriesCommand,
  ListTagsForResourceCommand,
  PutImageScanningConfigurationCommand,
  PutImageTagMutabilityCommand,
  TagResourceCommand,
  UntagResourceCommand,
  type DescribeRepositoriesCommandOutput,
  type ECRClient,
  type ListTagsForResourceCommandOutput,
  type Repository,
} from '@aws-sdk/client-ecr';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useRef } from 'react';
import { MemoryRouter, useLocation } from 'react-router';
import { beforeEach, expect, it, vi } from 'vitest';

import { createAwsClient } from '../../../../../../lib/aws/client-factory';
import { AreaRootContext } from '../../../area-root';
import type { AreaConnection } from '../../../components/emulator-line';
import { PageFlashContext } from '../../../components/page-flash';
import { PageResourcesContext } from '../../../components/page-resources';
import { useAreaFlash } from '../../../components/use-area-flash';
import { EDIT_REPOSITORY_PATH, editRepositoryPath, repositoryPath } from '../paths';
import { EditRepositoryPage } from './edit-repository-page';

vi.mock('../../../../../../lib/aws/client-factory', () => ({ createAwsClient: vi.fn() }));

const name = 'team/app';
const arn = 'arn:aws:ecr:us-east-1:000000000000:repository/team/app';
const endpoint = 'http://127.0.0.1:8306';
const emulator = { port: 9306, endpoint: 'https://127.0.0.1:9306' };
const connected = { kind: 'connected', checkedAt: 0, emulator } as const;
const repository = {
  repositoryArn: arn,
  repositoryName: name,
  imageTagMutability: 'IMMUTABLE_WITH_EXCLUSION',
  imageTagMutabilityExclusionFilters: [{ filterType: 'WILDCARD', filter: 'dev-*' }],
  imageScanningConfiguration: { scanOnPush: true },
  encryptionConfiguration: { encryptionType: 'KMS' },
} satisfies Repository;
const listedTags = [
  { Key: 'team', Value: 'dev' },
  { Key: '', Value: 'outside' },
  { Key: 'owner', Value: 'ops' },
];
const metadata = { httpStatusCode: 200 };
const described = { repositories: [repository], $metadata: metadata };
const tagged = { tags: listedTags, $metadata: metadata };

const describe = vi.fn<() => Promise<DescribeRepositoriesCommandOutput>>();
const listTags = vi.fn<() => Promise<ListTagsForResourceCommandOutput>>();
const update = vi.fn<(command: Update) => Promise<object>>();
const send = vi.fn();

type Update =
  PutImageTagMutabilityCommand | PutImageScanningConfigurationCommand | UntagResourceCommand | TagResourceCommand;

beforeEach(() => {
  describe.mockReset().mockResolvedValue(described);
  listTags.mockReset().mockResolvedValue(tagged);
  update.mockReset().mockResolvedValue({});
  send.mockReset().mockImplementation((command: DescribeRepositoriesCommand | ListTagsForResourceCommand | Update) => {
    if (command instanceof DescribeRepositoriesCommand) return describe();
    if (command instanceof ListTagsForResourceCommand) return listTags();
    return update(command);
  });
  vi.mocked(createAwsClient).mockReturnValue({ send } as unknown as ECRClient);
});

function refusal(code: string, message: string, status = 400) {
  return { name: code, message, $fault: 'client', $metadata: { httpStatusCode: status } };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((finish) => {
    resolve = finish;
  });
  return { promise, resolve };
}

function expectSaveAvailable() {
  const save = button('Save changes');
  expect(save).toBeEnabled();
  expect(save).not.toHaveAttribute('aria-disabled', 'true');
}

function open(path = editRepositoryPath(name), result: AreaConnection['result'] = connected) {
  const resources = vi.fn();
  const client = new QueryClient();
  function Area() {
    const root = useRef<HTMLDivElement>(null);
    const { pathname, search } = useLocation();
    const showingForm = pathname === EDIT_REPOSITORY_PATH;
    const { pageFlash, shown } = useAreaFlash(pathname, showingForm ? 0 : 1, true);
    return (
      <AreaRootContext.Provider value={root}>
        <div ref={root}>
          <PageResourcesContext.Provider value={resources}>
            <PageFlashContext.Provider value={pageFlash}>
              {shown?.items.map(({ key, item }) => (
                <div key={key} role="status">
                  {item.content}
                </div>
              ))}
              {showingForm && <EditRepositoryPage connection={{ engineOrigin: endpoint, result }} params={{}} />}
              <output aria-label="Current address">{pathname + search}</output>
            </PageFlashContext.Provider>
          </PageResourcesContext.Provider>
        </div>
      </AreaRootContext.Provider>
    );
  }

  const view = render(
    <MemoryRouter initialEntries={[path]}>
      <QueryClientProvider client={client}>
        <Area />
      </QueryClientProvider>
    </MemoryRouter>,
  );
  return { ...view, resources };
}

async function openForm() {
  const view = open();
  await screen.findByRole('button', { name: 'Save changes' });
  return view;
}

function button(name: string) {
  return screen.getByRole('button', { name });
}

function click(name: string) {
  fireEvent.click(button(name));
}

function scanToggle() {
  return screen.getByRole('checkbox', { name: 'Scan on push' });
}

function filterField() {
  return screen.getByRole('textbox', { name: 'Exclusion filters Exclusion filter' });
}

function tagKey(index: number) {
  const input = screen.getAllByRole('textbox', { name: 'Key' })[index];
  if (input === undefined) throw new Error('Expected a tag key field');
  return input;
}

function enter(input: HTMLElement, value: string) {
  fireEvent.change(input, { target: { value } });
}

function changeMutability(value = 'Mutable') {
  fireEvent.click(screen.getByRole('radio', { name: value }));
}

function changeValue(index: number, value: string) {
  const input = screen.getAllByRole('textbox', { name: 'Value - optional' })[index];
  if (input === undefined) throw new Error('Expected a tag value field');
  enter(input, value);
}

function expectAddress(path: string) {
  expect(screen.getByLabelText('Current address')).toHaveTextContent(path);
}

function expectUpdates(...expected: [new (...args: never[]) => Update, object][]) {
  expect(update).toHaveBeenCalledTimes(expected.length);
  for (const [index, [command, input]] of expected.entries()) {
    expect(update.mock.calls[index]?.[0]).toBeInstanceOf(command);
    expect(update.mock.calls[index]?.[0].input).toEqual(input);
  }
}

function updatedRepositoryRead() {
  return {
    repositories: [{ ...repository, imageTagMutability: 'MUTABLE' as const, imageTagMutabilityExclusionFilters: [] }],
    $metadata: metadata,
  };
}

it('loads the repository and its tags, names the frame resources and opens with the starting settings', async () => {
  const { resources } = open();
  expect(screen.getByText('Loading repository')).toBeInTheDocument();

  await screen.findByRole('button', { name: 'Save changes' });
  expect(screen.getByRole('heading', { level: 1, name: 'Edit repository' })).toBeInTheDocument();
  expect(
    screen.getByText('The name, the URI and the encryption of a repository cannot be changed.'),
  ).toBeInTheDocument();
  expect(screen.getByRole('radio', { name: 'Immutable, with exclusions' })).toBeChecked();
  expect(filterField()).toHaveValue('dev-*');
  expect(scanToggle()).toBeChecked();
  expect(screen.getAllByRole('textbox', { name: 'Key' }).map((input) => (input as HTMLInputElement).value)).toEqual([
    'team',
    '',
    'owner',
  ]);
  expect(
    screen.getAllByRole('textbox', { name: 'Value - optional' }).map((input) => (input as HTMLInputElement).value),
  ).toEqual(['dev', 'outside', 'ops']);
  expect(screen.queryByRole('textbox', { name: 'Repository name' })).not.toBeInTheDocument();
  expect(screen.queryByRole('heading', { name: 'Encryption' })).not.toBeInTheDocument();
  expect(resources).toHaveBeenCalledWith({ word: 'repositories' });
  expect(send.mock.calls[0]?.[0]).toMatchObject({ input: { repositoryNames: [name] } });
  expect(send.mock.calls[1]?.[0]).toMatchObject({ input: { resourceArn: arn } });
});

it.each([EDIT_REPOSITORY_PATH, editRepositoryPath('invalid name')])('shows not found for %s without a read', (path) => {
  open(path);
  expect(screen.getByText('Repository not found')).toBeInTheDocument();
  expect(send).not.toHaveBeenCalled();
});

it('shows repository not found without reading tags when the repository is not held', async () => {
  describe.mockRejectedValueOnce(refusal('RepositoryNotFoundException', 'Repository absent.'));
  open();

  expect(await screen.findByText('Repository not found')).toBeInTheDocument();
  expect(listTags).not.toHaveBeenCalled();
  expect(screen.queryByRole('button', { name: 'Save changes' })).not.toBeInTheDocument();
});

const failures = [
  { label: 'engine silence', error: new TypeError('Failed to fetch'), text: 'did not answer' },
  {
    label: 'emulator not started',
    error: refusal('EmulatorUnavailable', 'Start the emulator.', 502),
    result: {
      kind: 'emulator-unreachable',
      checkedAt: 0,
      emulator,
      reason: 'not_started',
      message: 'Start the emulator.',
    } as const,
    text: 'Not started on port 9306',
  },
  {
    label: 'emulator silence',
    error: refusal('EmulatorTimeout', 'The emulator timed out.', 502),
    text: 'The emulator did not answer',
  },
  { label: '501', error: refusal('NotImplemented', 'Refused.', 501), text: 'Not implemented by the emulator' },
  {
    label: 'access denied',
    error: refusal('AccessDeniedException', 'Missing permission.', 403),
    text: 'Missing permission.',
  },
  {
    label: 'other refusal',
    error: refusal('InvalidParameterException', 'Invalid input.'),
    text: 'InvalidParameterException: Invalid input.',
  },
];

it.each(
  ['DescribeRepositories', 'ListTagsForResource'].flatMap((operation) =>
    failures.map((failure) => ({ operation, ...failure })),
  ),
)('shows $label from $operation and opens the form after retry', async ({ operation, error, text, result, label }) => {
  const read = operation === 'DescribeRepositories' ? describe : listTags;
  read.mockRejectedValueOnce(error);
  const { container } = open(editRepositoryPath(name), result ?? connected);

  const retry = await screen.findByRole('button', { name: 'Retry' });
  expect(container).toHaveTextContent(text);
  if (label === '501') expect(container).toHaveTextContent(operation);
  expect(screen.queryByRole('button', { name: 'Save changes' })).not.toBeInTheDocument();
  fireEvent.click(retry);

  expect(await screen.findByRole('button', { name: 'Save changes' })).toBeInTheDocument();
  expect(read).toHaveBeenCalledTimes(2);
});

it('shows the empty key error before the first save', async () => {
  await openForm();
  expect(tagKey(1)).toHaveAccessibleDescription('Enter a key.');
});

it('reports no changes without a request', async () => {
  await openForm();
  click('Save changes');

  expect(screen.getByText('Nothing was changed.')).toBeInTheDocument();
  expect(update).not.toHaveBeenCalled();
  expect(describe).toHaveBeenCalledTimes(1);
  expect(listTags).toHaveBeenCalledTimes(1);
});

it('focuses an invalid filter and sends no update', async () => {
  await openForm();
  enter(filterField(), '');
  click('Save changes');

  expect(filterField()).toHaveFocus();
  expect(filterField()).toHaveAccessibleDescription(expect.stringContaining('Use 1 to 128 characters.'));
  expect(update).not.toHaveBeenCalled();
});

it('focuses a changed invalid tag, even when another empty key is unchanged', async () => {
  await openForm();
  enter(tagKey(2), 'aws:owner');
  click('Save changes');

  expect(tagKey(2)).toHaveFocus();
  expect(tagKey(2)).toHaveAccessibleDescription('A key cannot begin with “aws:”.');
  expect(update).not.toHaveBeenCalled();
});

it('leaves an unchanged empty key out of the update', async () => {
  await openForm();
  fireEvent.click(scanToggle());
  click('Save changes');

  await waitFor(() => expectAddress(repositoryPath(name)));
  expectUpdates([
    PutImageScanningConfigurationCommand,
    { repositoryName: name, imageScanningConfiguration: { scanOnPush: false } },
  ]);
});

it('sends all four changes in order, disables the form while saving, and hands over the success flash', async () => {
  const first = deferred<object>();
  update.mockReturnValueOnce(first.promise);
  const { container } = await openForm();
  changeMutability();
  fireEvent.click(scanToggle());
  const removeEmptyKey = createWrapper(container).findAttributeEditor()?.findRow(2)?.findRemoveButton();
  if (removeEmptyKey == null) throw new Error('Expected a remove button for the empty key');
  fireEvent.click(removeEmptyKey.getElement());
  changeValue(0, 'prod');
  click('Save changes');

  expectUpdates([PutImageTagMutabilityCommand, { repositoryName: name, imageTagMutability: 'MUTABLE' }]);
  expect(button('Save changes')).toHaveAttribute('aria-disabled', 'true');
  expect(screen.getByText('Saving changes')).toBeInTheDocument();
  expect(screen.getByRole('radio', { name: 'Mutable' })).toBeDisabled();
  expect(tagKey(0)).toBeDisabled();
  expect(scanToggle()).toBeDisabled();
  const form = tagKey(0).closest('form');
  if (form === null) throw new Error('Expected the edit form');
  fireEvent.submit(form);
  expect(update).toHaveBeenCalledTimes(1);

  await act(async () => first.resolve({}));
  expectAddress(repositoryPath(name));
  expect(screen.getByRole('status', { name: '' })).toHaveTextContent('Repository team/app saved.');
  expectUpdates(
    [PutImageTagMutabilityCommand, { repositoryName: name, imageTagMutability: 'MUTABLE' }],
    [PutImageScanningConfigurationCommand, { repositoryName: name, imageScanningConfiguration: { scanOnPush: false } }],
    [UntagResourceCommand, { resourceArn: arn, tagKeys: [''] }],
    [TagResourceCommand, { resourceArn: arn, tags: [{ Key: 'team', Value: 'prod' }] }],
  );
});

it('keeps the form and reads again when the first update is refused', async () => {
  update.mockRejectedValueOnce(refusal('InvalidParameterException', 'Mutability was refused.'));
  await openForm();
  changeMutability();
  fireEvent.click(scanToggle());
  click('Save changes');

  const failure = await screen.findByRole('alert');
  expect(failure).toHaveTextContent('PutImageTagMutability failed');
  expect(failure).toHaveTextContent('InvalidParameterException: Mutability was refused.');
  expect(failure).not.toHaveTextContent('Saved:');
  expect(screen.getByRole('radio', { name: 'Mutable' })).toBeChecked();
  expect(scanToggle()).not.toBeChecked();
  expect(update).toHaveBeenCalledTimes(1);
  expect(describe).toHaveBeenCalledTimes(2);
  expect(listTags).toHaveBeenCalledTimes(2);
});

async function beginPartialSave() {
  update.mockResolvedValueOnce({}).mockRejectedValueOnce(refusal('InvalidParameterException', 'Scanning was refused.'));
  await openForm();
  changeMutability();
  fireEvent.click(scanToggle());
  click('Save changes');

  const failure = await screen.findByRole('alert');
  expect(failure).toHaveTextContent(
    'Saved: tag mutability. Not saved: scan on push. PutImageScanningConfiguration: InvalidParameterException: Scanning was refused.',
  );
  return failure;
}

it('keeps the form after a later failure and sends only the parts still different after the reread', async () => {
  describe.mockResolvedValueOnce(described).mockResolvedValueOnce(updatedRepositoryRead());
  await beginPartialSave();

  expect(describe).toHaveBeenCalledTimes(2);
  expect(listTags).toHaveBeenCalledTimes(2);
  expect(screen.getByRole('radio', { name: 'Mutable' })).toBeChecked();
  expect(scanToggle()).not.toBeChecked();
  await waitFor(expectSaveAvailable);
  update.mockClear();
  click('Save changes');

  await waitFor(() => expectAddress(repositoryPath(name)));
  expectUpdates([
    PutImageScanningConfigurationCommand,
    { repositoryName: name, imageScanningConfiguration: { scanOnPush: false } },
  ]);
});

it('waits for the repository when the refreshed tags arrive first, retaining the failure and the form', async () => {
  const reread = deferred<DescribeRepositoriesCommandOutput>();
  describe.mockResolvedValueOnce(described).mockReturnValueOnce(reread.promise);
  const failure = await beginPartialSave();

  expect(listTags).toHaveBeenCalledTimes(2);
  expect(failure).toHaveTextContent('Saved: tag mutability.');
  expect(screen.getByRole('radio', { name: 'Mutable' })).toBeChecked();
  expect(scanToggle()).not.toBeChecked();
  expect(button('Save changes')).toBeDisabled();
  await act(async () => reread.resolve(updatedRepositoryRead()));
  expect(failure).toHaveTextContent('Not saved: scan on push.');
  expectSaveAvailable();

  update.mockClear();
  click('Save changes');
  await waitFor(() => expectAddress(repositoryPath(name)));
  expectUpdates([
    PutImageScanningConfigurationCommand,
    { repositoryName: name, imageScanningConfiguration: { scanOnPush: false } },
  ]);
});

it('keeps the form and save failure when the reread fails, then allows save after Retry', async () => {
  describe.mockResolvedValueOnce(described).mockResolvedValue(updatedRepositoryRead());
  listTags
    .mockResolvedValueOnce(tagged)
    .mockRejectedValueOnce(refusal('EmulatorUnavailable', 'Emulator unavailable.', 502));
  const failure = await beginPartialSave();

  expect(await screen.findByText('The emulator did not answer')).toBeInTheDocument();
  expect(failure).toHaveTextContent('Saved: tag mutability.');
  expect(screen.getByRole('radio', { name: 'Mutable' })).toBeChecked();
  expect(scanToggle()).not.toBeChecked();
  expect(button('Save changes')).toBeDisabled();
  click('Retry');
  await waitFor(expectSaveAvailable);
  expect(describe).toHaveBeenCalledTimes(3);
  expect(listTags).toHaveBeenCalledTimes(3);
  expect(failure).toHaveTextContent('Not saved: scan on push.');
});

it('replaces the form and save failure when the reread finds no repository', async () => {
  describe.mockResolvedValueOnce(described).mockRejectedValueOnce(refusal('RepositoryNotFoundException', 'Absent.'));
  update.mockRejectedValueOnce(refusal('InvalidParameterException', 'Update refused.'));
  await openForm();

  fireEvent.click(scanToggle());
  click('Save changes');

  expect(await screen.findByRole('heading', { name: 'Repository not found' })).toBeInTheDocument();
  expect(describe).toHaveBeenCalledTimes(2);
  expect(screen.queryByRole('checkbox', { name: 'Scan on push' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Save changes' })).not.toBeInTheDocument();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
});

it('keeps Save changes visible and unavailable when mutability answers 501, then saves scan on push after resetting mutability', async () => {
  update.mockRejectedValueOnce(refusal('NotImplemented', 'Refused.', 501));
  await openForm();
  changeMutability('Mutable, with exclusions');
  fireEvent.click(scanToggle());
  click('Save changes');

  expect(await screen.findByText('Not implemented by the emulator')).toBeInTheDocument();
  expect(screen.getByRole('alert')).toHaveTextContent('PutImageTagMutability');
  expect(screen.getByRole('radio', { name: 'Mutable, with exclusions' })).toBeChecked();
  expect(scanToggle()).not.toBeChecked();
  expect(update).toHaveBeenCalledTimes(1);
  expect(button('Save changes')).toBeDisabled();
  await waitFor(() => expect(screen.getByRole('radio', { name: 'Mutable, with exclusions' })).not.toBeDisabled());
  changeMutability('Immutable, with exclusions');

  expectSaveAvailable();
  update.mockClear();
  click('Save changes');
  await waitFor(() => expectAddress(repositoryPath(name)));
  expectUpdates([
    PutImageScanningConfigurationCommand,
    { repositoryName: name, imageScanningConfiguration: { scanOnPush: false } },
  ]);
});

it('shows the saved parts and unavailable submit when TagResource is the last call and answers 501', async () => {
  update
    .mockResolvedValueOnce({})
    .mockResolvedValueOnce({})
    .mockRejectedValueOnce(refusal('NotImplemented', 'Refused.', 501));
  await openForm();
  changeMutability();
  fireEvent.click(scanToggle());
  changeValue(0, 'prod');
  click('Save changes');

  expect(await screen.findByText('Not implemented by the emulator')).toBeInTheDocument();
  expect(screen.getByRole('alert')).toHaveTextContent(
    'Saved: tag mutability, scan on push. Not saved: added and changed resource tags. TagResource:',
  );
  expect(update).toHaveBeenCalledTimes(3);
  expect(button('Save changes')).toBeDisabled();
});

it('cancels immediately with no changes', async () => {
  await openForm();
  click('Cancel');

  expectAddress(repositoryPath(name));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(update).not.toHaveBeenCalled();
});

it('asks before discarding changes and leaves without a write', async () => {
  await openForm();
  fireEvent.click(scanToggle());
  click('Cancel');

  const dialog = await screen.findByRole('dialog');
  expect(within(dialog).getByText('Discard what you entered?')).toBeInTheDocument();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Discard' }));
  expectAddress(repositoryPath(name));
  expect(update).not.toHaveBeenCalled();
});
