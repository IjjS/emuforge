import { EKSClient } from '@aws-sdk/client-eks';
import { KMSClient } from '@aws-sdk/client-kms';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useRef, useState } from 'react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { present } from '../../../../../../test/home-test-kit';
import { AreaRootContext } from '../../../area-root';
import type { FlashResult } from '../../../components/page-flash';
import { useCluster } from '../queries';
import { ClusterEncryptionSection } from './cluster-encryption-section';
import { ClusterTagsSection } from './cluster-tags-section';
import { showsAssociationResult } from './models';

// The two sections on a page of the test's own, which reads the record and holds the results as the detail page does.

const CONNECTION = { result: undefined, engineOrigin: 'http://127.0.0.1:9962' };
const NAME = 'orders';
const ARN = 'arn:aws:eks:us-east-1:000000000000:cluster/orders';
const keyArn = (id: string) => `arn:aws:kms:us-east-1:000000000000:key/${id}`;

type Answer = (input: unknown) => Promise<unknown>;
const answers = {
  DescribeCluster: vi.fn<Answer>(),
  ListTagsForResource: vi.fn<Answer>(),
  TagResource: vi.fn<Answer>(),
  UntagResource: vi.fn<Answer>(),
  AssociateEncryptionConfig: vi.fn<Answer>(),
  ListKeys: vi.fn<Answer>(),
  ListAliases: vi.fn<Answer>(),
  DescribeKey: vi.fn<Answer>(),
};
const {
  DescribeCluster: describeCluster,
  ListTagsForResource: listTags,
  TagResource: tag,
  UntagResource: untag,
  AssociateEncryptionConfig: associate,
} = answers;

const encrypted = (id: string) => ({
  encryptionConfig: [{ resources: ['secrets'], provider: { keyArn: keyArn(id) } }],
});
const CONNECTOR = { connectorConfig: { provider: 'GKE' } };
const cluster = (settings: object = {}) => ({ cluster: { name: NAME, arn: ARN, status: 'ACTIVE', ...settings } });

beforeEach(() => {
  for (const [operation, answer] of Object.entries(answers)) {
    answer.mockReset().mockRejectedValue(new Error(`Unexpected ${operation}`));
  }
  describeCluster.mockResolvedValue(cluster());
  listTags.mockResolvedValue({ tags: { stage: 'local', team: 'one' } });
  answers.ListKeys.mockResolvedValue({ Keys: [{ KeyId: 'k-1' }, { KeyId: 'k-off' }] });
  answers.ListAliases.mockResolvedValue({ Aliases: [] });
  answers.DescribeKey.mockImplementation(async (input) => {
    const { KeyId } = input as { KeyId: string };
    return { KeyMetadata: { Arn: keyArn(KeyId), KeyState: KeyId === 'k-off' ? 'Disabled' : 'Enabled' } };
  });
  for (const client of [EKSClient, KMSClient]) {
    vi.spyOn(
      client.prototype as unknown as { send: (command: { input: unknown }) => Promise<unknown> },
      'send',
    ).mockImplementation((command) =>
      answers[command.constructor.name.replace(/Command$/, '') as keyof typeof answers](command.input),
    );
  }
});

afterEach(() => {
  vi.restoreAllMocks();
});

type Fallback = 'retry' | 'page';

/**
 * With a `fallback`, the page keeps the section hidden while the record cannot be read, as the detail page does, and
 * names what takes focus meanwhile: its Retry, which goes with the next read, or the page itself, which stays.
 */
function Page({ fallback }: { fallback: Fallback | undefined }) {
  const root = useRef<HTMLDivElement>(null);
  const read = useCluster(CONNECTION.engineOrigin, NAME);
  const [refreshes, setRefreshes] = useState(0);
  const [result, setResult] = useState<FlashResult>();
  const [updateId, setUpdateId] = useState<string>();
  const record = read.value?.found ? read.value.value : undefined;
  const [latest, setLatest] = useState(record);
  if (record !== undefined && record !== latest) setLatest(record);
  const known = record ?? (fallback && latest);
  const hidden = record === undefined;
  const retry = useRef<HTMLButtonElement>(null);
  const shared = {
    connection: CONNECTION,
    refreshes,
    onRefreshCluster: read.refresh,
    onResult: setResult,
  };
  return (
    <AreaRootContext value={root}>
      <div ref={root} role="group" aria-label="Page" tabIndex={-1}>
        <output aria-label="Result">{result?.[0].content}</output>
        <output aria-label="Update">{updateId}</output>
        <output aria-label="Status">{record?.status}</output>
        <button onClick={() => setRefreshes((current) => current + 1)}>Refresh</button>
        <button onClick={read.refresh}>Read cluster</button>
        {fallback && read.failure !== undefined && (
          <button ref={retry} onClick={read.refresh}>
            Retry
          </button>
        )}
        {known && (
          <>
            <ClusterTagsSection {...shared} cluster={known} />
            <div hidden={hidden}>
              <ClusterEncryptionSection
                {...shared}
                cluster={known}
                onUpdateSubmitted={setUpdateId}
                focusFallback={hidden ? { retry, page: root }[fallback ?? 'page'] : undefined}
              />
            </div>
          </>
        )}
      </div>
    </AreaRootContext>
  );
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

const inputs = (answer: ReturnType<typeof vi.fn<Answer>>) => answer.mock.calls.map(([input]) => input);
const table = () => present(createWrapper().findTable(), 'tags table');
const dialog = () => present(createWrapper().findModal(), 'dialog');
const closed = () => waitFor(() => expect(createWrapper().findModal()).toBeNull());
const inDialog = (name: string | RegExp) => within(dialog().getElement()).getByRole('button', { name });
const press = (name: string | RegExp) => fireEvent.click(inDialog(name));
const box = (name: string) => screen.getByRole('textbox', { name });
const setText = (name: string, value: string) => fireEvent.change(box(name), { target: { value } });
const pageButton = (name: string) => screen.getByRole('button', { name: new RegExp(`^${name}`) });
const result = () => screen.getByLabelText('Result').textContent;
const findResult = (text: string) => waitFor(() => expect(result()).toBe(text));

/** The tags the section shows. */
const rows = () =>
  Object.fromEntries(
    table()
      .findRows()
      .map((_, index) =>
        [2, 3].map(
          (column) =>
            table()
              .findBodyCell(index + 1, column)
              ?.getElement().textContent,
        ),
      ),
  ) as Record<string, string>;
const findRows = (tags: Record<string, string>) => waitFor(() => expect(rows()).toEqual(tags));

async function openPage(fallback?: Fallback) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <Page fallback={fallback} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await screen.findByRole('button', { name: /^Edit tags/ });
}

async function openDialog(opener: string) {
  pageButton(opener).focus();
  fireEvent.click(pageButton(opener));
  await waitFor(() => expect(createWrapper().findModal()).not.toBeNull());
}

async function openEditor() {
  await openDialog('Edit tags');
  await screen.findByRole('button', { name: 'Add tag' });
}

async function openRemoval(...keys: string[]) {
  for (const key of keys) fireEvent.click(await screen.findByRole('checkbox', { name: `Select tag ${key}` }));
  await openDialog('Remove tags');
}

const keySelect = () => present(dialog().findContent().findSelect(), 'key select');

async function chooseKey(id = 'k-1') {
  keySelect().openDropdown();
  await waitFor(() => expect(keySelect().findDropdown().findOptionByValue(keyArn(id))).not.toBeNull());
  keySelect().selectOptionByValue(keyArn(id));
}

async function openAssociation() {
  await openDialog('Associate encryption key');
  await chooseKey();
}

describe('reading the tags', () => {
  it.each([
    ['managed cluster', {}],
    ['registration', CONNECTOR],
  ])('of a %s shows them by its returned ARN, and no tags when there are none', async (_, settings) => {
    describeCluster.mockResolvedValue(cluster(settings));
    listTags.mockResolvedValueOnce({ tags: { 'aws:origin': 'stack', empty: '' } });
    await openPage();
    await findRows({ 'aws:origin': 'stack', empty: '–' });
    expect(inputs(listTags)).toStrictEqual([{ resourceArn: ARN }]);

    listTags.mockResolvedValue({ tags: {} });
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    expect(await screen.findByText('No tags')).toBeInTheDocument();
    expect(inputs(listTags)).toHaveLength(2);
  });

  it('shows a failure in the section alone and recovers on Retry', async () => {
    listTags.mockRejectedValueOnce(refusal(403, 'AccessDeniedException', 'Denied locally'));
    await openPage();
    const alert = await within(table().getElement()).findByRole('alert');
    expect(alert).toHaveTextContent('ListTagsForResource was refused: Denied locally');
    expect(screen.queryByText('No tags')).not.toBeInTheDocument();
    expect(pageButton('Associate encryption key')).toBeEnabled();
    fireEvent.click(within(alert).getByRole('button', { name: 'Retry' }));
    await findRows({ stage: 'local', team: 'one' });
  });

  it('says it is loading until the answer arrives', async () => {
    const answer = hold();
    listTags.mockReturnValueOnce(answer.promise);
    await openPage();
    expect(table().findLoadingText()?.getElement()).toHaveTextContent('Loading tags');
    await act(async () => answer.resolve({ tags: { a: 'b' } }));
    await findRows({ a: 'b' });
  });
});

describe('editing the tags', () => {
  it('starts from the current pairs and sends only the changed and new ones', async () => {
    tag.mockResolvedValue({});
    await openPage();
    // Changed outside Studio after the page read them.
    listTags.mockResolvedValue({ tags: { stage: 'shared', team: 'two', outside: '' } });
    await openEditor();
    expect(box('Value of stage')).toHaveValue('shared');
    expect(box('Key 1')).toHaveAttribute('readonly');
    expect(inDialog(/^Save tags/)).toHaveAttribute('aria-disabled', 'true');

    setText('Value of team', 'three');
    setText('Value of team', 'two');
    press(/^Save tags/);
    expect(tag).not.toHaveBeenCalled();
    setText('Value of team', '');
    press('Add tag');
    setText('Key 4', 'aws:origin');
    setText('Value 4', 'stack');
    press('Save tags');
    await findResult('Tags saved for orders.');
    await closed();
    expect(inputs(tag)).toStrictEqual([{ resourceArn: ARN, tags: { team: '', 'aws:origin': 'stack' } }]);
    expect(untag).not.toHaveBeenCalled();
  });

  it('marks a blank or repeated new key and sends nothing', async () => {
    await openPage();
    await openEditor();
    press('Add tag');
    press('Add tag');
    setText('Key 4', 'team');
    press('Save tags');
    const editor = present(dialog().findContent().findAttributeEditor(), 'tag editor');
    const error = (row: number) => editor.findRow(row)?.findField(1)?.findError()?.getElement().textContent;
    expect([1, 2, 3, 4].map(error)).toEqual([undefined, undefined, 'Enter a key.', 'This key is already used.']);
    expect(box('Key 3')).toHaveFocus();
    press('Remove row 3');
    expect(error(3)).toBe('This key is already used.');
    expect(tag).not.toHaveBeenCalled();
  });

  it('shows a failed read in the dialog, lets nothing be saved and recovers on Retry', async () => {
    await openPage();
    await findRows({ stage: 'local', team: 'one' });
    listTags.mockRejectedValueOnce(refusal(500, 'ServerException', 'Not now'));
    await openDialog('Edit tags');
    const alert = await within(dialog().getElement()).findByRole('alert');
    expect(alert).toHaveTextContent('Not now');
    expect(inDialog(/^Save tags/)).toHaveAttribute('aria-disabled', 'true');
    expect(rows()).toEqual({ stage: 'local', team: 'one' });
    press('Retry');
    await waitFor(() => expect(box('Value of team')).toHaveValue('one'));
  });
});

describe('removing tags', () => {
  it('names the selected keys and the cluster, and sends those keys once confirmed', async () => {
    listTags.mockResolvedValue({ tags: { stage: 'local', team: 'one', 'aws:origin': 'stack' } });
    untag.mockResolvedValue({});
    await openPage();
    await findRows({ stage: 'local', team: 'one', 'aws:origin': 'stack' });
    expect(pageButton('Remove tags')).toHaveAttribute('aria-disabled', 'true');
    await openRemoval('stage', 'aws:origin');
    const content = dialog().findContent().getElement();
    expect(content).toHaveTextContent('Remove these tags from orders in your local emulator?');
    expect(
      within(content)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual(['stage', 'aws:origin']);
    press('Cancel');
    await closed();
    expect(untag).not.toHaveBeenCalled();

    await openDialog('Remove tags');
    listTags.mockResolvedValue({ tags: { team: 'one' } });
    press('Remove tags');
    await findResult('Tags removed from orders.');
    await findRows({ team: 'one' });
    expect(inputs(untag)).toStrictEqual([{ resourceArn: ARN, tagKeys: ['stage', 'aws:origin'] }]);
    expect(tag).not.toHaveBeenCalled();
    expect(pageButton('Remove tags')).toHaveAttribute('aria-disabled', 'true');
  });
});

describe('secrets encryption', () => {
  it('needs an enabled key, then associates it with the named cluster and hands over the update', async () => {
    associate.mockResolvedValue({ update: { id: 'u-1' } });
    await openPage();
    expect(screen.getByText('No KMS key is associated with secrets.')).toBeInTheDocument();
    await openDialog('Associate encryption key');
    expect(dialog().findContent().getElement()).toHaveTextContent(
      'Associate this key with secrets on orders? You cannot associate a second key.',
    );
    press('Associate key');
    expect(dialog().findContent().getElement()).toHaveTextContent('Choose a KMS key.');
    expect(associate).not.toHaveBeenCalled();

    await chooseKey();
    expect(dialog().findContent().getElement()).not.toHaveTextContent('Choose a KMS key.');
    expect(dialog().findContent().getElement()).toHaveTextContent(keyArn('k-1'));
    describeCluster.mockResolvedValue(cluster(encrypted('k-1')));
    press('Associate key');
    await findResult('Update u-1 requested for orders.');
    expect(screen.getByLabelText('Update')).toHaveTextContent('u-1');
    expect(inputs(associate)).toStrictEqual([{ clusterName: NAME, ...encrypted('k-1') }]);
    expect(await screen.findByText('Encrypted resources')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Associate/ })).not.toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Secrets encryption' })).toHaveFocus();
  });

  it('offers only enabled keys, a page at a time, and reads them afresh on each opening', async () => {
    await openPage();
    await openDialog('Associate encryption key');
    const option = (id: string) => keySelect().findDropdown().findOptionByValue(keyArn(id));
    answers.ListKeys.mockResolvedValueOnce({ Keys: [{ KeyId: 'k-1' }, { KeyId: 'k-off' }], NextMarker: 'm-1' });
    keySelect().openDropdown();
    await waitFor(() => expect(option('k-1')).not.toBeNull());
    expect(option('k-off')).toBeNull();
    answers.ListKeys.mockResolvedValue({ Keys: [{ KeyId: 'k-2' }] });
    press('Load more');
    await waitFor(() => expect(option('k-2')).not.toBeNull());
    expect(inputs(answers.ListKeys)).toStrictEqual([{}, { Marker: 'm-1' }]);
    keySelect().closeDropdown();
    keySelect().openDropdown();
    await waitFor(() => expect(option('k-2')).not.toBeNull());
    expect(option('k-1')).toBeNull();
  });

  it('shows the key a cluster has and offers no second one', async () => {
    describeCluster.mockResolvedValue(cluster(encrypted('k-9')));
    await openPage();
    expect(screen.getByRole('group', { name: 'Secrets encryption' })).toHaveTextContent(keyArn('k-9'));
    expect(screen.getByRole('button', { name: 'Copy KMS key ARN' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Associate/ })).not.toBeInTheDocument();
  });

  const AWAITED = 'Update u-1 requested. Refresh to read the key.';
  const NO_KEY = 'No KMS key is associated with secrets.';
  const encryption = () => screen.getByRole('group', { name: 'Secrets encryption' });
  const opener = () =>
    present(
      createWrapper()
        .findAllButtons()
        .find((each) => each.getElement().textContent.startsWith('Associate encryption key')),
      'association button',
    );
  const readCluster = () => fireEvent.click(screen.getByRole('button', { name: 'Read cluster' }));
  const findStatus = (status: string) =>
    waitFor(() => expect(screen.getByLabelText('Status')).toHaveTextContent(status));

  function expectAwaited() {
    expect(encryption()).toHaveTextContent(AWAITED);
    expect(encryption()).not.toHaveTextContent(NO_KEY);
    expect(opener().isDisabled()).toBe(true);
    expect(opener().getElement()).toHaveAccessibleDescription(AWAITED);
    opener().click();
    expect(createWrapper().findModal()).toBeNull();
  }

  it('names the accepted update and offers no second association until a later read shows the key', async () => {
    associate.mockResolvedValue({ update: { id: 'u-1' } });
    await openPage();
    await openAssociation();
    const reread = hold();
    describeCluster.mockReturnValueOnce(reread.promise);
    press('Associate key');
    await closed();
    // The page still holds the settled record from before the association.
    expect(screen.getByLabelText('Status')).toHaveTextContent('ACTIVE');
    expectAwaited();
    await waitFor(() => expect(opener().getElement()).toHaveFocus());

    await act(async () => reread.resolve(cluster({ status: 'UPDATING' })));
    await findStatus('UPDATING');
    expectAwaited();
    expect(opener().getElement()).toHaveFocus();

    describeCluster.mockResolvedValue(cluster(encrypted('k-1')));
    readCluster();
    await waitFor(() => expect(encryption()).toHaveTextContent(keyArn('k-1')));
    expect(encryption()).not.toHaveTextContent(AWAITED);
    expect(encryption()).toHaveFocus();
    expect(associate).toHaveBeenCalledTimes(1);
  });

  it('offers the association again once a later read is settled without a key, whatever update follows', async () => {
    associate.mockResolvedValue({ update: { id: 'u-1' } });
    await openPage();
    await openAssociation();
    describeCluster.mockResolvedValue(cluster({ status: 'UPDATING' }));
    press('Associate key');
    await findStatus('UPDATING');
    expectAwaited();
    for (const status of ['ACTIVE', 'UPDATING']) {
      describeCluster.mockResolvedValue(cluster({ status }));
      readCluster();
      await findStatus(status);
      expect(encryption()).toHaveTextContent(NO_KEY);
      expect(opener().isDisabled()).toBe(false);
    }
  });

  it('reads the cluster again on a refusal, and shows the key it has by then behind the kept draft', async () => {
    associate.mockRejectedValue(refusal(400, 'InvalidParameterException', 'Encryption is already enabled'));
    await openPage();
    await openAssociation();
    describeCluster.mockResolvedValue(cluster(encrypted('k-9')));
    press('Associate key');
    await waitFor(() => expect(encryption()).toHaveTextContent(keyArn('k-9')));
    expect(describeCluster).toHaveBeenCalledTimes(2);
    const content = dialog().findContent();
    expect(content.findAlert()?.getElement()).toHaveTextContent('Encryption is already enabled');
    expect(content.getElement()).toHaveTextContent(keyArn('k-1'));
    expect(inDialog(/^Associate key/)).toHaveAccessibleDescription('A KMS key is already associated with secrets.');
    press(/^Associate key/);
    expect(associate).toHaveBeenCalledTimes(1);
    press('Cancel');
    await closed();
    await waitFor(() => expect(encryption()).toHaveFocus());
  });

  it('keeps focus in the section when the key is read only after the refused dialog is dismissed', async () => {
    associate.mockRejectedValue(refusal(400, 'InvalidParameterException', 'Encryption is already enabled'));
    await openPage();
    await openAssociation();
    const reread = hold();
    describeCluster.mockReturnValueOnce(reread.promise);
    press('Associate key');
    await waitFor(() => expect(describeCluster).toHaveBeenCalledTimes(2));
    press('Cancel');
    await closed();
    await waitFor(() => expect(opener().getElement()).toHaveFocus());
    await act(async () => reread.resolve(cluster(encrypted('k-9'))));
    await waitFor(() => expect(encryption()).toHaveTextContent(keyArn('k-9')));
    expect(encryption()).toHaveFocus();
  });

  describe('while the page hides the section after a failed read', () => {
    const retry = () => screen.findByRole('button', { name: 'Retry' });

    async function failRead() {
      describeCluster.mockRejectedValueOnce(refusal(400, 'ServerException', 'Not now'));
      readCluster();
      await retry();
      expect(screen.queryByRole('group', { name: 'Secrets encryption' })).not.toBeInTheDocument();
    }

    it('gives focus to the fallback on dismissal, then to the section once the key is read', async () => {
      await openPage('retry');
      await openAssociation();
      await failRead();
      press('Cancel');
      await closed();
      expect(await retry()).toHaveFocus();

      describeCluster.mockResolvedValue(cluster(encrypted('k-9')));
      fireEvent.click(await retry());
      await waitFor(() => expect(encryption()).toHaveTextContent(keyArn('k-9')));
      expect(encryption()).toHaveFocus();
    });

    it('gives focus to the fallback when the association is accepted', async () => {
      const write = hold();
      associate.mockReturnValue(write.promise);
      await openPage('page');
      await openAssociation();
      press('Associate key');
      await failRead();
      describeCluster.mockRejectedValue(refusal(400, 'ServerException', 'Not now'));
      await act(async () => write.resolve({ update: { id: 'u-1' } }));
      await closed();
      await findResult('Update u-1 requested for orders.');
      await retry();
      expect(screen.getByRole('group', { name: 'Page' })).toHaveFocus();
    });

    it('gives focus to the fallback when a key was read before the section was hidden', async () => {
      associate.mockRejectedValue(refusal(400, 'InvalidParameterException', 'Encryption is already enabled'));
      await openPage('retry');
      await openAssociation();
      describeCluster.mockResolvedValue(cluster(encrypted('k-9')));
      press('Associate key');
      await waitFor(() => expect(encryption()).toHaveTextContent(keyArn('k-9')));
      await failRead();
      press('Cancel');
      await closed();
      expect(await retry()).toHaveFocus();

      fireEvent.click(await retry());
      await waitFor(() => expect(encryption()).toHaveFocus());
    });

    it('leaves focus the user moved after the dismissal', async () => {
      await openPage('retry');
      await openAssociation();
      await failRead();
      press('Cancel');
      await closed();
      expect(await retry()).toHaveFocus();
      const elsewhere = screen.getByRole('button', { name: 'Refresh' });
      elsewhere.focus();

      describeCluster.mockResolvedValue(cluster({ status: 'UPDATING' }));
      readCluster();
      await findStatus('UPDATING');
      expect(elsewhere).toHaveFocus();
      await failRead();
      expect(elsewhere).toHaveFocus();
      describeCluster.mockResolvedValue(cluster(encrypted('k-9')));
      readCluster();
      await waitFor(() => expect(encryption()).toHaveTextContent(keyArn('k-9')));
      expect(elsewhere).toHaveFocus();
    });

    it('gives focus to the button that opened the dialog when the section shows again before the dismissal', async () => {
      await openPage('retry');
      await openAssociation();
      await failRead();
      readCluster();
      await waitFor(() => expect(encryption()).toBeInTheDocument());
      press('Cancel');
      await closed();
      await waitFor(() => expect(opener().getElement()).toHaveFocus());
    });
  });

  it('does not read the cluster again for an association the emulator does not implement', async () => {
    associate.mockRejectedValue(refusal(501, 'NotImplemented', 'No'));
    await openPage();
    await openAssociation();
    press('Associate key');
    await waitFor(() => expect(dialog().findContent().findAlert()).not.toBeNull());
    expect(describeCluster).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['UPDATING', {}, false],
    ['ACTIVE', {}, true],
    ['FAILED', {}, true],
    ['DELETING', {}, false],
    ['UPDATING', encrypted('k-1'), true],
  ] as const)('takes %s with %o as the end of an association: %s', (status, settings, ended) => {
    expect(showsAssociationResult({ name: NAME, status, ...settings })).toBe(ended);
  });

  it('is not shown for a registration', async () => {
    describeCluster.mockResolvedValue(cluster(CONNECTOR));
    await openPage();
    expect(screen.queryByText('Secrets encryption')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Associate/ })).not.toBeInTheDocument();
  });
});

const WRITES = [
  {
    name: 'saving tags',
    operation: 'TagResource',
    answer: tag,
    opener: 'Edit tags',
    submit: 'Save tags',
    failed: 'Could not save the tags.',
    done: 'Tags saved for orders.',
    after: { record: {}, tags: { stage: 'local', team: 'changed' } },
    fill: async () => {
      await openEditor();
      setText('Value of team', 'changed');
    },
    expectKept: () => expect(box('Value of team')).toHaveValue('changed'),
  },
  {
    name: 'removing tags',
    operation: 'UntagResource',
    answer: untag,
    opener: 'Remove tags',
    submit: 'Remove tags',
    failed: 'Could not remove the tags.',
    done: 'Tags removed from orders.',
    after: { record: {}, tags: { stage: 'local' } },
    fill: () => openRemoval('team'),
    expectKept: () => {
      expect(within(dialog().getElement()).getByRole('listitem')).toHaveTextContent('team');
      expect(table().findSelectedRows()).toHaveLength(1);
    },
  },
  {
    name: 'associating a key',
    operation: 'AssociateEncryptionConfig',
    answer: associate,
    opener: 'Associate encryption key',
    submit: 'Associate key',
    failed: 'Could not associate the key.',
    done: 'Update u-1 requested for orders.',
    after: { record: encrypted('k-1'), tags: { stage: 'local', team: 'one' } },
    fill: openAssociation,
    expectKept: () => expect(dialog().findContent().getElement()).toHaveTextContent(keyArn('k-1')),
  },
];

describe.each(WRITES)('$name', ({ operation, answer, opener, submit, failed, done, after, fill, expectKept }) => {
  const accepted = { update: { id: 'u-1' } };
  const findAlert = async (header: string) => {
    const alert = () => createWrapper().findModal()?.findContent().findAlert();
    await waitFor(() => expect(alert()?.findHeader()?.getElement()).toHaveTextContent(header));
    return present(alert(), 'refusal').getElement();
  };

  it('is sent once while pending, keeping focus and what was entered', async () => {
    const pending = hold();
    answer.mockReturnValue(pending.promise);
    await openPage();
    await fill();
    const send = inDialog(submit);
    send.focus();
    fireEvent.click(send);
    fireEvent.click(send);
    fireEvent.submit(present(dialog().find('form'), 'form').getElement());
    await waitFor(() => expect(answer).toHaveBeenCalledTimes(1));
    expect(send).toHaveFocus();
    expect(inDialog('Cancel')).toBeDisabled();
    expectKept();
    expect(result()).toBe('');
    await act(async () => pending.resolve(accepted));
    await findResult(done);
    await closed();
    expect(answer).toHaveBeenCalledTimes(1);
  });

  it.each([
    [refusal(403, 'AccessDeniedException', 'Denied locally'), 'was refused: Denied locally'],
    [refusal(400, 'InvalidRequestException', 'Already set'), 'InvalidRequestException: Already set'],
    [refusal(503, 'EmulatorUnavailable', 'Stopped'), 'The emulator is not answering. Check the emulator and retry.'],
    [new TypeError('network'), 'The engine is not answering. Start the engine and retry.'],
  ])('keeps what was entered with the reason of a refusal, and sends it again', async (error, reason) => {
    answer.mockRejectedValueOnce(error).mockResolvedValue(accepted);
    await openPage();
    await fill();
    press(submit);
    const refused = await findAlert(failed);
    expect(refused).toHaveTextContent(operation);
    expect(refused).toHaveTextContent(reason);
    expectKept();
    expect(result()).toBe('');
    press(submit);
    await findResult(done);
    expect(inputs(answer)[1]).toStrictEqual(inputs(answer)[0]);
  });

  it('starts without the last refusal when it is opened again', async () => {
    answer.mockRejectedValue(refusal(400, 'InvalidRequestException', 'Already set'));
    await openPage();
    await fill();
    press(submit);
    await findAlert(failed);
    press('Cancel');
    await closed();
    await waitFor(() => expect(pageButton(opener)).toHaveFocus());
    await openDialog(opener);
    expect(dialog().findContent().findAlert()).toBeNull();
  });

  it('stays unavailable under its operation once the emulator answers 501', async () => {
    answer.mockRejectedValue(refusal(501, 'NotImplemented', 'No'));
    await openPage();
    await fill();
    press(submit);
    expect(await findAlert('Not implemented by the emulator')).toHaveTextContent(operation);
    expectKept();
    press('Cancel');
    await closed();
    expect(pageButton(opener)).toHaveAttribute('aria-disabled', 'true');
    expect(pageButton(opener)).toHaveAccessibleDescription(`${operation} is not implemented by the emulator.`);
    fireEvent.click(pageButton(opener));
    expect(createWrapper().findModal()).toBeNull();
    expect(answer).toHaveBeenCalledTimes(1);
  });

  it.each(['record', 'tags'] as const)('keeps its result with the %s answering first', async (first) => {
    answer.mockResolvedValue(accepted);
    await openPage();
    await fill();
    const [record, tags] = [hold(), hold()];
    describeCluster.mockReturnValueOnce(record.promise);
    listTags.mockReturnValueOnce(tags.promise);
    press(submit);
    // An association changes no tag, so the page asks for them again.
    if (answer === associate) fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    await findResult(done);
    await closed();
    const settle = [
      () => record.resolve(cluster({ status: 'UPDATING', ...after.record })),
      () => tags.resolve({ tags: after.tags }),
    ];
    if (first === 'tags') settle.reverse();
    for (const each of settle) await act(async () => each());
    await findRows(after.tags);
    await waitFor(() => expect(screen.getByLabelText('Status')).toHaveTextContent('UPDATING'));
    expect(result()).toBe(done);
    if (answer === associate) expect(screen.getByText('Encrypted resources')).toBeInTheDocument();
  });

  it('keeps its result when the record is gone by then', async () => {
    answer.mockResolvedValue(accepted);
    await openPage();
    await fill();
    describeCluster.mockRejectedValue(refusal(404, 'ResourceNotFoundException', 'No cluster found'));
    press(submit);
    await findResult(done);
    await waitFor(() => expect(createWrapper().findTable()).toBeNull());
    expect(result()).toBe(done);
  });
});
