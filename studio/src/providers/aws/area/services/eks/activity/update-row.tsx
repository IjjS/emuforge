import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Link from '@cloudscape-design/components/link';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import { Fragment, useRef } from 'react';

import { refusalMessage, type RequestFailure } from '../../../../../../lib/aws/request';
import type { AreaConnection } from '../../../components/emulator-line';
import { CodeAndMessage, readFailureState } from '../../../components/failure-states';
import { useFollow } from '../../../components/use-follow';
import { ValueText } from '../../../components/value-text';
import { StatusText } from './parts';
import { updateStatusType } from './status';
import type { UpdateRead } from './update-reads';

/** Holds a row's failure to the width its column has without it, so the ID and the status stay in view at 390. */
const WITHIN_COLUMN = { inlineSize: 0, minInlineSize: '100%' } as const;

/** An error code as text, which on a line too short for it goes on with its next word: InvalidParameter, Exception. */
function ErrorCode({ code }: { code: string }) {
  return code.split(/(?<=[a-z])(?=[A-Z])/).map((word, index) => (
    <Fragment key={index}>
      {index > 0 && <wbr />}
      <ValueText kind="fixed" value={word} />
    </Fragment>
  ));
}

/**
 * Why an update could not be read, in the words of its row. A read without any answer says only which side did not
 * give one. The list's failure and the selected detail have the whole diagnosis.
 */
function Reason({ failure, connection }: { failure: RequestFailure; connection: AreaConnection }) {
  const state = readFailureState(failure, connection, 'update');
  let { type, firstText: first, detail } = state;
  switch (failure.kind) {
    case 'emulator-did-not-answer':
      [type, first, detail] = ['error', 'The emulator did not answer', undefined];
      break;
    case 'engine-did-not-answer':
      [type, first, detail] = ['error', 'The engine did not answer', undefined];
      break;
    case 'other': {
      const message = refusalMessage(failure);
      first = `${failure.operation} failed.`;
      detail = (
        <>
          <ErrorCode code={failure.code} />
          {message !== undefined && (
            <>
              : <ValueText kind="text" value={message} />
            </>
          )}
        </>
      );
      break;
    }
  }
  return (
    <>
      <StatusIndicator type={type}>
        <ValueText kind="fixed" value={first} />
      </StatusIndicator>
      {detail !== undefined && (
        <Box variant="small" display="block">
          {typeof detail === 'string' ? <ValueText kind="text" value={detail} /> : detail}
        </Box>
      )}
    </>
  );
}

/** What stands in place of Retry once a 501 to another update stopped the operation. */
const noRetry = (operation: string) =>
  `The emulator answered 501 Not Implemented for ${operation}, so Studio cannot read this update again.`;

/**
 * The failure of the selected update that cannot be read again. It says what `EksReadFailure` says, with the way to
 * the connection while that is down, and in place of Retry why there is none.
 */
export function StoppedUpdate({
  failure,
  operation,
  connection,
}: {
  failure: RequestFailure;
  operation: string;
  connection: AreaConnection;
}) {
  const follow = useFollow();
  const state = readFailureState(failure, connection, 'update');
  let { first, detail } = state;
  // The read's own failure, and not what the connection has come to since.
  switch (failure.kind) {
    case 'engine-did-not-answer':
      first = 'The engine is not answering. Start the engine and retry.';
      detail = `${failure.operation} failed.`;
      break;
    case 'emulator-did-not-answer':
      first = 'The emulator is not answering. Check the emulator and retry.';
      detail = `${failure.operation} failed.${failure.message ? ` ${failure.message}` : ''}`;
      break;
    case 'other':
      first = `${failure.operation} failed.`;
      detail = <CodeAndMessage code={failure.code} message={refusalMessage(failure)} />;
      break;
  }
  return (
    <Box textAlign="center" nativeAttributes={{ role: 'alert' }}>
      <SpaceBetween size="xxs">
        <StatusIndicator type={state.type}>{first}</StatusIndicator>
        <Box variant="p">{detail}</Box>
        <Box variant="p">{noRetry(operation)}</Box>
        {state.recovery && (
          <Link href="/" onFollow={follow}>
            Connection status
          </Link>
        )}
      </SpaceBetween>
    </Box>
  );
}

interface UpdateRowStatusProps {
  id: string;
  read: UpdateRead;
  connection: AreaConnection;
}

/** The status of a listed update, or in its place that it is still read, is missing or could not be read. */
function RowStatus({ id, read, connection, onRetry }: UpdateRowStatusProps & { onRetry: () => void }) {
  const { failure, stopped, value } = read;
  if (failure !== undefined) {
    return (
      <div style={WITHIN_COLUMN}>
        <Reason failure={failure} connection={connection} />
        {stopped !== undefined && (
          <Box variant="small" display="block">
            {noRetry(stopped)}
          </Box>
        )}
        {stopped === undefined && failure.kind !== 'not-implemented' && (
          <Button variant="inline-link" ariaLabel={`Retry update ${id}`} onClick={onRetry}>
            Retry
          </Button>
        )}
      </div>
    );
  }
  if (value === undefined) {
    return (
      <StatusIndicator type="loading">
        <ValueText kind="fixed" value="Loading update" />
      </StatusIndicator>
    );
  }
  if (!value.found) {
    return (
      <StatusIndicator type="warning">
        <ValueText kind="fixed" value="Not found" />
      </StatusIndicator>
    );
  }
  return <StatusText status={value.value.status} typeOf={updateStatusType} />;
}

/**
 * The status cell of a listed update. A failure here is no alert, since each row of a page can have one. The selected
 * update shows its own as one. Retry goes while the update is read again, so focus moves to the status around it.
 */
export function UpdateRowStatus(props: UpdateRowStatusProps) {
  const status = useRef<HTMLDivElement>(null);
  function handleRetry() {
    status.current?.focus({ preventScroll: true });
    props.read.refresh();
  }
  return (
    <div ref={status} tabIndex={-1} role="group" aria-label={`Status of update ${props.id}`}>
      <RowStatus {...props} onRetry={handleRetry} />
    </div>
  );
}
