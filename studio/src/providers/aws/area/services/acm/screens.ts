import type { ScreenNavigation, ServiceScreen } from '../../screens';
import { CreateAcmeEndpointPage } from './acme/endpoints/create';
import { AcmeEndpointPage } from './acme/endpoints/detail';
import { AcmeEndpointsPage } from './acme/endpoints/list';
import { CertificatePage } from './certificates/detail/detail';
import { CertificatesPage } from './certificates/inventory/list';
import { ImportCertificatePage } from './certificates/obtain/import';
import { ReimportCertificatePage } from './certificates/obtain/reimport';
import { RequestCertificatePage } from './certificates/obtain/request';
import {
  ACM_PATH,
  ACME_ENDPOINT_PATH,
  ACME_ENDPOINTS_PATH,
  ACME_ENDPOINTS_TITLE,
  acmeEndpointId,
  CERTIFICATE_PATH,
  certificateId,
  certificatePath,
  CERTIFICATES_PATH,
  CERTIFICATES_TITLE,
  CREATE_ACME_ENDPOINT_PATH,
  CREATE_ACME_ENDPOINT_TITLE,
  IMPORT_CERTIFICATE_PATH,
  IMPORT_CERTIFICATE_TITLE,
  REIMPORT_CERTIFICATE_PATH,
  REIMPORT_CERTIFICATE_TITLE,
  REQUEST_CERTIFICATE_PATH,
  REQUEST_CERTIFICATE_TITLE,
} from './paths';

const certificateNavigation: ScreenNavigation = {
  header: { text: 'ACM', href: ACM_PATH },
  activeHref: CERTIFICATES_PATH,
};
const endpointNavigation: ScreenNavigation = { ...certificateNavigation, activeHref: ACME_ENDPOINTS_PATH };

export const SCREENS: readonly ServiceScreen[] = [
  {
    paths: [CERTIFICATES_PATH],
    title: CERTIFICATES_TITLE,
    crumbs: [{ text: CERTIFICATES_TITLE }],
    navigation: certificateNavigation,
    Page: CertificatesPage,
  },
  {
    paths: [REQUEST_CERTIFICATE_PATH],
    title: REQUEST_CERTIFICATE_TITLE,
    crumbs: [{ text: CERTIFICATES_TITLE, href: CERTIFICATES_PATH }, { text: REQUEST_CERTIFICATE_TITLE }],
    navigation: certificateNavigation,
    Page: RequestCertificatePage,
  },
  {
    paths: [IMPORT_CERTIFICATE_PATH],
    title: IMPORT_CERTIFICATE_TITLE,
    crumbs: [{ text: CERTIFICATES_TITLE, href: CERTIFICATES_PATH }, { text: IMPORT_CERTIFICATE_TITLE }],
    navigation: certificateNavigation,
    Page: ImportCertificatePage,
  },
  {
    paths: [CERTIFICATE_PATH],
    title: ({ arn = '' }) => certificateId(arn),
    crumbs: ({ arn = '' }) => [{ text: CERTIFICATES_TITLE, href: CERTIFICATES_PATH }, { text: certificateId(arn) }],
    navigation: certificateNavigation,
    Page: CertificatePage,
  },
  {
    paths: [REIMPORT_CERTIFICATE_PATH],
    title: ({ arn = '' }) => `${REIMPORT_CERTIFICATE_TITLE} ${certificateId(arn)}`,
    crumbs: ({ arn = '' }) => [
      { text: CERTIFICATES_TITLE, href: CERTIFICATES_PATH },
      { text: certificateId(arn), href: certificatePath(arn) },
      { text: REIMPORT_CERTIFICATE_TITLE },
    ],
    navigation: certificateNavigation,
    Page: ReimportCertificatePage,
  },
  {
    paths: [ACME_ENDPOINTS_PATH],
    title: ACME_ENDPOINTS_TITLE,
    crumbs: [{ text: ACME_ENDPOINTS_TITLE }],
    navigation: endpointNavigation,
    Page: AcmeEndpointsPage,
  },
  {
    paths: [CREATE_ACME_ENDPOINT_PATH],
    title: CREATE_ACME_ENDPOINT_TITLE,
    crumbs: [{ text: ACME_ENDPOINTS_TITLE, href: ACME_ENDPOINTS_PATH }, { text: CREATE_ACME_ENDPOINT_TITLE }],
    navigation: endpointNavigation,
    Page: CreateAcmeEndpointPage,
  },
  {
    paths: [ACME_ENDPOINT_PATH],
    title: ({ arn = '' }) => acmeEndpointId(arn),
    crumbs: ({ arn = '' }) => [
      { text: ACME_ENDPOINTS_TITLE, href: ACME_ENDPOINTS_PATH },
      { text: acmeEndpointId(arn) },
    ],
    navigation: endpointNavigation,
    Page: AcmeEndpointPage,
  },
];
