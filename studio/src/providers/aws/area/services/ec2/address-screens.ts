import type { ScreenNavigation, ServiceScreen } from '../../screens';
import { ADDRESSES_PATH, ADDRESSES_TITLE, ALLOCATE_ADDRESS_PATH, ALLOCATE_ADDRESS_TITLE } from './address-format';
import { EC2_PATH } from './format';
import { AddressListPage } from './pages/address-list-page';
import { AllocateAddressPage } from './pages/allocate-address-page';

const ADDRESSES_NAVIGATION: ScreenNavigation = {
  header: { text: 'EC2', href: EC2_PATH },
  activeHref: ADDRESSES_PATH,
};

/** EC2's Elastic IP screens (issue 560). */
export const addressScreens: readonly ServiceScreen[] = [
  {
    paths: [ADDRESSES_PATH],
    title: ADDRESSES_TITLE,
    crumbs: [{ text: ADDRESSES_TITLE }],
    navigation: ADDRESSES_NAVIGATION,
    Page: AddressListPage,
  },
  {
    paths: [ALLOCATE_ADDRESS_PATH],
    title: ALLOCATE_ADDRESS_TITLE,
    crumbs: [{ text: ADDRESSES_TITLE, href: ADDRESSES_PATH }, { text: ALLOCATE_ADDRESS_TITLE }],
    navigation: ADDRESSES_NAVIGATION,
    Page: AllocateAddressPage,
  },
];
