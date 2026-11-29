import { expect, it } from 'vitest';

import { SERVICES } from '../../../services';
import service from './service.json';

it('gives the label "Amazon Cognito Identity Provider" and the crumb "Cognito"', () => {
  expect(service).toEqual({ label: 'Amazon Cognito Identity Provider', crumb: 'Cognito' });
  expect(SERVICES).toContainEqual({
    label: 'Amazon Cognito Identity Provider',
    crumb: 'Cognito',
    route: '/cognito',
    hasScreen: true,
  });
});
