import type { ScreenNavigation, ServiceScreen } from '../../screens';
import {
  CREATE_IMAGE_PATH,
  CREATE_IMAGE_TITLE,
  IMAGES_PATH,
  IMAGES_TITLE,
  REGISTER_IMAGE_PATH,
  REGISTER_IMAGE_TITLE,
} from './image-format';
import { INSTANCES_NAVIGATION } from './navigation';
import { CreateImagePage } from './pages/create-image-page';
import { ImageListPage } from './pages/image-list-page';
import { RegisterImagePage } from './pages/register-image-page';

const IMAGES_NAVIGATION: ScreenNavigation = { header: INSTANCES_NAVIGATION.header, activeHref: IMAGES_PATH };

export const imageScreens: readonly ServiceScreen[] = [
  {
    paths: [IMAGES_PATH],
    title: IMAGES_TITLE,
    crumbs: [{ text: IMAGES_TITLE }],
    navigation: IMAGES_NAVIGATION,
    Page: ImageListPage,
  },
  {
    paths: [REGISTER_IMAGE_PATH],
    title: REGISTER_IMAGE_TITLE,
    crumbs: [{ text: IMAGES_TITLE, href: IMAGES_PATH }, { text: REGISTER_IMAGE_TITLE }],
    navigation: IMAGES_NAVIGATION,
    Page: RegisterImagePage,
  },
  {
    paths: [CREATE_IMAGE_PATH],
    title: CREATE_IMAGE_TITLE,
    crumbs: [{ text: IMAGES_TITLE, href: IMAGES_PATH }, { text: CREATE_IMAGE_TITLE }],
    navigation: IMAGES_NAVIGATION,
    Page: CreateImagePage,
  },
];
