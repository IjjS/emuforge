import Alert from '@cloudscape-design/components/alert';
import { useState, type ComponentProps } from 'react';

import { ConfirmNameDialog } from '../../../components/confirm-name-dialog';
import { DocumentField } from '../../../components/document-field';
import { ValueText } from '../../../components/value-text';
import { useStreamChangeRequest, type StreamChangeRequest } from '../pages/settings-changes';
import { deleteResourcePolicy, POLICY_OPERATIONS, putResourcePolicy } from '../policy-api';
import { StreamChangeDialog, StreamChangeFailure, type StreamChangeProps } from './retention-dialog';

type PolicyDialogProps = StreamChangeProps &
  Pick<StreamChangeRequest, 'onFailure'> & {
    arn: string;
    unavailableReason: string | undefined;
  };

function documentError(text: string): string | undefined {
  if (new TextEncoder().encode(text).byteLength > 20480) return 'The policy exceeds 20480 bytes.';
  try {
    JSON.parse(text);
  } catch {
    return 'Enter a valid JSON document.';
  }
}

export function PolicyEditor({
  arn,
  name,
  title,
  initial,
  unavailableReason,
  ...dialog
}: PolicyDialogProps & { title: 'Add policy' | 'Edit policy'; initial: string }) {
  const [text, setText] = useState(initial);
  const [edited, setEdited] = useState(false);
  const error = documentError(text);

  return (
    <StreamChangeDialog
      {...dialog}
      title={title}
      operation={POLICY_OPERATIONS.put}
      canSave={unavailableReason === undefined && error === undefined && text !== initial}
      save={async (endpoint, signal) => {
        await putResourcePolicy(endpoint, arn, text, signal);
        return `Resource policy saved for ${name}.`;
      }}
      fields={(pending) => (
        <>
          {unavailableReason !== undefined && <Alert type="info">{unavailableReason}</Alert>}
          <DocumentField
            label="Policy (JSON)"
            description="Enter a JSON document of up to 20480 bytes."
            errorText={edited ? error : undefined}
            value={text}
            onChange={(value) => {
              setEdited(true);
              setText(value);
            }}
            disabled={pending}
            rows={12}
          />
        </>
      )}
    />
  );
}

export function DeletePolicyDialog({ arn, name, unavailableReason, ...dialog }: PolicyDialogProps) {
  const change = useStreamChangeRequest({
    ...dialog,
    operation: POLICY_OPERATIONS.delete,
    canSave: unavailableReason === undefined,
    save: async (endpoint, signal) => {
      await deleteResourcePolicy(endpoint, arn, signal);
      return `Resource policy deleted for ${name}.`;
    },
  });
  let unavailable: ComponentProps<typeof ConfirmNameDialog>['unavailable'];
  if (unavailableReason !== undefined) unavailable = <Alert type="info">{unavailableReason}</Alert>;
  else if (change.unavailable) unavailable = null;

  return (
    <ConfirmNameDialog
      visible
      header="Delete resource policy?"
      body={
        <>
          This removes the policy from <ValueText kind="name" value={name} />. Type the stream name to confirm.
        </>
      }
      label="Stream name"
      name={name}
      action="Delete policy"
      pending={change.pending}
      unavailable={unavailable}
      feedback={change.refusal && <StreamChangeFailure refusal={change.refusal} endpoint={dialog.endpoint} />}
      onConfirm={() => void change.submit()}
      onDismiss={change.dismiss}
    />
  );
}
