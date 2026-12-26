import Box from '@cloudscape-design/components/box';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import type { AreaConnection } from '../../../components/emulator-line';
import { readFailureState } from '../../../components/failure-states';

interface AddressReadFailureProps {
  failure: RequestFailure;
  connection: AreaConnection;
  /** What could not be read, after "The". */
  thing: string;
}

/** Why the read that follows a change failed, as sentences of the change's own result. */
export function AddressReadFailure({ failure, connection, thing }: AddressReadFailureProps) {
  const state = readFailureState(failure, connection, thing);
  return (
    <Box variant="span" color="inherit" nativeAttributes={{ style: { overflowWrap: 'anywhere' } }}>
      {`The ${thing} could not be read. `}
      {/* The state of any other answer while connected, and the detail of a lost connection, only repeat that sentence. */}
      {(state.recovery || failure.kind !== 'other') && <>{state.first}. </>}
      {!state.recovery && state.detail}
    </Box>
  );
}
