import Alert from '@cloudscape-design/components/alert';
import type { ReactNode } from 'react';

import { refusalMessage, type RequestFailure } from '../../../../../../lib/aws/request';
import { DialogRefusal } from '../../../components/dialog-refusal';
import { CodeAndMessage } from '../../../components/failure-states';
import { unavailableReason } from './unavailable-reason';

/** After a lost answer, when sending again does no harm. */
const CHECK_STATE = 'The request may have been accepted. Refresh to check before you retry.';

function writeFailureWords(failure: RequestFailure, lost: string): { title: string; detail: ReactNode } {
  switch (failure.kind) {
    case 'not-implemented':
      return { title: unavailableReason(failure) ?? '', detail: undefined };
    case 'access-denied':
      return { title: `${failure.operation} was refused.`, detail: failure.message };
    case 'other':
      return {
        title: `${failure.operation} was refused.`,
        detail: <CodeAndMessage code={failure.code} message={refusalMessage(failure)} />,
      };
    case 'emulator-did-not-answer':
      return { title: 'The emulator did not answer.', detail: `Check the emulator. ${lost} ${failure.message}`.trim() };
    case 'engine-did-not-answer':
      return { title: 'The EmuForge engine did not answer.', detail: `Start the EmuForge engine. ${lost}` };
  }
}

/** Why a dialog's write failed, which takes focus. `lost` says what to do when no answer came. */
export function WriteFailure({ failure, lost = CHECK_STATE }: { failure: RequestFailure; lost?: string | undefined }) {
  const { title, detail } = writeFailureWords(failure, lost);
  return (
    <DialogRefusal occurrence={failure}>
      <Alert type={failure.kind === 'not-implemented' ? 'info' : 'error'} header={title}>
        {detail}
      </Alert>
    </DialogRefusal>
  );
}
