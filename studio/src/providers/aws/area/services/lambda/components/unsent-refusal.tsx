import Alert from '@cloudscape-design/components/alert';

import { DialogRefusal } from '../../../components/dialog-refusal';
import { actionFailureItem } from '../../../components/failure-states';
import type { WriteRefusal } from '../configuration-drafts';

/** The refusal of a write an outage held back before it was sent: it names the engine and no failed operation. */
export function UnsentRefusal({ endpoint, refusal }: { endpoint: string; refusal: WriteRefusal }) {
  const { type, header } = actionFailureItem(refusal.failure, refusal.failure.operation, endpoint);
  return (
    <DialogRefusal occurrence={refusal}>
      <Alert type={type} header={header} />
    </DialogRefusal>
  );
}
