import { expect, it } from 'vitest';

import { areaPage } from '../../area-page';
import { registryFaults, SCREEN_FOLDERS } from '../../screens';
import { cognitoNavigation } from './navigation';
import { SCREENS } from './screens';

it('heads the navigation "Cognito", leading to /aws/cognito, with User pools current', () => {
  expect(cognitoNavigation()).toEqual({
    header: { text: 'Cognito', href: '/aws/cognito' },
    activeHref: '/aws/cognito/user-pools',
  });
});

it('registers S1 at /aws/cognito and /aws/cognito/user-pools, with its crumb and User pools current', () => {
  for (const path of ['/aws/cognito', '/aws/cognito/user-pools']) {
    const page = areaPage(path);
    expect(page).toMatchObject({
      kind: 'screen',
      service: { route: '/cognito', crumb: 'Cognito' },
      screen: { title: 'User pools', crumbs: [{ text: 'User pools' }] },
    });
    if (page.kind !== 'screen') throw new Error(`${path} is not a screen`);
    expect(page.navigation.header).toEqual({ text: 'Cognito', href: '/aws/cognito' });
    expect(page.navigation.activeHref).toBe('/aws/cognito/user-pools');
  }
  const list = SCREENS.find(({ paths }) => paths.includes('/aws/cognito'));
  expect(SCREENS.find(({ paths }) => paths.includes('/aws/cognito/user-pools'))).toBe(list);
});

it("meets the area's registry rules for the folder", () => {
  expect(SCREENS).not.toContain(undefined);
  const folders = SCREEN_FOLDERS.filter(({ folder }) => folder === 'cognito');
  expect(folders).toEqual([{ folder: 'cognito', screens: SCREENS }]);
  expect(registryFaults(folders, (folder) => folder === 'cognito')).toEqual([]);
});

it('marks User pools current on every screen of the folder', () => {
  for (const screen of SCREENS) {
    expect(screen.navigation).toEqual(cognitoNavigation());
  }
});
