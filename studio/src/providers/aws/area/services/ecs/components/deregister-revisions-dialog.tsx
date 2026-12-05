import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useState } from 'react';

import { AreaModal } from '../../../components/area-modal';
import type { AreaConnection } from '../../../components/emulator-line';
import { NameText } from '../../../components/name-text';
import { usePageSignal } from '../../../components/use-token-listing';
import { useDeregisterRevisions, type DeregisterOutcome } from '../definition-change-queries';

interface DeregisterRevisionsDialogProps {
  revisions: readonly string[] | undefined;
  connection: AreaConnection;
  onAnswered: (outcome: DeregisterOutcome) => void;
  onDismiss: () => void;
}

function Dialog({
  revisions,
  connection,
  onAnswered,
  onDismiss,
}: Omit<DeregisterRevisionsDialogProps, 'revisions'> & { revisions: readonly string[] }) {
  const deregister = useDeregisterRevisions(connection.engineOrigin);
  const pageSignal = usePageSignal();
  const [pending, setPending] = useState(false);
  const [answered, setAnswered] = useState(false);
  const single = revisions.length === 1;

  const handleConfirm = async () => {
    if (pending || answered) return;
    const signal = pageSignal();
    setPending(true);
    const outcome = await deregister(revisions, signal);
    if (signal.aborted) return;
    setAnswered(true);
    onAnswered(outcome);
  };
  const handleDismiss = () => {
    if (!pending) onDismiss();
  };

  return (
    <AreaModal
      visible={!answered}
      header={
        single ? (
          <>
            Deregister revision <NameText name={revisions[0]} />?
          </>
        ) : (
          `Deregister ${revisions.length} revisions?`
        )
      }
      closeAriaLabel="Close dialog"
      onDismiss={handleDismiss}
      footer={
        <Box float="right">
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" disabled={pending} onClick={handleDismiss}>
              Cancel
            </Button>
            <Button variant="primary" loading={pending} onClick={handleConfirm}>
              Deregister
            </Button>
          </SpaceBetween>
        </Box>
      }
    >
      <Box variant="p">
        {single ? 'The revision is' : 'The revisions are'} marked inactive in the local emulator. An inactive revision
        can be deleted; it cannot be made active again.
      </Box>
      {!single && (
        <ul>
          {revisions.map((revision) => (
            <li key={revision}>
              <NameText name={revision} />
            </li>
          ))}
        </ul>
      )}
    </AreaModal>
  );
}

export function DeregisterRevisionsDialog({ revisions, ...props }: DeregisterRevisionsDialogProps) {
  return revisions === undefined ? null : <Dialog key={JSON.stringify(revisions)} revisions={revisions} {...props} />;
}
