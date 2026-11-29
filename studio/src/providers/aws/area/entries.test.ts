import { describe, expect, it } from 'vitest';

import {
  collectEntries,
  ENTRY_FOLDERS,
  entryFaults,
  entryFolders,
  entryHasScreen,
  type EntryGroup,
  type ResourceEntry,
} from './entries';
import { SCREENS, type AreaScreen } from './screens';

const accounts: ResourceEntry = { label: 'Accounts', path: '/aws/example/accounts', listedBy: 'ListAccounts' };
const groups: ResourceEntry = { label: 'Groups', path: '/aws/example/groups', listedBy: 'ListGroups' };
const screen: AreaScreen = {
  service: '/example',
  paths: [accounts.path],
  title: accounts.label,
  crumbs: [{ text: accounts.label }],
  navigation: { header: { text: 'Example', href: '/aws/example' }, activeHref: accounts.path },
  Page: () => null,
};

function faults(entries: readonly ResourceEntry[], screens: readonly AreaScreen[] = [screen]) {
  return entryFaults([{ folder: 'example', groups: [{ entries }] }], screens);
}

describe('the AWS area entry registry (issue 650, D2)', () => {
  it('collects entries under their folder routes in the order written', () => {
    const example: EntryGroup[] = [
      { name: 'Main', entries: [groups, accounts] },
      { name: 'Second', entries: [] },
    ];
    const other = [{ entries: [{ ...accounts, path: '/aws/other/accounts' }] }];
    expect(
      collectEntries(
        entryFolders({
          './services/example/entries.ts': { ENTRIES: example },
          './services/other/entries.ts': { ENTRIES: other },
        }),
      ),
    ).toEqual([
      { service: '/example', groups: example },
      { service: '/other', groups: other },
    ]);
  });

  it('accepts the collected entries of the real service folders', () => {
    expect(entryFaults(ENTRY_FOLDERS, SCREENS)).toEqual([]);
  });

  it.each(['/aws/other/accounts', '/aws/example'])('reports %s outside the entries below the folder route', (path) => {
    expect(faults([{ ...accounts, path }])).toEqual([expect.stringContaining(`example: the entry path ${path}`)]);
  });

  it('reports a duplicate path and a duplicate label within one service', () => {
    expect(faults([accounts, { ...groups, path: accounts.path }, { ...groups, label: accounts.label }])).toEqual([
      expect.stringContaining(`${accounts.path} appears twice`),
      expect.stringContaining('"Accounts" appears twice'),
    ]);
  });

  it('allows the same label in two services', () => {
    const other = { ...accounts, path: '/aws/other/accounts' };
    expect(
      entryFaults(
        [
          { folder: 'example', groups: [{ entries: [accounts] }] },
          { folder: 'other', groups: [{ entries: [other] }] },
        ],
        [screen, { ...screen, service: '/other', paths: [other.path] }],
      ),
    ).toEqual([]);
  });

  it('reports a missing or foreign parent and a missing or foreign destination', () => {
    const entry = {
      ...groups,
      listedInside: '/aws/other/accounts',
      shownIn: { entry: '/aws/example/missing', place: 'details' },
    };
    expect(faults([accounts, entry])).toEqual([
      expect.stringContaining('"Groups" is listed inside /aws/other/accounts'),
      expect.stringContaining('"Groups" is shown today in /aws/example/missing'),
    ]);
  });

  it('requires a screen for the shown-in destination even if the listed kind is elsewhere', () => {
    const entry = { ...accounts, shownIn: { entry: groups.path, place: 'details' } };
    expect(faults([entry, groups])).toEqual([expect.stringContaining(`${groups.path}, which has no screen`)]);
  });

  it('accepts a shown-in destination when the listed kind has also gained a screen', () => {
    const entry = { ...groups, shownIn: { entry: accounts.path, place: 'details' } };
    expect(faults([accounts, entry])).toEqual([]);
    expect(faults([accounts, entry], [screen, { ...screen, paths: [groups.path] }])).toEqual([]);
  });

  it('reports unnamed groups and a sub-service on the first group', () => {
    const subService = { name: 'Sub-service', path: '/aws/example/sub-service' };
    expect(
      entryFaults(
        [
          {
            folder: 'example',
            groups: [
              { entries: [], subService },
              { name: 'Second', entries: [] },
            ],
          },
        ],
        [screen],
      ),
    ).toEqual([expect.stringContaining('every group'), expect.stringContaining('first group')]);
  });

  it('reports entries without screens and screens with their own items alongside entries', () => {
    expect(faults([accounts], [])).toEqual([expect.stringContaining('requires a screens.ts')]);
    expect(faults([accounts], [{ ...screen, navigation: { ...screen.navigation, items: [] } }])).toEqual([
      expect.stringContaining('gives navigation items alongside entries.ts'),
    ]);
  });

  it('derives screen availability from matching registered paths', () => {
    expect(entryHasScreen([screen], '/example', accounts.path)).toBe(true);
    expect(entryHasScreen([], '/example', accounts.path)).toBe(false);
  });
});

describe("a service's introduction (issue 699, R7)", () => {
  const entries: EntryGroup[] = [{ entries: [accounts] }];
  const introduce = (introduction: string, screens: readonly AreaScreen[] = [screen]) =>
    entryFaults([{ folder: 'example', groups: entries, introduction }], screens);

  it('is carried by the collected entries of a folder that exports one; a folder that exports none carries none', () => {
    const collected = collectEntries(
      entryFolders({
        './services/example/entries.ts': { ENTRIES: entries, INTRODUCTION: 'Examples that do things.' },
        './services/other/entries.ts': { ENTRIES: entries },
      }),
    );
    expect(collected).toEqual([
      { service: '/example', groups: entries, introduction: 'Examples that do things.' },
      { service: '/other', groups: entries },
    ]);
    expect(collected[1]).not.toHaveProperty('introduction');
    expect(entryFaults([{ folder: 'example', groups: entries }], [screen])).toEqual([]);
  });

  it.each(['', '   ', '\n\t'])('reports an introduction of %j once, naming the folder', (introduction) => {
    expect(introduce(introduction)).toEqual(['example: the introduction is empty']);
  });

  it("reports a screen at the service's route in a folder with an introduction, naming the folder and the path", () => {
    const atRoute = { ...screen, paths: ['/aws/example', accounts.path] };
    expect(introduce('Examples that do things.', [atRoute])).toEqual([
      "example: the screen at /aws/example is registered at the route, which is the landing page's",
    ]);
  });

  it('accepts a folder with an introduction whose screens are all below the route', () => {
    const below = { ...screen, paths: [accounts.path, `${accounts.path}/{name}`] };
    expect(introduce('Examples that do things.', [below])).toEqual([]);
  });

  it('accepts a folder without an introduction whose list is at its route, as before', () => {
    const atRoute = { ...screen, paths: ['/aws/example', accounts.path] };
    expect(entryFaults([{ folder: 'example', groups: entries }], [atRoute])).toEqual([]);
  });
});

describe("the real services' introductions (issue 699, R1.1)", () => {
  const SERVICES = [
    'apigateway',
    'cloudformation',
    'cloudwatch',
    'dynamodb',
    'ec2',
    'ecs',
    'events',
    'iam',
    'kms',
    'lambda',
    'logs',
    'rds',
    's3',
    'secretsmanager',
    'sns',
    'sqs',
    'ssm',
    'vpc',
  ];

  it('the real folders: the area’s check of the entries names no fault, and each of the 18 gives an introduction', () => {
    expect(entryFaults(ENTRY_FOLDERS, SCREENS)).toEqual([]);
    for (const service of SERVICES) {
      const folder = ENTRY_FOLDERS.find((candidate) => candidate.folder === service);
      expect(folder?.introduction, service).toEqual(expect.any(String));
      expect(folder?.introduction?.trim(), service).not.toBe('');
    }
  });
});
