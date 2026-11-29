import type { ScreenNavigation, ServiceScreen } from '../../screens';
import {
  CREATE_STATE_MACHINE_PATH,
  CREATE_STATE_MACHINE_TITLE,
  EDIT_PATH,
  EDIT_TITLE,
  EXECUTION_PATH,
  executionName,
  executionPageTitle,
  MACHINE_PATH,
  machineHref,
  machinePageTitle,
  START_PATH,
  STATE_MACHINES_PATH,
  STATES_PATH,
} from './format';
import { CreateStateMachinePage } from './pages/create-state-machine-page';
import { EditStateMachinePage } from './pages/edit-state-machine-page';
import { ExecutionPage } from './pages/execution-page';
import { STATE_MACHINES_TITLE, StateMachineListPage } from './pages/state-machine-list-page';
import { StartExecutionPage, START_EXECUTION_TITLE } from './pages/start-execution-page';
import { StateMachinePage } from './pages/state-machine-page';

/** Step Functions' side navigation on its screens: "Step Functions" and "State machines". */
export const NAVIGATION: ScreenNavigation = {
  header: { text: 'Step Functions', href: STATES_PATH },
  activeHref: STATE_MACHINES_PATH,
};

/** Step Functions' screens, which the area collects. */
export const SCREENS: readonly ServiceScreen[] = [
  // S1, the state machines (tasks 1, 6): at the service's route and at its own, neither redirecting.
  {
    paths: [STATES_PATH, STATE_MACHINES_PATH],
    title: STATE_MACHINES_TITLE,
    crumbs: [{ text: STATE_MACHINES_TITLE }],
    navigation: NAVIGATION,
    Page: StateMachineListPage,
  },
  // S2, "Create state machine" (task 2).
  {
    paths: [CREATE_STATE_MACHINE_PATH],
    title: CREATE_STATE_MACHINE_TITLE,
    crumbs: [{ text: STATE_MACHINES_TITLE, href: STATE_MACHINES_PATH }, { text: CREATE_STATE_MACHINE_TITLE }],
    navigation: NAVIGATION,
    Page: CreateStateMachinePage,
  },
  // S3, a state machine (tasks 1, 6): addressed by its ARN as one segment, its name off the ARN before any read.
  {
    paths: [MACHINE_PATH],
    title: ({ arn }) => machinePageTitle(arn ?? ''),
    crumbs: ({ arn }) => [
      { text: STATE_MACHINES_TITLE, href: STATE_MACHINES_PATH },
      { text: machinePageTitle(arn ?? '') },
    ],
    navigation: NAVIGATION,
    Page: StateMachinePage,
  },
  // S4, "Edit state machine" (task 4): below the machine's own address, its name off the ARN before any read.
  {
    paths: [EDIT_PATH],
    title: ({ arn }) => `${EDIT_TITLE} ${machinePageTitle(arn ?? '')}`,
    crumbs: ({ arn }) => [
      { text: STATE_MACHINES_TITLE, href: STATE_MACHINES_PATH },
      { text: machinePageTitle(arn ?? ''), href: machineHref(arn ?? '') },
      { text: EDIT_TITLE },
    ],
    navigation: NAVIGATION,
    Page: EditStateMachinePage,
  },
  // S5, "Start execution" (task 3): below the machine's own address, its name off the ARN before any read.
  {
    paths: [START_PATH],
    title: START_EXECUTION_TITLE,
    crumbs: ({ arn }) => [
      { text: STATE_MACHINES_TITLE, href: STATE_MACHINES_PATH },
      { text: machinePageTitle(arn ?? ''), href: machineHref(arn ?? '') },
      { text: START_EXECUTION_TITLE },
    ],
    navigation: NAVIGATION,
    Page: StartExecutionPage,
  },
  // S6, an execution (tasks 3, 5): below the Executions entry, which has no screen of its own. Its name and its
  // machine's name come off the execution's ARN before any read; the machine's crumb leads to S3 of the ARN it names.
  {
    paths: [EXECUTION_PATH],
    title: ({ arn }) => executionPageTitle(arn ?? ''),
    crumbs: ({ arn }) => {
      const parts = executionName(arn ?? '');
      return parts === undefined
        ? [{ text: STATE_MACHINES_TITLE, href: STATE_MACHINES_PATH }, { text: arn ?? '' }]
        : [
            { text: STATE_MACHINES_TITLE, href: STATE_MACHINES_PATH },
            { text: parts.machine, href: machineHref(parts.machineArn) },
            { text: parts.name },
          ];
    },
    navigation: NAVIGATION,
    Page: ExecutionPage,
  },
];
