import type { ServiceScreen, ScreenParams } from '../../../screens';
import { StreamPage } from '../pages/stream-page';
import { STREAM_PATH, STREAMS_PATH, streamName } from '../paths';
import { NAVIGATION } from './streams';

function title(_params: ScreenParams, query: URLSearchParams): string {
  return streamName(query) || 'Stream';
}

export const STREAM_SCREENS: readonly ServiceScreen[] = [
  {
    paths: [STREAM_PATH],
    title,
    crumbs: (params, query) => [{ text: 'Streams', href: STREAMS_PATH }, { text: title(params, query) }],
    navigation: NAVIGATION,
    Page: StreamPage,
  },
];
