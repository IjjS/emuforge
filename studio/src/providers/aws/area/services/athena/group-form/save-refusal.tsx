import Alert from '@cloudscape-design/components/alert';
import Link from '@cloudscape-design/components/link';
import SpaceBetween from '@cloudscape-design/components/space-between';

import { UNREADABLE_ANSWER, type RequestFailure } from '../../../../../../lib/aws/request';
import { DialogRefusal } from '../../../components/dialog-refusal';
import { actionFailureItem } from '../../../components/failure-states';
import { useFollow } from '../../../components/use-follow';
import { useAthenaPage } from '../shared/visit';

interface SaveRefusalProps {
  failure: RequestFailure;
  /** The action, as in "{what} failed". */
  what: string;
  /** What to do when no answer said whether the write was accepted. */
  unsure: string;
}

/** Why a form's write failed. It takes the focus. */
export function SaveRefusal({ failure, what, unsure }: SaveRefusalProps) {
  const { connection } = useAthenaPage();
  const follow = useFollow();
  const { type, header, content } = actionFailureItem(failure, what, connection.engineOrigin);
  const isSilent = failure.kind === 'engine-did-not-answer' || failure.kind === 'emulator-did-not-answer';
  const isUnsure = isSilent || (failure.kind === 'other' && failure.code === UNREADABLE_ANSWER);
  return (
    <DialogRefusal occurrence={failure}>
      <Alert type={type} header={header}>
        <SpaceBetween size="xs">
          {content && <div>{content}</div>}
          {isUnsure && <div>{unsure}</div>}
          {isSilent && (
            <Link href="/" onFollow={follow}>
              Connection status
            </Link>
          )}
        </SpaceBetween>
      </Alert>
    </DialogRefusal>
  );
}
