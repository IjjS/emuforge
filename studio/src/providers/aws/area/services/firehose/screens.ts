import type { ScreenNavigation, ServiceScreen } from '../../screens';
import { FIREHOSE_PATH, STREAMS_PATH, STREAMS_TITLE } from './entries';
import { CreateStreamPage } from './pages/create/create-page';
import { EditDestinationPage } from './pages/edit/edit-page';
import { DeliveryStreamsPage } from './pages/list/list-page';
import { StreamPage } from './pages/stream-page';
import {
  CREATE_STREAM_PATH,
  CREATE_STREAM_TITLE,
  EDIT_DESTINATION_PATH,
  EDIT_DESTINATION_TITLE,
  STREAM_PATH,
  streamNameFrom,
  streamPath,
} from './paths';

const navigation: ScreenNavigation = {
  header: { text: 'Data Firehose', href: FIREHOSE_PATH },
  activeHref: STREAMS_PATH,
};
const streamsCrumb = { text: STREAMS_TITLE, href: STREAMS_PATH };

export const SCREENS: readonly ServiceScreen[] = [
  {
    paths: [STREAMS_PATH],
    title: STREAMS_TITLE,
    crumbs: [{ text: STREAMS_TITLE }],
    navigation,
    Page: DeliveryStreamsPage,
  },
  {
    paths: [CREATE_STREAM_PATH],
    title: CREATE_STREAM_TITLE,
    crumbs: [streamsCrumb, { text: CREATE_STREAM_TITLE }],
    navigation,
    Page: CreateStreamPage,
  },
  {
    paths: [STREAM_PATH],
    title: streamNameFrom,
    crumbs: (params) => [streamsCrumb, { text: streamNameFrom(params) }],
    navigation,
    Page: StreamPage,
  },
  {
    paths: [EDIT_DESTINATION_PATH],
    title: (params) => `${EDIT_DESTINATION_TITLE} ${streamNameFrom(params)}`,
    crumbs: (params) => {
      const name = streamNameFrom(params);
      return [streamsCrumb, { text: name, href: streamPath(name) }, { text: EDIT_DESTINATION_TITLE }];
    },
    navigation,
    Page: EditDestinationPage,
  },
];
