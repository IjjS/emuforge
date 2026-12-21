import type { ScreenNavigation, ServiceScreen } from '../../screens';
import { CreateIdentityPage } from './pages/create-identity-page';
import { IdentitiesPage } from './pages/identities-page';
import { IdentityPage } from './pages/identity-page';
import { CREATE_IDENTITY_PATH, IDENTITIES_PATH, IDENTITY_PATH, identityNameFromParam, SES_PATH } from './paths';

export const NAVIGATION: ScreenNavigation = {
  header: { text: 'SES', href: SES_PATH },
  activeHref: IDENTITIES_PATH,
};

export const SCREENS: readonly ServiceScreen[] = [
  {
    paths: [IDENTITIES_PATH],
    title: 'Email identities',
    crumbs: [{ text: 'Email identities' }],
    navigation: NAVIGATION,
    Page: IdentitiesPage,
  },
  {
    paths: [CREATE_IDENTITY_PATH],
    title: 'Create email identity',
    crumbs: [{ text: 'Email identities', href: IDENTITIES_PATH }, { text: 'Create email identity' }],
    navigation: NAVIGATION,
    Page: CreateIdentityPage,
  },
  {
    paths: [IDENTITY_PATH],
    title: ({ name }) => identityNameFromParam(name) ?? 'Email identity',
    crumbs: ({ name }) => [
      { text: 'Email identities', href: IDENTITIES_PATH },
      { text: identityNameFromParam(name) ?? 'Email identity' },
    ],
    navigation: NAVIGATION,
    Page: IdentityPage,
  },
];
