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

export const CONCURRENCY_UNAVAILABLE = 'Not implemented by the emulator';

interface ConcurrencyFailureProps {
  failure: RequestFailure;
  endpoint: string | undefined;
  onRetry?: () => void;
  occurrence?: object;
}

export function ConcurrencyFailure({ failure, endpoint, onRetry, occurrence }: ConcurrencyFailureProps) {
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

  const alert = (
    <Alert
      type={summary.type}
      header={onRetry === undefined || unavailable ? summary.header : 'Could not load reserved concurrency.'}
      action={
        onRetry !== undefined && (
          <Button ariaLabel="Retry reserved concurrency" disabled={unavailable} onClick={onRetry}>
            Retry
          </Button>
        )
      }
    >
      <SpaceBetween size="xxs">
        {onRetry !== undefined && !unavailable && <div>{summary.header}</div>}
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
