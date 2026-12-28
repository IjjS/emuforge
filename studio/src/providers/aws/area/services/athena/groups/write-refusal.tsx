import Alert from '@cloudscape-design/components/alert';
import Box from '@cloudscape-design/components/box';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import { DialogRefusal } from '../../../components/dialog-refusal';
import { actionFailureItem } from '../../../components/failure-states';
import { useAthenaPage } from '../shared/visit';

interface WriteRefusalProps {
  failure: RequestFailure;
  /** The action, as in "{what} failed". */
  what: string;
  /** What the developer can do about it, beside the returned reason. */
  hint?: string | undefined;
}

const isAnswerLost = ({ kind }: RequestFailure) =>
  kind === 'engine-did-not-answer' || kind === 'emulator-did-not-answer';

/** Why a dialog's write failed, which takes the focus. */
export function WriteRefusal({ failure, what, hint }: WriteRefusalProps) {
  const { connection } = useAthenaPage();
  const { type, header, content } = actionFailureItem(failure, what, connection.engineOrigin);
  return (
    <DialogRefusal occurrence={failure}>
      <Alert type={type} header={header}>
        {content}
        {hint !== undefined && (
          <Box variant="p" color="inherit">
            {hint}
          </Box>
        )}
        {isAnswerLost(failure) && (
          <Box variant="p" color="inherit">
            The emulator may have made the change. Close this dialog and refresh before you try again.
          </Box>
        )}
      </Alert>
    </DialogRefusal>
  );
}
