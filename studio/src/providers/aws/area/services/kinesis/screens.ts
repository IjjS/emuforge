import type { ServiceScreen } from '../../screens';
import { CONSUMER_SCREENS } from './screens/consumer';
import { CREATE_SCREENS } from './screens/create';
import { REGISTER_CONSUMER_SCREENS } from './screens/register-consumer';
import { STREAM_SCREENS } from './screens/stream';
import { STREAMS_SCREENS } from './screens/streams';

export { NAVIGATION } from './screens/streams';

export const SCREENS: readonly ServiceScreen[] = [
  ...STREAMS_SCREENS,
  ...CREATE_SCREENS,
  ...STREAM_SCREENS,
  ...CONSUMER_SCREENS,
  ...REGISTER_CONSUMER_SCREENS,
];
