import type { AreaConnection } from '../../../components/emulator-line';
import { readFailureState, type ReadFailureState } from '../../../components/failure-states';

/**
 * Why `thing` cannot be read while the frame reports a lost connection, or `undefined` while a read can run: before
 * the first answer and while connected. The volume pages send nothing during an outage, so no request says it.
 */
export function volumeOutage(connection: AreaConnection, thing: string): ReadFailureState | undefined {
  const { result } = connection;
  if (result === undefined || result.kind === 'connected') return undefined;
  // The state's words come from the connection while it is not connected, whatever the kind of the failure.
  return readFailureState({ kind: 'engine-did-not-answer', operation: '' }, connection, thing);
}
