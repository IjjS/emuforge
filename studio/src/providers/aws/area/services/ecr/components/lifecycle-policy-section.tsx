import Button from '@cloudscape-design/components/button';

import { DELETE_LIFECYCLE_POLICY, GET_LIFECYCLE_POLICY, START_LIFECYCLE_POLICY_PREVIEW } from '../lifecycle-api';
import { lifecyclePolicyPath } from '../paths';
import { useLifecyclePolicy } from '../policy-queries';
import { layOutLifecyclePolicy } from '../policy-text';
import { PolicySection, type PolicySectionActions } from './repository-policy-section';

interface LifecyclePolicySectionProps extends PolicySectionActions {
  onStartPreview: () => void;
  previewPending: boolean;
  previewUnavailable: boolean;
}

export function LifecyclePolicySection({
  connection,
  name,
  deleteUnavailable,
  onDelete,
  onStartPreview,
  previewPending,
  previewUnavailable,
}: LifecyclePolicySectionProps) {
  const read = useLifecyclePolicy(connection.engineOrigin, name);
  const policyReason =
    read.isSuccess && read.data.kind === 'set'
      ? undefined
      : read.data?.kind === 'none'
        ? 'No lifecycle policy is set.'
        : 'The lifecycle policy is unavailable.';
  const startReason = previewUnavailable
    ? `${START_LIFECYCLE_POLICY_PREVIEW} is not implemented by the emulator.`
    : policyReason;

  return (
    <PolicySection
      title="Lifecycle policy"
      thing="lifecycle policy"
      connection={connection}
      read={read}
      readOperation={GET_LIFECYCLE_POLICY}
      editPath={lifecyclePolicyPath(name)}
      deleteReason={deleteUnavailable ? `${DELETE_LIFECYCLE_POLICY} is not implemented by the emulator.` : policyReason}
      onDelete={onDelete}
      format={layOutLifecyclePolicy}
      extraAction={
        <Button
          ariaLabel="Preview lifecycle policy"
          disabled={startReason !== undefined}
          disabledReason={startReason}
          loading={previewPending}
          onClick={onStartPreview}
        >
          Preview
        </Button>
      }
    />
  );
}
