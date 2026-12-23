import type { GetRegistryScanningConfigurationResponse } from '@aws-sdk/client-ecr';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import FormField from '@cloudscape-design/components/form-field';
import Input from '@cloudscape-design/components/input';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useState } from 'react';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import { AreaModal } from '../../../components/area-modal';
import { DialogRefusal } from '../../../components/dialog-refusal';
import type { AreaConnection } from '../../../components/emulator-line';
import type { ScanningReplacement } from '../registry-scanning-api';
import { scanningDraft, scanningReplacement, type ScanningDraft } from '../registry-scanning-form';
import { ScanningReadStatus, ScanningSaveFailure } from './registry-scanning-feedback';
import { RegistryScanningFields } from './registry-scanning-fields';

interface EditorProps {
  connection: AreaConnection;
  data: GetRegistryScanningConfigurationResponse | undefined;
  readFailure: RequestFailure | undefined;
  saveRefusal: { failure: RequestFailure } | undefined;
  pending: boolean;
  onRetry: () => void;
  onDismiss: () => void;
  onSave: (input: ScanningReplacement) => void;
}

export function RegistryScanningEditor({
  connection,
  data,
  readFailure,
  saveRefusal,
  pending,
  onRetry,
  onDismiss,
  onSave,
}: EditorProps) {
  const [draft, setDraft] = useState<ScanningDraft>();
  const [confirming, setConfirming] = useState(false);
  const [typed, setTyped] = useState('');
  const start = scanningDraft(data?.scanningConfiguration);
  const value = draft ?? start;
  const input = scanningReplacement(value);
  const unchanged = JSON.stringify(input) === JSON.stringify(scanningReplacement(start));
  const saveFailure = saveRefusal?.failure;
  const cannotSave = data === undefined || input === undefined || unchanged || saveFailure?.kind === 'not-implemented';
  const clearing = start.rules.length > 0 && value.rules.length === 0;

  function handleKeepEditing() {
    setConfirming(false);
    setTyped('');
  }

  function handleDismiss() {
    if (pending) return;
    if (confirming) handleKeepEditing();
    else onDismiss();
  }

  function handleSave() {
    if (pending || cannotSave) return;
    if (clearing && !confirming) {
      setConfirming(true);
      return;
    }
    if (!confirming || typed === 'clear') onSave(input);
  }

  return (
    <AreaModal
      visible
      size="large"
      header={confirming ? 'Clear all registry scanning rules?' : 'Edit registry scanning'}
      closeAriaLabel="Close"
      onDismiss={handleDismiss}
      footer={
        <Box float="right">
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" disabled={pending} onClick={handleDismiss}>
              {confirming ? 'Keep editing' : 'Cancel'}
            </Button>
            <Button
              variant="primary"
              loading={pending}
              loadingText="Saving changes"
              disabled={cannotSave || (confirming && typed !== 'clear')}
              onClick={handleSave}
            >
              {confirming ? 'Clear rules' : 'Save changes'}
            </Button>
          </SpaceBetween>
        </Box>
      }
    >
      <SpaceBetween size="l">
        {data === undefined ? (
          <ScanningReadStatus connection={connection} failure={readFailure} onRetry={onRetry} />
        ) : confirming ? (
          <FormField label="To confirm, type “clear” in the field.">
            <Input
              autoFocus
              disabled={pending}
              value={typed}
              onChange={({ detail }) => setTyped(detail.value)}
              onKeyDown={({ detail }) => {
                if (detail.key === 'Enter') handleSave();
              }}
            />
          </FormField>
        ) : (
          <RegistryScanningFields draft={value} startingType={start.scanType} pending={pending} onChange={setDraft} />
        )}
        {saveFailure && (
          <DialogRefusal occurrence={saveRefusal}>
            <ScanningSaveFailure failure={saveFailure} connection={connection} />
          </DialogRefusal>
        )}
      </SpaceBetween>
    </AreaModal>
  );
}
