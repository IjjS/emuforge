import type { ServiceScreen } from '../../../screens';
import { ConsumerPage } from '../pages/consumer-page';
import { CONSUMER_PATH, consumerAddress, STREAMS_PATH, streamPath } from '../paths';
import { NAVIGATION } from './streams';

function title(_params: Record<string, string>, query: URLSearchParams) {
  return consumerAddress(query).name || 'Consumer';
}

export const CONSUMER_SCREENS: readonly ServiceScreen[] = [
  {
    paths: [CONSUMER_PATH],
    title,
    crumbs: (params, query) => {
      const { stream } = consumerAddress(query);
      return [
        { text: 'Streams', href: STREAMS_PATH },
        ...(stream === '' ? [] : [{ text: stream, href: streamPath(stream) }]),
        { text: title(params, query) },
      ];
    },
    navigation: NAVIGATION,
    Page: ConsumerPage,
  },
];
