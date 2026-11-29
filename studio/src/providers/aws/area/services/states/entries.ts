import type { EntryGroup } from '../../entries';
import { STATE_MACHINES_PATH } from './format';

// The service's entries (`aws-area.md`, "A service's entries"; requirement, "The service's entries"): the five resource
// kinds of the emulator's Step Functions with a list read and a make operation. One unnamed group, in the rule's
// order: the entry with a screen first, then the others by label. Executions has no screen of its own: it is shown in
// a state machine's page (`shownIn`).

export const ENTRIES: readonly EntryGroup[] = [
  {
    entries: [
      {
        label: 'State machines',
        path: STATE_MACHINES_PATH,
        listedBy: 'ListStateMachines',
      },
      {
        label: 'Activities',
        path: '/aws/states/activities',
        listedBy: 'ListActivities',
      },
      {
        label: 'Executions',
        path: '/aws/states/executions',
        listedBy: 'ListExecutions',
        listedInside: STATE_MACHINES_PATH,
        shownIn: {
          entry: STATE_MACHINES_PATH,
          place: "a state machine's page",
        },
      },
      {
        label: 'State machine aliases',
        path: '/aws/states/state-machine-aliases',
        listedBy: 'ListStateMachineAliases',
        listedInside: STATE_MACHINES_PATH,
      },
      {
        label: 'State machine versions',
        path: '/aws/states/state-machine-versions',
        listedBy: 'ListStateMachineVersions',
        listedInside: STATE_MACHINES_PATH,
      },
    ],
  },
];
