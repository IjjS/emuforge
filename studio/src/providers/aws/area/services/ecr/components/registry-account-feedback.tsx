import Alert from '@cloudscape-design/components/alert';
import StatusIndicator from '@cloudscape-design/components/status-indicator';

import { reportedServiceCode, type RequestFailure } from '../../../../../../lib/aws/request';
import type { AreaConnection } from '../../../components/emulator-line';
import { DialogRefusal } from '../../../components/dialog-refusal';
import { actionFailureItem, CodeAndMessage, ReadFailure, readFailureState } from '../../../components/failure-states';

function recovery(failure: RequestFailure) {
  if (failure.kind === 'engine-did-not-answer') return 'Check the engine.';
  if (failure.kind === 'emulator-did-not-answer') return 'Check the emulator.';
}

interface AccountReadFeedbackProps {
  subject: string;
  loading: boolean;
  failure: RequestFailure | undefined;
  connection: AreaConnection;
  onRetry: () => void;
}

export function AccountReadFeedback({ subject, loading, failure, connection, onRetry }: AccountReadFeedbackProps) {
  const thing = subject.toLowerCase();
  if (loading) return <StatusIndicator type="loading">Loading {thing}…</StatusIndicator>;
  if (failure === undefined) return null;

  const state = readFailureState(failure, connection, thing);
  if (failure.kind === 'not-implemented') {
    return (
      <Alert type="info" header={state.first}>
        {state.detail}
      </Alert>
    );
  }

  return (
    <ReadFailure
      state={{
        ...state,
        detail: (
          <>
            {state.detail} {recovery(failure)}
          </>
        ),
      }}
      onRetry={onRetry}
    />
  );
}

export function AccountWriteFeedback({
  refusal,
  subject,
  endpoint,
}: {
  refusal: { failure: RequestFailure };
  subject: string;
  endpoint: string | undefined;
}) {
  const { failure } = refusal;
  const item = actionFailureItem(failure, failure.operation, endpoint);
  const denialCode = failure.kind === 'access-denied' ? reportedServiceCode(failure) : undefined;
  return (
    <DialogRefusal occurrence={refusal}>
      <Alert
        type={item.type}
        header={failure.kind === 'not-implemented' ? item.header : `Could not save ${subject.toLowerCase()}.`}
      >
        {failure.kind === 'access-denied' && denialCode !== undefined ? (
          <CodeAndMessage code={denialCode} message={failure.message} />
        ) : (
          item.content
        )}
        {recovery(failure) && (
          <div>
            {item.header}. {recovery(failure)}
          </div>
        )}
      </Alert>
    </DialogRefusal>
  );
}
