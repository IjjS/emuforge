import { describe, expect, it } from 'vitest';

import { entryFaults, entryHasScreen } from '../../entries';
import { collectScreens } from '../../screens';
import { ENTRIES } from './entries';
import { SCREENS } from './screens';

const folder = 'states';
const service = '/states';
const screens = collectScreens([{ folder, screens: SCREENS }]);
const entries = ENTRIES.flatMap((group) => group.entries);

describe('states entries', () => {
  it('follow the area entry rules for this service with its screens', () => {
    expect(entryFaults([{ folder, groups: ENTRIES }], screens)).toEqual([]);
  });

  it("are the requirement's five rows, by label, path, list read and the entry they are listed inside", () => {
    expect(entries.map(({ label, path, listedBy, listedInside }) => ({ label, path, listedBy, listedInside }))).toEqual(
      [
        {
          label: 'State machines',
          path: '/aws/states/state-machines',
          listedBy: 'ListStateMachines',
          listedInside: undefined,
        },
        { label: 'Activities', path: '/aws/states/activities', listedBy: 'ListActivities', listedInside: undefined },
        {
          label: 'Executions',
          path: '/aws/states/executions',
          listedBy: 'ListExecutions',
          listedInside: '/aws/states/state-machines',
        },
        {
          label: 'State machine aliases',
          path: '/aws/states/state-machine-aliases',
          listedBy: 'ListStateMachineAliases',
          listedInside: '/aws/states/state-machines',
        },
        {
          label: 'State machine versions',
          path: '/aws/states/state-machine-versions',
          listedBy: 'ListStateMachineVersions',
          listedInside: '/aws/states/state-machines',
        },
      ],
    );
  });

  it("say Executions is shown in a state machine's page of State machines", () => {
    const executions = entries.find(({ label }) => label === 'Executions');
    expect(executions?.shownIn).toEqual({ entry: '/aws/states/state-machines', place: "a state machine's page" });
  });

  it('have one unnamed group, and only State machines has a screen', () => {
    expect(ENTRIES.map(({ name, subService }) => [name, subService])).toEqual([[undefined, undefined]]);
    expect(entries.filter(({ path }) => entryHasScreen(screens, service, path)).map(({ label }) => label)).toEqual([
      'State machines',
    ]);
  });
});
