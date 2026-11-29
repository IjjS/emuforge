import type { ScreenNavigation, ServiceScreen } from '../../screens';
import { STATE_MACHINES_PATH, STATES_PATH } from './format';
import { STATE_MACHINES_TITLE, StateMachineListPage } from './pages/state-machine-list-page';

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
];
