import type { ScreenNavigation } from '../../screens';
import { EC2_PATH } from './format';

export const TEMPLATES_PATH = `${EC2_PATH}/launch-templates`;
export const CREATE_TEMPLATE_PATH = `${TEMPLATES_PATH}/create`;

export const TEMPLATES_TITLE = 'Launch templates';
export const CREATE_TEMPLATE_TITLE = 'Create launch template';
export const DELETE_TEMPLATE_TITLE = 'Delete launch template';

/** The notice's plural word on the launch template screens. */
export const TEMPLATES_WORD = 'launch templates';

export const TEMPLATES_NAVIGATION: ScreenNavigation = {
  header: { text: 'EC2', href: EC2_PATH },
  activeHref: TEMPLATES_PATH,
};
