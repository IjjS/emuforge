import type { ServiceScreen } from '../../../screens';
import { RegisterConsumerPage } from '../pages/register-consumer-page';
import { consumerAddress, REGISTER_CONSUMER_PATH, STREAMS_PATH, streamPath } from '../paths';
import { NAVIGATION } from './streams';

const TITLE = 'Register consumer';

export const REGISTER_CONSUMER_SCREENS: readonly ServiceScreen[] = [
  {
    paths: [REGISTER_CONSUMER_PATH],
    title: TITLE,
    crumbs: (_params, query) => {
      const { stream } = consumerAddress(query);
      return [
        { text: 'Streams', href: STREAMS_PATH },
        ...(stream === '' ? [] : [{ text: stream, href: streamPath(stream) }]),
        { text: TITLE },
      ];
    },
    navigation: NAVIGATION,
    Page: RegisterConsumerPage,
  },
];
