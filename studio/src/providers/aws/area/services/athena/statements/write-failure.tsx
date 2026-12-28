import Alert from '@cloudscape-design/components/alert';
import Link from '@cloudscape-design/components/link';
import type { ReactNode } from 'react';

import { refusalMessage, type RequestFailure } from '../../../../../../lib/aws/request';
import { DialogRefusal } from '../../../components/dialog-refusal';
import { Code, CodeAndMessage } from '../../../components/failure-states';
import { useFollow } from '../../../components/use-follow';
import { useAthenaPage } from '../shared/visit';

/** What can be done when no answer came: the write may have been accepted before the connection was lost. */
function LostAnswer({ start }: { start: string }) {
  const follow = useFollow();
  return (
    <>
      {start} The request may have been accepted, so check the prepared statements before you try again.{' '}
      <Link href="/" onFollow={follow}>
        Connection status
      </Link>
    </>
  );
}

interface WriteFailureProps {
  failure: RequestFailure;
  /** What was asked, as in "{action} failed." and "Studio cannot {action} …". */
  action: 'Create' | 'Update' | 'Delete';
}

/** Why a write failed, beside what was entered. It takes the focus, so render it inside a `DialogRefusalScope`. */
export function WriteFailure({ failure, action }: WriteFailureProps) {
  const { connection } = useAthenaPage();
  let header = `${action} prepared statement failed.`;
  let reason: ReactNode;
  switch (failure.kind) {
    case 'not-implemented':
      header = 'Not implemented by the emulator';
      reason = `The emulator answered 501 Not Implemented for ${failure.operation}, so Studio cannot ${action.toLowerCase()} prepared statements.`;
      break;
    case 'access-denied':
      reason = `Access denied. ${failure.operation} was refused: ${failure.message}`;
      break;
    case 'emulator-did-not-answer':
      reason = (
        <>
          The emulator did not answer. {failure.message} <LostAnswer start="Start the emulator." />
        </>
      );
      break;
    case 'engine-did-not-answer':
      reason = (
        <>
          The EmuForge engine at <Code>{connection.engineOrigin ?? ''}</Code> did not answer.{' '}
          <LostAnswer start="Start the EmuForge engine." />
        </>
      );
      break;
    case 'other':
      reason = <CodeAndMessage code={failure.code} message={refusalMessage(failure)} />;
  }
  return (
    <DialogRefusal occurrence={failure}>
      <Alert type={failure.kind === 'not-implemented' ? 'info' : 'error'} header={header}>
        {reason}
      </Alert>
    </DialogRefusal>
  );
}
