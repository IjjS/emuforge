import Box from '@cloudscape-design/components/box';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';

import { ChoiceMultiselect, type ChoiceMultiselectProps } from '../../../components/choice-multiselect';
import { ChoiceSelect, type ChoiceSelectProps } from '../../../components/choice-select';
import type { AreaConnection } from '../../../components/emulator-line';
import { readFailureState } from '../../../components/failure-states';
import { unavailableReason, useUnavailableChoices, type UnavailableRead } from './ec2-read-unavailable';

// The area's two choice fields for EC2's forms: the same props and behavior, but for a source the emulator answers with
// 501. The field then keeps its value, its fixed first choice and the choices already read, offers no Retry, sends
// nothing when it is opened again, and says why under itself, where it stays once the list is closed.

function UnavailableChoices({
  failure,
  connection,
  things,
}: {
  failure: UnavailableRead | undefined;
  connection: AreaConnection;
  things: string;
}) {
  const state = failure === undefined ? undefined : readFailureState(failure, connection, things);
  return (
    // Always there, so what appears in it is announced.
    <div aria-live="polite">
      {state !== undefined && (
        <Box padding={{ top: 'xxs' }}>
          <SpaceBetween size="xxs">
            <StatusIndicator type={state.type}>{state.first}</StatusIndicator>
            <Box variant="small">{state.detail}</Box>
          </SpaceBetween>
        </Box>
      )}
    </div>
  );
}

/** `ChoiceSelect`, unavailable once its read is answered with 501. */
export function Ec2ReadSelect<T>(props: ChoiceSelectProps<T>) {
  const { connection, things } = props;
  const { source, failure } = useUnavailableChoices(props.source, connection);
  return (
    <div>
      <ChoiceSelect {...props} source={source} none={failure === undefined ? props.none : unavailableReason(failure)} />
      <UnavailableChoices failure={failure} connection={connection} things={things} />
    </div>
  );
}

/** `ChoiceMultiselect`, unavailable once its read is answered with 501. */
export function Ec2ReadMultiselect<T>(props: ChoiceMultiselectProps<T>) {
  const { connection, things } = props;
  const { source, failure } = useUnavailableChoices(props.source, connection);
  return (
    <div>
      <ChoiceMultiselect
        {...props}
        source={source}
        none={failure === undefined ? props.none : unavailableReason(failure)}
      />
      <UnavailableChoices failure={failure} connection={connection} things={things} />
    </div>
  );
}
