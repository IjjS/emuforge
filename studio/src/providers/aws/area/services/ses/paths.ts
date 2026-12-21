import { nameFromSegment, nameSegment } from '../../components/name-segment';

export const SES_PATH = '/aws/ses';
export const IDENTITIES_PATH = `${SES_PATH}/email-identities`;
export const CREATE_IDENTITY_PATH = `${IDENTITIES_PATH}/create`;
const IDENTITY_PREFIX = `${IDENTITIES_PATH}/view`;
export const IDENTITY_PATH = `${IDENTITY_PREFIX}/{name}`;

export function identityPath(name: string): string {
  // The inner marker keeps stored names distinct from the name helper's escape sequences.
  return `${IDENTITY_PREFIX}/n-${nameSegment(`v${name}`)}`;
}

/** The area has already decoded the path parameter once. */
export function identityNameFromParam(param: string | undefined): string | undefined {
  if (param?.startsWith('n-') !== true) return undefined;
  const value = nameFromSegment(param.slice(2));
  return value.startsWith('v') && value.length > 1 ? value.slice(1) : undefined;
}
