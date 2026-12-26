import { EC2_PATH } from './format';

export const IMAGES_PATH = `${EC2_PATH}/images`;
export const REGISTER_IMAGE_PATH = `${IMAGES_PATH}/register`;
export const CREATE_IMAGE_PATH = `${IMAGES_PATH}/create`;

/** The parameter of the list's address that names its scope, and its value for the account's own images. */
export const OWNER_PARAMETER = 'owner';
export const OWN_IMAGES = 'self';
export const MY_IMAGES_PATH = `${IMAGES_PATH}?${OWNER_PARAMETER}=${OWN_IMAGES}`;

export const IMAGES_TITLE = 'Images (AMIs)';
export const REGISTER_IMAGE_TITLE = 'Register image';
export const CREATE_IMAGE_TITLE = 'Create image from an instance';

/** The notice's plural word. */
export const IMAGES_WORD = 'images';
