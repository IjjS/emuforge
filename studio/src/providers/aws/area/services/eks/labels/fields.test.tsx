import { EC2Client } from '@aws-sdk/client-ec2';
import { KMSClient } from '@aws-sdk/client-kms';
import { OutpostsClient } from '@aws-sdk/client-outposts';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useEffect, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { CreateFragment, EditorSubject } from '../contracts';
import { CreationKeySection } from './creation-key-section';
import { CreationTagsSection } from './creation-tags-section';
import { encryptionModel, placementModel, tagsModel } from './models';
import { PlacementSection } from './placement-section';

// The creation sections in a form of the test's own, which holds their drafts as the create page does.

const CONNECTION = { result: undefined, engineOrigin: 'http://127.0.0.1:9961' };
const SUBJECT: EditorSubject = { mode: 'create' };
const OUTPOST = 'arn:aws:outposts:us-east-1:000000000000:outpost/op-1';
const OTHER_OUTPOST = 'arn:aws:outposts:us-east-1:000000000000:outpost/op-2';
const keyArn = (id: string) => `arn:aws:kms:us-east-1:000000000000:key/${id}`;

type Answer = (input: Record<string, unknown>) => Promise<unknown>;
const answers = {
  ListOutposts: vi.fn<Answer>(),
  DescribeInstanceTypes: vi.fn<Answer>(),
  DescribePlacementGroups: vi.fn<Answer>(),
  ListKeys: vi.fn<Answer>(),
  ListAliases: vi.fn<Answer>(),
  DescribeKey: vi.fn<Answer>(),
};

const outpost = (OutpostArn: string, Name: string) => ({
  OutpostArn,
  Name,
  AvailabilityZone: 'us-east-1a',
  LifeCycleStatus: 'PENDING',
});
const instanceType = (InstanceType: string) => ({
  InstanceType,
  VCpuInfo: { DefaultVCpus: 2 },
  MemoryInfo: { SizeInMiB: 8192 },
  ProcessorInfo: { SupportedArchitectures: ['x86_64'] },
});
const group = (GroupName: string) => ({
  GroupName,
  GroupId: `pg-${GroupName}`,
  State: 'available',
  Strategy: 'spread',
});

beforeEach(() => {
  for (const [operation, answer] of Object.entries(answers)) {
    answer.mockReset().mockRejectedValue(new Error(`Unexpected ${operation}`));
  }
  answers.ListOutposts.mockResolvedValue({ Outposts: [outpost(OUTPOST, 'lab')] });
  answers.DescribeInstanceTypes.mockResolvedValue({
    InstanceTypes: [instanceType('m5.large'), instanceType('c5.large')],
  });
  answers.DescribePlacementGroups.mockResolvedValue({ PlacementGroups: [group('racks')] });
  answers.ListKeys.mockResolvedValue({ Keys: [{ KeyId: 'k-1' }, { KeyId: 'k-off' }] });
  answers.ListAliases.mockResolvedValue({ Aliases: [{ TargetKeyId: 'k-1', AliasName: 'alias/orders' }] });
  answers.DescribeKey.mockImplementation(async ({ KeyId }) => ({
    KeyMetadata: {
      Arn: keyArn(String(KeyId)),
      KeyState: KeyId === 'k-off' ? 'Disabled' : 'Enabled',
      KeyUsage: 'ENCRYPT_DECRYPT',
      KeySpec: 'SYMMETRIC_DEFAULT',
    },
  }));
  for (const client of [EC2Client, KMSClient, OutpostsClient]) {
    vi.spyOn(
      client.prototype as unknown as { send: (command: { input: Record<string, unknown> }) => Promise<unknown> },
      'send',
    ).mockImplementation((command) =>
      answers[command.constructor.name.replace(/Command$/, '') as keyof typeof answers](command.input),
    );
  }
});

afterEach(() => {
  vi.restoreAllMocks();
});

/** What the form would send now, and whether "Cancel" would ask first. */
let draft: { fragment: CreateFragment; changed: boolean };

function Form({ disabled = false }: { disabled?: boolean }) {
  const [placement, setPlacement] = useState(placementModel.initial);
  const [tags, setTags] = useState(tagsModel.initial);
  const [encryption, setEncryption] = useState(encryptionModel.initial);
  const [tried, setTried] = useState(false);
  const common = { connection: CONNECTION, subject: SUBJECT, disabled };
  useEffect(() => {
    draft = {
      fragment: {
        ...placementModel.createFragment(placement),
        ...tagsModel.createFragment(tags),
        ...encryptionModel.createFragment(encryption),
      },
      changed:
        placementModel.isChanged(placementModel.initial(), placement) ||
        tagsModel.isChanged(tagsModel.initial(), tags) ||
        encryptionModel.isChanged(encryptionModel.initial(), encryption),
    };
  }, [placement, tags, encryption]);
  return (
    <>
      <PlacementSection
        {...common}
        draft={placement}
        onChange={setPlacement}
        errors={tried ? placementModel.errors(SUBJECT, placement) : {}}
      />
      <CreationTagsSection
        {...common}
        draft={tags}
        onChange={setTags}
        errors={tried ? tagsModel.errors(SUBJECT, tags) : {}}
      />
      <CreationKeySection {...common} draft={encryption} onChange={setEncryption} errors={encryptionModel.errors()} />
      <button onClick={() => setTried(true)}>Submit</button>
    </>
  );
}

function renderForm() {
  const client = new QueryClient();
  const tree = (disabled: boolean) => (
    <QueryClientProvider client={client}>
      <Form disabled={disabled} />
    </QueryClientProvider>
  );
  const view = render(tree(false));
  return { disable: () => view.rerender(tree(true)) };
}

function field(label: string) {
  const found = createWrapper()
    .findAllFormFields()
    .find((each) => each.findLabel()?.getElement().textContent?.replace(' - optional', '') === label);
  if (found === undefined) throw new Error(`no field ${label}`);
  return found;
}

function select(label: string) {
  const found = field(label).findControl()?.findSelect();
  if (!found) throw new Error(`no select ${label}`);
  return found;
}

const option = (label: string, value: string) => select(label).findDropdown().findOptionByValue(value);
const values = (label: string, known: readonly string[]) => known.filter((value) => option(label, value) !== null);
const status = (label: string) => select(label).findDropdown().findFooterRegion()?.getElement().textContent ?? '';
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

async function choose(label: string, value: string) {
  select(label).openDropdown();
  await waitFor(() => expect(option(label, value)).not.toBeNull());
  select(label).selectOptionByValue(value);
}

const togglePlacement = () => fireEvent.click(screen.getByRole('checkbox', { name: /^Place the control plane/ }));

describe('placement', () => {
  it('is left out until it is turned on, then needs an Outpost and a control plane type', async () => {
    renderForm();
    expect(draft.fragment).toStrictEqual({});
    togglePlacement();
    expect(draft.changed).toBe(true);
    expect(field('Outpost').findError()).toBeNull();
    press('Submit');
    expect(field('Outpost').findError()?.getElement()).toHaveTextContent('Choose an Outpost.');
    expect(field('Control plane instance type').findError()?.getElement()).toHaveTextContent(
      'Choose a control plane instance type.',
    );
    expect(field('etcd instance type').findError()).toBeNull();

    await choose('Outpost', OUTPOST);
    expect(field('Outpost').findError()).toBeNull();
    await choose('Control plane instance type', 'm5.large');
    expect(draft.fragment).toStrictEqual({
      outpostConfig: { outpostArns: [OUTPOST], controlPlaneInstanceType: 'm5.large' },
    });
  });

  it('sends every choice in its own place and nothing once it is turned off', async () => {
    renderForm();
    togglePlacement();
    await choose('Outpost', OUTPOST);
    await choose('Control plane instance type', 'm5.large');
    await choose('etcd instance type', 'c5.large');
    await choose('etcd spread level', 'rack');
    expect(draft.fragment.outpostConfig).toStrictEqual({
      outpostArns: [OUTPOST],
      controlPlaneInstanceType: 'm5.large',
      etcdInstanceType: 'c5.large',
      etcdPlacement: { spreadLevel: 'rack' },
    });
    await choose('Control plane spread level', 'host');
    expect(draft.fragment.outpostConfig?.controlPlanePlacement).toStrictEqual({ spreadLevel: 'host' });
    await choose('Control plane placement group', 'racks');
    expect(draft.fragment.outpostConfig).toStrictEqual({
      outpostArns: [OUTPOST],
      controlPlaneInstanceType: 'm5.large',
      controlPlanePlacement: { groupName: 'racks', spreadLevel: 'host' },
      etcdInstanceType: 'c5.large',
      etcdPlacement: { spreadLevel: 'rack' },
    });

    // The first choice of an optional field takes it out again.
    await choose('Control plane spread level', '');
    await choose('etcd instance type', '');
    await choose('etcd spread level', '');
    expect(draft.fragment.outpostConfig).toStrictEqual({
      outpostArns: [OUTPOST],
      controlPlaneInstanceType: 'm5.large',
      controlPlanePlacement: { groupName: 'racks' },
    });

    togglePlacement();
    expect(draft.fragment).toStrictEqual({});
    expect(draft.changed).toBe(false);
    press('Submit');
    expect(
      createWrapper()
        .findAllFormFields()
        .filter((each) => each.findError() !== null),
    ).toHaveLength(0);
  });

  it('describes both instance types as EC2 ones and each spread level by what it sends', () => {
    renderForm();
    togglePlacement();
    for (const label of ['Control plane instance type', 'etcd instance type']) {
      expect(field(label).findDescription()?.getElement().textContent).toBe('These are EC2 instance types.');
    }
    for (const label of ['Control plane spread level', 'etcd spread level']) {
      const setting = label.replace('Control', 'control');
      select(label).openDropdown();
      expect(option(label, '')?.getElement()).toHaveTextContent('Leave this setting out of the request.');
      expect(option(label, 'host')?.getElement()).toHaveTextContent(`Sends host for ${setting}.`);
      expect(option(label, 'rack')?.getElement()).toHaveTextContent(`Sends rack for ${setting}.`);
      select(label).closeDropdown();
    }
  });
});

describe('tags', () => {
  const editor = () => {
    const found = createWrapper().findAttributeEditor();
    if (found === null) throw new Error('no tag editor');
    return found;
  };
  const keyError = (row: number) => editor().findRow(row)?.findField(1)?.findError()?.getElement().textContent;

  function add(key: string, value: string) {
    press('Add tag');
    const row = editor().findRows().length;
    editor().findRow(row)?.findField(1)?.findControl()?.findInput()?.setInputValue(key);
    editor().findRow(row)?.findField(2)?.findControl()?.findInput()?.setInputValue(value);
  }

  it('marks only blank and repeated keys, and sends the pairs as they were typed', () => {
    renderForm();
    add('team', 'orders');
    add('', '');
    add('team', 'again');
    add('aws:origin', '');
    add('', 'alone');
    expect(draft.changed).toBe(true);
    expect([1, 2, 3, 4, 5].map(keyError)).toEqual([undefined, undefined, undefined, undefined, undefined]);
    press('Submit');
    expect([1, 2, 3, 4, 5].map(keyError)).toEqual([
      undefined,
      'Enter a key.',
      'This key is already used.',
      undefined,
      'Enter a key.',
    ]);

    for (const row of ['5', '3', '2']) press(`Remove tag ${row}`);
    expect([1, 2].map(keyError)).toEqual([undefined, undefined]);
    // The same member for a managed cluster and for a registration.
    expect(draft.fragment).toStrictEqual({ tags: { team: 'orders', 'aws:origin': '' } });

    press('Remove tag 2');
    press('Remove tag 1');
    expect(draft.fragment).toStrictEqual({});
    expect(draft.changed).toBe(false);
  });
});

describe('secrets key', () => {
  it('is left out until an enabled key is chosen, which is sent by its ARN', async () => {
    renderForm();
    expect(field('KMS key').findDescription()?.getElement()).toHaveTextContent('Records the selected key for secrets.');
    expect(select('KMS key').findTrigger().getElement()).toHaveTextContent('Leave this setting out of the request.');
    await choose('KMS key', keyArn('k-1'));
    expect(draft.fragment).toStrictEqual({
      encryptionConfig: [{ resources: ['secrets'], provider: { keyArn: keyArn('k-1') } }],
    });
    expect(draft.changed).toBe(true);
    await choose('KMS key', '');
    expect(draft.fragment).toStrictEqual({});
    expect(draft.changed).toBe(false);
  });
});

it('locks every section while the request is pending', () => {
  const form = renderForm();
  togglePlacement();
  press('Add tag');
  form.disable();
  for (const label of ['Outpost', 'etcd spread level', 'KMS key']) {
    expect(field(label).getElement().closest('[inert]')).not.toBeNull();
  }
  expect(createWrapper().findAttributeEditor()?.findAddButton().getElement()).toHaveAttribute('aria-disabled', 'true');
});

const paged = (list: string, input: string, output: string) => ({
  page: (items: readonly unknown[], next?: string) => ({ [list]: items, ...(next && { [output]: next }) }),
  token: (request: Record<string, unknown> | undefined) => request?.[input],
});

const SOURCES = [
  {
    label: 'Outpost',
    things: 'Outposts',
    empty: 'No Outposts',
    answer: answers.ListOutposts,
    ...paged('Outposts', 'NextToken', 'NextToken'),
    first: { item: outpost(OUTPOST, 'lab'), value: OUTPOST, shown: ['lab', OUTPOST, 'us-east-1a', 'PENDING'] },
    second: { item: outpost(OTHER_OUTPOST, 'edge'), value: OTHER_OUTPOST },
  },
  ...['Control plane instance type', 'etcd instance type'].map((label) => ({
    label,
    things: 'instance types',
    empty: 'No instance types',
    answer: answers.DescribeInstanceTypes,
    ...paged('InstanceTypes', 'NextToken', 'NextToken'),
    first: { item: instanceType('m5.large'), value: 'm5.large', shown: ['m5.large', '2 vCPU', '8 GiB', 'x86_64'] },
    second: { item: instanceType('c5.large'), value: 'c5.large' },
  })),
  {
    label: 'KMS key',
    things: 'KMS keys',
    empty: 'No enabled KMS keys',
    answer: answers.ListKeys,
    ...paged('Keys', 'Marker', 'NextMarker'),
    first: {
      item: { KeyId: 'k-1' },
      value: keyArn('k-1'),
      shown: ['alias/orders', 'ENCRYPT_DECRYPT', 'SYMMETRIC_DEFAULT', 'k-1'],
    },
    second: { item: { KeyId: 'k-2' }, value: keyArn('k-2') },
  },
  {
    label: 'Control plane placement group',
    things: 'placement groups',
    empty: 'No placement groups',
    answer: answers.DescribePlacementGroups,
    // DescribePlacementGroups answers everything at once.
    page: (items: readonly unknown[]) => ({ PlacementGroups: items }),
    token: undefined,
    first: { item: group('racks'), value: 'racks', shown: ['racks', 'pg-racks', 'available', 'spread'] },
    second: { item: group('hosts'), value: 'hosts' },
  },
];

describe.each(SOURCES)('the choices of $label', ({ label, things, empty, answer, page, token, first, second }) => {
  const known = [first.value, second.value];

  it('load, page by the token, describe each option and say when none matches', async () => {
    let settle: (value: unknown) => void = () => undefined;
    answer.mockReset().mockReturnValueOnce(
      new Promise((resolve) => {
        settle = resolve;
      }),
    );
    if (token !== undefined) answer.mockResolvedValueOnce(page([second.item]));
    renderForm();
    togglePlacement();
    expect(answer).not.toHaveBeenCalled();
    select(label).openDropdown();
    await waitFor(() => expect(status(label)).toBe(`Loading ${things}`));
    await waitFor(() => expect(answer).toHaveBeenCalledTimes(1));
    await act(async () => settle(token === undefined ? page([first.item, second.item]) : page([first.item], 'next-1')));
    await waitFor(() => expect(option(label, first.value)).not.toBeNull());
    for (const text of first.shown) expect(option(label, first.value)?.getElement()).toHaveTextContent(text);

    if (token !== undefined) {
      expect(token(answer.mock.calls[0]?.[0])).toBeUndefined();
      expect(values(label, known)).toEqual([first.value]);
      press('Load more');
      await waitFor(() => expect(values(label, known)).toEqual(known));
      expect(token(answer.mock.calls[1]?.[0])).toBe('next-1');
    }
    expect(values(label, known)).toEqual(known);

    answer.mockResolvedValue(page([]));
    select(label).findFilteringInput()?.setInputValue('nothing-like-this');
    await waitFor(() => expect(status(label)).toBe(`No ${things} match`));
    expect(values(label, known)).toEqual([]);
  });

  it('say why a read failed, read again on Retry and tell an empty answer apart', async () => {
    answer
      .mockReset()
      .mockRejectedValueOnce({
        name: 'AccessDeniedException',
        message: 'Denied locally',
        $fault: 'client',
        $metadata: { httpStatusCode: 403 },
      })
      .mockResolvedValue(page([]));
    renderForm();
    togglePlacement();
    select(label).openDropdown();
    await waitFor(() => expect(status(label)).toContain(`The ${things} could not be loaded: Access denied.`));
    expect(status(label)).toContain('Denied locally');
    select(label).findErrorRecoveryButton()?.click();
    await waitFor(() => expect(status(label)).toBe(empty));
    expect(answer).toHaveBeenCalledTimes(2);
  });

  it('are read afresh on each opening, keeping the one chosen', async () => {
    answer
      .mockReset()
      .mockResolvedValueOnce(page([first.item]))
      .mockResolvedValue(page([second.item]));
    renderForm();
    togglePlacement();
    await choose(label, first.value);
    select(label).openDropdown();
    await waitFor(() => expect(values(label, known)).toEqual([second.value]));
    expect(select(label).findTrigger().getElement()).toHaveTextContent(first.shown[0] ?? '');
  });
});
