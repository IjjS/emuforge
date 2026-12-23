import Alert from '@cloudscape-design/components/alert';
import Button from '@cloudscape-design/components/button';
import SpaceBetween from '@cloudscape-design/components/space-between';

import {
  reportedNotImplementedMessage,
  reportedServiceCode,
  type RequestFailure,
} from '../../../../../../lib/aws/request';
import { DialogRefusal } from '../../../components/dialog-refusal';
import { actionFailureItem, Code } from '../../../components/failure-states';

interface AsyncInvocationFailureProps {
  failure: RequestFailure;
  endpoint: string | undefined;
  onRetry?: () => void;
  occurrence?: object;
}

export function AsyncInvocationFailure({ failure, endpoint, onRetry, occurrence }: AsyncInvocationFailureProps) {
  const summary = actionFailureItem(failure, failure.operation, endpoint);
  const unavailable = failure.kind === 'not-implemented';
  const code = failure.kind === 'other' ? undefined : reportedServiceCode(failure);
  const message = unavailable ? reportedNotImplementedMessage(failure) : undefined;
  const recovery =
    failure.kind === 'engine-did-not-answer'
      ? 'Check that the EmuForge engine is running, then retry.'
      : failure.kind === 'emulator-did-not-answer'
        ? 'Check that the emulator is running and connected to the engine, then retry.'
        : undefined;
  const readFailed = onRetry !== undefined && !unavailable;

  const alert = (
    <Alert
      type={summary.type}
      header={readFailed ? 'Could not load asynchronous invocation settings.' : summary.header}
      action={
        onRetry && (
          <Button ariaLabel="Retry asynchronous invocation settings" disabled={unavailable} onClick={onRetry}>
            Retry
          </Button>
        )
      }
    >
      <SpaceBetween size="xxs">
        {readFailed && <div>{summary.header}</div>}
        <div>
          {recovery !== undefined && (
            <>
              <Code>{failure.operation}</Code> failed.{' '}
            </>
          )}
          {code !== undefined && (
            <>
              <Code>{code}</Code>.{' '}
            </>
          )}
          {summary.content}
          {message !== undefined && <> {message}</>}
        </div>
        {recovery}
      </SpaceBetween>
    </Alert>
  );

  return occurrence === undefined ? (
    <div role="alert">{alert}</div>
  ) : (
    <DialogRefusal occurrence={occurrence}>{alert}</DialogRefusal>
  );
}
