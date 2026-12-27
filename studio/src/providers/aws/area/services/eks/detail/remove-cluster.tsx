import Button from '@cloudscape-design/components/button';
import FormField from '@cloudscape-design/components/form-field';
import Input from '@cloudscape-design/components/input';
import { useState, type ReactNode } from 'react';

import type { AreaConnection } from '../../../components/emulator-line';
import { NameText } from '../../../components/name-text';
import { ActionDialog } from '../labels/action-dialog';
import { unavailableReason } from '../labels/unavailable-reason';
import { useDeleteCluster, useDeregisterCluster, type EksWrite } from '../queries';

interface RemovalProps {
  connection: AreaConnection;
  name: string;
  /** Called once the emulator took the request, also when this button is gone by then. */
  onAccepted: () => void;
}

interface Words {
  action: string;
  pending: string;
  failed: string;
  question: ReactNode;
}

function Removal({
  name,
  write,
  words,
  onAccepted,
}: {
  name: string;
  write: EksWrite<undefined, void>;
  words: Words;
  onAccepted: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const unavailable = unavailableReason(write.failure);

  return (
    <>
      <Button
        disabled={unavailable !== undefined}
        disabledReason={unavailable}
        onClick={() => {
          write.clear();
          setTyped('');
          setOpen(true);
        }}
      >
        {words.action}
      </Button>
      {open && (
        <ActionDialog
          header={words.action}
          action={words.action}
          pendingText={words.pending}
          failedTitle={words.failed}
          write={write}
          blocked={typed === name ? undefined : 'Enter the exact name of the cluster.'}
          onSubmit={() => write.submit(undefined, onAccepted)}
          onDismiss={() => setOpen(false)}
        >
          <div>{words.question}</div>
          <FormField
            label={
              <>
                To confirm, enter <NameText name={name} />
              </>
            }
          >
            <Input
              value={typed}
              readOnly={write.pending}
              autoComplete={false}
              spellcheck={false}
              onChange={({ detail }) => setTyped(detail.value)}
            />
          </FormField>
        </ActionDialog>
      )}
    </>
  );
}

/** Removes a managed cluster. What blocks the deletion is named by the refusal and left as it is. */
export function DeleteCluster({ connection, name, onAccepted }: RemovalProps) {
  const write = useDeleteCluster(connection.engineOrigin, name);
  return (
    <Removal
      name={name}
      write={write}
      onAccepted={onAccepted}
      words={{
        action: 'Delete cluster',
        pending: 'Requesting the deletion',
        failed: 'Could not delete the cluster.',
        question: (
          <>
            Delete <NameText name={name} /> from your local emulator? This can also remove add-ons and capabilities. Log
            groups can remain.
          </>
        ),
      }}
    />
  );
}

/** Removes the record of a registered cluster. The cluster behind it is not touched. */
export function DeregisterCluster({ connection, name, onAccepted }: RemovalProps) {
  const write = useDeregisterCluster(connection.engineOrigin, name);
  return (
    <Removal
      name={name}
      write={write}
      onAccepted={onAccepted}
      words={{
        action: 'Deregister cluster',
        pending: 'Requesting the deregistration',
        failed: 'Could not deregister the cluster.',
        question: (
          <>
            Remove the registration for <NameText name={name} /> from your local emulator?
          </>
        ),
      }}
    />
  );
}
