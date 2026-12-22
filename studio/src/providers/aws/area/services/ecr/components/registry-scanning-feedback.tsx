import Alert from '@cloudscape-design/components/alert';
import StatusIndicator from '@cloudscape-design/components/status-indicator';

import { reportedServiceCode, type RequestFailure } from '../../../../../../lib/aws/request';
import type { AreaConnection } from '../../../components/emulator-line';
import { actionFailureItem, CodeAndMessage, ReadFailure, readFailureState } from '../../../components/failure-states';
import { PUT_REGISTRY_SCANNING } from '../registry-scanning-api';

export function ScanningReadStatus({
  connection,
  failure,
  onRetry,
}: {
  connection: AreaConnection;
  failure: RequestFailure | undefined;
  onRetry: () => void;
}) {
  if (failure === undefined) return <StatusIndicator type="loading">Loading registry scanning…</StatusIndicator>;

  const state = readFailureState(failure, connection, 'registry scanning configuration');
  if (failure.kind === 'not-implemented') {
    return (
      <Alert type="info" header={state.first}>
        {state.detail}
      </Alert>
    );
  }

  if (failure.kind === 'engine-did-not-answer' || failure.kind === 'emulator-did-not-answer') {
    const engine = failure.kind === 'engine-did-not-answer';
    return (
      <ReadFailure
        state={{
          ...state,
          detail: (
            <>
              {state.detail} {engine ? 'Check the engine connection.' : 'Check the emulator.'}
            </>
          ),
          recovery: true,
        }}
        onRetry={onRetry}
      />
    );
  }

  return <ReadFailure state={state} onRetry={onRetry} />;
}

export function ScanningSaveFailure({ failure, connection }: { failure: RequestFailure; connection: AreaConnection }) {
  const feedback = actionFailureItem(failure, PUT_REGISTRY_SCANNING, connection.engineOrigin);
  const code = reportedServiceCode(failure);
  if (failure.kind === 'not-implemented') {
    return (
      <Alert type={feedback.type} header={feedback.header}>
        {feedback.content}
      </Alert>
    );
  }
  return (
    <Alert type="error" header="Could not save registry scanning.">
      {failure.kind === 'access-denied' && code !== undefined ? (
        <CodeAndMessage code={code} message={failure.message} />
      ) : (
        <>
          {failure.kind !== 'other' && feedback.header} {feedback.content}
        </>
      )}
      {failure.kind === 'engine-did-not-answer' && ' Check the engine connection.'}
      {failure.kind === 'emulator-did-not-answer' && ' Check the emulator in Connection status.'}
    </Alert>
  );
}
