import type { ScreenNavigation, ServiceScreen } from '../../screens';
import {
  CREATE_STATE_MACHINE_PATH,
  CREATE_STATE_MACHINE_TITLE,
  MACHINE_PATH,
  machinePageTitle,
  STATE_MACHINES_PATH,
  STATES_PATH,
} from './format';
import { CreateStateMachinePage } from './pages/create-state-machine-page';
import { STATE_MACHINES_TITLE, StateMachineListPage } from './pages/state-machine-list-page';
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
];
