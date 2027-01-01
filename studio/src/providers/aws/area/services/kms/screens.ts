import type { ScreenNavigation, ServiceScreen } from '../../screens';
import { CreateKeyPage, KEY_CREATE_PATH, KEY_CREATE_TITLE } from './pages/create';
import { KeyPage } from './pages/key';
import { KeysPage } from './pages/keys';
import { KEY_LIST_PATH, KEY_PATH, KEYS_PATH, KEYS_TITLE, samePlacePath } from './paths';

const navigation: ScreenNavigation = {
  header: { text: 'KMS', href: KEYS_PATH },
  activeHref: KEY_LIST_PATH,
};

const listCrumb = (query: URLSearchParams) => ({ text: KEYS_TITLE, href: samePlacePath(KEY_LIST_PATH, query) });

export const SCREENS: readonly ServiceScreen[] = [
  {
    paths: [KEY_LIST_PATH],
    title: KEYS_TITLE,
    crumbs: [{ text: KEYS_TITLE }],
    navigation,
    Page: KeysPage,
  },
  {
    paths: [KEY_CREATE_PATH],
    title: KEY_CREATE_TITLE,
    crumbs: (_params, query) => [listCrumb(query), { text: KEY_CREATE_TITLE }],
    navigation,
    Page: CreateKeyPage,
  },
  {
    paths: [KEY_PATH],
    title: ({ keyid }) => keyid ?? 'Key details',
    crumbs: ({ keyid }, query) => [listCrumb(query), { text: keyid ?? 'Key details' }],
    navigation,
    Page: KeyPage,
  },
];
