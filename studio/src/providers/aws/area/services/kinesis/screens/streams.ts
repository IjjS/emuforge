import type { ScreenNavigation, ServiceScreen } from '../../../screens';
import { StreamsPage } from '../pages/streams-page';
import { KINESIS_PATH, STREAMS_PATH } from '../paths';

export const NAVIGATION: ScreenNavigation = {
  header: { text: 'Kinesis', href: KINESIS_PATH },
  activeHref: STREAMS_PATH,
};

export const STREAMS_SCREENS: readonly ServiceScreen[] = [
  {
    paths: [STREAMS_PATH],
    title: 'Streams',
    crumbs: [{ text: 'Streams' }],
    navigation: NAVIGATION,
    Page: StreamsPage,
  },
];
