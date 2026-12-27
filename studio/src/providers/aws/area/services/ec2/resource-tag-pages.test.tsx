import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { notifyManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState, useSyncExternalStore } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { RequestError, type RequestFailure } from '../../../../../lib/aws/request';
import type { CheckResult } from '../../../../../lib/engine/engine-client';
import type { AreaConnection } from '../../components/emulator-line';
import AwsArea from '../../index';
import type { Tag } from '../../lib/ec2-client';
import * as groups from './group-api';
import * as keyPairs from './key-pair-api';
import * as api from './resource-tag-api';

// "Tags" of the two pages that share it, a security group's and the key pairs' (issue 868, "Shared cases for both
// page suites"), inside the area's layout. The reads and the two tag requests are answered by the case;
// `resource-tag-api.test.ts` proves what the requests send. What one page alone does is in that page's own suite.

vi.mock('./group-api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./group-api')>()),
  getSecurityGroup: vi.fn(),
  listSecurityGroupRules: vi.fn(),
}));
vi.mock('./key-pair-api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./key-pair-api')>()),
  listKeyPairs: vi.fn(),
}));
vi.mock('./resource-tag-api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./resource-tag-api')>()),
  putResourceTag: vi.fn(),
  deleteResourceTag: vi.fn(),
}));

// As in `group-page.test.tsx`: every notification of TanStack Query comes in a microtask.
notifyManager.setScheduler((callback) => queueMicrotask(callback));

const EMULATOR = { port: 9309, endpoint: 'https://127.0.0.1:9309' };
const ENGINE = 'http://127.0.0.1:8309';
const CONNECTED: CheckResult = { kind: 'connected', checkedAt: 0, emulator: EMULATOR };
const STOPPED: CheckResult = {
  kind: 'emulator-unreachable',
  checkedAt: 0,
  emulator: EMULATOR,
  reason: 'not_started',
  message: '',
};

interface Handed {
  connection: AreaConnection;
  generation: number;
}

let handed: Handed;
let listeners: Set<() => void>;

/** Studio hands the area another connection, of another target when `generation` says so. */
function hand(result: CheckResult, generation = handed.generation) {
  act(() => {
    handed = { connection: { ...handed.connection, result }, generation };
    for (const listener of listeners) listener();
  });
}

function AreaWithStudioProps() {
  const current = useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => handed,
  );
  const [changes] = useState(0);
  return (
    <AwsArea
      headerSelector="#top-bar"
      onPageTitle={() => undefined}
      onContentTarget={() => undefined}
      routeChanges={changes}
      connection={current.connection}
      targetGeneration={current.generation}
    />
  );
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal('matchMedia', (media: string) => ({
    media,
    matches: false,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  handed = { connection: { result: CONNECTED, engineOrigin: ENGINE }, generation: 0 };
  listeners = new Set();
  vi.mocked(groups.listSecurityGroupRules).mockResolvedValue({ rules: [] });
});

afterEach(() => vi.unstubAllGlobals());

const PAGE = createWrapper(document.body);
const text = (element: Element | undefined) => (element?.textContent ?? '').replace(/\s+/g, ' ').trim();

function isDisabled(element: Element): boolean {
  return (element as HTMLButtonElement).disabled || element.getAttribute('aria-disabled') === 'true';
}

function reasonOf(element: Element): string {
  return (element.getAttribute('aria-describedby') ?? '')
    .split(' ')
    .map((id) => (id === '' ? '' : (document.getElementById(id)?.textContent ?? '')))
    .join(' ')
    .trim();
}

interface Held<T> {
  resolve: (value: T) => void;
  reject: (error: unknown) => void;
  signal: AbortSignal | undefined;
}

/** `fn`, each of its calls waiting until the case settles it. */
function hold<T>(fn: (...args: never[]) => Promise<T>): Held<T>[] {
  const calls: Held<T>[] = [];
  vi.mocked(fn as (...args: unknown[]) => Promise<T>).mockImplementation(
    (...args) =>
      new Promise<T>((resolve, reject) => {
        calls.push({ resolve, reject, signal: args.find((each) => each instanceof AbortSignal) });
      }),
  );
  return calls;
}

async function answer(settle: () => void) {
  await act(async () => {
    settle();
    await Promise.resolve();
  });
}

/** Lets every answer already given reach the screen: a timer runs once no microtask is left. Order, not time. */
async function settled() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

const refused = (operation: string, code: string, message: string) =>
  new RequestError({ kind: 'other', operation, code, message });

/** A held read of the page's resource. */
interface HeldRead {
  count: () => number;
  returns: (at: number, tags: Tag[] | undefined) => Promise<void>;
  gone: (at: number) => Promise<void>;
  fails: (at: number, error: unknown) => Promise<void>;
}

interface Subject {
  word: string;
  id: string;
  otherId: string;
  name: string;
  idLabel: string;
  path: string;
  readOperation: string;
  goneCode: string;
  /** Every read from now on answers the resource with `tags`. */
  holds: (tags: Tag[] | undefined) => void;
  fails: (error: unknown) => void;
  holdReads: () => HeldRead;
  /** How many reads the page has made. */
  reads: () => number;
  /** The resource's page once read, with the resource selected where the page has several. */
  choose: () => Promise<void>;
  /** Brings another resource with the tag `other` in place of the first. */
  switchTo: (router: ReturnType<typeof createMemoryRouter>) => Promise<void>;
}

const withTags = <T extends object>(resource: T, tags: Tag[] | undefined): T =>
  tags === undefined ? resource : { ...resource, tags };

const GROUP: groups.SecurityGroup = { id: 'sg-a', name: 'web', vpcId: 'vpc-1' };
const PAIR: keyPairs.KeyPair = { name: 'dev key', id: 'key-a', type: 'rsa' };
const OTHER_PAIR: keyPairs.KeyPair = { name: 'ops', id: 'key-z', tags: [{ key: 'other', value: 'z' }] };

const groupSubject: Subject = {
  word: 'security group',
  id: 'sg-a',
  otherId: 'sg-z',
  name: 'web',
  idLabel: 'Group ID',
  path: '/aws/ec2/security-groups/group/sg-a',
  readOperation: 'DescribeSecurityGroups',
  goneCode: 'InvalidGroup.NotFound',
  holds: (tags) =>
    void vi
      .mocked(groups.getSecurityGroup)
      .mockImplementation((_endpoint, id) =>
        Promise.resolve(
          id === 'sg-a'
            ? { found: true, group: withTags(GROUP, tags) }
            : { found: true, group: { id, name: 'other', tags: [{ key: 'other', value: 'z' }] } },
        ),
      ),
  fails: (error) => void vi.mocked(groups.getSecurityGroup).mockRejectedValue(error),
  reads: () => vi.mocked(groups.getSecurityGroup).mock.calls.length,
  holdReads: () => {
    const reads = hold(groups.getSecurityGroup);
    return {
      count: () => reads.length,
      returns: (at, tags) => answer(() => reads[at]?.resolve({ found: true, group: withTags(GROUP, tags) })),
      gone: (at) => answer(() => reads[at]?.resolve({ found: false })),
      fails: (at, error) => answer(() => reads[at]?.reject(error)),
    };
  },
  choose: () => Promise.resolve(),
  switchTo: async (router) => {
    await act(() => router.navigate('/aws/ec2/security-groups/group/sg-z'));
  },
};

const keyPairSubject: Subject = {
  word: 'key pair',
  id: 'key-a',
  otherId: 'key-z',
  name: 'dev key',
  idLabel: 'Key pair ID',
  path: '/aws/ec2/key-pairs',
  readOperation: 'DescribeKeyPairs',
  goneCode: 'InvalidKeyPair.NotFound',
  holds: (tags) => void vi.mocked(keyPairs.listKeyPairs).mockResolvedValue([withTags(PAIR, tags), OTHER_PAIR]),
  fails: (error) => void vi.mocked(keyPairs.listKeyPairs).mockRejectedValue(error),
  reads: () => vi.mocked(keyPairs.listKeyPairs).mock.calls.length,
  holdReads: () => {
    const reads = hold(keyPairs.listKeyPairs);
    return {
      count: () => reads.length,
      returns: (at, tags) => answer(() => reads[at]?.resolve([withTags(PAIR, tags), OTHER_PAIR])),
      gone: (at) => answer(() => reads[at]?.resolve([OTHER_PAIR])),
      fails: (at, error) => answer(() => reads[at]?.reject(error)),
    };
  },
  choose: async () => {
    fireEvent.click(await screen.findByRole('radio', { name: 'dev key' }));
  },
  switchTo: async () => {
    fireEvent.click(await screen.findByRole('radio', { name: 'ops' }));
  },
};

describe.each([
  ["a security group's page", groupSubject],
  ['the key pairs page', keyPairSubject],
])('"Tags" on %s', (_page, subject) => {
  const { id, name } = subject;
  const ENV: Tag = { key: 'env', value: 'dev' };
  const TEAM: Tag = { key: 'Team', value: 'core' };

  function show() {
    const router = createMemoryRouter(
      [
        { path: '/', element: <p>Home</p> },
        { path: '/aws/*', element: <AreaWithStudioProps /> },
      ],
      { initialEntries: [subject.path] },
    );
    render(
      <QueryClientProvider client={new QueryClient()}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    );
    return router;
  }

  const section = () => screen.queryByRole('table', { name: 'Tags' });
  const table = () => PAGE.findAllTables().find((each) => each.getElement().contains(section()));
  /** The key's and the value's cell of each tag shown. */
  const cells = () =>
    (table()?.findRows() ?? []).map((_, row) => [1, 2].map((column) => table()?.findBodyCell(row + 1, column)));
  /** Each tag shown, its key and value exactly as drawn. */
  const shown = () =>
    cells().map(([key, value]) => [
      key?.find('.aws-area-value')?.getElement().textContent,
      value?.getElement().textContent,
    ]);
  const tagsShown = (expected: string[][]) => waitFor(() => expect(shown()).toEqual(expected));
  const button = (label: string) => screen.getByRole('button', { name: label });
  const flash = () => text(PAGE.findFlashbar()?.getElement());

  function dialog() {
    const found = PAGE.findModal();
    if (found === null) throw new Error('Missing the dialog');
    return found;
  }
  const inDialog = () => within(dialog().getElement());
  const closed = () => waitFor(() => expect(PAGE.findModal()).toBeNull());
  const field = (label: string) => inDialog().getByLabelText<HTMLInputElement>(label);
  const type = (label: string, value: string) => fireEvent.change(field(label), { target: { value } });
  const press = (label: string) => fireEvent.click(inDialog().getByRole('button', { name: label }));
  /** Each error a field of the dialog shows, with the field's label. */
  const fieldErrors = () =>
    dialog()
      .findContent()
      .findAllFormFields()
      .filter((each) => each.findError() !== null)
      .map((each) => [text(each.findLabel()?.getElement()), text(each.findError()?.getElement())]);
  const CONFIRM = "To confirm, type the tag's key.";

  function pairs() {
    const items = dialog().findContent().findKeyValuePairs()?.findItems() ?? [];
    return Object.fromEntries(
      items.map((item) => [text(item.findLabel()?.getElement()), text(item.findValue()?.getElement())]),
    );
  }

  /** The page of the resource with `tags`, once they are shown. */
  async function open(...tags: Tag[]) {
    subject.holds(tags);
    const router = show();
    await subject.choose();
    await screen.findByRole('table', { name: 'Tags' });
    return router;
  }

  async function start(label: string) {
    fireEvent.click(button(label));
    await waitFor(() => expect(dialog().findContent().findKeyValuePairs()).not.toBeNull());
  }

  /** Opens the action, fills it in and leaves only its button to press, which is returned. */
  const ACTIONS = [
    {
      kind: 'add',
      open: async () => {
        await start('Add tag');
        type('Key', 'new');
        type('Value', 'one');
        return 'Save tag';
      },
      request: api.putResourceTag,
      sent: { key: 'new', value: 'one' } as Tag | string,
      result: `Tag new saved for ${id}.`,
      input: () => [field('Key').value, field('Value').value],
      typed: ['new', 'one'],
      after: [ENV, TEAM, { key: 'new', value: 'one' }],
    },
    {
      kind: 'edit',
      open: async () => {
        await start('Edit tag env');
        type('Value', 'prod');
        return 'Save tag';
      },
      request: api.putResourceTag,
      sent: { key: 'env', value: 'prod' } as Tag | string,
      result: `Tag env saved for ${id}.`,
      input: () => [field('Value').value],
      typed: ['prod'],
      after: [{ key: 'env', value: 'prod' }, TEAM],
    },
    {
      kind: 'delete',
      open: async () => {
        await start('Delete tag env');
        type(CONFIRM, 'env');
        return 'Delete tag';
      },
      request: api.deleteResourceTag,
      sent: 'env' as Tag | string,
      result: `Delete request for tag env on ${id} succeeded.`,
      input: () => [field(CONFIRM).value],
      typed: ['env'],
      after: [TEAM],
    },
  ];
  const rowsOf = (tags: Tag[]) => tags.map(({ key, value }) => [key, value]);

  const requests = () => [
    ...vi.mocked(api.putResourceTag).mock.calls.map((call) => call.slice(0, 3)),
    ...vi.mocked(api.deleteResourceTag).mock.calls.map((call) => call.slice(0, 3)),
  ];

  it('tags made elsewhere → each key and value exactly, an empty value named', async () => {
    await open({ key: 'env', value: 'Dev' }, { key: 'ENV', value: '' }, { key: 'a  b', value: ' x  y ' });
    const values = cells().map((row) => row.map((cell) => cell?.find('.aws-area-value')?.getElement().textContent));
    expect(values).toEqual([
      ['env', 'Dev'],
      ['ENV', undefined],
      ['a  b', ' x  y '],
    ]);
    expect(shown()[1]?.[1]).toBe('Empty value');
    expect(
      table()
        ?.findColumnHeaders()
        .map((header) => text(header.getElement())),
    ).toEqual(['Key', 'Value']);
  });

  it.each([
    ['absent', undefined],
    ['empty', []],
  ])('%s tags → "No tags"', async (_, tags) => {
    subject.holds(tags);
    show();
    await subject.choose();
    await waitFor(() => expect(text(table()?.findEmptySlot()?.getElement())).toBe('No tags'));
    expect(isDisabled(button('Add tag'))).toBe(false);
  });

  it('a failed read → its reason and "Retry", never "No tags"; "Retry" shows them', async () => {
    subject.fails(refused(subject.readOperation, 'InternalError', 'broke'));
    show();
    const retry = await screen.findByRole('button', { name: 'Retry' });
    expect(text(document.body)).toMatch(/InternalError: broke/);
    expect(screen.queryByText('No tags')).toBeNull();
    expect(section()).toBeNull();
    subject.holds([ENV]);
    fireEvent.click(retry);
    await subject.choose();
    await tagsShown([['env', 'dev']]);
  });

  it('a read answered with 501 → the operation named, and nothing asks for it again', async () => {
    subject.fails(new RequestError({ kind: 'not-implemented', operation: subject.readOperation }));
    show();
    await waitFor(() => expect(text(document.body)).toContain('Not implemented by the emulator'));
    expect(text(document.body)).toContain(`501 Not Implemented for ${subject.readOperation}`);
    expect(isDisabled(button('Retry'))).toBe(true);
    expect(isDisabled(button('Refresh'))).toBe(true);
    expect(section()).toBeNull();
  });

  it('"Add tag" → blank, for that ID and name; no key and a key it has are refused, nothing sent', async () => {
    await open(ENV);
    await start('Add tag');
    expect(pairs()).toEqual({ [subject.idLabel]: id, Name: name });
    expect([field('Key').value, field('Value').value]).toEqual(['', '']);
    expect(fieldErrors()).toEqual([]);
    press('Save tag');
    expect(fieldErrors()).toEqual([['Key', 'Enter a key.']]);
    expect(field('Key')).toHaveFocus();
    type('Key', 'env');
    expect(fieldErrors()).toEqual([['Key', 'This key already exists.']]);
    press('Save tag');
    expect(requests()).toEqual([]);
    // Another case is another key.
    type('Key', 'Env');
    expect(fieldErrors()).toEqual([]);
  });

  it.each([
    ['a value', 'x  y'],
    ['no value', ''],
  ])('"Add tag" with %s → one request with that key and value alone', async (_, value) => {
    vi.mocked(api.putResourceTag).mockResolvedValue(undefined);
    await open(ENV, TEAM);
    await start('Add tag');
    type('Key', ' new ');
    if (value !== '') type('Value', value);
    press('Save tag');
    await closed();
    expect(requests()).toEqual([[ENGINE, id, { key: ' new ', value }]]);
  });

  it('"Edit tag" → the same ID and name, its key fixed, its value; unchanged and reverted cannot be saved', async () => {
    await open(ENV, TEAM);
    await start('Edit tag Team');
    expect(pairs()).toEqual({ [subject.idLabel]: id, Name: name, Key: 'Team' });
    expect(inDialog().queryByLabelText('Key')).toBeNull();
    expect(field('Value').value).toBe('core');
    const save = () => inDialog().getByRole('button', { name: 'Save tag' });
    expect(isDisabled(save())).toBe(true);
    type('Value', 'other');
    expect(isDisabled(save())).toBe(false);
    type('Value', 'core');
    expect(isDisabled(save())).toBe(true);
    fireEvent.submit(dialog().findContent().find('form')?.getElement() as HTMLElement);
    expect(requests()).toEqual([]);
  });

  it.each([
    ['another value', 'prod'],
    ['an empty value', ''],
  ])('"Edit tag" to %s → one request with its key and that value', async (_, value) => {
    vi.mocked(api.putResourceTag).mockResolvedValue(undefined);
    await open(ENV, TEAM);
    await start('Edit tag env');
    type('Value', value);
    press('Save tag');
    await closed();
    expect(requests()).toEqual([[ENGINE, id, { key: 'env', value }]]);
  });

  it('"Edit tag" of a value with a line break → the value whole', async () => {
    await open({ key: 'note', value: 'one\ntwo' });
    await start('Edit tag note');
    expect(field('Value').value).toBe('one\ntwo');
  });

  it('"Delete tag" → the question with the key, ID and name; only the exact key confirms', async () => {
    vi.mocked(api.deleteResourceTag).mockResolvedValue(undefined);
    await open({ key: 'a  b', value: 'x' }, ENV);
    await start('Delete tag a\\u0020\\u0020b');
    expect(dialog().getElement().textContent).toContain(`Delete tag a  b from ${id}?`);
    expect(pairs()).toMatchObject({ Name: name });
    const remove = () => inDialog().getByRole('button', { name: 'Delete tag' });
    expect(isDisabled(remove())).toBe(true);
    for (const wrong of ['a b', 'A  B', 'delete']) {
      type(CONFIRM, wrong);
      expect(isDisabled(remove())).toBe(true);
      fireEvent.click(remove());
    }
    expect(requests()).toEqual([]);
    type(CONFIRM, 'a  b');
    press('Delete tag');
    await closed();
    expect(requests()).toEqual([[ENGINE, id, 'a  b']]);
  });

  describe.each(ACTIONS)('$kind', (action) => {
    const operation = action.kind === 'delete' ? 'DeleteTags' : 'CreateTags';

    async function submitted() {
      const writes = hold(action.request);
      const router = await open(ENV, TEAM);
      press(await action.open());
      await waitFor(() => expect(writes).toHaveLength(1));
      const write = (settle: (call: (typeof writes)[number]) => void) =>
        answer(() => {
          for (const call of writes.slice(0, 1)) settle(call);
        });
      return { router, write, writes };
    }

    it('"Cancel" → nothing sent', async () => {
      await open(ENV, TEAM);
      await action.open();
      press('Cancel');
      await closed();
      expect(requests()).toEqual([]);
      expect(shown()).toEqual(rowsOf([ENV, TEAM]));
    });

    it('in flight → no second request and no "Cancel"', async () => {
      const { writes, write } = await submitted();
      for (const each of inDialog().getAllByRole('button')) fireEvent.click(each);
      const form = dialog().findContent().find('form')?.getElement();
      if (form !== undefined) fireEvent.submit(form);
      expect(PAGE.findModal()).not.toBeNull();
      expect(writes).toHaveLength(1);
      await write((call) => call.resolve(undefined));
      await closed();
      expect(requests()).toEqual([[ENGINE, id, action.sent]]);
    });

    it.each<[string, RequestFailure, RegExp]>([
      [
        'a reserved key',
        { kind: 'other', operation, code: 'InvalidParameterValue', message: 'aws: is reserved' },
        /failed.*InvalidParameterValue: aws: is reserved/,
      ],
      ['a denial', { kind: 'access-denied', operation, message: 'no policy' }, /Access denied.*no policy/],
    ])(
      '%s refused → the reason in the flash and the dialog, the tags as read, the input kept',
      async (_, failure, reason) => {
        const { writes, write } = await submitted();
        await write((call) => call.reject(new RequestError(failure)));
        await waitFor(() => expect(text(dialog().getElement())).toMatch(reason));
        expect(flash()).toMatch(reason);
        expect(shown()).toEqual(rowsOf([ENV, TEAM]));
        expect(action.input()).toEqual(action.typed);
        press(action.kind === 'delete' ? 'Delete tag' : 'Save tag');
        await waitFor(() => expect(writes).toHaveLength(2));
        await answer(() => writes[1]?.reject(new RequestError(failure)));
        press('Cancel');
        await closed();
        expect(shown()).toEqual(rowsOf([ENV, TEAM]));
      },
    );

    it('answered with 501 → the operation named and unavailable, until a lost connection is back', async () => {
      const { write } = await submitted();
      await write((call) => call.reject(new RequestError({ kind: 'not-implemented', operation })));
      await closed();
      expect(flash()).toMatch(new RegExp(`Not implemented by the emulator.*${operation}`));
      const labels = action.kind === 'delete' ? ['Delete tag env'] : ['Add tag', 'Edit tag env'];
      for (const label of labels) {
        expect(isDisabled(button(label))).toBe(true);
        expect(reasonOf(button(label))).toBe(`Not implemented by the emulator (${operation}).`);
      }
      expect(isDisabled(button(action.kind === 'delete' ? 'Add tag' : 'Delete tag env'))).toBe(false);
      hand(STOPPED);
      hand(CONNECTED);
      await waitFor(() => expect(section()).not.toBeNull());
      expect(isDisabled(button(labels[0] as string))).toBe(false);
    });

    it('the resource gone → the reason, the dialog closed, and a fresh reading', async () => {
      const { write } = await submitted();
      const reads = subject.holdReads();
      await write((call) => call.reject(refused(operation, subject.goneCode, 'it does not exist')));
      await closed();
      expect(flash()).toContain(`${subject.goneCode}: it does not exist`);
      await waitFor(() => expect(reads.count()).toBe(1));
      await reads.gone(0);
      await waitFor(() => expect(section()).toBeNull());
    });

    it('done → the result, and only what a fresh reading returns', async () => {
      const { write } = await submitted();
      const reads = subject.holdReads();
      await write((call) => call.resolve(undefined));
      await closed();
      expect(flash()).toBe(action.result);
      await waitFor(() => expect(reads.count()).toBe(1));
      expect(shown()).toEqual(rowsOf([ENV, TEAM]));
      await reads.returns(0, action.after);
      await tagsShown(rowsOf(action.after));
      expect(flash()).toBe(action.result);
    });

    it('done, the reading after it failed → both said; "Retry" reads and writes nothing', async () => {
      const { write } = await submitted();
      const reads = subject.holdReads();
      await write((call) => call.resolve(undefined));
      await waitFor(() => expect(reads.count()).toBe(1));
      await reads.fails(0, refused(subject.readOperation, 'InternalError', 'broke'));
      await waitFor(() => expect(text(document.body)).toContain('InternalError: broke'));
      expect(section()).toBeNull();
      expect(flash()).toBe(action.result);
      subject.holds(action.after);
      fireEvent.click(button('Retry'));
      await tagsShown(rowsOf(action.after));
      expect(requests()).toHaveLength(1);
      expect(flash()).toBe(action.result);
    });

    it('done, the reading after it without the resource → the result, and the resource gone', async () => {
      const { write } = await submitted();
      const reads = subject.holdReads();
      await write((call) => call.resolve(undefined));
      await waitFor(() => expect(reads.count()).toBe(1));
      await reads.gone(0);
      await waitFor(() => expect(section()).toBeNull());
      expect(flash()).toBe(action.result);
    });

    it.each(['fails', 'gone'] as const)(
      'a reading that %s while the request is in flight → the result still said, and a fresh reading',
      async (outcome) => {
        const { write } = await submitted();
        const reads = subject.holdReads();
        fireEvent.click(button('Refresh'));
        await waitFor(() => expect(reads.count()).toBe(1));
        if (outcome === 'gone') await reads.gone(0);
        else await reads.fails(0, refused(subject.readOperation, 'InternalError', 'broke'));
        await waitFor(() => expect(section()).toBeNull());
        await write((call) => call.resolve(undefined));
        await closed();
        expect(flash()).toBe(action.result);
        await waitFor(() => expect(reads.count()).toBe(2));
        expect(requests()).toHaveLength(1);
      },
    );

    it('a reading sent before the request ends → its late answer cannot take the place of the fresh one', async () => {
      const { write } = await submitted();
      const reads = subject.holdReads();
      fireEvent.click(button('Refresh'));
      await waitFor(() => expect(reads.count()).toBe(1));
      await write((call) => call.resolve(undefined));
      await waitFor(() => expect(reads.count()).toBe(2));
      await reads.returns(1, action.after);
      await tagsShown(rowsOf(action.after));
      await reads.returns(0, [ENV, TEAM]);
      expect(shown()).toEqual(rowsOf(action.after));
    });

    it('the resource gone from a reading before the request → said, and nothing can be sent', async () => {
      await open(ENV, TEAM);
      const label = await action.open();
      const reads = subject.holdReads();
      fireEvent.click(button('Refresh'));
      await waitFor(() => expect(reads.count()).toBe(1));
      expect(isDisabled(inDialog().getByRole('button', { name: label }))).toBe(true);
      await reads.gone(0);
      await waitFor(() =>
        expect(text(dialog().getElement())).toContain(`The emulator no longer returns this ${subject.word}`),
      );
      expect(isDisabled(inDialog().getByRole('button', { name: label }))).toBe(true);
      press(label);
      press('Cancel');
      await closed();
      expect(requests()).toEqual([]);
    });

    const late: [string, (call: { resolve: (value: undefined) => void; reject: (error: unknown) => void }) => void][] =
      [
        ['success', (call) => call.resolve(undefined)],
        ['refusal', (call) => call.reject(refused(operation, 'InvalidParameterValue', 'late refusal'))],
        ['missing resource', (call) => call.reject(refused(operation, subject.goneCode, 'late refusal'))],
        ['501', (call) => call.reject(new RequestError({ kind: 'not-implemented', operation }))],
      ];
    it.each(
      ['resource', 'target'].flatMap((what) => late.map(([outcome, settle]) => [what, outcome, settle] as const)),
    )(
      'another %s while the request is in flight, then its %s → nothing of it reaches that one',
      async (what, _outcome, settle) => {
        const { router, write, writes } = await submitted();
        if (what === 'target') {
          subject.holds([TEAM]);
          hand(CONNECTED, 1);
          await subject.choose();
        } else {
          await subject.switchTo(router);
        }
        // The action is over, and its request with it, before any answer.
        await closed();
        expect(writes[0]?.signal?.aborted).toBe(true);
        const fresh = what === 'target' ? rowsOf([TEAM]) : [['other', 'z']];
        await tagsShown(fresh);
        const reads = subject.reads();
        await write(settle);
        await settled();
        expect(flash()).not.toMatch(/saved|succeeded|failed|late refusal|Not implemented/);
        expect(PAGE.findModal()).toBeNull();
        expect(subject.reads()).toBe(reads);
        expect(shown()).toEqual(fresh);
        expect(requests()).toHaveLength(1);
        // The next action is a new one, on what is shown now.
        expect(isDisabled(button(`Delete tag ${fresh[0]?.[0] ?? ''}`))).toBe(false);
        await start('Add tag');
        expect(pairs()[subject.idLabel]).toBe(what === 'target' ? id : subject.otherId);
        expect([field('Key').value, field('Value').value]).toEqual(['', '']);
        expect(text(dialog().getElement())).not.toContain('late refusal');
      },
    );

    describe('focus once the dialog closes', () => {
      const opener = { add: 'Add tag', edit: 'Edit tag env', delete: 'Delete tag env' }[action.kind] ?? '';
      const heading = () => screen.getByRole('heading', { level: 1 });
      const onHeading = () => expect(heading()).toContainElement(document.activeElement as HTMLElement);
      const ways: [string, () => void][] = [
        [
          'Esc',
          () => fireEvent.keyDown(document.activeElement as Element, { key: 'Escape', code: 'Escape', keyCode: 27 }),
        ],
        ['"Cancel"', () => press('Cancel')],
      ];
      /** The action opened from its focused button and filled in; answers that button. */
      async function opened() {
        await open(ENV, TEAM);
        const from = button(opener);
        act(() => from.focus());
        await action.open();
        expect(dialog().getElement()).toContainElement(document.activeElement as HTMLElement);
        return from;
      }
      /** The connection lost and back, the resource then read with `tags`. */
      async function redrawn(...tags: Tag[]) {
        const from = await opened();
        hand(STOPPED);
        await waitFor(() => expect(section()).toBeNull());
        subject.holds(tags);
        hand(CONNECTED);
        await tagsShown(rowsOf(tags));
        expect(from.isConnected).toBe(false);
      }

      it.each(ways)('%s, nothing redrawn → the button that opened it', async (_, close) => {
        const from = await opened();
        close();
        await closed();
        expect(from).toHaveFocus();
      });

      it.each(ways)('%s after an outage → the same action on the same tag, wherever it now is', async (_, close) => {
        await redrawn(TEAM, { key: 'ENV', value: 'dev' }, { key: 'env', value: 'now' });
        close();
        await closed();
        expect(button(opener)).toHaveFocus();
        expect(requests()).toEqual([]);
      });

      it.each(ways)('%s during an outage → the page heading, there still once back', async (_, close) => {
        await opened();
        hand(STOPPED);
        await waitFor(() => expect(section()).toBeNull());
        close();
        await closed();
        onHeading();
        hand(CONNECTED);
        await tagsShown(rowsOf([ENV, TEAM]));
        onHeading();
      });

      it.each(ways)('%s once the tag is gone → the heading, but "Add tag" itself', async (_, close) => {
        await redrawn(TEAM);
        close();
        await closed();
        if (action.kind === 'add') expect(button('Add tag')).toHaveFocus();
        else onHeading();
      });

      it.each(ways)('%s once the resource is gone → the heading', async (_, close) => {
        await opened();
        hand(STOPPED);
        const reads = subject.holdReads();
        hand(CONNECTED);
        await waitFor(() => expect(reads.count()).toBeGreaterThan(0));
        for (let at = 0; at < reads.count(); at += 1) await reads.gone(at);
        await waitFor(() => expect(text(dialog().getElement())).toContain('The emulator no longer returns this'));
        close();
        await closed();
        onHeading();
      });

      it('focus already on the page → left there', async () => {
        await redrawn(ENV, TEAM);
        act(() => button('Refresh').focus());
        press('Cancel');
        await closed();
        expect(button('Refresh')).toHaveFocus();
      });

      if (action.kind === 'delete') {
        /** The request sent from the action opened by keyboard, and answered while the next reading waits. */
        async function deleted() {
          const writes = hold(action.request);
          await opened();
          press('Delete tag');
          await waitFor(() => expect(writes).toHaveLength(1));
          const reads = subject.holdReads();
          await answer(() => writes[0]?.resolve(undefined));
          await closed();
          expect(flash()).toBe(action.result);
          await waitFor(() => expect(reads.count()).toBe(1));
          // The row and its button are still drawn.
          expect(shown()).toEqual(rowsOf([ENV, TEAM]));
          return reads;
        }

        it('deleted → the heading, before the slow reading that takes the row away and after it', async () => {
          const reads = await deleted();
          onHeading();
          await settled();
          onHeading();
          await reads.returns(0, [TEAM]);
          await tagsShown(rowsOf([TEAM]));
          await settled();
          onHeading();
        });

        it('deleted, the tag still returned → the heading, and "Delete tag" opens and closes as before', async () => {
          const reads = await deleted();
          await reads.returns(0, [ENV, TEAM]);
          await settled();
          onHeading();
          const from = button(opener);
          act(() => from.focus());
          await action.open();
          press('Cancel');
          await closed();
          expect(from).toHaveFocus();
        });

        it.each(['fails', 'gone'] as const)('deleted, the reading after it %s → the heading', async (outcome) => {
          const reads = await deleted();
          if (outcome === 'gone') await reads.gone(0);
          else await reads.fails(0, refused(subject.readOperation, 'InternalError', 'broke'));
          await waitFor(() => expect(section()).toBeNull());
          onHeading();
        });

        it('deleted, focus moved on while the reading waits → left there', async () => {
          const reads = await deleted();
          act(() => button('Add tag').focus());
          await reads.returns(0, [TEAM]);
          await tagsShown(rowsOf([TEAM]));
          await settled();
          expect(button('Add tag')).toHaveFocus();
        });

        it('deleted after an outage redrew its button → the heading', async () => {
          const writes = hold(action.request);
          await redrawn(ENV, TEAM);
          press('Delete tag');
          await waitFor(() => expect(writes).toHaveLength(1));
          await answer(() => writes[0]?.resolve(undefined));
          await closed();
          onHeading();
        });
      } else {
        it('saved → the button that opened it', async () => {
          const from = await opened();
          subject.holds(action.after);
          press('Save tag');
          await closed();
          await tagsShown(rowsOf(action.after));
          expect(from).toHaveFocus();
        });
      }

      it('refused, then "Cancel" → the button that opened it', async () => {
        vi.mocked(action.request).mockRejectedValue(refused(operation, 'InvalidParameterValue', 'aws: is reserved'));
        const from = await opened();
        press(action.kind === 'delete' ? 'Delete tag' : 'Save tag');
        await waitFor(() => expect(text(dialog().getElement())).toContain('aws: is reserved'));
        press('Cancel');
        await closed();
        expect(from).toHaveFocus();
      });
    });

    describe('focus', () => {
      const confirm = (label: string) => inDialog().getByRole('button', { name: label });
      const status = () => inDialog().queryByRole('link', { name: 'Connection status' });
      const focus = (element: HTMLElement) => {
        act(() => element.focus());
        expect(element).toHaveFocus();
      };
      const onTitle = () =>
        expect(dialog().findHeader().getElement()).toContainElement(document.activeElement as HTMLElement);
      /** Esc where focus is, as a keyboard sends it, with no Tab before it. */
      async function escapes() {
        fireEvent.keyDown(document.activeElement as Element, { key: 'Escape', code: 'Escape', keyCode: 27 });
        await closed();
        expect(requests()).toEqual([]);
      }
      /** The action filled in, with focus on its button. */
      async function ready() {
        await open(ENV, TEAM);
        const label = await action.open();
        focus(confirm(label));
        return label;
      }
      /** The open action's reading failed, with focus on "Retry". */
      async function failed() {
        await ready();
        subject.fails(refused(subject.readOperation, 'InternalError', 'broke'));
        fireEvent.click(button('Refresh'));
        await waitFor(() => expect(text(dialog().getElement())).toContain('InternalError: broke'));
        focus(confirm('Retry'));
      }

      it.each<[string, CheckResult]>([
        ['the emulator', STOPPED],
        ['the engine', { kind: 'engine-unreachable', checkedAt: 0 } as CheckResult],
      ])('on its button, %s lost → on the title; Esc closes', async (_, lost) => {
        const label = await ready();
        hand(lost);
        expect(isDisabled(confirm(label))).toBe(true);
        onTitle();
        await escapes();
      });

      it('on its button, lost and back → still on the title, the input kept; Esc closes', async () => {
        const label = await ready();
        hand(STOPPED);
        hand(CONNECTED);
        await waitFor(() => expect(isDisabled(confirm(label))).toBe(false));
        onTitle();
        expect(action.input()).toEqual(action.typed);
        await escapes();
      });

      it('on "Connection status", back → on the title; Esc closes', async () => {
        await ready();
        hand(STOPPED);
        focus(status() as HTMLElement);
        hand(CONNECTED);
        await waitFor(() => expect(status()).toBeNull());
        onTitle();
        await escapes();
      });

      it('"Retry" pressed → on the title while it reads and once it is answered; Esc closes', async () => {
        await failed();
        const reads = subject.holdReads();
        press('Retry');
        await waitFor(() => expect(text(dialog().getElement())).toContain(`Reading the ${subject.word} again.`));
        onTitle();
        await reads.returns(0, [ENV, TEAM]);
        await waitFor(() => expect(text(dialog().getElement())).not.toContain(`Reading the ${subject.word} again.`));
        onTitle();
        await escapes();
      });

      it.each(['field', 'Cancel', 'close'])('on a working control (%s) → there through an outage', async (which) => {
        await open(ENV, TEAM);
        await action.open();
        const control = () => {
          if (which === 'field') return field(action.kind === 'delete' ? CONFIRM : 'Value');
          if (which === 'Cancel') return confirm('Cancel');
          return dialog().findDismissButton().getElement();
        };
        focus(control());
        hand(STOPPED);
        await settled();
        expect(control()).toHaveFocus();
        hand(CONNECTED);
        await waitFor(() => expect(status()).toBeNull());
        await settled();
        expect(control()).toHaveFocus();
        await escapes();
      });

      it.each(['field', 'button'])(
        'sent from its %s → in the dialog while in flight, through an outage too; refused → on the reason',
        async (from) => {
          const writes = hold(action.request);
          const label = await ready();
          const sent = confirm(label);
          const input = field(action.kind === 'delete' ? CONFIRM : 'Value');
          if (from === 'field') focus(input);
          const form = dialog().findContent().find('form')?.getElement();
          if (from === 'button') press(label);
          else if (form !== undefined) fireEvent.submit(form);
          else fireEvent.keyDown(input, { key: 'Enter', code: 'Enter', keyCode: 13 });
          await waitFor(() => expect(writes).toHaveLength(1));
          // The area's confirmation disables its button while it deletes, so focus is on the title then.
          const sender = document.activeElement as HTMLElement;
          if (from === 'field') expect(input).toHaveFocus();
          else if (action.kind === 'delete') onTitle();
          else expect(sent).toHaveFocus();
          for (const result of [STOPPED, CONNECTED]) {
            hand(result);
            await settled();
            expect(sender).toHaveFocus();
          }
          fireEvent.keyDown(sender, { key: 'Escape', code: 'Escape', keyCode: 27 });
          expect(PAGE.findModal()).not.toBeNull();
          await answer(() => writes[0]?.reject(refused(operation, 'InvalidParameterValue', 'aws: is reserved')));
          await waitFor(() =>
            expect(document.activeElement).toHaveTextContent('InvalidParameterValue: aws: is reserved'),
          );
          expect(dialog().getElement()).toContainElement(document.activeElement as HTMLElement);
          expect(action.input()).toEqual(action.typed);
          expect(writes).toHaveLength(1);
        },
      );
    });

    it('refused, then another resource → the dialog and its draft gone', async () => {
      const { router, write } = await submitted();
      await write((call) => call.reject(refused(operation, 'InvalidParameterValue', 'aws: is reserved')));
      await waitFor(() => expect(text(dialog().getElement())).toContain('aws: is reserved'));
      await subject.switchTo(router);
      await closed();
      await tagsShown([['other', 'z']]);
      await start('Add tag');
      expect([field('Key').value, field('Value').value]).toEqual(['', '']);
      expect(text(dialog().getElement())).not.toContain('aws: is reserved');
      expect(requests()).toHaveLength(1);
    });
  });

  it('a failed reading under an open action → its reason and "Retry" in the dialog, what was typed kept', async () => {
    await open(ENV);
    await start('Edit tag env');
    type('Value', 'prod');
    subject.fails(refused(subject.readOperation, 'InternalError', 'broke'));
    fireEvent.click(button('Refresh'));
    await waitFor(() => expect(text(dialog().getElement())).toContain('InternalError: broke'));
    expect(isDisabled(inDialog().getByRole('button', { name: 'Save tag' }))).toBe(true);
    subject.holds([ENV]);
    press('Retry');
    await waitFor(() => expect(isDisabled(inDialog().getByRole('button', { name: 'Save tag' }))).toBe(false));
    expect(field('Value').value).toBe('prod');
    expect(text(dialog().getElement())).not.toContain('InternalError');
  });

  it.each<[string, CheckResult, string]>([
    ['the emulator stopped', STOPPED, 'Not started on port 9309'],
    ['the emulator silent', { ...STOPPED, reason: 'refused' } as CheckResult, `Not answering at ${EMULATOR.endpoint}`],
    [
      'the engine gone',
      { kind: 'engine-unreachable', checkedAt: 0 } as CheckResult,
      `The EmuForge engine at ${ENGINE} is not answering`,
    ],
    [
      'the engine failing with a code',
      { kind: 'engine-error', checkedAt: 0, status: 500, code: 'Broken' } as CheckResult,
      'The EmuForge engine answered with an error: Broken',
    ],
    [
      'the engine failing with a status',
      { kind: 'engine-error', checkedAt: 0, status: 503 } as CheckResult,
      'The EmuForge engine answered with HTTP status 503',
    ],
  ])('%s → its reason with "Connection status", no "Retry" or old tags; back → fresh tags', async (_, lost, reason) => {
    await open(ENV);
    await start('Edit tag env');
    type('Value', 'prod');
    subject.fails(new RequestError({ kind: 'engine-did-not-answer', operation: subject.readOperation }));
    hand(lost);
    const page = () => text(document.querySelector('main') ?? document.body);
    await waitFor(() =>
      expect(text(dialog().getElement())).toContain(`${reason}Connect to the emulator to change tags.`),
    );
    expect(inDialog().getByRole('link', { name: 'Connection status' })).toHaveAttribute('href', '/');
    expect(isDisabled(inDialog().getByRole('button', { name: 'Save tag' }))).toBe(true);
    expect(page()).toMatch(/could not be read\.\s*Connection status/);
    expect(page()).not.toMatch(/No tags|No key pairs|not found|Loading/);
    expect(section()).toBeNull();
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
    expect(isDisabled(button('Refresh'))).toBe(true);

    subject.holds([ENV, TEAM]);
    hand(CONNECTED);
    await tagsShown(rowsOf([ENV, TEAM]));
    expect(field('Value').value).toBe('prod');
    expect(isDisabled(inDialog().getByRole('button', { name: 'Save tag' }))).toBe(false);
    expect(requests()).toEqual([]);
  });
});
