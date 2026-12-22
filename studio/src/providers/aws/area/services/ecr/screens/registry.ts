import { createElement } from 'react';

import type { ScreenPageProps, ServiceScreen } from '../../../screens';
import { ExclusionsPage } from '../pages/exclusions';
import { RegistrySettingsPage } from '../pages/registry-settings-page';
import { ECR_PATH } from '../paths';
import { EXCLUSIONS_PATH, REGISTRY_SETTINGS_PATH } from '../registry-paths';
import { NAVIGATION } from './repositories';

const SETTINGS_TITLE = 'Registry settings';
const EXCLUSIONS_TITLE = 'Pull time update exclusions';

function ExclusionsScreen({ connection }: ScreenPageProps) {
  return createElement(ExclusionsPage, { connection, registrySettingsPath: REGISTRY_SETTINGS_PATH });
}

export const REGISTRY_SCREENS: readonly ServiceScreen[] = [
  {
    paths: [REGISTRY_SETTINGS_PATH],
    title: SETTINGS_TITLE,
    crumbs: [{ text: SETTINGS_TITLE }],
    navigation: { ...NAVIGATION, activeHref: ECR_PATH },
    Page: RegistrySettingsPage,
  },
  {
    paths: [EXCLUSIONS_PATH],
    title: EXCLUSIONS_TITLE,
    crumbs: [{ text: EXCLUSIONS_TITLE }],
    navigation: { ...NAVIGATION, activeHref: EXCLUSIONS_PATH },
    Page: ExclusionsScreen,
  },
];
