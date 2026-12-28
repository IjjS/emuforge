import Alert from '@cloudscape-design/components/alert';
import Box from '@cloudscape-design/components/box';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import { DialogRefusal } from '../../../components/dialog-refusal';
import { actionFailureItem } from '../../../components/failure-states';
import { useAthenaPage } from '../shared/visit';

const isAnswerLost = ({ kind }: RequestFailure) =>
  kind === 'engine-did-not-answer' || kind === 'emulator-did-not-answer';

/** Why a dialog's write failed, which takes the focus. `what` is the action, as in "{what} failed". */
export function WriteRefusal({ failure, what }: { failure: RequestFailure; what: string }) {
  const { connection } = useAthenaPage();
  const { type, header, content } = actionFailureItem(failure, what, connection.engineOrigin);
  return (
    <DialogRefusal occurrence={failure}>
      <Alert type={type} header={header}>
        {content}
        {isAnswerLost(failure) && (
          <Box variant="p" color="inherit">
            The emulator may have made the change. Close this dialog and refresh before you try again.
          </Box>
        )}
      </Alert>
    </DialogRefusal>
  );
}
