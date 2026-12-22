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

it('keeps both rule routes and lists ECR destinations and marks in navigation order', () => {
  const entries = ENTRIES.flatMap((group) => group.entries);
  const links = entryLinks(entries, AREA_SCREENS, '/ecr');
  expect(links.map(({ text, href, info }) => [text, href, info])).toEqual([
    ['Repositories', '/aws/ecr/repositories', undefined],
    ['Pull through cache rules', path, undefined],
    ['Repository creation templates', '/aws/ecr/repository-creation-templates', undefined],
    ['Images', '/aws/ecr/images', 'No screen yet'],
    ['Pull time update exclusions', '/aws/ecr/pull-time-update-exclusions', 'No screen yet'],
  ]);
  expect(areaPage('/aws/ecr')).toMatchObject({ kind: 'landing' });
  const ruleScreens = SCREENS.filter((screen) => screen.paths.some((route) => route.startsWith(path)));
  expect(ruleScreens.map((screen) => screen.paths)).toEqual([[path], [`${path}/create`]]);
});
