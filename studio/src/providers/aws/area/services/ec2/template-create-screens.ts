import type { ServiceScreen } from '../../screens';
import { CreateTemplatePage } from './pages/create-template-page';
import {
  CREATE_TEMPLATE_PATH,
  CREATE_TEMPLATE_TITLE,
  TEMPLATES_NAVIGATION,
  TEMPLATES_PATH,
  TEMPLATES_TITLE,
} from './template-list-format';

export const templateCreateScreens: readonly ServiceScreen[] = [
  {
    paths: [CREATE_TEMPLATE_PATH],
    title: CREATE_TEMPLATE_TITLE,
    crumbs: [{ text: TEMPLATES_TITLE, href: TEMPLATES_PATH }, { text: CREATE_TEMPLATE_TITLE }],
    navigation: TEMPLATES_NAVIGATION,
    Page: CreateTemplatePage,
  },
];
