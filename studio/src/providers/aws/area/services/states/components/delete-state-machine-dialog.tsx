import Alert from '@cloudscape-design/components/alert';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import { ConfirmNameDialog } from '../../../components/confirm-name-dialog';
import { actionFailureItem } from '../../../components/failure-states';
import { NameText } from '../../../components/name-text';
import { OPERATIONS } from '../machines-api';

// "Delete state machine {name}?" (issue 86, requirement, "Deleting a state machine"; design task 6): from S1 and S3,
// the area's `ConfirmNameDialog`, confirmed by typing the machine's name. It says that a machine with running
// executions is kept, marked Deleting, until they stop. Every refusal names `DeleteStateMachine` with the emulator's
// reason and stays in the dialog; a 501 leaves the action disabled, and the page keeps it so for the next opening
// (`unavailable`).

export interface DeleteStateMachineDialogProps {
  visible: boolean;
  /** The machine's name. */
  name: string;
  /** `DeleteStateMachine` is in flight: neither button acts, and the dialog stays. */
  pending: boolean;
  /** The emulator answered 501 for `DeleteStateMachine`: shown, and the action is disabled. */
  unavailable: boolean;
  /** The refusal of the last attempt, shown in the dialog until the next attempt. */
  failure: RequestFailure | undefined;
  /** The engine's address the page is configured with, named by an engine failure. */
  engineOrigin: string | undefined;
  onConfirm: () => void;
  onDismiss: () => void;
}

const BODY =
  'The state machine is removed from your local emulator. This cannot be undone. A state machine with running executions is kept, marked Deleting, until they stop.';

const NOT_IMPLEMENTED: RequestFailure = { kind: 'not-implemented', operation: OPERATIONS.deleteStateMachine };

export function DeleteStateMachineDialog({
  visible,
  name,
  pending,
  unavailable,
  failure,
  engineOrigin,
  onConfirm,
  onDismiss,
}: DeleteStateMachineDialogProps) {
  const shown = unavailable ? NOT_IMPLEMENTED : failure;
  const item = shown === undefined ? undefined : actionFailureItem(shown, OPERATIONS.deleteStateMachine, engineOrigin);
  // A failure the engine reports without naming its operation gets the operation's name in front of its text.
  const namesNoOperation = shown?.kind === 'emulator-did-not-answer' || shown?.kind === 'engine-did-not-answer';
  const alert =
    item === undefined ? undefined : (
      <div role="alert">
        <Alert type={item.type} header={item.header}>
          {namesNoOperation && `${OPERATIONS.deleteStateMachine} failed. `}
          {item.content}
        </Alert>
      </div>
    );

  return (
    <ConfirmNameDialog
      visible={visible}
      header={
        <>
          Delete state machine <NameText name={name} />?
        </>
      }
      body={BODY}
      label="To confirm, type the state machine's name."
      name={name}
      action="Delete"
      pending={pending}
      unavailable={unavailable ? alert : undefined}
      feedback={unavailable ? undefined : alert}
      onConfirm={onConfirm}
      onDismiss={onDismiss}
    />
  );
}
