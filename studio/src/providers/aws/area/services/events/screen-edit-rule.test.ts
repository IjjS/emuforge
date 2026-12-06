import { expect, it } from 'vitest';

import { areaPage } from '../../area-page';
import { screenCrumbs, screenTitle } from '../../screen-paths';
import { EditRulePage } from './pages/edit-rule-page';
import { RulePage } from './pages/rule-page';

it.each([
  ['orders', 'route', 'orders', 'route'],
  ['*.', '*..', '.', '..'],
])('opens Edit rule at the address for %s/%s and marks Rules current', (bus, rule, busName, ruleName) => {
  const path = `/aws/events/rules/rule/${bus}/${rule}`;
  const page = areaPage(`${path}/edit`);
  if (page.kind !== 'screen') throw new Error('Expected the Edit rule screen');
  expect(page.screen.Page).toBe(EditRulePage);
  expect(screenTitle(page.screen, page.params)).toBe('Edit rule');
  expect(screenCrumbs(page.screen, page.params)).toEqual([
    { text: 'Rules', href: `/aws/events/rules?bus=${busName}` },
    { text: ruleName, href: path },
    { text: 'Edit rule' },
  ]);
  expect(page.navigation.activeHref).toBe('/aws/events/rules');
});

it('opens the rule named edit at its rule address', () => {
  const page = areaPage('/aws/events/rules/rule/orders/edit');
  if (page.kind !== 'screen') throw new Error('Expected the rule screen');
  expect(page.screen.Page).toBe(RulePage);
  expect(screenTitle(page.screen, page.params)).toBe('edit');
});
