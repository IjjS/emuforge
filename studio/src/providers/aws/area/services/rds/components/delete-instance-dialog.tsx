import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Checkbox from '@cloudscape-design/components/checkbox';
import FormField from '@cloudscape-design/components/form-field';
import Input, { type InputProps } from '@cloudscape-design/components/input';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useRef, useState } from 'react';

import { AreaModal } from '../../../components/area-modal';
import type { FlashItem } from '../../../components/page-flash';
import { ValueText } from '../../../components/value-text';
import { SNAPSHOT_NAME_CONSTRAINT, snapshotNameError } from '../db-snapshot-form';
import { RefusalAlert } from './db-snapshot-refusal';

// "Delete DB instance?" (issue 573, requirement "EmuForge's own text"): confirmed by typing `delete`, naming the DB
// instance, with a final DB snapshot when it is asked for (issue 579). It writes nothing: the page that opened it holds
// the request.

export interface DeleteInstanceDialogProps {
  visible: boolean;
  /** The DB instance's identifier. */
  id: string;
  /** The request is in flight: neither button acts. */
  pending: boolean;
  /** Why the last request was refused; the dialog keeps what was entered. */
  refusal?: FlashItem | undefined;
  /** Confirmed, with the final DB snapshot's name when one is asked for. */
  onConfirm: (finalSnapshotName?: string) => void;
  onDismiss: () => void;
}

const WORD = 'delete';
const FINAL_NAME = 'Final DB snapshot name';

function Dialog({ id, pending, refusal, onConfirm, onDismiss }: Omit<DeleteInstanceDialogProps, 'visible'>) {
  const [typed, setTyped] = useState('');
  const [takeFinal, setTakeFinal] = useState(false);
  const [name, setName] = useState('');
  const [tried, setTried] = useState(false);
  const nameRef = useRef<InputProps.Ref>(null);
  const confirmed = typed === WORD;
  const nameError = takeFinal ? snapshotNameError(name, FINAL_NAME) : undefined;

  const handleConfirm = () => {
    if (!confirmed || pending) return;
    if (nameError !== undefined) {
      setTried(true);
      nameRef.current?.focus();
    } else if (takeFinal) {
      onConfirm(name);
    } else {
      onConfirm();
    }
  };
  const handleDismiss = () => {
    if (!pending) onDismiss();
  };

  return (
    <AreaModal
      visible
      header="Delete DB instance?"
      closeAriaLabel="Close dialog"
      onDismiss={handleDismiss}
      footer={
        <Box float="right">
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" disabled={pending} onClick={handleDismiss}>
              Cancel
            </Button>
            <Button variant="primary" disabled={!confirmed || pending} loading={pending} onClick={handleConfirm}>
              Delete
            </Button>
          </SpaceBetween>
        </Box>
      }
    >
      <SpaceBetween size="m">
        <Box variant="p">
          {takeFinal ? (
            <>
              Delete <ValueText kind="name" value={id} /> and request{' '}
              {name === '' ? (
                'a final DB snapshot'
              ) : (
                <>
                  final DB snapshot <ValueText kind="name" value={name} />
                </>
              )}
              ? This cannot be undone.
            </>
          ) : (
            <>
              <ValueText kind="name" value={id} /> is deleted from the local emulator with no final snapshot. This
              cannot be undone.
            </>
          )}
        </Box>
        {refusal !== undefined && <RefusalAlert refusal={refusal} />}
        <Checkbox
          checked={takeFinal}
          readOnly={pending}
          description="Enter a name for the snapshot to keep after deletion."
          onChange={({ detail }) => setTakeFinal(detail.checked)}
        >
          Take a final DB snapshot
        </Checkbox>
        {takeFinal && (
          <FormField
            label={FINAL_NAME}
            constraintText={SNAPSHOT_NAME_CONSTRAINT}
            errorText={tried ? nameError : undefined}
          >
            <Input
              ref={nameRef}
              value={name}
              readOnly={pending}
              autoComplete={false}
              spellcheck={false}
              onChange={({ detail }) => setName(detail.value)}
            />
          </FormField>
        )}
        <FormField label={`To confirm, type “${WORD}” in the field.`}>
          <Input
            value={typed}
            placeholder={WORD}
            readOnly={pending}
            onChange={({ detail }) => setTyped(detail.value)}
            onKeyDown={({ detail }) => {
              if (detail.key === 'Enter' && !detail.isComposing) handleConfirm();
            }}
          />
        </FormField>
      </SpaceBetween>
    </AreaModal>
  );
}

/** The dialog, mounted only while it is shown, so its fields start empty at each opening. */
export function DeleteInstanceDialog({ visible, ...props }: DeleteInstanceDialogProps) {
  return visible ? <Dialog {...props} /> : null;
}
