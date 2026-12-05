import Box from '@cloudscape-design/components/box';
import { useState } from 'react';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import { ConfirmDialog } from '../../../components/confirm-dialog';
import type { AreaConnection } from '../../../components/emulator-line';
import { NameText } from '../../../components/name-text';
import { failureOf, usePageSignal } from '../../../components/use-token-listing';
import { DEFINITION_OPERATIONS } from '../definition-api';
import type { DeleteOutcome } from '../definition-change-api';
import { useDeleteRevisions } from '../definition-change-queries';

interface DeleteRevisionsDialogProps {
  revisions: readonly string[] | undefined;
  connection: AreaConnection;
  onDeleted: (outcome: DeleteOutcome) => void;
  onFailed: (failure: RequestFailure) => void;
  onDismiss: () => void;
}

function Dialog({
  revisions,
  connection,
  onDeleted,
  onFailed,
  onDismiss,
}: Omit<DeleteRevisionsDialogProps, 'revisions'> & { revisions: readonly string[] }) {
  const remove = useDeleteRevisions(connection.engineOrigin);
  const pageSignal = usePageSignal();
  const [pending, setPending] = useState(false);
  const [answered, setAnswered] = useState(false);
  const single = revisions.length === 1;

  const handleConfirm = () => {
    if (pending || answered) return;
    const signal = pageSignal();
    setPending(true);
    remove(revisions, signal).then(
      (outcome) => {
        if (signal.aborted) return;
        setAnswered(true);
        onDeleted(outcome);
      },
      (error: unknown) => {
        if (signal.aborted) return;
        setAnswered(true);
        onFailed(failureOf(error, DEFINITION_OPERATIONS.deleteTaskDefinitions));
      },
    );
  };

  return (
    <ConfirmDialog
      visible={!answered}
      header={
        single ? (
          <>
            Delete revision <NameText name={revisions[0]} />?
          </>
        ) : (
          `Delete ${revisions.length} revisions?`
        )
      }
      body={
        <>
          {single
            ? 'The revision is marked for deletion in the local emulator: it leaves every list, and its revision page still shows it as Delete in progress. This cannot be undone.'
            : 'The revisions are marked for deletion in the local emulator: they leave every list, and their revision pages still show them as Delete in progress. This cannot be undone.'}
          {!single && (
            <Box variant="span" display="block" margin={{ top: 's' }}>
              <span role="list">
                {revisions.map((revision) => (
                  <span role="listitem" key={revision}>
                    <NameText name={revision} />
                    <br />
                  </span>
                ))}
              </span>
            </Box>
          )}
        </>
      }
      word="delete"
      action="Delete"
      pending={pending}
      onConfirm={handleConfirm}
      onDismiss={onDismiss}
    />
  );
}

export function DeleteRevisionsDialog({ revisions, ...props }: DeleteRevisionsDialogProps) {
  return revisions === undefined ? null : <Dialog key={JSON.stringify(revisions)} revisions={revisions} {...props} />;
}
