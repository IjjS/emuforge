import { expect, it } from 'vitest';

import { areaPage, areaPageTitle } from '../../../area-page';
import { screenCrumbs } from '../../../screen-paths';

const landing = '/aws/ecr';
const settings = '/aws/ecr/registry-settings';
const exclusions = '/aws/ecr/pull-time-update-exclusions';

it.each([
  { path: settings, title: 'Registry settings', activeHref: landing, activeEntry: undefined },
  { path: exclusions, title: 'Pull time update exclusions', activeHref: exclusions, activeEntry: exclusions },
])('opens $path with its title, current crumb and ECR navigation', ({ path, title, activeHref, activeEntry }) => {
  const page = areaPage(path);
  expect(areaPageTitle(page)).toBe(title);
  if (page.kind !== 'screen') throw new Error(`Expected a registered screen at ${path}`);

  expect(page.service.crumb).toBe('ECR');
  expect(screenCrumbs(page.screen, page.params)).toEqual([{ text: title }]);
  expect(page.navigation.header).toEqual({ text: 'ECR', href: landing });
  expect(areaPage(page.navigation.header.href)).toMatchObject({ kind: 'landing' });
  expect(page.navigation.activeHref).toBe(activeHref);
  const links = (page.navigation.items ?? []).flatMap((item) => ('href' in item ? [item.href] : []));
  expect(links).not.toContain(settings);
  expect(links.find((href) => href === page.navigation.activeHref)).toBe(activeEntry);
});
