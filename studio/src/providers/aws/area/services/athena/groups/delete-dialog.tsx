import Alert from '@cloudscape-design/components/alert';
import FormField from '@cloudscape-design/components/form-field';
import RadioGroup from '@cloudscape-design/components/radio-group';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useState } from 'react';

import { ConfirmNameDialog } from '../../../components/confirm-name-dialog';
import { NameText } from '../../../components/name-text';
import { listPath, WORK_GROUPS_PATH } from '../paths';
import { useAthenaPage } from '../shared/visit';
import type { useDeleteWorkGroup } from './queries';
import { unavailableReason } from './refusals';
import { isWorkGroupNotEmpty } from './requests';
import { WriteRefusal } from './write-refusal';

const ORDINARY = 'ordinary';
const RECURSIVE = 'recursive';
const RECURSIVE_LABEL = 'Recursive deletion';

const NOT_EMPTY_HINT = `This work group holds query history or named queries. To delete it anyway, choose “${RECURSIVE_LABEL}” below, then delete again.`;

interface DeleteDialogProps {
  name: string;
  write: ReturnType<typeof useDeleteWorkGroup>;
  /** The group is deleted, and the page is about to be left. */
  onDeleted: () => void;
  onDismiss: () => void;
}

/** Deletes the group. Only the developer's own choice makes the deletion recursive, also after a refusal. */
export function DeleteDialog({ name, write, onDeleted, onDismiss }: DeleteDialogProps) {
  const { visit } = useAthenaPage();
  const [mode, setMode] = useState(ORDINARY);
  const [sent, setSent] = useState<string>();
  const { pending, failure } = write;
  const hint = failure && sent === ORDINARY && isWorkGroupNotEmpty(failure) ? NOT_EMPTY_HINT : undefined;
  const refusal = failure && <WriteRefusal failure={failure} what="Delete work group" hint={hint} />;
  const isUnavailable = unavailableReason(failure) !== undefined;

  function handleConfirm() {
    setSent(mode);
    write.submit({ name, recursive: mode === RECURSIVE }, () => {
      onDeleted();
      visit.leave(listPath(WORK_GROUPS_PATH), [
        {
          type: 'success',
          content: (
            <>
              Work group <NameText name={name} /> deleted.
            </>
          ),
        },
      ]);
    });
  }

  return (
    <ConfirmNameDialog
      visible
      header="Delete work group"
      body={
        <>
          Delete work group <NameText name={name} /> from the local emulator?
        </>
      }
      label={`Type ${name} to confirm.`}
      name={name}
      action="Delete"
      pending={pending}
      pendingText="Deleting work group"
      unavailable={isUnavailable ? refusal : undefined}
      feedback={isUnavailable ? undefined : refusal}
      nameCopy={
        <SpaceBetween size="m">
          <Alert type="warning">
            <SpaceBetween size="xs">
              <div>Deleting this work group can remove prepared statements.</div>
              <div>
                Query history can be lost. Named queries may remain and appear again if you reuse this work group name.
              </div>
            </SpaceBetween>
          </Alert>
          <FormField label="Contents of the work group">
            <RadioGroup
              value={mode}
              onChange={({ detail }) => setMode(detail.value)}
              readOnly={pending}
              items={[
                {
                  value: ORDINARY,
                  label: 'Ordinary deletion',
                  description: 'Request deletion without recursive removal.',
                },
                {
                  value: RECURSIVE,
                  label: RECURSIVE_LABEL,
                  description: 'Allow deletion with query history or named queries present.',
                },
              ]}
            />
          </FormField>
        </SpaceBetween>
      }
      onConfirm={handleConfirm}
      onDismiss={onDismiss}
    />
  );
}
