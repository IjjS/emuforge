import type { EntryGroup } from '../../entries';
import { CERTIFICATES_PATH, CERTIFICATES_TITLE } from './paths';

export const INTRODUCTION =
  'Request or import certificates, inspect their validation status and manage ACME endpoints.';

export const ENTRIES: readonly EntryGroup[] = [
  { entries: [{ label: CERTIFICATES_TITLE, path: CERTIFICATES_PATH, listedBy: 'ListCertificates' }] },
];
