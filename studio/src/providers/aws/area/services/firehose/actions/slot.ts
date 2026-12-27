import type { AreaConnection } from '../../../components/emulator-line';
import type { StreamDescription } from '../requests/streams';

/** What the stream's page gives its actions and its tags. */
export interface StreamSlotProps {
  connection: AreaConnection;
  name: string;
  /** The current description. While there is none, what is open stays open and nothing can be sent. */
  stream: StreamDescription | undefined;
  /** Grows with each Refresh of the page. */
  refreshes: number;
  /** Tells the page that a write which changes the description was accepted. */
  onAccepted: () => void;
}

export const NOT_LOADED = 'The delivery stream is not loaded.';
