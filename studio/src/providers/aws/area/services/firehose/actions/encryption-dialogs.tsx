import Alert from '@cloudscape-design/components/alert';
import type { SelectProps } from '@cloudscape-design/components/select';
import { useRef, useState } from 'react';

import type { AreaConnection } from '../../../components/emulator-line';
import { NameText } from '../../../components/name-text';
import type { useStartEncryption, useStopEncryption } from '../queries';
import { canStartEncryption } from '../requests/readings';
import type { StreamDescription } from '../requests/streams';
import { ActionDialog } from './action-dialog';
import { currentEncryption, encryptionInput, encryptionKeyError, sameEncryption } from './encryption-draft';
import { EncryptionFields } from './encryption-fields';

interface DialogProps<Write> {
  name: string;
  write: Write;
  /** Why the current description does not allow the request. */
  blocked: string | undefined;
  onAccepted: () => void;
  onDismiss: () => void;
}

export function StartEncryptionDialog({
  connection,
  name,
  stream,
  write,
  blocked,
  onAccepted,
  onDismiss,
}: DialogProps<ReturnType<typeof useStartEncryption>> & {
  connection: AreaConnection;
  stream: StreamDescription | undefined;
}) {
  const [start] = useState(() => currentEncryption(stream));
  const [draft, setDraft] = useState(start);
  const [tried, setTried] = useState(false);
  const keyField = useRef<SelectProps.Ref>(null);
  const changing = start.keyType !== undefined;
  const input = encryptionInput(draft);
  const keyError = encryptionKeyError(draft);

  let missing: string | undefined;
  if (input === undefined) missing = 'Choose a key type.';
  else if (sameEncryption(start, draft)) missing = 'Choose another key.';

  function handleSubmit() {
    setTried(true);
    if (keyError !== undefined) keyField.current?.focus();
    else if (input !== undefined) write.submit(input, (_, here) => here && onAccepted());
  }

  const title = changing ? 'Change encryption key' : 'Enable stream encryption';
  return (
    <ActionDialog
      header={
        <>
          {title} for <NameText name={name} />
        </>
      }
      action={changing ? 'Change key' : 'Enable encryption'}
      pendingText="Requesting the change"
      write={write}
      blocked={blocked ?? missing}
      onSubmit={handleSubmit}
      onDismiss={onDismiss}
    >
      <EncryptionFields
        connection={connection}
        draft={draft}
        onChange={setDraft}
        keyError={tried ? keyError : undefined}
        disabled={write.pending}
        keyRef={keyField}
      />
    </ActionDialog>
  );
}

export function StopEncryptionDialog({
  name,
  stream,
  write,
  blocked,
  onAccepted,
  onDismiss,
}: DialogProps<ReturnType<typeof useStopEncryption>> & { stream: StreamDescription }) {
  return (
    <ActionDialog
      header="Stop stream encryption"
      action="Stop encryption"
      pendingText="Requesting the change"
      write={write}
      blocked={blocked}
      onSubmit={() => write.submit(undefined, (_, here) => here && onAccepted())}
      onDismiss={onDismiss}
    >
      <div>
        Stop stream encryption for <NameText name={name} /> in your local emulator?
      </div>
      {!canStartEncryption(stream) && (
        <Alert type="warning">You cannot turn encryption back on for this stream after stopping it.</Alert>
      )}
    </ActionDialog>
  );
}
