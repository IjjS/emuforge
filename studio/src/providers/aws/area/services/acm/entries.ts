import type { EntryGroup } from '../../entries';
import { ACME_ENDPOINTS_PATH, ACME_ENDPOINTS_TITLE, CERTIFICATES_PATH, CERTIFICATES_TITLE } from './paths';

export const INTRODUCTION =
  'Request or import certificates, inspect their validation status and manage ACME endpoints.';

export const ENTRIES: readonly EntryGroup[] = [
  {
    entries: [
      { label: CERTIFICATES_TITLE, path: CERTIFICATES_PATH, listedBy: 'ListCertificates' },
      { label: ACME_ENDPOINTS_TITLE, path: ACME_ENDPOINTS_PATH, listedBy: 'ListAcmeEndpoints' },
    ],
  },
];
