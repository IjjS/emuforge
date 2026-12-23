import Alert from '@cloudscape-design/components/alert';
import StatusIndicator from '@cloudscape-design/components/status-indicator';

import { refusalMessage, reportedServiceCode, type RequestFailure } from '../../../../../../lib/aws/request';
import type { AreaConnection } from '../../../components/emulator-line';
import { DialogRefusal } from '../../../components/dialog-refusal';
import { actionFailureItem, CodeAndMessage, ReadFailure, readFailureState } from '../../../components/failure-states';
import { PUT_REPLICATION } from '../registry-replication-api';

interface ReplicationReadFeedbackProps {
  connection: AreaConnection;
  failure: RequestFailure | undefined;
  onRetry: () => void;
}

export function ReplicationReadFeedback({ connection, failure, onRetry }: ReplicationReadFeedbackProps) {
  if (failure === undefined) return <StatusIndicator type="loading">Loading replication…</StatusIndicator>;

  const state = readFailureState(failure, connection, 'replication configuration');
  if (failure.kind === 'not-implemented') {
    return (
      <Alert type="info" header={state.first}>
        {state.detail}
      </Alert>
    );
  }
  if (failure.kind === 'emulator-did-not-answer') {
    state.detail = <>{state.detail} Check the emulator in Connection status.</>;
    state.recovery = true;
  } else if (failure.kind === 'engine-did-not-answer') {
    state.detail = <>{state.detail} Check the engine connection, then retry.</>;
  }
  return <ReadFailure state={state} onRetry={onRetry} />;
}

export function ReplicationWriteFailure({
  refusal,
  connection,
}: {
  refusal: { failure: RequestFailure };
  connection: AreaConnection;
}) {
  const { failure } = refusal;
  const feedback = actionFailureItem(failure, PUT_REPLICATION, connection.engineOrigin);
  let content = feedback.content;
  switch (failure.kind) {
    case 'access-denied':
      content = (
        <CodeAndMessage code={reportedServiceCode(failure) ?? 'AccessDenied'} message={refusalMessage(failure)} />
      );
      break;
    case 'engine-did-not-answer':
      content = <>{feedback.header}. Check the engine connection, then retry.</>;
      break;
    case 'emulator-did-not-answer':
      content = <>{content} Check the emulator in Connection status.</>;
      break;
  }
  return (
    <DialogRefusal occurrence={refusal}>
      <Alert
        type={feedback.type}
        header={failure.kind === 'not-implemented' ? feedback.header : 'Could not save replication.'}
      >
        {content}
      </Alert>
    </DialogRefusal>
  );
}
