import type { ServiceScreen } from '../../../screens';
import { CreateTemplatePage } from '../pages/create-template-page';
import { EditTemplatePage } from '../pages/edit-template-page';
import { TemplatePage } from '../pages/template-page';
import { TemplatesPage } from '../pages/templates-page';
import {
  CREATE_TEMPLATE_PATH,
  EDIT_TEMPLATE_PATH,
  TEMPLATE_DETAIL_PATH,
  TEMPLATES_PATH,
  templatePath,
} from '../template-paths';
import { NAVIGATION } from './repositories';

const LIST_TITLE = 'Repository creation templates';
const CREATE_TITLE = 'Create repository creation template';
const DETAIL_TITLE = 'Repository creation template';
const EDIT_TITLE = 'Edit repository creation template';
const navigation = { ...NAVIGATION, activeHref: TEMPLATES_PATH };
const listCrumb = { text: LIST_TITLE, href: TEMPLATES_PATH };

export const TEMPLATE_SCREENS: readonly ServiceScreen[] = [
  {
    paths: [TEMPLATES_PATH],
    title: LIST_TITLE,
    crumbs: [{ text: LIST_TITLE }],
    navigation,
    Page: TemplatesPage,
  },
  {
    paths: [CREATE_TEMPLATE_PATH],
    title: CREATE_TITLE,
    crumbs: [listCrumb, { text: CREATE_TITLE }],
    navigation,
    Page: CreateTemplatePage,
  },
  {
    paths: [TEMPLATE_DETAIL_PATH],
    title: DETAIL_TITLE,
    crumbs: ({ prefix }) => [listCrumb, { text: prefix ?? '' }],
    navigation,
    Page: TemplatePage,
  },
  {
    paths: [EDIT_TEMPLATE_PATH],
    title: EDIT_TITLE,
    crumbs: ({ prefix }) => [listCrumb, { text: prefix ?? '', href: templatePath(prefix ?? '') }, { text: EDIT_TITLE }],
    navigation,
    Page: EditTemplatePage,
  },
];
