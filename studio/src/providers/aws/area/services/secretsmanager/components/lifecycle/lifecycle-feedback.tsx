import Alert from '@cloudscape-design/components/alert';

import { DialogRefusal } from '../../../../components/dialog-refusal';
import type { AreaConnection } from '../../../../components/emulator-line';
import { actionFailureItem } from '../../../../components/failure-states';
import type { LifecycleAction } from './use-lifecycle-action';

export function LifecycleFeedback({
  action,
  connection,
  what,
  inDialog = false,
}: {
  action: LifecycleAction;
  connection: AreaConnection;
  what: string;
  inDialog?: boolean;
}) {
  if (action.failure === undefined) return null;
  const { header, content } = actionFailureItem(action.failure, what, connection.engineOrigin);
  const alert = (
    <Alert type={action.failure.kind === 'not-implemented' ? 'info' : 'error'} header={header}>
      {content}
    </Alert>
  );
  return inDialog ? <DialogRefusal occurrence={action.failure}>{alert}</DialogRefusal> : alert;
}
