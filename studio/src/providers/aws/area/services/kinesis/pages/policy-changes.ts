import { useEffect, useRef, useState } from 'react';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import type { PolicyAction, PolicyFailures } from '../components/policy-section';
import { isActive } from '../format';
import { POLICY_OPERATIONS } from '../policy-api';
import { useStreamPolicy } from '../queries';
import { isMissingKinesisResource, type StreamDetails } from '../streams-api';

interface PolicyEdit {
  action: PolicyAction;
  arn: string;
  initial: string;
}

export function usePolicyChanges({
  endpoint,
  stream,
  lastArn,
  summaryLoading,
  refreshSummary,
  onMissingRefusal,
  onSaved,
}: {
  endpoint: string | undefined;
  stream: StreamDetails | undefined;
  lastArn: string | undefined;
  summaryLoading: boolean;
  refreshSummary: () => void;
  onMissingRefusal: (failure: RequestFailure | undefined) => void;
  onSaved: (message: string) => void;
}) {
  const arn = summaryLoading ? lastArn : stream?.arn;
  const read = useStreamPolicy(endpoint, arn);
  const [edit, setEdit] = useState<PolicyEdit>();
  const [failures, setFailures] = useState<PolicyFailures>({});
  const rechecked = useRef<RequestFailure>(undefined);
  const failure = read.failure;

  useEffect(() => {
    if (failure === undefined || !isMissingKinesisResource(failure) || rechecked.current === failure) return;
    // A summary already in flight can distinguish a missing stream from a missing policy.
    rechecked.current = failure;
    onMissingRefusal(failure);
    if (!summaryLoading) refreshSummary();
  }, [failure, onMissingRefusal, refreshSummary, summaryLoading]);

  const value = read.value;
  const initial = value?.kind === 'set' ? value.text : value?.kind === 'none' ? '' : undefined;
  let unavailableReason: string | undefined;
  if (summaryLoading) unavailableReason = 'Loading stream';
  else if (stream !== undefined && !isActive(stream.status)) unavailableReason = 'Available once the stream is active.';
  else if (read.loading) unavailableReason = 'Loading resource policy';
  else if (!arn || initial === undefined) unavailableReason = 'Resource policy is unavailable.';

  function open(action: PolicyAction) {
    const operation = action === 'Delete policy' ? POLICY_OPERATIONS.delete : POLICY_OPERATIONS.put;
    if (!arn || initial === undefined || unavailableReason !== undefined || failures[operation] !== undefined) return;
    onMissingRefusal(undefined);
    setEdit({ action, arn, initial });
  }

  function handleFailure(refusal: RequestFailure) {
    if (refusal.kind === 'not-implemented') {
      const operation = edit?.action === 'Delete policy' ? POLICY_OPERATIONS.delete : POLICY_OPERATIONS.put;
      setFailures((current) => ({ ...current, [operation]: refusal }));
    }
    if (isMissingKinesisResource(refusal)) {
      onMissingRefusal(refusal);
      refreshSummary();
      read.refresh();
    }
  }

  const snapshotChanged =
    edit !== undefined &&
    (edit.arn !== arn || edit.initial !== initial || (edit.action === 'Add policy') !== (value?.kind === 'none'));
  const dialogReason =
    unavailableReason ??
    (snapshotChanged ? 'The resource policy changed. Reopen the dialog to use the current policy.' : undefined);

  return {
    read,
    failures,
    unavailableReason,
    open,
    dismiss: () => setEdit(undefined),
    edit,
    dialogReason,
    onFailure: handleFailure,
    onSaved: (message: string) => {
      setEdit(undefined);
      onMissingRefusal(undefined);
      onSaved(message);
      read.refresh();
    },
  };
}
