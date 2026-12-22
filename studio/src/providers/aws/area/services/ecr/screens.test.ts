import { expect, it } from 'vitest';

import { registryFaults } from '../../screens';
import { SCREENS } from './screens';
import { FORM_SCREENS } from './screens/forms';
import { IMAGE_SCREEN } from './screens/image';
import { POLICY_SCREENS } from './screens/policies';
import { REGISTRY_SCREENS } from './screens/registry';
import { REPOSITORIES_SCREENS } from './screens/repositories';
import { REPOSITORY_SCREENS } from './screens/repository';
import { RULE_SCREENS } from './screens/rules';
import { TEMPLATE_SCREENS } from './screens/templates';

it('collects all screen groups in order and appends registry settings and exclusions', () => {
  expect(SCREENS).toEqual([
    ...REPOSITORIES_SCREENS,
    ...REPOSITORY_SCREENS,
    ...FORM_SCREENS,
    ...POLICY_SCREENS,
    IMAGE_SCREEN,
    ...RULE_SCREENS,
    ...TEMPLATE_SCREENS,
    ...REGISTRY_SCREENS,
  ]);
  expect(REGISTRY_SCREENS.map((screen) => screen.paths)).toEqual([
    ['/aws/ecr/registry-settings'],
    ['/aws/ecr/pull-time-update-exclusions'],
  ]);
});

it('registers the list at its entry, with one current crumb and ECR navigation', () => {
  expect(REPOSITORIES_SCREENS).toHaveLength(1);
  expect(REPOSITORIES_SCREENS[0]).toMatchObject({
    paths: ['/aws/ecr/repositories'],
    title: 'Repositories',
    crumbs: [{ text: 'Repositories' }],
    navigation: { header: { text: 'ECR', href: '/aws/ecr' }, activeHref: '/aws/ecr/repositories' },
  });
  expect(REPOSITORIES_SCREENS[0]?.crumbs).toEqual([{ text: 'Repositories' }]);
});

it('passes the area screen registry rules', () => {
  expect(registryFaults([{ folder: 'ecr', screens: SCREENS }], (folder) => folder === 'ecr')).toEqual([]);
});
