import { fillPattern } from '../../screen-paths';

export const CLOUDFRONT_PATH = '/aws/cloudfront';
export const DISTRIBUTIONS_PATH = `${CLOUDFRONT_PATH}/distributions`;
export const DISTRIBUTIONS_TITLE = 'Distributions';
export const CREATE_DISTRIBUTION_PATH = `${DISTRIBUTIONS_PATH}/create`;
export const DISTRIBUTION_PATH = `${DISTRIBUTIONS_PATH}/{id}`;
export const EDIT_DISTRIBUTION_PATH = `${DISTRIBUTION_PATH}/edit`;
export const INVALIDATIONS_PATH = `${DISTRIBUTION_PATH}/invalidations`;
export const CREATE_INVALIDATION_PATH = `${INVALIDATIONS_PATH}/create`;
export const INVALIDATION_PATH = `${INVALIDATIONS_PATH}/{batch}`;

export function distributionPath(id: string): string {
  return fillPattern(DISTRIBUTION_PATH, { id });
}

export function editDistributionPath(id: string): string {
  return fillPattern(EDIT_DISTRIBUTION_PATH, { id });
}

export function invalidationsPath(id: string): string {
  return fillPattern(INVALIDATIONS_PATH, { id });
}

export function createInvalidationPath(id: string): string {
  return fillPattern(CREATE_INVALIDATION_PATH, { id });
}

export function invalidationPath(id: string, batch: string): string {
  return fillPattern(INVALIDATION_PATH, { id, batch });
}
