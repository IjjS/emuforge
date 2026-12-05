import Button from '@cloudscape-design/components/button';
import { useRef, useState } from 'react';

import { actionFailureItem } from '../../../components/failure-states';
import type { FlashItem } from '../../../components/page-flash';
import { failureOf } from '../../../components/use-token-listing';
import { DELETE_LIFECYCLE_POLICY, GET_LIFECYCLE_POLICY, START_LIFECYCLE_POLICY_PREVIEW } from '../lifecycle-api';
import { lifecyclePolicyPath } from '../paths';
import { useLifecyclePolicy, useStartLifecyclePolicyPreview } from '../policy-queries';
import { layOutLifecyclePolicy } from '../policy-text';
import { PolicySection, type PolicySectionActions } from './repository-policy-section';

interface LifecyclePolicySectionProps extends PolicySectionActions {
  onPreviewStarted: () => void;
  onPreviewFailed: (item: FlashItem) => void;
}

export function LifecyclePolicySection({
  connection,
  name,
  deleteUnavailable,
  onDelete,
  onPreviewStarted,
  onPreviewFailed,
}: LifecyclePolicySectionProps) {
  const endpoint = connection.engineOrigin;
  const read = useLifecyclePolicy(endpoint, name);
  const start = useStartLifecyclePolicyPreview(endpoint, name);
  const starting = useRef(false);
  const [startUnavailable, setStartUnavailable] = useState(false);
  const policyReason =
    read.isSuccess && read.data.kind === 'set'
      ? undefined
      : read.data?.kind === 'none'
        ? 'No lifecycle policy is set.'
        : 'The lifecycle policy is unavailable.';
  const startReason = startUnavailable
    ? `${START_LIFECYCLE_POLICY_PREVIEW} is not implemented by the emulator.`
    : policyReason;

  function handleStart() {
    if (starting.current || startReason !== undefined) return;
    starting.current = true;
    start.mutate(undefined, {
      onSuccess: () => {
        starting.current = false;
        onPreviewStarted();
      },
      onError: (error) => {
        starting.current = false;
        const failure = failureOf(error, START_LIFECYCLE_POLICY_PREVIEW);
        if (failure.kind === 'not-implemented') setStartUnavailable(true);
        onPreviewFailed(actionFailureItem(failure, START_LIFECYCLE_POLICY_PREVIEW, endpoint));
      },
    });
  }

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
          loading={start.isPending}
          onClick={handleStart}
        >
          Preview
        </Button>
      }
    />
  );
}
