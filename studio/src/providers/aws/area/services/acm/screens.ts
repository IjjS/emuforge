import type { ScreenNavigation, ServiceScreen } from '../../screens';
import { CertificatePage } from './certificates/detail/detail';
import { CertificatesPage } from './certificates/inventory/list';
import { ACM_PATH, CERTIFICATE_PATH, certificateId, CERTIFICATES_PATH, CERTIFICATES_TITLE } from './paths';

const certificateNavigation: ScreenNavigation = {
  header: { text: 'ACM', href: ACM_PATH },
  activeHref: CERTIFICATES_PATH,
};

export const SCREENS: readonly ServiceScreen[] = [
  {
    paths: [CERTIFICATES_PATH],
    title: CERTIFICATES_TITLE,
    crumbs: [{ text: CERTIFICATES_TITLE }],
    navigation: certificateNavigation,
    Page: CertificatesPage,
  },
  {
    paths: [CERTIFICATE_PATH],
    title: ({ arn = '' }) => certificateId(arn),
    crumbs: ({ arn = '' }) => [{ text: CERTIFICATES_TITLE, href: CERTIFICATES_PATH }, { text: certificateId(arn) }],
    navigation: certificateNavigation,
    Page: CertificatePage,
  },
];
