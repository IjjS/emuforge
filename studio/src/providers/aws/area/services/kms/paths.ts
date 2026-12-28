import { AWS_PATH } from '../../../identity';
import { fillPattern } from '../../screen-paths';

export const KEYS_PATH = `${AWS_PATH}/kms`;
export const KEY_LIST_PATH = `${KEYS_PATH}/keys`;
export const KEY_PATH = `${KEY_LIST_PATH}/{keyid}`;
export const KEYS_TITLE = 'Customer managed keys';

/** The query parameter that carries a KMS screen's signing Region. An address without it means the default Region. */
export const REGION_PARAMETER = 'region';

/** `path` in `region`, or `path` alone for the default Region of an address that names none. */
export function regionalPath(path: string, region: string | undefined): string {
  return region === undefined ? path : `${path}?${new URLSearchParams({ [REGION_PARAMETER]: region }).toString()}`;
}

/**
 * `path` with the Region values of the address `query` as they are, so a value the page has not accepted is corrected
 * on the next page too and never becomes the default Region.
 */
export function samePlacePath(path: string, query: URLSearchParams): string {
  const regions = new URLSearchParams(query.getAll(REGION_PARAMETER).map((region) => [REGION_PARAMETER, region]));
  return regions.size === 0 ? path : `${path}?${regions.toString()}`;
}

export function keyPath(keyId: string, region?: string): string {
  return regionalPath(fillPattern(KEY_PATH, { keyid: keyId }), region);
}
