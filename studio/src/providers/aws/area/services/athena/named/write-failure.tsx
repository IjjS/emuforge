import Alert from '@cloudscape-design/components/alert';
import type { ReactNode } from 'react';

import { refusalMessage, UNREADABLE_ANSWER, type RequestFailure } from '../../../../../../lib/aws/request';
import { DialogRefusal } from '../../../components/dialog-refusal';
import { CodeAndMessage } from '../../../components/failure-states';
import { useAthenaPage } from '../shared/visit';

interface WriteFailureProps {
  failure: RequestFailure;
  /** What was asked, as in "{action} failed." */
  action: string;
  /** What to do when no answer said whether the write was accepted. */
  unsure: string;
}

/** Why a write failed, in its form or dialog. It takes the focus. */
export function WriteFailure({ failure, action, unsure }: WriteFailureProps) {
  const { connection } = useAthenaPage();
  let header: string;
  let detail: ReactNode;
  switch (failure.kind) {
    case 'not-implemented':
      header = 'Not implemented by the emulator';
      detail = `The emulator answered 501 Not Implemented for ${failure.operation}, so this action is unavailable.`;
      break;
    case 'access-denied':
      header = 'Access denied';
      detail = `${failure.operation} was refused: ${failure.message}`;
      break;
    case 'emulator-did-not-answer':
      header = 'The emulator did not answer';
      detail = `Check that the emulator is running. ${unsure} ${failure.message}`.trim();
      break;
    case 'engine-did-not-answer':
      header = `The EmuForge engine at ${connection.engineOrigin ?? ''} did not answer`;
      detail = `Start the EmuForge engine. ${unsure}`;
      break;
    case 'other':
      header = `${action} failed.`;
      detail = (
        <>
          <CodeAndMessage code={failure.code} message={refusalMessage(failure)} />
          {failure.code === UNREADABLE_ANSWER && ` ${unsure}`}
        </>
      );
      break;
  }
  return (
    <DialogRefusal occurrence={failure}>
      <Alert type={failure.kind === 'not-implemented' ? 'info' : 'error'} header={header}>
        {detail}
      </Alert>
    </DialogRefusal>
  );
}
