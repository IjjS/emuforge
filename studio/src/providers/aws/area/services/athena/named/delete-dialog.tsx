import { ConfirmNameDialog } from '../../../components/confirm-name-dialog';
import { CopyValue } from '../../../components/copy-value';
import { NameText } from '../../../components/name-text';
import type { AthenaWrite } from '../queries';
import { unavailableReason } from './unavailable';
import { WriteFailure } from './write-failure';

interface DeleteQueryDialogProps {
  visible: boolean;
  id: string;
  name: string | undefined;
  workGroup: string | undefined;
  write: Pick<AthenaWrite<never, unknown>, 'pending' | 'failure'>;
  onConfirm: () => void;
  onDismiss: () => void;
}

/** Asks for the ID, since several queries can have one name. */
export function DeleteQueryDialog({
  visible,
  id,
  name,
  workGroup,
  write: { pending, failure },
  onConfirm,
  onDismiss,
}: DeleteQueryDialogProps) {
  const refusal = failure !== undefined && (
    <WriteFailure
      failure={failure}
      action="Delete named query"
      unsure="The query may have been deleted. Close this dialog and refresh to check."
    />
  );
  return (
    <ConfirmNameDialog
      visible={visible}
      header={
        <>
          Delete named query <NameText name={name} none={id} /> from the local emulator?
        </>
      }
      body={
        <>
          This removes only the query with this ID
          {workGroup !== undefined && (
            <>
              , saved in work group <NameText name={workGroup} />
            </>
          )}
          . Its SQL is not kept.
        </>
      }
      nameCopy={<CopyValue label="Query ID" value={id} kind="name" />}
      label={`Type ${id} to confirm.`}
      name={id}
      action="Delete"
      pending={pending}
      pendingText="Deleting named query"
      {...(unavailableReason(failure) === undefined ? { feedback: refusal } : { unavailable: refusal })}
      onConfirm={onConfirm}
      onDismiss={onDismiss}
    />
  );
}
