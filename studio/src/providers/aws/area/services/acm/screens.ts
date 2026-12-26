import type { ScreenNavigation, ServiceScreen } from '../../screens';
import { CreateAcmeBindingPage } from './acme/bindings/create';
import { AcmeBindingPage } from './acme/bindings/detail';
import { AcmeBindingsPage } from './acme/bindings/list';
import { CreateAcmeEndpointPage } from './acme/endpoints/create';
import { AcmeEndpointPage } from './acme/endpoints/detail';
import { AcmeEndpointsPage } from './acme/endpoints/list';
import { CreateAcmeValidationPage } from './acme/validations/create';
import { AcmeValidationPage } from './acme/validations/detail';
import { AcmeValidationsPage } from './acme/validations/list';
import { CertificatePage } from './certificates/detail/detail';
import { CertificatesPage } from './certificates/inventory/list';
import { ImportCertificatePage } from './certificates/obtain/import';
import { ReimportCertificatePage } from './certificates/obtain/reimport';
import { RequestCertificatePage } from './certificates/obtain/request';
import {
  ACM_PATH,
  ACME_BINDING_PATH,
  ACME_BINDINGS_PATH,
  ACME_BINDINGS_TITLE,
  ACME_ENDPOINT_PATH,
  ACME_ENDPOINTS_PATH,
  ACME_ENDPOINTS_TITLE,
  ACME_VALIDATION_PATH,
  ACME_VALIDATIONS_PATH,
  ACME_VALIDATIONS_TITLE,
  acmeBindingId,
  acmeEndpointId,
  acmeValidationId,
  CERTIFICATE_PATH,
  certificateId,
  certificatePath,
  CERTIFICATES_PATH,
  CERTIFICATES_TITLE,
  CREATE_ACME_BINDING_PATH,
  CREATE_ACME_BINDING_TITLE,
  CREATE_ACME_ENDPOINT_PATH,
  CREATE_ACME_ENDPOINT_TITLE,
  CREATE_ACME_VALIDATION_PATH,
  CREATE_ACME_VALIDATION_TITLE,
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
const validationNavigation: ScreenNavigation = { ...certificateNavigation, activeHref: ACME_VALIDATIONS_PATH };
const bindingNavigation: ScreenNavigation = { ...certificateNavigation, activeHref: ACME_BINDINGS_PATH };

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
  {
    paths: [ACME_VALIDATIONS_PATH],
    title: ACME_VALIDATIONS_TITLE,
    crumbs: [{ text: ACME_VALIDATIONS_TITLE }],
    navigation: validationNavigation,
    Page: AcmeValidationsPage,
  },
  {
    paths: [CREATE_ACME_VALIDATION_PATH],
    title: CREATE_ACME_VALIDATION_TITLE,
    crumbs: [{ text: ACME_VALIDATIONS_TITLE, href: ACME_VALIDATIONS_PATH }, { text: CREATE_ACME_VALIDATION_TITLE }],
    navigation: validationNavigation,
    Page: CreateAcmeValidationPage,
  },
  {
    paths: [ACME_VALIDATION_PATH],
    title: ({ arn = '' }) => acmeValidationId(arn),
    crumbs: ({ arn = '' }) => [
      { text: ACME_VALIDATIONS_TITLE, href: ACME_VALIDATIONS_PATH },
      { text: acmeValidationId(arn) },
    ],
    navigation: validationNavigation,
    Page: AcmeValidationPage,
  },
  {
    paths: [ACME_BINDINGS_PATH],
    title: ACME_BINDINGS_TITLE,
    crumbs: [{ text: ACME_BINDINGS_TITLE }],
    navigation: bindingNavigation,
    Page: AcmeBindingsPage,
  },
  {
    paths: [CREATE_ACME_BINDING_PATH],
    title: CREATE_ACME_BINDING_TITLE,
    crumbs: [{ text: ACME_BINDINGS_TITLE, href: ACME_BINDINGS_PATH }, { text: CREATE_ACME_BINDING_TITLE }],
    navigation: bindingNavigation,
    Page: CreateAcmeBindingPage,
  },
  {
    paths: [ACME_BINDING_PATH],
    title: ({ arn = '' }) => acmeBindingId(arn),
    crumbs: ({ arn = '' }) => [{ text: ACME_BINDINGS_TITLE, href: ACME_BINDINGS_PATH }, { text: acmeBindingId(arn) }],
    navigation: bindingNavigation,
    Page: AcmeBindingPage,
  },
];
