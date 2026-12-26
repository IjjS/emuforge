import type { ServiceScreen } from '../../screens';
import { TemplateListPage } from './pages/template-list-page';
import { TEMPLATES_NAVIGATION, TEMPLATES_PATH, TEMPLATES_TITLE } from './template-list-format';

export const templateListScreens: readonly ServiceScreen[] = [
  {
    paths: [TEMPLATES_PATH],
    title: TEMPLATES_TITLE,
    crumbs: [{ text: TEMPLATES_TITLE }],
    navigation: TEMPLATES_NAVIGATION,
    Page: TemplateListPage,
  },
];
