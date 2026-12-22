import Alert from '@cloudscape-design/components/alert';

import { reportedServiceCode, type RequestFailure } from '../../../../../../lib/aws/request';
import type { AreaConnection } from '../../../components/emulator-line';
import { actionFailureItem, CodeAndMessage, ReadFailure, readFailureState } from '../../../components/failure-states';

export function SigningReadFailure({
  connection,
  failure,
  onRetry,
}: {
  connection: AreaConnection;
  failure: RequestFailure;
  onRetry: () => void;
}) {
  const state = readFailureState(failure, connection, 'signing configuration');
  if (failure.kind === 'not-implemented') {
    return (
      <Alert type="info" header={state.first}>
        {state.detail}
      </Alert>
    );
  }
  const guidance =
    failure.kind === 'engine-did-not-answer'
      ? 'Check that the EmuForge engine is running.'
      : failure.kind === 'emulator-did-not-answer'
        ? 'Check that the emulator is running and reachable from the engine.'
        : undefined;
  return (
    <ReadFailure
      state={{
        ...state,
        detail:
          guidance === undefined ? (
            state.detail
          ) : (
            <>
              {state.detail} {guidance}
            </>
          ),
      }}
      onRetry={onRetry}
    />
  );
}

export function SigningActionFailure({
  failure,
  action,
  endpoint,
}: {
  failure: RequestFailure;
  action: 'save' | 'delete';
  endpoint: string | undefined;
}) {
  const item = actionFailureItem(failure, failure.operation, endpoint);
  const heading = `Could not ${action} signing configuration.`;
  const code = reportedServiceCode(failure);
  return (
    <Alert type={item.type} header={failure.kind === 'not-implemented' ? item.header : heading}>
      {failure.kind === 'access-denied' && code !== undefined ? (
        <CodeAndMessage code={code} message={failure.message} />
      ) : (
        <>
          {failure.kind !== 'not-implemented' && failure.kind !== 'other' && <div>{item.header}</div>}
          {item.content}
        </>
      )}
    </Alert>
  );
}
