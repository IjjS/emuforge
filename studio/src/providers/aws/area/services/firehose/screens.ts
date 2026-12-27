import type { ScreenNavigation, ServiceScreen } from '../../screens';
import { FIREHOSE_PATH, STREAMS_PATH, STREAMS_TITLE } from './entries';
import { DeliveryStreamsPage } from './pages/list/list-page';

const navigation: ScreenNavigation = {
  header: { text: 'Data Firehose', href: FIREHOSE_PATH },
  activeHref: STREAMS_PATH,
};

export const SCREENS: readonly ServiceScreen[] = [
  {
    paths: [STREAMS_PATH],
    title: STREAMS_TITLE,
    crumbs: [{ text: STREAMS_TITLE }],
    navigation,
    Page: DeliveryStreamsPage,
  },
];
