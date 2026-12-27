import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { notifyManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState, useSyncExternalStore } from 'react';
import { createMemoryRouter, RouterProvider, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { RequestError, type RequestFailure } from '../../../../../../lib/aws/request';
import type { CheckResult } from '../../../../../../lib/engine/engine-client';
import type { AreaConnection } from '../../../components/emulator-line';
import AwsArea from '../../../index';
import { listGroupChoices, type GroupChoice } from '../choices-api';
import * as api from '../group-api';
import { MISSING_DETAILS } from '../rule-form';
import { putResourceTag } from '../resource-tag-api';
import { listManagedPrefixListChoices, type PrefixListChoice } from '../rule-choices-api';

// S6 rendered inside the area's layout, with the calls of `group-api.ts` answered by the case (`group-api.test.ts`
// proves the calls against a fake engine). What "Tags" does as on the key pairs page is in
// `resource-tag-pages.test.tsx`.

vi.mock('../group-api', async (importOriginal) => {
  const real = await importOriginal<typeof import('../group-api')>();
  return {
    ...real,
    listSecurityGroups: vi.fn(),
    getSecurityGroup: vi.fn(),
    listSecurityGroupRules: vi.fn(),
    deleteSecurityGroup: vi.fn(),
    deleteSecurityGroupRule: vi.fn(),
    modifySecurityGroupRule: vi.fn(),
  };
});

vi.mock('../choices-api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../choices-api')>()),
  listGroupChoices: vi.fn(),
}));

vi.mock('../resource-tag-api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../resource-tag-api')>()),
  putResourceTag: vi.fn(),
}));

vi.mock('../rule-choices-api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../rule-choices-api')>()),
  listManagedPrefixListChoices: vi.fn(),
}));

// TanStack Query hands its notifications to React on a 0 ms timer; here it notifies in a microtask, as
// `src/test/home-test-kit.tsx` does, so `settled()` below comes after every notification by order alone.
notifyManager.setScheduler((callback) => queueMicrotask(callback));

// ---------------------------------------------------------------------------------------------------------------
// The area as Studio's frame renders it.

class Connection {
  value: AreaConnection = { result: undefined, engineOrigin: undefined };
  private readonly listeners = new Set<() => void>();

  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  readonly get = () => this.value;

  /** Studio's count of changes of target. */
  generation = 0;

  /** Hands the area another answer of the connection check, of another target when `generation` says so. */
  change(result: CheckResult, generation = this.generation) {
    act(() => {
      this.generation = generation;
      this.value = { ...this.value, result };
      for (const listener of this.listeners) listener();
    });
  }
}

const EMULATOR = { port: 9309, endpoint: 'https://127.0.0.1:9309' };
const connectedResult = (): CheckResult => ({ kind: 'connected', checkedAt: Date.now(), emulator: EMULATOR });
const notStartedResult = (): CheckResult => ({
  kind: 'emulator-unreachable',
  checkedAt: Date.now(),
  emulator: EMULATOR,
  reason: 'not_started',
  message: '',
});

let connection: Connection;
const ENGINE = 'http://127.0.0.1:8309';

function AreaWithStudioProps() {
  const { pathname } = useLocation();
  const [seen, setSeen] = useState({ pathname, changes: 0 });
  const current = useSyncExternalStore(connection.subscribe, connection.get);
  let changes = seen.changes;
  if (seen.pathname !== pathname) {
    changes += 1;
    setSeen({ pathname, changes });
  }
  return (
    <AwsArea
      headerSelector="#top-bar"
      onPageTitle={() => undefined}
      onContentTarget={() => undefined}
      routeChanges={changes}
      connection={current}
      targetGeneration={connection.generation}
    />
  );
}

function matchMedia(query: string): MediaQueryList {
  return {
    media: query,
    matches: false,
    onchange: null,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  } as unknown as MediaQueryList;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('matchMedia', matchMedia);
  connection = new Connection();
  connection.value = { result: connectedResult(), engineOrigin: ENGINE };
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function open(path = '/aws/ec2/instances') {
  const router = createMemoryRouter(
    [
      { path: '/', element: <p>Studio&apos;s Home</p> },
      { path: '/aws/*', element: <AreaWithStudioProps /> },
    ],
    { initialEntries: [path] },
  );
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

const PAGE = createWrapper(document.body);

function table() {
  const found = PAGE.findTable();
  expect(found).not.toBeNull();
  return found as NonNullable<typeof found>;
}

const text = (element: Element) => (element.textContent ?? '').replace(/\s+/g, ' ').trim();

function rows(): string[][] {
  return (table().findRows() ?? []).map((row) =>
    [...row.getElement().querySelectorAll('td, th')]
      .filter((cell) => !/selection-control/.test(cell.className) && cell.querySelector('input') === null)
      .map(text),
  );
}

async function expectRows(expected: string[][]) {
  await waitFor(() => {
    expect(rows()).toEqual(expected);
  });
}

function action(name: string): HTMLElement {
  return within(table().getElement()).getByRole('button', { name });
}

function isDisabled(element: Element): boolean {
  return (element as HTMLButtonElement).disabled || element.getAttribute('aria-disabled') === 'true';
}

function reasonOf(element: Element): string {
  const ids = (element.getAttribute('aria-describedby') ?? '').split(' ').filter((id) => id !== '');
  return ids
    .map((id) => document.getElementById(id)?.textContent ?? '')
    .join(' ')
    .trim();
}

function selectRow(name: string) {
  fireEvent.click(screen.getByRole('radio', { name }));
}

// ---------------------------------------------------------------------------------------------------------------
// A group, its rules and readers.

const GROUP: api.SecurityGroup = {
  id: 'sg-a',
  name: 'web',
  description: 'Web servers',
  vpcId: 'vpc-1',
  arn: 'arn:aws:ec2:us-east-1:000000000000:security-group/sg-a',
};

const IN_RANGE: api.SecurityGroupRule = {
  id: 'sgr-1',
  egress: false,
  protocol: 'tcp',
  fromPort: 8000,
  toPort: 8100,
  peer: { kind: 'ipv4', value: '10.1.0.0/16' },
  description: 'api',
};
const IN_GROUP: api.SecurityGroupRule = {
  id: 'sgr-2',
  egress: false,
  protocol: '-1',
  fromPort: -1,
  toPort: -1,
  peer: { kind: 'group', value: 'sg-b' },
};
const OUT_ALL: api.SecurityGroupRule = {
  id: 'sgr-3',
  egress: true,
  protocol: '-1',
  fromPort: -1,
  toPort: -1,
  peer: { kind: 'ipv4', value: '0.0.0.0/0' },
};

const ROW_RANGE = ['Inbound', 'TCP', '8000 - 8100', '10.1.0.0/16', 'api', 'sgr-1'];
const ROW_GROUP = ['Inbound', 'All', 'All', 'sg-b', '-', 'sgr-2'];
const ROW_OUT = ['Outbound', 'All', 'All', '0.0.0.0/0', '-', 'sgr-3'];

const PATH = '/aws/ec2/security-groups/group/sg-a';

function groupIs(read: api.GroupRead) {
  vi.mocked(api.getSecurityGroup).mockResolvedValue(read);
}

/** `listSecurityGroupRules` answering each request from `pages`, by its group and token (`''` for none). */
function rulesAre(pages: Record<string, api.RulePage>) {
  vi.mocked(api.listSecurityGroupRules).mockImplementation((_endpoint, groupId, token) =>
    Promise.resolve(pages[`${groupId}|${token ?? ''}`] ?? { rules: [] }),
  );
}

function headerDelete(): HTMLElement {
  return screen.getByRole('button', { name: 'Delete group' });
}

/** The rules' "Delete". */
function ruleDelete(): HTMLElement {
  return action('Delete rule');
}

async function confirmDelete() {
  const shown = await screen.findByRole('dialog');
  fireEvent.change(within(shown).getByRole('textbox'), { target: { value: 'delete' } });
  fireEvent.click(within(shown).getByRole('button', { name: 'Delete' }));
}

beforeEach(() => {
  vi.mocked(api.listSecurityGroups).mockResolvedValue({ groups: [] });
});

/**
 * Lets every answer already given settle. TanStack Query here notifies in a microtask (the scheduler set above), so an
 * answer's whole chain (its read, the query's data, the notification, React's render) runs in microtasks; a timer
 * runs only once no microtask is left, so by then every such chain has reached the screen. Order, not time.
 */
async function settled() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

// ---------------------------------------------------------------------------------------------------------------

describe("a security group's page", () => {
  it('a group → its name as the heading; the details with copy controls for the group ID and the ARN', async () => {
    groupIs({ found: true, group: GROUP });
    rulesAre({});
    open(PATH);
    expect(await screen.findByRole('heading', { level: 1, name: 'web' })).toBeInTheDocument();
    const pairs = PAGE.findKeyValuePairs();
    expect(pairs).not.toBeNull();
    const items = (pairs?.findItems() ?? []).map((item) => [
      text(item.findLabel()?.getElement() as HTMLElement),
      text(item.findValue()?.getElement() as HTMLElement),
    ]);
    expect(items).toEqual([
      ['Group ID', 'sg-a'],
      ['Name', 'web'],
      ['Description', 'Web servers'],
      ['VPC ID', 'vpc-1'],
      ['ARN', 'arn:aws:ec2:us-east-1:000000000000:security-group/sg-a'],
    ]);
    expect(screen.getByRole('button', { name: 'Copy Group ID' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Copy ARN' })).toBeInTheDocument();
    expect(vi.mocked(api.getSecurityGroup).mock.calls[0]?.[1]).toBe('sg-a');
  });

  it('draws both spaces in a security group heading and names it by its exact identity', async () => {
    const name = 'dev  group';
    const identity = 'dev\\u0020\\u0020group';
    groupIs({ found: true, group: { ...GROUP, name } });
    rulesAre({});
    open(PATH);

    await waitFor(() => {
      const heading = PAGE.findContentLayout()?.findHeader()?.findHeader()?.findHeadingText().getElement();
      const title = heading?.closest('h1');
      expect(title).toHaveAccessibleName(identity);
      expect(title?.querySelector('[aria-hidden="true"]')?.textContent).toBe(`${name} (${identity})`);
    });
  });

  it("rules → a row each; a group source links to that group's page, a range is text; the Rules description", async () => {
    groupIs({ found: true, group: GROUP });
    rulesAre({ 'sg-a|': { rules: [IN_RANGE, IN_GROUP, OUT_ALL] } });
    const router = open(PATH);
    await expectRows([ROW_RANGE, ROW_GROUP, ROW_OUT]);
    expect((table().findColumnHeaders() ?? []).map((header) => text(header.getElement())).slice(1)).toEqual([
      'Direction',
      'Protocol',
      'Port range',
      'Source or destination',
      'Description',
      'Rule ID',
    ]);
    expect(screen.getByText('The inbound and outbound rules of this group.')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: '10.1.0.0/16' })).toBeNull();
    const link = screen.getByRole('link', { name: 'sg-b' });
    expect(link).toHaveAttribute('href', '/aws/ec2/security-groups/group/sg-b');
    fireEvent.click(link);
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/aws/ec2/security-groups/group/sg-b');
    });
  });

  it('no rule → "No rules" with "Add rule", which leads to the add-rule address', async () => {
    groupIs({ found: true, group: GROUP });
    rulesAre({});
    const router = open(PATH);
    expect(await screen.findByText('No rules')).toBeInTheDocument();
    expect(screen.getByText('This group has no rule.')).toBeInTheDocument();
    const slot = table().findEmptySlot()?.getElement() as HTMLElement;
    fireEvent.click(within(slot).getByRole('link', { name: 'Add rule' }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/aws/ec2/security-groups/group/sg-a/add-rule');
    });
  });

  it('the next page of rules asks with the token', async () => {
    groupIs({ found: true, group: GROUP });
    rulesAre({ 'sg-a|': { rules: [IN_RANGE], nextToken: 'r-2' }, 'sg-a|r-2': { rules: [OUT_ALL] } });
    open(PATH);
    await expectRows([ROW_RANGE]);
    fireEvent.click(table().findPagination()?.findNextPageButton().getElement() as HTMLElement);
    await expectRows([ROW_OUT]);
    expect(vi.mocked(api.listSecurityGroupRules).mock.calls.at(-1)?.slice(1, 3)).toEqual(['sg-a', 'r-2']);
  });

  it('InvalidGroup.NotFound → "Security group not found" with "View security groups", and no details, rules or actions', async () => {
    groupIs({ found: false });
    rulesAre({});
    const router = open('/aws/ec2/security-groups/group/sg-gone');
    expect(await screen.findByText('Security group not found')).toBeInTheDocument();
    expect(screen.getByText('The emulator holds no security group with this ID.')).toBeInTheDocument();
    expect(screen.queryByText('Security group details')).toBeNull();
    expect(PAGE.findTable()).toBeNull();
    expect(screen.queryByRole('button', { name: 'Delete group' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Delete rule' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Add rule' })).toBeNull();
    expect(screen.getByRole('heading', { level: 1, name: 'sg-gone' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('link', { name: 'View security groups' }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/aws/ec2/security-groups');
    });
  });

  it('loading → "Loading security group"', async () => {
    vi.mocked(api.getSecurityGroup).mockImplementation(() => new Promise(() => undefined));
    rulesAre({});
    open(PATH);
    expect(await screen.findByText('Loading security group')).toBeInTheDocument();
  });

  it('a read answered with 501 → the operation named, and neither "Retry" nor "Refresh" asks for it again', async () => {
    vi.mocked(api.getSecurityGroup).mockRejectedValue(
      new RequestError({ kind: 'not-implemented', operation: 'DescribeSecurityGroups' }),
    );
    rulesAre({});
    open(PATH);
    await waitFor(() => {
      expect(text(document.body)).toMatch(/Not implemented by the emulator.*DescribeSecurityGroups/);
    });
    for (const name of ['Retry', 'Refresh']) {
      const button = screen.getByRole('button', { name });
      expect(isDisabled(button)).toBe(true);
      expect(reasonOf(button)).toContain('501 Not Implemented for DescribeSecurityGroups');
    }
  });

  it('rules answered with 501 → the operation named; "Refresh" reads the group alone', async () => {
    groupIs({ found: true, group: GROUP });
    vi.mocked(api.listSecurityGroupRules).mockRejectedValue(
      new RequestError({ kind: 'not-implemented', operation: 'DescribeSecurityGroupRules' }),
    );
    open(PATH);
    const retry = await screen.findByRole('button', { name: 'Retry' });
    expect(isDisabled(retry)).toBe(true);
    expect(text(table().getElement())).toMatch(/501 Not Implemented for DescribeSecurityGroupRules/);
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    await waitFor(() => expect(api.getSecurityGroup).toHaveBeenCalledTimes(2));
    await settled();
    expect(api.listSecurityGroupRules).toHaveBeenCalledOnce();
  });

  const failures: [string, RequestFailure, RegExp][] = [
    ['access denied', { kind: 'access-denied', operation: 'DescribeSecurityGroups', message: 'no' }, /Access denied/],
    [
      'the emulator not answering',
      { kind: 'emulator-did-not-answer', operation: 'DescribeSecurityGroups', message: 'timed out' },
      /The emulator did not answer/,
    ],
    [
      'the engine not answering',
      { kind: 'engine-did-not-answer', operation: 'DescribeSecurityGroups' },
      /engine.*did not answer/,
    ],
    [
      'another code and message',
      { kind: 'other', operation: 'DescribeSecurityGroups', code: 'InternalError', message: 'broke' },
      /InternalError.*broke/,
    ],
  ];
  for (const [kind, failure, shown] of failures) {
    it(`a failed read of the group, ${kind} → its state with "Retry", which reads again`, async () => {
      vi.mocked(api.getSecurityGroup).mockRejectedValue(new RequestError(failure));
      rulesAre({});
      open(PATH);
      await waitFor(() => {
        expect(text(document.body)).toMatch(shown);
      });
      expect(screen.queryByText('Security group details')).toBeNull();
      const calls = vi.mocked(api.getSecurityGroup).mock.calls.length;
      groupIs({ found: true, group: GROUP });
      fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
      expect(await screen.findByText('Security group details')).toBeInTheDocument();
      expect(vi.mocked(api.getSecurityGroup).mock.calls.length).toBe(calls + 1);
    });
  }

  it('a read while not connected → the reason and "Connection status", no "Retry"; connected again → read by itself', async () => {
    connection.value = { result: notStartedResult(), engineOrigin: ENGINE };
    vi.mocked(api.getSecurityGroup).mockRejectedValue(
      new RequestError({ kind: 'other', operation: 'DescribeSecurityGroups', code: 'X' }),
    );
    rulesAre({});
    open(PATH);
    expect(await screen.findByText('The security group could not be read.')).toBeInTheDocument();
    expect(text(document.body)).toMatch(/Not started on port/);
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
    expect(isDisabled(screen.getByRole('button', { name: 'Refresh' }))).toBe(true);
    groupIs({ found: true, group: GROUP });
    connection.change(connectedResult());
    expect(await screen.findByText('Security group details')).toBeInTheDocument();
  });

  it('a failed read of the rules fails the "Rules" section alone, with its "Retry"', async () => {
    groupIs({ found: true, group: GROUP });
    vi.mocked(api.listSecurityGroupRules).mockRejectedValue(
      new RequestError({ kind: 'other', operation: 'DescribeSecurityGroupRules', code: 'InternalError', message: 'x' }),
    );
    open(PATH);
    const slot = () => table().findEmptySlot()?.getElement() as HTMLElement;
    await waitFor(() => {
      expect(slot().textContent).toMatch(/The rules could not be read.*InternalError/);
    });
    expect(screen.getByText('Security group details')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'web' })).toBeInTheDocument();
    const groupReads = vi.mocked(api.getSecurityGroup).mock.calls.length;
    rulesAre({ 'sg-a|': { rules: [IN_RANGE] } });
    fireEvent.click(within(slot()).getByRole('button', { name: 'Retry' }));
    await expectRows([ROW_RANGE]);
    expect(vi.mocked(api.getSecurityGroup).mock.calls.length).toBe(groupReads);
  });

  it('a rule\'s "Delete rule": "Select one rule." until one is selected; confirmed → the revoke of its direction, "Deleted the rule {id}", the rules read again', async () => {
    groupIs({ found: true, group: GROUP });
    rulesAre({ 'sg-a|': { rules: [IN_RANGE, OUT_ALL] } });
    vi.mocked(api.deleteSecurityGroupRule).mockResolvedValue(undefined);
    open(PATH);
    await expectRows([ROW_RANGE, ROW_OUT]);
    expect(isDisabled(ruleDelete())).toBe(true);
    expect(reasonOf(ruleDelete())).toBe('Select one rule.');
    selectRow('sgr-3');
    expect(isDisabled(ruleDelete())).toBe(false);
    fireEvent.click(ruleDelete());
    expect(text(await screen.findByRole('dialog'))).toContain(
      'The outbound rule All All 0.0.0.0/0 is removed from web.',
    );
    const reads = vi.mocked(api.listSecurityGroupRules).mock.calls.length;
    rulesAre({ 'sg-a|': { rules: [IN_RANGE] } });
    await confirmDelete();
    expect(await screen.findByText('Deleted the rule sgr-3')).toBeInTheDocument();
    expect(vi.mocked(api.deleteSecurityGroupRule).mock.calls[0]?.slice(0, 3)).toEqual([ENGINE, 'sg-a', OUT_ALL]);
    await expectRows([ROW_RANGE]);
    expect(vi.mocked(api.listSecurityGroupRules).mock.calls.length).toBeGreaterThan(reads);
  });

  it("a rule's delete that fails → the failure in the flash, the dialog closed and the row stays", async () => {
    groupIs({ found: true, group: GROUP });
    rulesAre({ 'sg-a|': { rules: [IN_RANGE] } });
    vi.mocked(api.deleteSecurityGroupRule).mockRejectedValue(
      new RequestError({
        kind: 'other',
        operation: 'RevokeSecurityGroupIngress',
        code: 'InvalidSecurityGroupRuleId.NotFound',
        message: 'gone',
      }),
    );
    open(PATH);
    await expectRows([ROW_RANGE]);
    selectRow('sgr-1');
    fireEvent.click(ruleDelete());
    await confirmDelete();
    expect(await screen.findByText(/InvalidSecurityGroupRuleId\.NotFound/)).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    expect(rows()).toEqual([ROW_RANGE]);
  });

  it('the two buttons read "Delete group" (the header) and "Delete rule" (the Rules table)', async () => {
    groupIs({ found: true, group: GROUP });
    rulesAre({ 'sg-a|': { rules: [IN_RANGE] } });
    open(PATH);
    await expectRows([ROW_RANGE]);
    selectRow('sgr-1');
    expect(text(headerDelete())).toBe('Delete group');
    expect(text(ruleDelete())).toBe('Delete rule');
    expect(table().getElement().contains(headerDelete())).toBe(false);
    expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull();
  });

  it('the header\'s "Delete group" confirmed → the groups list with "Deleted security group {name}"', async () => {
    groupIs({ found: true, group: GROUP });
    rulesAre({});
    vi.mocked(api.deleteSecurityGroup).mockResolvedValue(undefined);
    const router = open(PATH);
    await screen.findByText('Security group details');
    fireEvent.click(headerDelete());
    await confirmDelete();
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/aws/ec2/security-groups');
    });
    expect(await screen.findByText('Deleted security group web')).toBeInTheDocument();
    expect(vi.mocked(api.deleteSecurityGroup).mock.calls[0]?.slice(0, 2)).toEqual([ENGINE, 'sg-a']);
  });

  it('for the group default the header\'s "Delete group" is unavailable with its reason; "Refresh" reads the group and its rules again', async () => {
    groupIs({ found: true, group: { ...GROUP, id: 'sg-d', name: 'default' } });
    rulesAre({});
    open('/aws/ec2/security-groups/group/sg-d');
    await screen.findByText('Security group details');
    expect(isDisabled(headerDelete())).toBe(true);
    expect(reasonOf(headerDelete())).toBe('The default security group cannot be deleted.');
    await screen.findByText('No rules');
    const [groups, rules] = [
      vi.mocked(api.getSecurityGroup).mock.calls.length,
      vi.mocked(api.listSecurityGroupRules).mock.calls.length,
    ];
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    await waitFor(() => {
      expect(vi.mocked(api.getSecurityGroup).mock.calls.length).toBe(groups + 1);
    });
    await waitFor(() => {
      expect(vi.mocked(api.listSecurityGroupRules).mock.calls.length).toBe(rules + 1);
    });
  });

  it('the page names its resources "security groups" to the frame', async () => {
    groupIs({ found: true, group: GROUP });
    rulesAre({});
    open(PATH);
    expect(await screen.findByText('These security groups are in your local emulator')).toBeInTheDocument();
  });

  it("after a rule's delete, the reads that follow answering the later one first → the screen settles on the newest, for the group and its rules", async () => {
    const groupReads: { resolve: (read: api.GroupRead) => void }[] = [];
    const ruleReads: { resolve: (page: api.RulePage) => void }[] = [];
    vi.mocked(api.getSecurityGroup).mockImplementation(
      () =>
        new Promise((resolve) => {
          groupReads.push({ resolve });
        }),
    );
    vi.mocked(api.listSecurityGroupRules).mockImplementation(
      () =>
        new Promise((resolve) => {
          ruleReads.push({ resolve });
        }),
    );
    vi.mocked(api.deleteSecurityGroupRule).mockResolvedValue(undefined);
    open(PATH);
    await waitFor(() => {
      expect(groupReads).toHaveLength(1);
      expect(ruleReads).toHaveLength(1);
    });
    act(() => {
      groupReads[0]?.resolve({ found: true, group: GROUP });
      ruleReads[0]?.resolve({ rules: [IN_RANGE, IN_GROUP, OUT_ALL] });
    });
    await expectRows([ROW_RANGE, ROW_GROUP, ROW_OUT]);
    selectRow('sgr-1');
    fireEvent.click(ruleDelete());
    await confirmDelete();
    // The rules after the delete (rules read 2); then "Refresh" twice: the group (reads 2 and 3) and the rules (reads
    // 3 and 4), two of each in flight at once.
    await waitFor(() => {
      expect(ruleReads).toHaveLength(2);
    });
    await screen.findByText('Deleted the rule sgr-1');
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    await waitFor(() => {
      expect(groupReads).toHaveLength(2);
      expect(ruleReads).toHaveLength(3);
    });
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    await waitFor(() => {
      expect(groupReads).toHaveLength(3);
      expect(ruleReads).toHaveLength(4);
    });
    // The later ones answer first.
    act(() => {
      groupReads[2]?.resolve({ found: true, group: { ...GROUP, description: 'Newest' } });
      ruleReads[3]?.resolve({ rules: [OUT_ALL] });
    });
    await expectRows([ROW_OUT]);
    expect(screen.getByText('Newest')).toBeInTheDocument();
    // Then the earlier ones.
    act(() => {
      groupReads[1]?.resolve({ found: true, group: { ...GROUP, description: 'Oldest' } });
      ruleReads[2]?.resolve({ rules: [IN_RANGE, OUT_ALL] });
      ruleReads[1]?.resolve({ rules: [IN_GROUP, OUT_ALL] });
    });
    await settled();
    expect(rows()).toEqual([ROW_OUT]);
    expect(screen.getByText('Newest')).toBeInTheDocument();
    expect(screen.queryByText('Oldest')).toBeNull();
  });
});

// ---------------------------------------------------------------------------------------------------------------

describe('"Edit rule" on a security group', () => {
  const MODIFY = 'ModifySecurityGroupRules';
  const DESCRIBED: api.SecurityGroupRule = { ...IN_RANGE, description: 'api' };
  const PLAIN: api.SecurityGroupRule = {
    id: 'sgr-1',
    egress: false,
    protocol: 'tcp',
    fromPort: 8000,
    toPort: 8100,
    peer: { kind: 'ipv4', value: '10.1.0.0/16' },
  };
  const other = (code: string, message: string, operation = MODIFY) =>
    new RequestError({ kind: 'other', operation, code, message });
  const unreachableResult = (): CheckResult => ({
    kind: 'emulator-unreachable',
    checkedAt: Date.now(),
    emulator: EMULATOR,
    reason: 'refused',
    message: '',
  });

  function without(rule: api.SecurityGroupRule, ...names: (keyof api.SecurityGroupRule)[]) {
    return Object.fromEntries(
      Object.entries(rule).filter(([name]) => !names.includes(name as keyof api.SecurityGroupRule)),
    ) as unknown as api.SecurityGroupRule;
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

  function dialog() {
    const found = PAGE.findModal();
    if (found === null) throw new Error('Missing the editor');
    return found;
  }

  const inDialog = () => within(dialog().getElement());
  const field = (label: string) => inDialog().getByLabelText<HTMLInputElement>(label);
  const type = (label: string, value: string) => fireEvent.change(field(label), { target: { value } });
  function formField(label: string) {
    const fields = dialog().findContent().findAllFormFields();
    const found = fields.find((each) => text(each.findLabel()?.getElement() as HTMLElement) === label);
    if (found === undefined) throw new Error(`Missing the field ${label}`);
    return found;
  }
  /** What the field `label` says is wrong with it, or `undefined`. */
  function errorOf(label: string) {
    const error = formField(label).findError();
    return error === null ? undefined : text(error.getElement());
  }
  const save = () => inDialog().getByRole('button', { name: 'Save changes' });
  const canSave = () => !isDisabled(save());
  const closed = () => waitFor(() => expect(PAGE.findModal()).toBeNull());
  const choiceField = () => {
    const found = dialog().findContent().findSelect();
    if (found === null) throw new Error('Missing the selector');
    return found;
  };

  function pairs() {
    const items = dialog().findContent().findKeyValuePairs()?.findItems() ?? [];
    return Object.fromEntries(
      items.map((item) => [
        text(item.findLabel()?.getElement() as HTMLElement),
        text(item.findValue()?.getElement() as HTMLElement),
      ]),
    );
  }

  /** The page of a group that holds `rules`, with the editor of the first open. */
  async function edit(rule: api.SecurityGroupRule, ...siblings: api.SecurityGroupRule[]) {
    groupIs({ found: true, group: GROUP });
    rulesAre({ 'sg-a|': { rules: [rule, ...siblings] } });
    const router = open(PATH);
    await openEditor(rule.id);
    return router;
  }

  async function openEditor(id: string) {
    fireEvent.click(await screen.findByRole('radio', { name: id }));
    fireEvent.click(action('Edit rule'));
    await waitFor(() => expect(dialog().findHeader().getElement()).toHaveTextContent('Edit rule'));
    await waitFor(() => expect(PAGE.findModal()?.findContent().findKeyValuePairs()).not.toBeNull());
  }

  /** What the last save was sent, after the endpoint. */
  const sent = () => vi.mocked(api.modifySecurityGroupRule).mock.calls.map((call) => call.slice(1, 4));

  async function saveAs(replacement: api.RuleReplacement) {
    vi.mocked(api.modifySecurityGroupRule).mockResolvedValue(undefined);
    expect(canSave()).toBe(true);
    fireEvent.click(save());
    await closed();
    expect(sent()).toEqual([['sg-a', 'sgr-1', replacement]]);
    expect(api.deleteSecurityGroupRule).not.toHaveBeenCalled();
  }

  beforeEach(() => {
    vi.mocked(api.modifySecurityGroupRule).mockReset();
    vi.mocked(listGroupChoices).mockReset().mockResolvedValue({ choices: [] });
    vi.mocked(listManagedPrefixListChoices).mockReset().mockResolvedValue({ choices: [] });
  });

  it('a rule of a later page → its group, ID, direction, protocol, prefix list and values; "Cancel" writes nothing', async () => {
    const rule: api.SecurityGroupRule = {
      id: 'sgr-9',
      egress: true,
      protocol: 'udp',
      fromPort: 0,
      toPort: 53,
      peer: { kind: 'prefix-list', value: 'pl-1' },
      description: 'dns',
    };
    groupIs({ found: true, group: GROUP });
    rulesAre({ 'sg-a|': { rules: [IN_RANGE], nextToken: 'r-2' }, 'sg-a|r-2': { rules: [rule] } });
    open(PATH);
    await expectRows([ROW_RANGE]);
    expect(isDisabled(action('Edit rule'))).toBe(true);
    expect(reasonOf(action('Edit rule'))).toBe('Select one rule.');
    fireEvent.click(table().findPagination()?.findNextPageButton().getElement() as HTMLElement);
    await expectRows([['Outbound', 'UDP', '0 - 53', 'pl-1', 'dns', 'sgr-9']]);
    await openEditor('sgr-9');
    expect(pairs()).toEqual({
      'Group ID': 'sg-a',
      'Rule ID': 'sgr-9',
      Direction: 'Outbound',
      Protocol: 'UDP',
      'Destination type': 'Prefix list',
    });
    expect([field('First port').value, field('Last port').value]).toEqual(['0', '53']);
    expect(field('Description - optional').value).toBe('dns');
    expect(choiceField().findTrigger().getElement()).toHaveTextContent('pl-1');
    expect(inDialog().getByText('You can change the destination within its current type.')).toBeInTheDocument();
    expect(inDialog().queryByRole('radio')).toBeNull();
    type('First port', '1');
    fireEvent.click(inDialog().getByRole('button', { name: 'Cancel' }));
    await closed();
    expect(api.modifySecurityGroupRule).not.toHaveBeenCalled();
    // Opened again it starts from the rule, not from what was typed.
    await openEditor('sgr-9');
    expect(field('First port').value).toBe('0');
  });

  it('an inbound rule says "Source"; unchanged and reverted values cannot be saved', async () => {
    await edit(DESCRIBED);
    expect(pairs()).toMatchObject({ Direction: 'Inbound', 'Source type': 'IPv4 CIDR' });
    expect(inDialog().getByText('You can change the source within its current type.')).toBeInTheDocument();
    expect(canSave()).toBe(false);
    type('IPv4 CIDR', '10.2.0.0/16');
    expect(canSave()).toBe(true);
    type('IPv4 CIDR', '10.1.0.0/16');
    expect(canSave()).toBe(false);
  });

  const missing: [string, api.SecurityGroupRule][] = [
    ['ID', { ...PLAIN, id: '' }],
    ['direction', without(PLAIN, 'egress')],
    ['protocol', { ...PLAIN, protocol: '' }],
    ['peer', without(PLAIN, 'peer')],
    [
      'single peer',
      {
        ...without(PLAIN, 'peer'),
        ambiguousPeers: [
          { kind: 'ipv4', value: '10.1.0.0/16' },
          { kind: 'group', value: 'sg-b' },
        ],
      },
    ],
    ...['tcp', 'udp', 'icmp'].flatMap((protocol): [string, api.SecurityGroupRule][] => [
      [`first bound (${protocol})`, without({ ...PLAIN, protocol }, 'fromPort')],
      [`last bound (${protocol})`, without({ ...PLAIN, protocol }, 'toPort')],
    ]),
  ];
  it.each(missing)('a rule without its %s → the missing details named and no edit', async (_, rule) => {
    groupIs({ found: true, group: GROUP });
    rulesAre({ 'sg-a|': { rules: [rule] } });
    open(PATH);
    fireEvent.click(await screen.findByRole('radio', { name: rule.id === '' ? 'Rule without an ID' : rule.id }));
    const button = action('Edit rule');
    expect(isDisabled(button)).toBe(true);
    expect(reasonOf(button)).toBe('This rule is missing details needed to edit it.');
    fireEvent.click(button);
    expect(PAGE.findModal()).toBeNull();
    // A revoke needs the ID and the direction too, and is never sent with a guessed one.
    expect(isDisabled(ruleDelete())).toBe(rule.id === '' || rule.egress === undefined);
  });

  it('details that disappear while the editor is open → no save, until they are back', async () => {
    await edit(PLAIN);
    type('First port', '8001');
    rulesAre({ 'sg-a|': { rules: [without(PLAIN, 'egress')] } });
    connection.change(notStartedResult());
    connection.change(connectedResult());
    await waitFor(() => expect(inDialog().getByText(MISSING_DETAILS)).toBeInTheDocument());
    expect(canSave()).toBe(false);
    rulesAre({ 'sg-a|': { rules: [{ ...PLAIN, toPort: 9000 }] } });
    connection.change(notStartedResult());
    connection.change(connectedResult());
    await waitFor(() => expect(field('Last port').value).toBe('9000'));
    expect(inDialog().queryByText(MISSING_DETAILS)).toBeNull();
    expect(field('First port').value).toBe('8001');
    expect(canSave()).toBe(true);
  });

  /** The connection lost and back, with `rule` as the group's rule from then on. */
  function rereadAs(rule: api.SecurityGroupRule) {
    rulesAre({ 'sg-a|': { rules: [rule] } });
    connection.change(notStartedResult());
    connection.change(connectedResult());
  }

  const CHANGED = 'This rule has changed since you started this edit';
  const OUTBOUND = { ...PLAIN, egress: true };
  const IPV6 = { kind: 'ipv6' as const, value: '::/0' };

  it.each<[string, api.SecurityGroupRule, api.SecurityGroupRule, string[], Record<string, string>]>([
    [
      'protocol',
      PLAIN,
      { ...PLAIN, protocol: 'icmp', fromPort: 3, toPort: 4 },
      ['Protocol is now ICMP. It was TCP.'],
      { Protocol: 'ICMP' },
    ],
    [
      'protocol, its ports alike',
      PLAIN,
      { ...PLAIN, protocol: 'udp' },
      ['Protocol is now UDP. It was TCP.'],
      { Protocol: 'UDP' },
    ],
    [
      'direction',
      PLAIN,
      OUTBOUND,
      ['Direction is now Outbound. It was Inbound.'],
      { Direction: 'Outbound', 'Destination type': 'IPv4 CIDR' },
    ],
    [
      'source type',
      PLAIN,
      { ...PLAIN, peer: IPV6 },
      ['Source type is now IPv6 CIDR. It was IPv4 CIDR.'],
      { 'Source type': 'IPv6 CIDR' },
    ],
    [
      'destination type',
      OUTBOUND,
      { ...OUTBOUND, peer: IPV6 },
      ['Destination type is now IPv6 CIDR. It was IPv4 CIDR.'],
      { 'Destination type': 'IPv6 CIDR' },
    ],
    [
      'direction, protocol and peer type',
      PLAIN,
      { ...OUTBOUND, protocol: 'udp', peer: IPV6 },
      [
        'Direction is now Outbound. It was Inbound.',
        'Protocol is now UDP. It was TCP.',
        'Destination type is now IPv6 CIDR. It was IPv4 CIDR.',
      ],
      { Direction: 'Outbound', Protocol: 'UDP', 'Destination type': 'IPv6 CIDR' },
    ],
  ])(
    'another %s read for the rule → named, and no save; a fresh edit starts from it',
    async (_, was, now, said, shown) => {
      await edit(was);
      const before = pairs();
      // A valid ICMP type too.
      type('First port', '8');
      expect(canSave()).toBe(true);
      rereadAs(now);
      await waitFor(() => expect(text(dialog().getElement())).toContain(CHANGED));
      // Every changed fact with its new value, and no other.
      expect(
        text(dialog().getElement()).match(
          /(Direction|Protocol|(Source|Destination) type) is now [^.]+\. It was [^.]+\./g,
        ),
      ).toEqual(said);
      expect(text(dialog().getElement())).toContain(
        'This form still shows your original draft, which can no longer be saved. Cancel discards the draft.',
      );
      // The draft stays beside what it was typed for.
      expect(pairs()).toEqual(before);
      expect(field('First port').value).toBe('8');
      expect(canSave()).toBe(false);
      fireEvent.submit(dialog().findContent().find('form')?.getElement() as HTMLElement);
      type('Description - optional', 'more');
      expect(canSave()).toBe(false);
      expect(api.modifySecurityGroupRule).not.toHaveBeenCalled();

      fireEvent.click(inDialog().getByRole('button', { name: 'Cancel' }));
      await closed();
      await openEditor('sgr-1');
      expect(pairs()).toMatchObject(shown);
      expect(field(now.protocol === 'icmp' ? 'Type' : 'First port').value).toBe(String(now.fromPort));
      expect(field('Description - optional').value).toBe('');
      type('Description - optional', 'fresh');
      await saveAs({
        protocol: now.protocol,
        fromPort: now.fromPort as number,
        toPort: now.toPort as number,
        peer: now.peer as api.StoredRulePeer,
        description: 'fresh',
      });
    },
  );

  it('a rule read with other values of the same fields → the draft stays over them and can be saved', async () => {
    await edit(PLAIN);
    type('First port', '8');
    const now = {
      ...PLAIN,
      toPort: 9000,
      peer: { kind: 'ipv4' as const, value: '10.3.0.0/16' },
      description: 'theirs',
    };
    rereadAs(now);
    await waitFor(() => expect(field('Last port').value).toBe('9000'));
    expect(dialog().findContent().findAlert()).toBeNull();
    expect([field('First port').value, field('IPv4 CIDR').value]).toEqual(['8', '10.3.0.0/16']);
    await saveAs({ protocol: 'tcp', fromPort: 8, toPort: 9000, peer: now.peer, description: 'theirs' });
  });

  describe('a draft whose rule was once read with fields of another meaning', () => {
    const DRAFT_LOST = 'This form still shows your original draft, which can no longer be saved.';
    const CHANGED_EARLIER = 'This rule changed after you started this edit';
    const alert = () => dialog().findContent().findAlert();
    const alertHeader = () => text(alert()?.findHeader()?.getElement() ?? document.createElement('i'));
    const alertContent = () => text(alert()?.findContent()?.getElement() ?? document.createElement('i'));
    const footerButton = (label: string) => {
      const found = dialog()
        .findFooter()
        ?.findAllButtons()
        .find((each) => text(each.getElement()) === label);
      if (found === undefined) throw new Error(`Missing the button ${label}`);
      return found;
    };
    const inputOf = (label: string) => {
      const found = formField(label).findControl()?.findInput();
      if (found == null) throw new Error(`Missing the input ${label}`);
      return found;
    };
    const valueOf = (label: string) => inputOf(label).findNativeInput().getElement().value;
    const enter = (label: string, value: string) =>
      fireEvent.change(inputOf(label).findNativeInput().getElement(), { target: { value } });

    /** Neither the button nor Enter sends the draft, whatever is typed. */
    function expectBlocked() {
      expect(footerButton('Save changes').isDisabled()).toBe(true);
      fireEvent.submit(dialog().findContent().find('form')?.getElement() as HTMLElement);
      enter('Description - optional', 'more');
      expect(footerButton('Save changes').isDisabled()).toBe(true);
      fireEvent.submit(dialog().findContent().find('form')?.getElement() as HTMLElement);
      expect(api.modifySecurityGroupRule).not.toHaveBeenCalled();
    }

    async function startEdit() {
      await edit(PLAIN);
      enter('First port', '8001');
      expect(footerButton('Save changes').isDisabled()).toBe(false);
    }

    it.each<[string, api.SecurityGroupRule, string]>([
      ['protocol', { ...PLAIN, protocol: 'udp' }, 'Protocol is now UDP. It was TCP.'],
      ['direction', OUTBOUND, 'Direction is now Outbound. It was Inbound.'],
      ['peer type', { ...PLAIN, peer: IPV6 }, 'Source type is now IPv6 CIDR. It was IPv4 CIDR.'],
    ])(
      'another %s, then the first one again → still no save, the change not told as current; a fresh edit saves',
      async (_, changed, said) => {
        await startEdit();
        rereadAs(changed);
        await waitFor(() => expect(alertHeader()).toBe(CHANGED));
        expect(alertContent()).toContain(said);
        expectBlocked();

        const back = { ...PLAIN, toPort: 9000 };
        rereadAs(back);
        await waitFor(() => expect(alertHeader()).toBe(CHANGED_EARLIER));
        expect(alertContent()).toContain(
          'Its direction, protocol and source type are now the same as when you started.',
        );
        expect(alertContent()).toContain(DRAFT_LOST);
        expect(alertContent()).not.toMatch(/ is now | It was /);
        expect([valueOf('First port'), valueOf('Last port')]).toEqual(['8001', '8100']);
        expectBlocked();

        // Nor after one more reading of the same.
        rereadAs({ ...back });
        await settled();
        expect(alertHeader()).toBe(CHANGED_EARLIER);
        expectBlocked();

        fireEvent.click(footerButton('Cancel').getElement());
        await closed();
        expect(api.modifySecurityGroupRule).not.toHaveBeenCalled();
        await openEditor('sgr-1');
        expect(alert()).toBeNull();
        expect([valueOf('First port'), valueOf('Last port')]).toEqual(['8000', '9000']);
        expect(valueOf('Description - optional')).toBe('');
        enter('First port', '8002');
        await saveAs({ protocol: 'tcp', fromPort: 8002, toPort: 9000, peer: PLAIN.peer as api.StoredRulePeer });
      },
    );

    it('another protocol without its ports, then the first one again → still no save', async () => {
      await startEdit();
      rereadAs(without({ ...PLAIN, protocol: 'icmp' }, 'fromPort', 'toPort'));
      await waitFor(() => expect(alertContent()).toBe(MISSING_DETAILS));
      expectBlocked();
      rereadAs(PLAIN);
      await waitFor(() => expect(alertHeader()).toBe(CHANGED_EARLIER));
      expectBlocked();
    });

    it('an outage, a reading and a failed one after the change → none says the draft can be saved', async () => {
      await startEdit();
      rereadAs(OUTBOUND);
      await waitFor(() => expect(alertHeader()).toBe(CHANGED));

      connection.change(notStartedResult());
      await waitFor(() =>
        expect(alert()?.findContent()?.findLink()?.getElement()).toHaveTextContent('Connection status'),
      );
      expect(alertContent()).toContain(DRAFT_LOST);
      expect(alertContent()).not.toContain('to save changes');
      expectBlocked();

      const ruleReads = hold(api.listSecurityGroupRules);
      connection.change(connectedResult());
      await waitFor(() => expect(alertContent()).toContain('Reading the rule again.'));
      expect(alertContent()).toContain(DRAFT_LOST);
      expect(alertContent()).not.toContain('Changes can be saved');
      expectBlocked();

      await answer(() => ruleReads.at(-1)?.reject(other('InternalError', 'rules broke', 'DescribeSecurityGroupRules')));
      await waitFor(() => expect(alertContent()).toContain('rules broke'));
      expect(alertContent()).toContain(DRAFT_LOST);
      expect(alertContent()).not.toContain('Changes can be saved');
      expectBlocked();

      rulesAre({ 'sg-a|': { rules: [PLAIN] } });
      fireEvent.click(alert()?.findActionSlot()?.findButton()?.getElement() as HTMLElement);
      await waitFor(() => expect(alertHeader()).toBe(CHANGED_EARLIER));
      expectBlocked();
    });
  });

  describe('the rules read answered with 501 and the group read failing', () => {
    const NO_RULES = new RequestError({ kind: 'not-implemented', operation: 'DescribeSecurityGroupRules' });
    const BROKE = other('InternalError', 'group broke', 'DescribeSecurityGroups');
    const asked = () => [
      vi.mocked(api.getSecurityGroup).mock.calls.length,
      vi.mocked(api.listSecurityGroupRules).mock.calls.length,
    ];
    /** The value of "Description" in the page's details, or `undefined` while they are not shown. */
    function groupDescription() {
      const details = PAGE.findContentLayout()?.findContent()?.findKeyValuePairs()?.findItems() ?? [];
      const item = details.find((each) => text(each.findLabel()?.getElement() as HTMLElement) === 'Description');
      return item && text(item.findValue()?.getElement() as HTMLElement);
    }
    const pageRetry = () => screen.getByRole('button', { name: 'Retry' });
    const dialogRetry = () => inDialog().getByRole('button', { name: 'Retry' });

    function bothFail() {
      vi.mocked(api.getSecurityGroup).mockReset().mockRejectedValue(BROKE);
      vi.mocked(api.listSecurityGroupRules).mockReset().mockRejectedValue(NO_RULES);
    }
    /** Both fail from the reading of a connection that is back. */
    async function bothFailUnderDialog() {
      bothFail();
      connection.change(notStartedResult());
      await settled();
      vi.mocked(api.getSecurityGroup).mockClear();
      vi.mocked(api.listSecurityGroupRules).mockClear();
      connection.change(connectedResult());
      await waitFor(() => expect(text(dialog().getElement())).toContain('group broke'));
      await settled();
      expect(asked()).toEqual([1, 1]);
    }

    /** `retry` twice, the group read failing once more and then answered: the rules are not asked for again. */
    async function retryGroupAlone(retry: () => HTMLElement) {
      fireEvent.click(retry());
      await waitFor(() => expect(asked()[0]).toBe(2));
      await settled();
      groupIs({ found: true, group: { ...GROUP, description: 'read again' } });
      fireEvent.click(retry());
      await waitFor(() => expect(groupDescription()).toBe('read again'));
      await settled();
      expect(asked()).toEqual([3, 1]);
      expect(text(table().getElement())).toContain('501 Not Implemented for DescribeSecurityGroupRules');
    }

    it('"Retry" on the page → the group alone, until a lost connection is back', async () => {
      bothFail();
      open(PATH);
      await waitFor(() => expect(text(document.body)).toContain('group broke'));
      await settled();
      await retryGroupAlone(pageRetry);
      rulesAre({ 'sg-a|': { rules: [PLAIN] } });
      connection.change(notStartedResult());
      connection.change(connectedResult());
      await expectRows([['Inbound', 'TCP', '8000 - 8100', '10.1.0.0/16', '-', 'sgr-1']]);
    });

    it('"Retry" in "Edit rule" → the group alone, and the rules then named as what is missing', async () => {
      await edit(PLAIN);
      type('First port', '8001');
      await bothFailUnderDialog();
      await retryGroupAlone(dialogRetry);
      expect(text(dialog().getElement())).toContain('501 Not Implemented for DescribeSecurityGroupRules');
      expect(inDialog().queryByRole('button', { name: 'Retry' })).toBeNull();
      expect(field('First port').value).toBe('8001');
      expect(canSave()).toBe(false);
    });

    it('"Retry" in "Add tag" → the group alone, and the tag can be saved', async () => {
      groupIs({ found: true, group: GROUP });
      rulesAre({ 'sg-a|': { rules: [PLAIN] } });
      open(PATH);
      fireEvent.click(await screen.findByRole('button', { name: 'Add tag' }));
      await waitFor(() => expect(dialog().findHeader().getElement()).toHaveTextContent('Add tag'));
      type('Key', 'team');
      await bothFailUnderDialog();
      await retryGroupAlone(dialogRetry);
      expect(field('Key').value).toBe('team');
      expect(isDisabled(inDialog().getByRole('button', { name: 'Save tag' }))).toBe(false);
    });

    it('the first answer of the connection check → the group alone', async () => {
      connection.value = { result: undefined, engineOrigin: ENGINE };
      bothFail();
      open(PATH);
      await waitFor(() => expect(text(document.body)).toContain('group broke'));
      await settled();
      groupIs({ found: true, group: GROUP });
      connection.change(connectedResult());
      expect(await screen.findByText('Security group details')).toBeInTheDocument();
      await settled();
      expect(asked()).toEqual([2, 1]);
    });
  });

  // What the emulator answers a page left open over its restart: it holds neither the group nor a rule of it.
  const MALFORMED = other('InvalidGroupId.Malformed', 'Invalid id: "sg-a"', 'DescribeSecurityGroups');
  function restart() {
    vi.mocked(api.getSecurityGroup).mockRejectedValue(MALFORMED);
    rulesAre({});
    connection.change(notStartedResult());
    connection.change(connectedResult());
  }

  it('after a restart, the group read failing and no rules → the failure alone, never "No rules"; "Retry" recovers', async () => {
    groupIs({ found: true, group: GROUP });
    rulesAre({ 'sg-a|': { rules: [PLAIN] } });
    open(PATH);
    await screen.findByRole('radio', { name: 'sgr-1' });
    restart();
    await waitFor(() => expect(text(document.body)).toContain('InvalidGroupId.Malformed'));
    await settled();
    expect(screen.queryByText('No rules')).toBeNull();
    expect(screen.queryByText('This group has no rule.')).toBeNull();
    expect(screen.queryByRole('link', { name: 'Add rule' })).toBeNull();
    expect(PAGE.findContentLayout()?.findContent()?.findTable()).toBeNull();
    groupIs({ found: true, group: GROUP });
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    // The group was read, so its empty rules are its own.
    expect(await screen.findByText('No rules')).toBeInTheDocument();
    expect(screen.getByText('Security group details')).toBeInTheDocument();
  });

  it('the group read failing while the editor is open → the reason and no save; its "Retry" recovers, the input kept', async () => {
    await edit(PLAIN);
    type('First port', '8001');
    expect(canSave()).toBe(true);
    restart();
    await waitFor(() => expect(text(dialog().getElement())).toContain('The security group could not be read'));
    expect(text(dialog().getElement())).toContain('InvalidGroupId.Malformed');
    expect(canSave()).toBe(false);
    fireEvent.submit(dialog().findContent().find('form')?.getElement() as HTMLElement);
    expect(api.modifySecurityGroupRule).not.toHaveBeenCalled();
    groupIs({ found: true, group: GROUP });
    rulesAre({ 'sg-a|': { rules: [PLAIN] } });
    fireEvent.click(inDialog().getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(canSave()).toBe(true));
    expect(field('First port').value).toBe('8001');
    expect(text(dialog().getElement())).not.toContain('could not be read');
  });

  it.each([
    ['refused', other('InternalError', 'rules broke', 'DescribeSecurityGroupRules'), 'rules broke', true],
    [
      'answered with 501',
      new RequestError({ kind: 'not-implemented', operation: 'DescribeSecurityGroupRules' }),
      '501 Not Implemented for DescribeSecurityGroupRules',
      false,
    ],
  ])('the rules read %s while the editor is open → the reason and no save', async (_, error, reason, retries) => {
    await edit(PLAIN);
    type('First port', '8001');
    vi.mocked(api.listSecurityGroupRules).mockRejectedValue(error);
    connection.change(notStartedResult());
    connection.change(connectedResult());
    await waitFor(() => expect(text(dialog().getElement())).toContain(reason));
    expect(canSave()).toBe(false);
    expect(inDialog().queryByRole('button', { name: 'Retry' }) !== null).toBe(retries);
  });

  it('the rules read again without the rule while the editor is open → said so and no save; "Cancel" closes', async () => {
    await edit(PLAIN, OUT_ALL);
    type('First port', '8001');
    const ruleReads = hold(api.listSecurityGroupRules);
    connection.change(notStartedResult());
    connection.change(connectedResult());
    await waitFor(() => expect(text(dialog().getElement())).toContain('Reading the rule again.'));
    expect(canSave()).toBe(false);
    await answer(() => ruleReads.at(-1)?.resolve({ rules: [OUT_ALL] }));
    await waitFor(() =>
      expect(text(dialog().getElement())).toContain('This rule is no longer among the rules shown for the group'),
    );
    expect(canSave()).toBe(false);
    expect(field('First port').value).toBe('8001');
    fireEvent.click(inDialog().getByRole('button', { name: 'Cancel' }));
    await closed();
    await expectRows([ROW_OUT]);
    expect(api.modifySecurityGroupRule).not.toHaveBeenCalled();
  });

  it.each(['tcp', 'udp'])(
    '%s ports: the rules shown first, what is refused, and a cleared last port',
    async (protocol) => {
      await edit({ ...DESCRIBED, protocol });
      expect(inDialog().getByText('0 to 65535.')).toBeInTheDocument();
      expect(inDialog().getByText(/Leave the last port blank for a single port\./)).toBeInTheDocument();
      for (const [first, last] of [
        ['', '8100'],
        ['80.5', '8100'],
        ['http', '8100'],
        ['-1', '8100'],
        ['8000', '65536'],
        ['8000', '7999'],
      ] as const) {
        type('First port', first);
        type('Last port', last);
        expect(canSave()).toBe(false);
      }
      expect(errorOf('Last port')).toBe('The last port cannot be below the first.');
      type('First port', '0');
      type('Last port', '65535');
      expect(canSave()).toBe(true);
      type('First port', '443');
      type('Last port', '');
      await saveAs({
        protocol,
        fromPort: 443,
        toPort: 443,
        peer: { kind: 'ipv4', value: '10.1.0.0/16' },
        description: 'api',
      });
    },
  );

  it.each([
    ['-1', '-1'],
    ['8', '0'],
    ['8', '-1'],
    ['255', '255'],
  ])('ICMP type %s and code %s are sent as entered', async (first, last) => {
    await edit({ ...PLAIN, protocol: 'icmp', fromPort: 3, toPort: 4 });
    expect(inDialog().getAllByText(/Use -1 for all types or codes\. All types requires all codes\./)).toHaveLength(2);
    for (const [badType, badCode] of [
      ['', '0'],
      ['8', ''],
      ['1.5', '0'],
      ['256', '0'],
      ['8', '-2'],
      ['-1', '0'],
    ] as const) {
      type('Type', badType);
      type('Code', badCode);
      expect(canSave()).toBe(false);
    }
    type('Type', first);
    type('Code', last);
    await saveAs({
      protocol: 'icmp',
      fromPort: Number(first),
      toPort: Number(last),
      peer: { kind: 'ipv4', value: '10.1.0.0/16' },
    });
  });

  it.each([
    ['all traffic', { ...PLAIN, protocol: '-1', fromPort: -1, toPort: -1 }, { fromPort: -1, toPort: -1 }],
    ['a numbered protocol without bounds', { ...without(PLAIN, 'fromPort', 'toPort'), protocol: '50' }, {}],
  ])('%s: no ports to change; a description alone keeps the rest', async (_, rule, bounds) => {
    await edit(rule);
    for (const label of ['First port', 'Last port', 'Type', 'Code']) {
      expect(inDialog().queryByLabelText(label)).toBeNull();
    }
    type('Description - optional', 'x'.repeat(255));
    await saveAs({
      protocol: rule.protocol,
      ...bounds,
      peer: { kind: 'ipv4', value: '10.1.0.0/16' },
      description: 'x'.repeat(255),
    });
  });

  it('a description: its rule, what is refused, and an empty one that clears it', async () => {
    await edit(DESCRIBED);
    expect(inDialog().getByText(/^Up to 255 characters: letters, digits, spaces and/)).toBeInTheDocument();
    type('Description - optional', 'x'.repeat(256));
    expect(canSave()).toBe(false);
    expect(errorOf('Description - optional')).toBe('A description can have up to 255 characters.');
    type('Description - optional', 'a|b');
    expect(canSave()).toBe(false);
    expect(errorOf('Description - optional')).toMatch(/^A description can hold letters/);
    type('Description - optional', '');
    expect(errorOf('Description - optional')).toBeUndefined();
    await saveAs({
      protocol: 'tcp',
      fromPort: 8000,
      toPort: 8100,
      peer: { kind: 'ipv4', value: '10.1.0.0/16' },
      description: '',
    });
  });

  it.each([
    ['ipv4', 'IPv4 CIDR', '10.1.0.0/16', '10.2.3.4/16', '10.2.0.0/16'],
    ['ipv6', 'IPv6 CIDR', '::/0', '2001:db8::1/32', '2001:db8::/32'],
  ] as const)('an %s range is needed, sent as typed and shown as read again', async (kind, label, from, to, stored) => {
    const rule = { ...PLAIN, peer: { kind, value: from } };
    await edit(rule);
    type(label, '');
    expect(canSave()).toBe(false);
    expect(errorOf(label)).toBe('Enter a CIDR block.');
    type(label, to);
    rulesAre({ 'sg-a|': { rules: [{ ...rule, peer: { kind, value: stored } }] } });
    await saveAs({ protocol: 'tcp', fromPort: 8000, toPort: 8100, peer: { kind, value: to } });
    await expectRows([['Inbound', 'TCP', '8000 - 8100', stored, '-', 'sgr-1']]);
  });

  describe('the two selectors', () => {
    const GROUPS: GroupChoice[] = [
      { id: 'sg-b', name: 'db', description: 'Databases' },
      { id: 'sg-a', name: 'web' },
      { id: 'sg-c', name: 'made-outside', description: 'By a script' },
    ];
    const LISTS: PrefixListChoice[] = [
      { id: 'pl-b', name: 'office', family: 'IPv4', owner: '000000000000' },
      { id: 'pl-a', name: 'com.amazonaws.dynamodb', family: 'IPv6', owner: 'AWS' },
      { id: 'pl-c' },
    ];
    const selectors = [
      {
        kind: 'group' as const,
        start: 'sg-b',
        next: 'sg-a',
        things: 'security groups',
        empty: 'No matching security groups',
        operation: 'DescribeSecurityGroups',
        choices: GROUPS,
        words: ['db sg-b · Databases', 'web sg-a', 'made-outside sg-c · By a script'],
        read: vi.mocked(listGroupChoices),
        tokens: () => vi.mocked(listGroupChoices).mock.calls.map((call) => call[2]),
      },
      {
        kind: 'prefix-list' as const,
        start: 'pl-b',
        next: 'pl-a',
        things: 'prefix lists',
        empty: 'No prefix lists',
        operation: 'DescribeManagedPrefixLists',
        choices: LISTS,
        words: [
          'office pl-b · IPv4 · Owner 000000000000',
          'com.amazonaws.dynamodb pl-a · IPv6 · Owner AWS',
          'pl-c pl-c',
        ],
        read: vi.mocked(listManagedPrefixListChoices),
        tokens: () => vi.mocked(listManagedPrefixListChoices).mock.calls.map((call) => call[1]),
      },
    ];
    type Selector = (typeof selectors)[number];

    const ruleOf = ({ kind, start }: Selector): api.SecurityGroupRule => ({ ...PLAIN, peer: { kind, value: start } });
    const answers = (selector: Selector, page: { choices: { id: string }[]; nextToken?: string }) =>
      (selector.read as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(page);
    type Answered = { choices: { id: string }[]; nextToken?: string };
    /** The list a page at a time, by the token each is asked with (`''` for none). */
    const pagesAre = (selector: Selector, pages: Record<string, Answered | RequestError>) =>
      (selector.read as unknown as ReturnType<typeof vi.fn>).mockImplementation((...args: unknown[]) => {
        const page = pages[(args[args.length - 2] as string | undefined) ?? ''];
        return page instanceof RequestError ? Promise.reject(page) : Promise.resolve(page ?? { choices: [] });
      });
    const nameOf = ({ choices: [own] }: Selector) => (own as { name: string }).name;
    const others = ({ choices, start }: Selector) => choices.filter(({ id }) => id !== start);
    const fieldRetry = () => inDialog().queryByRole('button', { name: 'Retry' });
    const openList = () => act(() => choiceField().openDropdown());
    const closeList = () =>
      act(async () => {
        choiceField().closeDropdown();
        await Promise.resolve();
      });
    const listText = () => text(choiceField().findDropdown().getElement());
    const optionShown = (id: string) =>
      waitFor(() => expect(choiceField().findDropdown().findOptionByValue(id)).not.toBeNull());
    const trigger = () => text(choiceField().findTrigger().getElement());
    const choose = (id: string) =>
      act(async () => {
        choiceField().selectOptionByValue(id);
        await Promise.resolve();
      });

    it.each(selectors)(
      '$things: read afresh on each opening, then by token; another ID is sent alone',
      async (selector) => {
        const [first, second, third] = selector.choices as [{ id: string }, { id: string }, { id: string }];
        answers(selector, { choices: [first, second], nextToken: 'c-2' });
        await edit(ruleOf(selector));
        // The lookup that names the rule's own one, before any opening.
        await waitFor(() => expect(trigger()).toContain(nameOf(selector)));
        expect(selector.tokens()).toEqual([undefined]);
        selector.read.mockClear();
        openList();
        await optionShown(second.id);
        await closeList();
        openList();
        await optionShown(second.id);
        answers(selector, { choices: [third] });
        act(() => choiceField().findDropdownFooter()?.findButton()?.click());
        await optionShown(third.id);
        expect(selector.tokens()).toEqual([undefined, undefined, 'c-2']);
        if (selector.kind === 'group') {
          expect(vi.mocked(listGroupChoices).mock.calls.map((call) => call[1])).toEqual(
            Array.from({ length: 3 }, () => ({ vpcId: 'vpc-1' })),
          );
        }
        expect(
          selector.choices.map(({ id }) => {
            const option = optionOf(id);
            return [option?.findLabel()?.getElement(), option?.findDescription()?.getElement()]
              .map((part) => (part === undefined ? '' : text(part)))
              .join(' ');
          }),
        ).toEqual(selector.words);
        await choose(selector.next);
        await saveAs({
          protocol: 'tcp',
          fromPort: 8000,
          toPort: 8100,
          peer: { kind: selector.kind, value: selector.next },
        });
      },
    );

    it.each(selectors)(
      '$things: the rule’s own one is named beside its ID before the list is opened, from the page that holds it',
      async (selector) => {
        const [own] = selector.choices as [{ id: string }];
        pagesAre(selector, { '': { choices: others(selector), nextToken: 'c-2' }, 'c-2': { choices: [own] } });
        await edit(ruleOf(selector));
        await waitFor(() => expect(trigger()).toContain(nameOf(selector)));
        expect(trigger()).toContain(own.id);
        expect(selector.tokens()).toEqual([undefined, 'c-2']);
        if (selector.kind === 'group') {
          expect(vi.mocked(listGroupChoices).mock.calls.map((call) => call[1])).toEqual([
            { vpcId: 'vpc-1' },
            { vpcId: 'vpc-1' },
          ]);
        }
        expect(canSave()).toBe(false);
        // The opened list starts afresh, and its first page takes nothing back.
        openList();
        await optionShown(selector.next);
        expect(selector.tokens()).toEqual([undefined, 'c-2', undefined]);
        expect(trigger()).toContain(nameOf(selector));
        // Read again, not kept, once a lost connection is back.
        await closeList();
        pagesAre(selector, { '': { choices: [{ ...own, name: 'renamed' } as { id: string }] } });
        connection.change(notStartedResult());
        await waitFor(() => expect(trigger()).toBe(own.id));
        connection.change(connectedResult());
        await waitFor(() => expect(trigger()).toContain('renamed'));
      },
    );

    it.each(selectors)(
      '$things: a whole list without the rule’s own ID → said before it is opened',
      async (selector) => {
        pagesAre(selector, { '': { choices: others(selector), nextToken: 'c-2' }, 'c-2': { choices: [] } });
        await edit(ruleOf(selector));
        await waitFor(() => expect(trigger()).toContain("Not in the emulator's list"));
        expect(trigger()).toContain(selector.start);
      },
    );

    const recoverable: [string, (operation: string) => RequestError, RegExp][] = [
      ['another failure', (operation) => other('InternalError', 'broke', operation), /InternalError: broke/],
      [
        'a denial',
        (operation) => new RequestError({ kind: 'access-denied', operation, message: 'no policy allows it' }),
        /Access denied.*no policy allows it/,
      ],
      [
        'the emulator silent',
        (operation) => new RequestError({ kind: 'emulator-did-not-answer', operation, message: 'timed out' }),
        /The emulator did not answer.*timed out/,
      ],
    ];
    it.each(
      selectors.flatMap((selector) => recoverable.map((each) => [selector.things, each[0], selector, each] as const)),
    )(
      '%s, the first lookup, %s → the reason and "Retry" at the field, which recovers with the drafts kept',
      async (_things, _failure, selector, [, fail, reason]) => {
        selector.read.mockRejectedValue(fail(selector.operation));
        await edit(ruleOf(selector));
        type('First port', '8001');
        type('Description - optional', 'draft');
        await waitFor(() => expect(text(dialog().getElement())).toMatch(reason));
        expect(text(dialog().getElement())).toContain(`The ${selector.things} could not be read`);
        expect(trigger()).toBe(selector.start);
        expect(canSave()).toBe(true);
        const asked = selector.read.mock.calls.length;
        answers(selector, { choices: selector.choices });
        fireEvent.click(fieldRetry() as HTMLElement);
        await waitFor(() => expect(trigger()).toContain(nameOf(selector)));
        expect(selector.read).toHaveBeenCalledTimes(asked + 1);
        expect(choiceField().findTrigger().getElement()).toHaveFocus();
        expect(fieldRetry()).toBeNull();
        expect(text(dialog().getElement())).not.toMatch(reason);
        expect([field('First port').value, field('Description - optional').value]).toEqual(['8001', 'draft']);
        expect(canSave()).toBe(true);
      },
    );

    it.each(
      selectors.flatMap((selector) =>
        (['the page that holds it', 'another choice'] as const).map((by) => ({ selector, by })),
      ),
    )('$selector.things: a failed lookup stays said until $by', async ({ selector, by }) => {
      pagesAre(selector, {
        '': { choices: others(selector), nextToken: 'c-2' },
        'c-2': { choices: selector.choices.filter(({ id }) => id === selector.start) },
      });
      selector.read.mockRejectedValueOnce(other('InternalError', 'broke', selector.operation));
      await edit(ruleOf(selector));
      await waitFor(() => expect(fieldRetry()).not.toBeNull());
      openList();
      await optionShown(selector.next);
      // The page read does not hold it, so what it is stays unknown.
      expect(text(dialog().getElement())).toContain('InternalError: broke');
      if (by === 'another choice') {
        await choose(selector.next);
      } else {
        act(() => choiceField().findDropdownFooter()?.findButton()?.click());
        await waitFor(() => expect(trigger()).toContain(nameOf(selector)));
      }
      await waitFor(() => expect(text(dialog().getElement())).not.toContain('InternalError'));
      expect(fieldRetry()).toBeNull();
    });

    it.each(selectors)(
      '$things: a lookup answered with 501 → the operation named, no "Retry" and no request, until a lost connection is back',
      async (selector) => {
        selector.read.mockRejectedValue(new RequestError({ kind: 'not-implemented', operation: selector.operation }));
        await edit(ruleOf(selector));
        await waitFor(() =>
          expect(text(dialog().getElement())).toContain(`501 Not Implemented for ${selector.operation}`),
        );
        expect(fieldRetry()).toBeNull();
        expect(trigger()).toBe(selector.start);
        openList();
        await waitFor(() => expect(listText()).toContain('Not implemented by the emulator'));
        await settled();
        expect(retryButton()).toBeNull();
        expect(trigger()).not.toContain("Not in the emulator's list");
        await closeList();
        expect(selector.read).toHaveBeenCalledOnce();
        type('Description - optional', 'still editable');
        expect(canSave()).toBe(true);
        answers(selector, { choices: selector.choices });
        connection.change(notStartedResult());
        connection.change(connectedResult());
        await waitFor(() => expect(trigger()).toContain(nameOf(selector)));
        expect(text(dialog().getElement())).not.toContain('501 Not Implemented');
        expect(field('Description - optional').value).toBe('still editable');
      },
    );

    const optionOf = (id: string) => choiceField().findDropdown().findOptionByValue(id);

    it.each(selectors)(
      '$things: a starting ID outside the list stays, said to be so, until replaced',
      async (selector) => {
        answers(selector, { choices: selector.choices.filter(({ id }) => id !== selector.start) });
        await edit(ruleOf(selector));
        openList();
        await optionShown(selector.next);
        await waitFor(() => expect(trigger()).toContain("Not in the emulator's list"));
        expect(trigger()).toContain(selector.start);
        expect(canSave()).toBe(false);
        await closeList();
        expect(trigger()).toContain("Not in the emulator's list");
        openList();
        await optionShown(selector.next);
        await choose(selector.next);
        expect(trigger()).not.toContain("Not in the emulator's list");
        expect(canSave()).toBe(true);
      },
    );

    it.each(selectors)(
      '$things: a page that is not the last does not call the starting ID unlisted',
      async (selector) => {
        pagesAre(selector, {
          '': { choices: others(selector), nextToken: 'c-2' },
          'c-2': { choices: selector.choices.filter(({ id }) => id === selector.start) },
        });
        await edit(ruleOf(selector));
        openList();
        await optionShown(selector.next);
        expect(trigger()).not.toContain("Not in the emulator's list");
        act(() => choiceField().findDropdownFooter()?.findButton()?.click());
        await optionShown(selector.start);
        expect(trigger()).not.toContain("Not in the emulator's list");
      },
    );

    it.each(selectors)(
      '$things: a failure says why and "Retry" recovers; an empty answer has its own words',
      async (selector) => {
        answers(selector, { choices: [] });
        await edit(ruleOf(selector));
        type('First port', '8001');
        await waitFor(() => expect(trigger()).toContain("Not in the emulator's list"));
        selector.read.mockRejectedValueOnce(other('InternalError', 'broke', selector.operation));
        openList();
        await waitFor(() => expect(listText()).toContain('InternalError: broke'));
        expect(listText()).not.toContain(selector.empty);
        act(() => choiceField().findErrorRecoveryButton()?.click());
        await waitFor(() => expect(listText()).toContain(selector.empty));
        expect(field('First port').value).toBe('8001');
        expect(trigger()).toContain(selector.start);
      },
    );

    it.each(selectors)('$things: a 501 names the operation and nothing asks again', async (selector) => {
      answers(selector, { choices: selector.choices });
      await edit(ruleOf(selector));
      await waitFor(() => expect(trigger()).toContain(nameOf(selector)));
      selector.read.mockClear();
      selector.read.mockRejectedValue(new RequestError({ kind: 'not-implemented', operation: selector.operation }));
      openList();
      await waitFor(() => expect(inDialog().getAllByText('Not implemented by the emulator').length).toBeGreaterThan(0));
      expect(text(dialog().getElement())).toContain(`501 Not Implemented for ${selector.operation}`);
      expect(retryButton()).toBeNull();
      await closeList();
      openList();
      await settled();
      expect(selector.read).toHaveBeenCalledOnce();
      // What the lookup had found stays.
      expect(trigger()).toContain(nameOf(selector));
      type('Description - optional', 'still editable');
      expect(canSave()).toBe(true);
    });

    const retryButton = () => choiceField().findErrorRecoveryButton();

    /** The field during an outage: its reason and the ID alone, with nothing to open, wait for or press. */
    async function unavailableNow({ things, read }: Selector, id: string) {
      expect(isDisabled(choiceField().findTrigger().getElement())).toBe(true);
      const lost = `Not started on port 9309The ${things} could not be read.`;
      expect(text(peerField().getElement())).toContain(lost);
      act(() => choiceField().openDropdown());
      await settled();
      expect(choiceField().findDropdown().findOpenDropdown()).toBeNull();
      expect(text(peerField().getElement())).not.toContain('Loading');
      expect(trigger()).toBe(id);
      expect(retryButton()).toBeNull();
      expect(fieldRetry()).toBeNull();
      expect(inDialog().getByRole('link', { name: 'Connection status' })).toHaveAttribute('href', '/');
      expect(read).not.toHaveBeenCalled();
    }
    const peerField = () => formField('Source');

    it.each(selectors)(
      '$things: an outage with the lookup and the open list unanswered → unavailable at once, nothing asked; back → read afresh, the old answers dropped',
      async (selector) => {
        const old = hold(selector.read as unknown as () => Promise<{ choices: { id: string }[] }>);
        await edit(ruleOf(selector));
        type('First port', '8001');
        openList();
        // The lookup and the opened list.
        await waitFor(() => expect(old).toHaveLength(2));
        selector.read.mockClear();
        connection.change(notStartedResult());
        await unavailableNow(selector, selector.start);
        await answer(() => old[0]?.resolve({ choices: [{ id: selector.start, name: 'late' } as { id: string }] }));
        await unavailableNow(selector, selector.start);

        const fresh = hold(selector.read as unknown as () => Promise<{ choices: { id: string }[] }>);
        connection.change(connectedResult());
        await waitFor(() => expect(fresh).toHaveLength(1));
        expect(isDisabled(choiceField().findTrigger().getElement())).toBe(false);
        openList();
        await waitFor(() => expect(fresh).toHaveLength(2));
        await answer(() => old[1]?.resolve({ choices: [{ id: 'late' }] }));
        expect(optionOf('late')).toBeNull();
        expect(trigger()).toBe(selector.start);
        await answer(() => {
          for (const call of fresh) call.resolve({ choices: selector.choices });
        });
        await optionShown(selector.next);
        expect(optionOf('late')).toBeNull();
        expect(trigger()).toContain(nameOf(selector));
        expect(selector.tokens()).toEqual([undefined, undefined]);
        expect(field('First port').value).toBe('8001');
      },
    );

    it.each(selectors)(
      '$things: an outage after a failed lookup and a failed list → neither "Retry" stays; back → both recover',
      async (selector) => {
        selector.read.mockRejectedValue(other('InternalError', 'broke', selector.operation));
        await edit(ruleOf(selector));
        await waitFor(() => expect(fieldRetry()).not.toBeNull());
        openList();
        await waitFor(() => expect(retryButton()).not.toBeNull());
        selector.read.mockClear();
        connection.change(notStartedResult());
        await unavailableNow(selector, selector.start);
        expect(text(dialog().getElement())).not.toContain('InternalError');
        answers(selector, { choices: selector.choices });
        connection.change(connectedResult());
        await waitFor(() => expect(trigger()).toContain(nameOf(selector)));
        openList();
        await optionShown(selector.next);
        expect(selector.read).toHaveBeenCalledTimes(2);
      },
    );

    it.each(selectors)(
      '$things: an ID chosen before an outage stays chosen, and only a fresh list says what it is',
      async (selector) => {
        answers(selector, { choices: selector.choices });
        await edit(ruleOf(selector));
        openList();
        await optionShown(selector.next);
        await choose(selector.next);
        const name = selector.choices.find(({ id }) => id === selector.next)?.name as string;
        expect(trigger()).toContain(name);
        selector.read.mockClear();
        connection.change(notStartedResult());
        await unavailableNow(selector, selector.next);
        answers(selector, { choices: selector.choices.filter(({ id }) => id !== selector.next) });
        connection.change(connectedResult());
        await waitFor(() => expect(trigger()).toContain("Not in the emulator's list"));
        expect(trigger()).toContain(selector.next);
        expect(trigger()).not.toContain(name);
        // The rule's own can be chosen back, which leaves nothing to save.
        await waitFor(() => expect(canSave()).toBe(true));
        openList();
        await optionShown(selector.start);
        await choose(selector.start);
        expect(trigger()).toContain(nameOf(selector));
        expect(canSave()).toBe(false);
      },
    );

    const triggerElement = () => choiceField().findTrigger().getElement();
    const press = (key: string, keyCode: number) =>
      fireEvent.keyDown(document.activeElement as Element, { key, code: key, keyCode });

    it.each(selectors.flatMap((selector) => [false, true].map((opened) => ({ ...selector, opened }))))(
      '$things, focused (list open: $opened): an outage → focus stays at the field and Esc closes the dialog; nothing asked',
      async ({ opened, ...selector }) => {
        answers(selector, { choices: selector.choices });
        await edit(ruleOf(selector));
        await waitFor(() => expect(trigger()).toContain(nameOf(selector)));
        act(() => triggerElement().focus());
        if (opened) {
          openList();
          await optionShown(selector.next);
          act(() => choiceField().findFilteringInput()?.focus());
          expect(document.activeElement).not.toBe(triggerElement());
        }
        selector.read.mockClear();
        connection.change(notStartedResult());
        expect(document.activeElement).toBe(triggerElement());
        for (const [key, code] of [
          ['ArrowDown', 40],
          ['Enter', 13],
          [' ', 32],
          ['d', 68],
        ] as const) {
          press(key, code);
        }
        await unavailableNow(selector, selector.start);
        // Back and lost again: at the field still.
        connection.change(connectedResult());
        expect(document.activeElement).toBe(triggerElement());
        await waitFor(() => expect(trigger()).toContain(nameOf(selector)));
        connection.change(notStartedResult());
        expect(document.activeElement).toBe(triggerElement());
        press('Escape', 27);
        await closed();
        expect(document.activeElement).not.toBe(document.body);
      },
    );

    it.each(selectors)('$things: an outage and a return take no focus from another field', async (selector) => {
      answers(selector, { choices: selector.choices });
      await edit(ruleOf(selector));
      act(() => triggerElement().focus());
      act(() => field('First port').focus());
      connection.change(notStartedResult());
      expect(field('First port')).toHaveFocus();
      connection.change(connectedResult());
      await settled();
      expect(field('First port')).toHaveFocus();
    });

    const filter = () => choiceField().findFilteringInput()?.findNativeInput().getElement();
    const listOpen = () => triggerElement().getAttribute('aria-expanded') === 'true';
    const listButton = (name: string) =>
      within(choiceField().findDropdown().getElement()).queryByRole('button', { name });
    /** The editor with a draft, its list opened on a first page of several and focus on "Load more". */
    async function atLoadMore(selector: Selector) {
      const [first, second] = selector.choices as [{ id: string }, { id: string }];
      answers(selector, { choices: [first, second], nextToken: 'c-2' });
      await edit(ruleOf(selector));
      await waitFor(() => expect(trigger()).toContain(nameOf(selector)));
      type('First port', '8001');
      openList();
      await optionShown(second.id);
      await waitFor(() => expect(listButton('Load more')).not.toBeNull());
      act(() => listButton('Load more')?.focus());
      expect(listButton('Load more')).toHaveFocus();
    }
    /** Esc once for the list, with the draft kept, and once for the editor. */
    async function escapesTwice() {
      press('Escape', 27);
      await settled();
      expect(listOpen()).toBe(false);
      expect(triggerElement()).toHaveFocus();
      expect(field('First port').value).toBe('8001');
      press('Escape', 27);
      await closed();
      expect(api.modifySecurityGroupRule).not.toHaveBeenCalled();
    }

    it.each(
      selectors.flatMap((selector) =>
        (['while it reads', 'once it is read', 'once it failed'] as const).map((when) => ({ ...selector, when })),
      ),
    )(
      '$things: "Load more" pressed → focus stays in the list through connection checks; Esc $when closes the list, then the editor',
      async ({ when, ...selector }) => {
        await atLoadMore(selector);
        const reads = hold<Answered>(selector.read as unknown as (...args: never[]) => Promise<Answered>);
        fireEvent.click(listButton('Load more') as HTMLElement);
        await waitFor(() => expect(reads).toHaveLength(1));
        await waitFor(() => expect(listButton('Load more')).toBeNull());
        await waitFor(() => expect(filter()).toHaveFocus());
        const checked = async () => {
          connection.change(connectedResult());
          await settled();
          expect(filter()).toHaveFocus();
          expect(listOpen()).toBe(true);
        };
        await checked();
        const [, , third] = selector.choices as [{ id: string }, { id: string }, { id: string }];
        if (when === 'once it is read') {
          await answer(() => reads[0]?.resolve({ choices: [third] }));
          await optionShown(third.id);
          await checked();
        } else if (when === 'once it failed') {
          await answer(() => reads[0]?.reject(other('InternalError', 'broke', selector.operation)));
          await waitFor(() => expect(listText()).toContain('InternalError: broke'));
          await checked();
        }
        await escapesTwice();
      },
    );

    it.each(selectors)(
      '$things: "Load more" gone in the very render of a connection check → focus in the list, never on the title',
      async (selector) => {
        await atLoadMore(selector);
        hold(selector.read as unknown as (...args: never[]) => Promise<Answered>);
        await act(async () => {
          listButton('Load more')?.click();
          connection.change(connectedResult());
          await Promise.resolve();
        });
        await settled();
        connection.change(connectedResult());
        expect(listButton('Load more')).toBeNull();
        expect(filter()).toHaveFocus();
        await escapesTwice();
      },
    );

    it.each(selectors)('$things: Esc on "Load more" itself closes the list alone', async (selector) => {
      await atLoadMore(selector);
      await escapesTwice();
    });

    it.each(selectors)('$things: Esc on "Retry" in the list closes the list alone', async (selector) => {
      await atLoadMore(selector);
      selector.read.mockRejectedValue(other('InternalError', 'broke', selector.operation));
      fireEvent.click(listButton('Load more') as HTMLElement);
      await waitFor(() => expect(listButton('Retry')).not.toBeNull());
      act(() => listButton('Retry')?.focus());
      expect(listButton('Retry')).toHaveFocus();
      await escapesTwice();
    });
  });

  describe('focus while the editor is open', () => {
    const onTitle = () => {
      expect(inDialog().getByRole('heading', { name: 'Edit rule' })).toContainElement(
        document.activeElement as HTMLElement,
      );
    };
    const focus = (element: HTMLElement) => {
      act(() => element.focus());
      expect(element).toHaveFocus();
    };
    const link = () => inDialog().getByRole('link', { name: 'Connection status' });
    const retry = () => inDialog().getByRole('button', { name: 'Retry' });
    async function escapes() {
      fireEvent.keyDown(document.activeElement as Element, { key: 'Escape', code: 'Escape', keyCode: 27 });
      await closed();
      expect(api.modifySecurityGroupRule).not.toHaveBeenCalled();
    }

    it.each([
      ['the emulator', notStartedResult],
      ['the engine', () => ({ kind: 'engine-unreachable', checkedAt: Date.now() }) as CheckResult],
    ])('on "Save changes", %s lost → on the title, there still once back; Esc closes', async (_, lost) => {
      await edit(PLAIN);
      type('First port', '8001');
      focus(save());
      connection.change(lost());
      expect(canSave()).toBe(false);
      onTitle();
      connection.change(connectedResult());
      await waitFor(() => expect(canSave()).toBe(true));
      onTitle();
      expect(field('First port').value).toBe('8001');
      await escapes();
    });

    it('on "Save changes", lost → Esc closes during the outage', async () => {
      await edit(PLAIN);
      type('First port', '8001');
      focus(save());
      connection.change(notStartedResult());
      await escapes();
    });

    it('on "Connection status", back → on the title; Esc closes', async () => {
      await edit(PLAIN);
      connection.change(notStartedResult());
      focus(link());
      connection.change(connectedResult());
      await waitFor(() => expect(inDialog().queryByRole('link', { name: 'Connection status' })).toBeNull());
      onTitle();
      await escapes();
    });

    /** The editor with its reading failed and focus on "Retry". */
    async function failed() {
      await edit(PLAIN);
      connection.change(notStartedResult());
      vi.mocked(api.listSecurityGroupRules).mockRejectedValue(
        other('InternalError', 'rules broke', 'DescribeSecurityGroupRules'),
      );
      connection.change(connectedResult());
      await waitFor(() => expect(text(dialog().getElement())).toContain('rules broke'));
      focus(retry());
    }

    it.each(['answered', 'failed again'])(
      '"Retry" pressed → on the title while it reads and once it is %s; Esc closes',
      async (how) => {
        await failed();
        const reads = hold(api.listSecurityGroupRules);
        fireEvent.click(retry());
        await waitFor(() => expect(reads).toHaveLength(1));
        await waitFor(() => expect(text(dialog().getElement())).toContain('Reading the rule again.'));
        onTitle();
        if (how === 'answered') {
          await answer(() => reads[0]?.resolve({ rules: [PLAIN] }));
          await waitFor(() => expect(text(dialog().getElement())).not.toContain('Reading the rule again.'));
        } else {
          await answer(() => reads[0]?.reject(other('InternalError', 'still broke', 'DescribeSecurityGroupRules')));
          await waitFor(() => expect(text(dialog().getElement())).toContain('still broke'));
        }
        onTitle();
        await escapes();
      },
    );

    it('on "Retry", lost → on the title', async () => {
      await failed();
      connection.change(notStartedResult());
      onTitle();
      await escapes();
    });

    it.each(['First port', 'Description - optional', 'Cancel', 'Close'])(
      'on "%s" → there through an outage, a failed reading, "Retry" and a return',
      async (name) => {
        await edit(PLAIN);
        const control = () => inDialog().queryByRole('button', { name }) ?? field(name);
        focus(control());
        connection.change(notStartedResult());
        await settled();
        expect(control()).toHaveFocus();
        vi.mocked(api.listSecurityGroupRules).mockRejectedValue(
          other('InternalError', 'rules broke', 'DescribeSecurityGroupRules'),
        );
        connection.change(connectedResult());
        await waitFor(() => expect(text(dialog().getElement())).toContain('rules broke'));
        expect(control()).toHaveFocus();
        rulesAre({ 'sg-a|': { rules: [PLAIN] } });
        fireEvent.click(retry());
        await waitFor(() => expect(text(dialog().getElement())).not.toContain('rules broke'));
        await settled();
        expect(control()).toHaveFocus();
      },
    );

    it.each(['First port', 'Save changes'])(
      'a save sent from "%s" → focus there while it is in flight, through an outage too; refused → on the reason',
      async (from) => {
        const calls = hold(api.modifySecurityGroupRule);
        await edit(PLAIN);
        type('First port', '8001');
        const control = from === 'First port' ? field(from) : save();
        focus(control);
        fireEvent.submit(dialog().findContent().find('form')?.getElement() as HTMLElement);
        await waitFor(() => expect(calls).toHaveLength(1));
        expect(control).toHaveFocus();
        expect(field('First port')).toHaveAttribute('readonly');
        expect(isDisabled(save())).toBe(true);
        connection.change(notStartedResult());
        await settled();
        expect(control).toHaveFocus();
        connection.change(connectedResult());
        await settled();
        expect(control).toHaveFocus();
        await answer(() => calls[0]?.reject(other('InvalidParameterValue', 'refused')));
        await waitFor(() => expect(document.activeElement).toHaveTextContent('InvalidParameterValue: refused'));
        expect(dialog().getElement()).toContainElement(document.activeElement as HTMLElement);
        expect(field('First port')).not.toHaveAttribute('readonly');
        expect(calls).toHaveLength(1);
      },
    );
  });

  describe('focus once the editor closes', () => {
    const cancel = () => inDialog().getByRole('button', { name: 'Cancel' });
    /** Opens the editor of `sgr-1` as a keyboard does, with focus on its button. */
    async function editFocused() {
      groupIs({ found: true, group: GROUP });
      rulesAre({ 'sg-a|': { rules: [PLAIN, OUT_ALL] } });
      open(PATH);
      fireEvent.click(await screen.findByRole('radio', { name: 'sgr-1' }));
      act(() => action('Edit rule').focus());
      fireEvent.click(action('Edit rule'));
      await waitFor(() => expect(PAGE.findModal()?.findContent().findKeyValuePairs()).not.toBeNull());
      await waitFor(() => expect(dialog().getElement()).toContainElement(document.activeElement as HTMLElement));
    }
    async function close(how: string) {
      if (how === 'Esc') fireEvent.keyDown(field('First port'), { key: 'Escape', code: 'Escape', keyCode: 27 });
      else fireEvent.click(cancel());
      await closed();
    }

    it.each(['Cancel', 'Esc'])('%s → on "Edit rule"', async (how) => {
      await editFocused();
      await close(how);
      expect(action('Edit rule')).toHaveFocus();
    });

    it.each(['Cancel', 'Esc'])(
      'an outage, back, %s → on "Edit rule", its rule still selected and ready to edit',
      async (how) => {
        await editFocused();
        connection.change(notStartedResult());
        await settled();
        connection.change(connectedResult());
        await waitFor(() => expect(rows()).toHaveLength(2));
        await close(how);
        expect(action('Edit rule')).toHaveFocus();
        expect(screen.getByRole('radio', { name: 'sgr-1' })).toBeChecked();
        expect(isDisabled(action('Edit rule'))).toBe(false);
        fireEvent.click(action('Edit rule'));
        await waitFor(() => expect(PAGE.findModal()).not.toBeNull());
      },
    );

    it('the rule gone after an outage → on "Edit rule", which says to select one', async () => {
      await editFocused();
      rulesAre({ 'sg-a|': { rules: [OUT_ALL] } });
      connection.change(notStartedResult());
      connection.change(connectedResult());
      await expectRows([ROW_OUT]);
      await close('Cancel');
      expect(action('Edit rule')).toHaveFocus();
      expect(reasonOf(action('Edit rule'))).toBe('Select one rule.');
    });

    it('"Cancel" during an outage → on the page\'s title, and there once back', async () => {
      await editFocused();
      connection.change(notStartedResult());
      await settled();
      await close('Cancel');
      const heading = screen.getByRole('heading', { level: 1 });
      expect(heading).toContainElement(document.activeElement as HTMLElement);
      connection.change(connectedResult());
      await waitFor(() => expect(rows()).toHaveLength(2));
      expect(heading).toContainElement(document.activeElement as HTMLElement);
    });

    it('the group gone after an outage → the editor closes, on the title', async () => {
      await editFocused();
      groupIs({ found: false });
      connection.change(notStartedResult());
      connection.change(connectedResult());
      expect(await screen.findByText('Security group not found')).toBeInTheDocument();
      await closed();
      expect(screen.getByRole('heading', { level: 1 })).toContainElement(document.activeElement as HTMLElement);
    });
  });

  it.each([
    [
      'a malformed range',
      other('InvalidParameterValue', 'CIDR block nonsense is malformed'),
      /InvalidParameterValue.*nonsense/,
    ],
    [
      'a denial',
      new RequestError({ kind: 'access-denied', operation: MODIFY, message: 'no identity-based policy allows it' }),
      /Access denied.*no identity-based policy allows it/,
    ],
  ])('%s refused → one request, the reason, the row as it was and the input kept', async (_, error, reason) => {
    const calls = hold(api.modifySecurityGroupRule);
    await edit(PLAIN);
    type('IPv4 CIDR', 'nonsense');
    fireEvent.click(save());
    await waitFor(() => expect(calls).toHaveLength(1));
    fireEvent.click(save());
    fireEvent.submit(dialog().findContent().find('form')?.getElement() as HTMLElement);
    expect(isDisabled(inDialog().getByRole('button', { name: 'Cancel' }))).toBe(true);
    await answer(() => calls[0]?.reject(error));
    await waitFor(() => expect(text(dialog().getElement())).toMatch(reason));
    expect(text(PAGE.findFlashbar()?.getElement() as HTMLElement)).toMatch(reason);
    expect(calls).toHaveLength(1);
    expect(rows()).toEqual([['Inbound', 'TCP', '8000 - 8100', '10.1.0.0/16', '-', 'sgr-1']]);
    expect(field('IPv4 CIDR').value).toBe('nonsense');
    type('IPv4 CIDR', '10.9.0.0/16');
    fireEvent.click(save());
    await waitFor(() => expect(calls).toHaveLength(2));
    await answer(() => calls[1]?.resolve(undefined));
    await closed();
  });

  it('a save answered with 501 → the operation named and "Edit rule" unavailable, until a lost connection is back', async () => {
    vi.mocked(api.modifySecurityGroupRule).mockRejectedValue(
      new RequestError({ kind: 'not-implemented', operation: MODIFY }),
    );
    await edit(PLAIN);
    type('First port', '8001');
    fireEvent.click(save());
    await closed();
    expect(await screen.findByText(`The emulator answered 501 Not Implemented for ${MODIFY}.`)).toBeInTheDocument();
    expect(isDisabled(action('Edit rule'))).toBe(true);
    expect(reasonOf(action('Edit rule'))).toBe(`Not implemented by the emulator (${MODIFY}).`);
    connection.change(notStartedResult());
    connection.change(connectedResult());
    fireEvent.click(await screen.findByRole('radio', { name: 'sgr-1' }));
    expect(isDisabled(action('Edit rule'))).toBe(false);
  });

  it('the rule removed meanwhile → the reason, and a fresh reading without it', async () => {
    await edit(PLAIN, OUT_ALL);
    type('First port', '8001');
    rulesAre({ 'sg-a|': { rules: [OUT_ALL] } });
    vi.mocked(api.modifySecurityGroupRule).mockRejectedValue(
      other('InvalidSecurityGroupRuleId.NotFound', "The security group rule ID 'sgr-1' does not exist"),
    );
    fireEvent.click(save());
    await closed();
    expect(text(PAGE.findFlashbar()?.getElement() as HTMLElement)).toContain(
      "InvalidSecurityGroupRuleId.NotFound: The security group rule ID 'sgr-1' does not exist",
    );
    await expectRows([ROW_OUT]);
  });

  describe('after a save, the group and the rules are read again', () => {
    const STORED = { ...PLAIN, fromPort: 8001 };
    const ROW_STORED = ['Inbound', 'TCP', '8001 - 8100', '10.1.0.0/16', '-', 'sgr-1'];
    const SAVED = 'Rule sgr-1 updated.';

    async function saved() {
      vi.mocked(api.modifySecurityGroupRule).mockResolvedValue(undefined);
      await edit(PLAIN);
      type('First port', '8001');
      const groupReads = hold(api.getSecurityGroup);
      const ruleReads = hold(api.listSecurityGroupRules);
      fireEvent.click(save());
      expect(await screen.findByText(SAVED)).toBeInTheDocument();
      await waitFor(() => expect([groupReads.length, ruleReads.length]).toEqual([1, 1]));
      return {
        group: () => answer(() => groupReads[0]?.resolve({ found: true, group: { ...GROUP, description: 'Newest' } })),
        rules: () => answer(() => ruleReads[0]?.resolve({ rules: [STORED] })),
        failGroup: () =>
          answer(() => groupReads[0]?.reject(other('InternalError', 'group broke', 'DescribeSecurityGroups'))),
        failRules: () =>
          answer(() => ruleReads[0]?.reject(other('InternalError', 'rules broke', 'DescribeSecurityGroupRules'))),
      };
    }

    it.each([
      ['group', 'rules'],
      ['rules', 'group'],
    ] as const)('%s first, then %s → both current, the result still shown', async (first, second) => {
      const reads = await saved();
      await reads[first]();
      await reads[second]();
      await expectRows([ROW_STORED]);
      expect(screen.getByText('Newest')).toBeInTheDocument();
      expect(screen.getByText(SAVED)).toBeInTheDocument();
    });

    it.each([
      ['failGroup', 'rules'],
      ['rules', 'failGroup'],
    ] as const)(
      '%s, then %s → the rows, the group’s failure and the result; "Retry" recovers',
      async (first, second) => {
        const reads = await saved();
        await reads[first]();
        await reads[second]();
        await waitFor(() => expect(text(document.body)).toContain('group broke'));
        await expectRows([ROW_STORED]);
        expect(screen.getByText(SAVED)).toBeInTheDocument();
        groupIs({ found: true, group: GROUP });
        rulesAre({ 'sg-a|': { rules: [STORED] } });
        fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
        expect(await screen.findByText('Security group details')).toBeInTheDocument();
        await expectRows([ROW_STORED]);
        expect(screen.getByText(SAVED)).toBeInTheDocument();
      },
    );

    it.each([
      ['failRules', 'group'],
      ['group', 'failRules'],
    ] as const)(
      '%s, then %s → the rules’ failure, the group and the result; "Retry" recovers',
      async (first, second) => {
        const reads = await saved();
        await reads[first]();
        await reads[second]();
        await waitFor(() => expect(text(table().getElement())).toContain('rules broke'));
        expect(rows()).not.toContainEqual(ROW_STORED);
        expect(screen.getByText('Newest')).toBeInTheDocument();
        expect(screen.getByText(SAVED)).toBeInTheDocument();
        rulesAre({ 'sg-a|': { rules: [STORED] } });
        fireEvent.click(within(table().getElement()).getByRole('button', { name: 'Retry' }));
        await expectRows([ROW_STORED]);
        expect(screen.getByText(SAVED)).toBeInTheDocument();
      },
    );
  });

  it.each<[string, () => CheckResult, RequestFailure['kind'], string]>([
    ['the emulator stopped', notStartedResult, 'emulator-did-not-answer', 'Not started on port 9309'],
    ['the emulator silent', unreachableResult, 'emulator-did-not-answer', `Not answering at ${EMULATOR.endpoint}`],
    [
      'the engine gone',
      () => ({ kind: 'engine-unreachable', checkedAt: Date.now() }) as CheckResult,
      'engine-did-not-answer',
      `The EmuForge engine at ${ENGINE} is not answering`,
    ],
  ])(
    '%s → its reason with "Connection status", on the page and in the editor; back → read again, the input kept',
    async (_, result, kind, reason) => {
      await edit(PLAIN);
      type('First port', '8001');
      const lost = (operation: string) =>
        new RequestError(
          kind === 'emulator-did-not-answer'
            ? { kind, operation, message: '' }
            : { kind: 'engine-did-not-answer', operation },
        );
      vi.mocked(api.getSecurityGroup).mockRejectedValue(lost('DescribeSecurityGroups'));
      vi.mocked(api.listSecurityGroupRules).mockRejectedValue(lost('DescribeSecurityGroupRules'));
      connection.change(result());
      const content = () => text(PAGE.findContentLayout()?.findContent()?.getElement() as HTMLElement);
      await waitFor(() => expect(content()).toContain(reason));
      expect(content()).toContain('Connection status');
      expect(content()).not.toMatch(/Loading|No rules|not found/);
      expect(PAGE.findContentLayout()?.findContent()?.findTable()).toBeNull();
      expect(text(dialog().getElement())).toContain(`${reason}Connect to the emulator to save changes.`);
      expect(inDialog().getByRole('link', { name: 'Connection status' })).toHaveAttribute('href', '/');
      expect(canSave()).toBe(false);
      groupIs({ found: true, group: GROUP });
      rulesAre({ 'sg-a|': { rules: [{ ...PLAIN, description: 'read again' }] } });
      connection.change(connectedResult());
      await waitFor(() => expect(field('Description - optional').value).toBe('read again'));
      expect(field('First port').value).toBe('8001');
      expect(canSave()).toBe(true);
      expect(text(dialog().getElement())).not.toContain('Connect to the emulator');
    },
  );

  it('another rule → its own values, nothing of the last one', async () => {
    await edit(PLAIN, { ...DESCRIBED, id: 'sgr-5', fromPort: 1, toPort: 2 });
    type('First port', '8001');
    fireEvent.click(inDialog().getByRole('button', { name: 'Cancel' }));
    await closed();
    await openEditor('sgr-5');
    expect(pairs()).toMatchObject({ 'Rule ID': 'sgr-5' });
    expect([field('First port').value, field('Last port').value]).toEqual(['1', '2']);
    expect(field('Description - optional').value).toBe('api');
  });

  it.each(['group', 'target'])(
    'another %s while a save and reads are in flight → nothing of them is shown',
    async (subject) => {
      const writes = hold(api.modifySecurityGroupRule);
      const router = await edit(PLAIN);
      type('First port', '8001');
      fireEvent.click(save());
      await waitFor(() => expect(writes).toHaveLength(1));
      const groupReads = hold(api.getSecurityGroup);
      const ruleReads = hold(api.listSecurityGroupRules);
      if (subject === 'group') {
        await act(() => router.navigate('/aws/ec2/security-groups/group/sg-z'));
      } else {
        connection.change(connectedResult(), 1);
      }
      await closed();
      expect(writes[0]?.signal?.aborted).toBe(true);
      await waitFor(() => expect([groupReads.length, ruleReads.length]).toEqual([1, 1]));
      await answer(() => writes[0]?.resolve(undefined));
      await answer(() => {
        groupReads[0]?.resolve({ found: true, group: { id: 'sg-z', name: 'fresh' } });
        ruleReads[0]?.resolve({ rules: [OUT_ALL] });
      });
      expect(await screen.findByRole('heading', { level: 1, name: 'fresh' })).toBeInTheDocument();
      await expectRows([ROW_OUT]);
      expect(screen.queryByText('Rule sgr-1 updated.')).toBeNull();
      // The late answer asked for no further reading.
      expect([groupReads.length, ruleReads.length]).toEqual([1, 1]);
      expect(PAGE.findModal()).toBeNull();
    },
  );
});

// ---------------------------------------------------------------------------------------------------------------

describe('"Tags" on a security group', () => {
  const TAG = { key: 'env', value: 'dev' };
  const NEW = { key: 'team', value: 'core' };
  const SAVED = 'Tag team saved for sg-a.';
  const tagged = (...tags: (typeof TAG)[]): api.GroupRead => ({ found: true, group: { ...GROUP, tags } });
  const tagRows = () =>
    within(screen.getByRole('table', { name: 'Tags' }))
      .getAllByRole('rowheader')
      .map((cell) => cell.querySelector('.aws-area-value')?.textContent);
  const flash = () => text(PAGE.findFlashbar()?.getElement() as HTMLElement);

  /** With a rule selected, adds the tag `team`. */
  async function addTag() {
    groupIs(tagged(TAG));
    rulesAre({ 'sg-a|': { rules: [IN_RANGE] } });
    vi.mocked(putResourceTag).mockResolvedValue(undefined);
    open(PATH);
    fireEvent.click(await screen.findByRole('radio', { name: 'sgr-1' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add tag' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Key'), { target: { value: NEW.key } });
    fireEvent.change(within(dialog).getByLabelText('Value'), { target: { value: NEW.value } });
    groupIs(tagged(TAG, NEW));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save tag' }));
    await waitFor(() => expect(flash()).toBe(SAVED));
  }

  it('with a rule selected → the tag goes to the group, and the rule keeps its row, selection and actions', async () => {
    await addTag();
    expect(vi.mocked(putResourceTag).mock.calls.map((call) => call.slice(0, 3))).toEqual([[ENGINE, 'sg-a', NEW]]);
    await waitFor(() => expect(tagRows()).toEqual(['env', 'team']));
    expect(rows()).toEqual([ROW_RANGE]);
    expect(screen.getByRole('radio', { name: 'sgr-1' })).toBeChecked();
    for (const name of ['Edit rule', 'Delete rule']) expect(isDisabled(action(name))).toBe(false);
  });

  it.each(['group', 'rules'])(
    'a "Refresh" after a save, the %s answering first → the tags, the rules and the result all stay',
    async (first) => {
      await addTag();
      await waitFor(() => expect(tagRows()).toEqual(['env', 'team']));
      const answers: Record<string, () => void> = {};
      vi.mocked(api.getSecurityGroup).mockImplementation(
        () =>
          new Promise((resolve) => {
            answers['group'] = () => resolve(tagged(TAG, NEW));
          }),
      );
      vi.mocked(api.listSecurityGroupRules).mockImplementation(
        () =>
          new Promise((resolve) => {
            answers['rules'] = () => resolve({ rules: [IN_RANGE] });
          }),
      );
      fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
      await waitFor(() => expect(Object.keys(answers)).toHaveLength(2));
      for (const each of first === 'group' ? ['group', 'rules'] : ['rules', 'group']) {
        act(() => answers[each]?.());
        await settled();
        expect(flash()).toBe(SAVED);
      }
      expect(tagRows()).toEqual(['env', 'team']);
      expect(rows()).toEqual([ROW_RANGE]);
    },
  );
});
