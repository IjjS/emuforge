import { expect, it } from 'vitest';

import { areaPage } from '../../area-page';
import { registryFaults } from '../../screens';
import { CreateDistributionPage } from './editor/distribution/pages';
import { CreateInvalidationPage } from './invalidations/create';
import { CREATE_DISTRIBUTION_PATH, createInvalidationPath } from './paths';
import { SCREENS } from './screens';
import service from './service.json';

it('registers the seven CloudFront screens under its service', () => {
  expect(SCREENS.flatMap(({ paths }) => paths)).toEqual([
    '/aws/cloudfront/distributions',
    '/aws/cloudfront/distributions/create',
    '/aws/cloudfront/distributions/{id}/edit',
    '/aws/cloudfront/distributions/{id}',
    '/aws/cloudfront/distributions/{id}/invalidations',
    '/aws/cloudfront/distributions/{id}/invalidations/create',
    '/aws/cloudfront/distributions/{id}/invalidations/{batch}',
  ]);
  expect(service).toEqual({ label: 'Amazon CloudFront', crumb: 'CloudFront' });
  const services = { cloudfront: service };
  expect(
    registryFaults([{ folder: 'cloudfront', screens: SCREENS }], (folder) => Object.hasOwn(services, folder)),
  ).toEqual([]);
});

it.each([
  [CREATE_DISTRIBUTION_PATH, CreateDistributionPage],
  [createInvalidationPath('dist/one'), CreateInvalidationPage],
])('selects the literal create screen at %s ahead of the dynamic ID', (path, Page) => {
  expect(areaPage(path)).toMatchObject({ kind: 'screen', screen: { Page } });
});
