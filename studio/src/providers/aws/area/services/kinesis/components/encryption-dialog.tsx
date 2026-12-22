import Alert from '@cloudscape-design/components/alert';
import Box from '@cloudscape-design/components/box';
import FormField from '@cloudscape-design/components/form-field';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import { useState, type ComponentProps } from 'react';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import { ChoiceSelect } from '../../../components/choice-select';
import type { AreaConnection } from '../../../components/emulator-line';
import type { KmsKeyChoice } from '../../../components/kms-key-choices';
import { matchesKmsKeyReference } from '../../../components/kms-key-reference';
import { ValueText } from '../../../components/value-text';
import { ENCRYPTION_OPERATIONS, startStreamEncryption, stopStreamEncryption } from '../encryption-api';
import { useEncryptionChoices } from '../encryption-choices';
import { StreamChangeDialog } from './retention-dialog';
import { StreamReadFailure } from './stream-details';

type ChangeProps = Pick<ComponentProps<typeof StreamChangeDialog>, 'onDismiss' | 'onFailure' | 'onSaved'> & {
  connection: AreaConnection;
  name: string;
  arn: string;
  unavailableReason: string | undefined;
};

export function EncryptionKeyDialog({
  connection,
  name,
  arn,
  reference,
  unavailableReason,
  onLookupUnavailable,
  ...dialog
}: ChangeProps & {
  reference: string | undefined;
  onLookupUnavailable: (failure: RequestFailure) => void;
}) {
  const [selected, setSelected] = useState<KmsKeyChoice>();
  const choices = useEncryptionChoices(connection.engineOrigin, reference, selected, onLookupUnavailable);
  const changing = reference !== undefined;
  const value = selected ?? choices.start;

  return (
    <StreamChangeDialog
      {...dialog}
      endpoint={connection.engineOrigin}
      title={changing ? 'Change key' : 'Start encryption'}
      operation={ENCRYPTION_OPERATIONS.start}
      canSave={
        unavailableReason === undefined &&
        !choices.loading &&
        choices.failure === undefined &&
        selected !== undefined &&
        (!changing || !matchesKmsKeyReference(selected, reference))
      }
      save={async (endpoint, signal) => {
        if (selected === undefined) return undefined;
        await startStreamEncryption(endpoint, arn, selected.arn, signal);
        return changing ? `Key change requested for ${name}.` : `Encryption requested for ${name}.`;
      }}
      fields={(pending) => (
        <>
          {unavailableReason !== undefined && <Alert type="info">{unavailableReason}</Alert>}
          <FormField label="KMS key">
            {choices.loading ? (
              <StatusIndicator type="loading">Loading keys</StatusIndicator>
            ) : (
              <SpaceBetween size="s">
                {(!choices.empty || value !== undefined) && (
                  <ChoiceSelect
                    source={choices.source}
                    connection={connection}
                    things="keys"
                    placeholder="Choose a KMS key."
                    none="No enabled keys found."
                    value={value}
                    triggerVariant="option"
                    held={pending ? 'Saving encryption' : undefined}
                    onChange={setSelected}
                  />
                )}
                {choices.empty && <StatusIndicator type="info">No enabled keys found.</StatusIndicator>}
                {choices.failure !== undefined && (
                  <StreamReadFailure
                    connection={connection}
                    resource="keys"
                    failure={choices.failure}
                    onRetry={() => {
                      setSelected(undefined);
                      choices.retry();
                    }}
                  />
                )}
              </SpaceBetween>
            )}
          </FormField>
        </>
      )}
    />
  );
}

export function StopEncryptionDialog({
  connection,
  name,
  arn,
  reference,
  unavailableReason,
  ...dialog
}: ChangeProps & {
  reference: string;
}) {
  return (
    <StreamChangeDialog
      {...dialog}
      endpoint={connection.engineOrigin}
      title={`Stop encryption for ${name}?`}
      operation={ENCRYPTION_OPERATIONS.stop}
      submitLabel="Stop encryption"
      canSave={unavailableReason === undefined}
      save={async (endpoint, signal) => {
        await stopStreamEncryption(endpoint, arn, reference, signal);
        return `Requested that encryption stop for ${name}.`;
      }}
      fields={() => (
        <>
          <Box variant="p">
            Stream <ValueText kind="name" value={name} /> uses KMS key <ValueText kind="address" value={reference} />.
          </Box>
          {unavailableReason !== undefined && <Alert type="info">{unavailableReason}</Alert>}
        </>
      )}
    />
  );
}
