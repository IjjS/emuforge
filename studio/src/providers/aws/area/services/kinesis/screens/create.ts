import type { ServiceScreen } from '../../../screens';
import { CreateStreamPage } from '../pages/create-stream-page';
import { CREATE_STREAM_PATH, STREAMS_PATH } from '../paths';
import { NAVIGATION } from './streams';

export const CREATE_SCREENS: readonly ServiceScreen[] = [
  {
    paths: [CREATE_STREAM_PATH],
    title: 'Create stream',
    crumbs: [{ text: 'Streams', href: STREAMS_PATH }, { text: 'Create stream' }],
    navigation: NAVIGATION,
    Page: CreateStreamPage,
  },
];
