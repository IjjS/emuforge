import type { EntryGroup } from '../../entries';
import {
  ACME_BINDINGS_PATH,
  ACME_BINDINGS_TITLE,
  ACME_ENDPOINTS_PATH,
  ACME_ENDPOINTS_TITLE,
  ACME_VALIDATIONS_PATH,
  ACME_VALIDATIONS_TITLE,
  CERTIFICATES_PATH,
  CERTIFICATES_TITLE,
} from './paths';

export const INTRODUCTION =
  'Request or import certificates, inspect their validation status and manage ACME endpoints.';

export const ENTRIES: readonly EntryGroup[] = [
  {
    entries: [
      { label: CERTIFICATES_TITLE, path: CERTIFICATES_PATH, listedBy: 'ListCertificates' },
      { label: ACME_ENDPOINTS_TITLE, path: ACME_ENDPOINTS_PATH, listedBy: 'ListAcmeEndpoints' },
      {
        label: ACME_VALIDATIONS_TITLE,
        path: ACME_VALIDATIONS_PATH,
        listedBy: 'ListAcmeDomainValidations',
        listedInside: ACME_ENDPOINTS_PATH,
      },
      {
        label: ACME_BINDINGS_TITLE,
        path: ACME_BINDINGS_PATH,
        listedBy: 'ListAcmeExternalAccountBindings',
        listedInside: ACME_ENDPOINTS_PATH,
      },
    ],
  },
];
