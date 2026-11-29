import * as sfn from '@aws-sdk/client-sfn';
import { describe, expect, it } from 'vitest';

import { entryFaults, entryHasScreen } from '../../entries';
import { collectScreens } from '../../screens';
import { ENTRIES } from './entries';
import { SCREENS } from './screens';

const folder = 'states';
const service = '/states';
const screens = collectScreens([{ folder, screens: SCREENS }]);
const entries = ENTRIES.flatMap((group) => group.entries);

/** The requirement's table of the service's entries, every column it names. */
const TABLE = [
  {
    entry: 'State machines',
    path: '/aws/states/state-machines',
    listRead: 'ListStateMachines',
    madeBy: 'CreateStateMachine',
    listedInside: undefined,
    screen: 'S1',
  },
  {
    entry: 'Activities',
    path: '/aws/states/activities',
    listRead: 'ListActivities',
    madeBy: 'CreateActivity',
    listedInside: undefined,
    screen: 'none',
  },
  {
    entry: 'Executions',
    path: '/aws/states/executions',
    listRead: 'ListExecutions',
    madeBy: 'StartExecution',
    listedInside: '/aws/states/state-machines',
    screen: 'none',
  },
  {
    entry: 'State machine aliases',
    path: '/aws/states/state-machine-aliases',
    listRead: 'ListStateMachineAliases',
    madeBy: 'CreateStateMachineAlias',
    listedInside: '/aws/states/state-machines',
    screen: 'none',
  },
  {
    entry: 'State machine versions',
    path: '/aws/states/state-machine-versions',
    listRead: 'ListStateMachineVersions',
    madeBy: 'PublishStateMachineVersion',
    listedInside: '/aws/states/state-machines',
    screen: 'none',
  },
];

describe('states entries', () => {
  it('follow the area entry rules for this service with its screens', () => {
    expect(entryFaults([{ folder, groups: ENTRIES }], screens)).toEqual([]);
  });

  it("are the requirement's table, by label, path, list read and the entry they are listed inside, in its order", () => {
    expect(
      entries.map(({ label, path, listedBy, listedInside }) => ({
        entry: label,
        path,
        listRead: listedBy,
        listedInside,
      })),
    ).toEqual(TABLE.map(({ entry, path, listRead, listedInside }) => ({ entry, path, listRead, listedInside })));
  });

  it('make each row with the operation the requirement names, which the SDK model holds as a command', () => {
    for (const { listRead, madeBy } of TABLE) {
      expect(sfn, listRead).toHaveProperty(`${listRead}Command`);
      expect(sfn, madeBy).toHaveProperty(`${madeBy}Command`);
    }
  });

  it("have the screen the table gives: only State machines has one, and Executions is shown in a state machine's page", () => {
    const screenOf = (path: string) => (entryHasScreen(screens, service, path) ? 'S1' : 'none');
    expect(TABLE.map(({ entry, path }) => ({ entry, screen: screenOf(path) }))).toEqual(
      TABLE.map(({ entry, screen }) => ({ entry, screen })),
    );
    const executions = entries.find(({ label }) => label === 'Executions');
    expect(executions?.shownIn).toEqual({ entry: '/aws/states/state-machines', place: "a state machine's page" });
  });

  it('have one unnamed group', () => {
    expect(ENTRIES.map(({ name, subService }) => [name, subService])).toEqual([[undefined, undefined]]);
  });
});
