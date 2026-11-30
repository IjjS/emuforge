import type { EntryGroup } from '../../entries';
import {
  ACTIVITIES_PATH,
  EXECUTIONS_PATH,
  STATE_MACHINE_ALIASES_PATH,
  STATE_MACHINE_VERSIONS_PATH,
  STATE_MACHINES_PATH,
} from './format';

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
        path: ACTIVITIES_PATH,
        listedBy: 'ListActivities',
      },
      {
        label: 'Executions',
        path: EXECUTIONS_PATH,
        listedBy: 'ListExecutions',
        listedInside: STATE_MACHINES_PATH,
        shownIn: {
          entry: STATE_MACHINES_PATH,
          place: "a state machine's page",
        },
      },
      {
        label: 'State machine aliases',
        path: STATE_MACHINE_ALIASES_PATH,
        listedBy: 'ListStateMachineAliases',
        listedInside: STATE_MACHINES_PATH,
      },
      {
        label: 'State machine versions',
        path: STATE_MACHINE_VERSIONS_PATH,
        listedBy: 'ListStateMachineVersions',
        listedInside: STATE_MACHINES_PATH,
      },
    ],
  },
];
