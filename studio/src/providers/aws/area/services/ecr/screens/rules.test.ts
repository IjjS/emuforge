import { expect, it } from 'vitest';

import { areaPage, areaPageTitle } from '../../../area-page';
import { entryLinks } from '../../../entry-navigation';
import { SCREENS as AREA_SCREENS } from '../../../screens';
import { ENTRIES } from '../entries';
import { CreateRulePage } from '../pages/create-rule-page';
import { RulesPage } from '../pages/rules-page';
import { SCREENS } from '../screens';

const path = '/aws/ecr/pull-through-cache-rules';
const title = 'Pull through cache rules';
const createTitle = 'Create pull through cache rule';

it.each([
  { url: path, title, component: RulesPage, crumbs: [{ text: title }] },
  {
    url: `${path}/create`,
    title: createTitle,
    component: CreateRulePage,
    crumbs: [{ text: title, href: path }, { text: createTitle }],
  },
])('opens $title with the rules entry active', ({ url, title: pageTitle, component, crumbs }) => {
  const page = areaPage(url);
  expect(areaPageTitle(page)).toBe(pageTitle);
  expect(page).toMatchObject({
    kind: 'screen',
    screen: { Page: component, crumbs },
    navigation: { header: { text: 'ECR', href: '/aws/ecr' }, activeHref: path },
  });
});

it('adds exactly the two screens at the end and keeps the other ECR entry destinations', () => {
  const entries = ENTRIES.flatMap((group) => group.entries);
  const links = entryLinks(entries, AREA_SCREENS, '/ecr');
  expect(links.map(({ text, info }) => [text, info])).toEqual([
    ['Repositories', undefined],
    ['Pull through cache rules', undefined],
    ['Images', 'No screen yet'],
    ['Pull time update exclusions', 'No screen yet'],
    ['Repository creation templates', 'No screen yet'],
  ]);
  expect(areaPage('/aws/ecr')).toMatchObject({ kind: 'landing' });
  expect(SCREENS.slice(-2).map((screen) => screen.paths)).toEqual([[path], [`${path}/create`]]);
  expect(SCREENS.filter((screen) => screen.paths.some((route) => route.startsWith(path)))).toHaveLength(2);
});
