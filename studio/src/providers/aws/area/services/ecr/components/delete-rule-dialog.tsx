import Alert from '@cloudscape-design/components/alert';
import { useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import { ConfirmNameDialog } from '../../../components/confirm-name-dialog';
import { DialogRefusal } from '../../../components/dialog-refusal';
import { actionFailureItem } from '../../../components/failure-states';
import { failureOf, usePageSignal } from '../../../components/use-token-listing';
import { ValueText } from '../../../components/value-text';
import { DELETE_RULE, deleteRule } from '../rules-api';
import { invalidateRuleQueries } from '../rules-queries';

interface DeleteRuleDialogProps {
  endpoint: string;
  prefix: string;
  onSubmitting: () => void;
  onDeleted: (prefix: string) => void;
  onUnavailable: () => void;
  onDismiss: () => void;
}

export function DeleteRuleDialog({
  endpoint,
  prefix,
  onSubmitting,
  onDeleted,
  onUnavailable,
  onDismiss,
}: DeleteRuleDialogProps) {
  const pageSignal = usePageSignal();
  const client = useQueryClient();
  const inFlight = useRef(false);
  const [pending, setPending] = useState(false);
  const [missing, setMissing] = useState<{ kind: 'not-found' }>();
  const [refusal, setRefusal] = useState<{ failure: RequestFailure }>();
  const failure = refusal?.failure;
  const unavailable = failure?.kind === 'not-implemented';
  const item = failure && actionFailureItem(failure, DELETE_RULE, endpoint);
  const feedback = item && (
    <DialogRefusal occurrence={refusal}>
      <Alert type={item.type} header={item.header}>
        {failure.kind === 'engine-did-not-answer' && `${DELETE_RULE} failed. Check the engine. `}
        {failure.kind === 'emulator-did-not-answer' && `${DELETE_RULE} failed. Check the emulator. `}
        {item.content}
      </Alert>
    </DialogRefusal>
  );

  async function handleConfirm() {
    if (inFlight.current || unavailable || missing) return;
    const signal = pageSignal();
    inFlight.current = true;
    setPending(true);
    setRefusal(undefined);
    try {
      onSubmitting();
      const result = await deleteRule(endpoint, prefix, signal);
      if (signal.aborted) return;
      if (result.kind === 'not-found') {
        setMissing(result);
        return;
      }
      await invalidateRuleQueries(client, endpoint, prefix);
      if (!signal.aborted) onDeleted(prefix);
    } catch (error) {
      if (signal.aborted) return;
      const refusal = failureOf(error, DELETE_RULE);
      setRefusal({ failure: refusal });
      if (refusal.kind === 'not-implemented') onUnavailable();
    } finally {
      if (!signal.aborted) {
        inFlight.current = false;
        setPending(false);
      }
    }
  }

  const missingFeedback = missing ? (
    <DialogRefusal occurrence={missing}>
      <Alert
        type="error"
        header={
          <>
            Rule <ValueText kind="name" value={prefix} /> not found
          </>
        }
      >
        Close this dialog, then refresh the list.
      </Alert>
    </DialogRefusal>
  ) : undefined;

  return (
    <ConfirmNameDialog
      visible
      header="Delete pull through cache rule?"
      body={
        <>
          Type <ValueText kind="name" value={prefix} /> to delete this rule. This removes the rule from your local
          emulator. Any referenced secret or role will remain.
        </>
      }
      label="ECR repository prefix"
      name={prefix}
      action="Delete rule"
      pending={pending}
      unavailable={unavailable ? feedback : missingFeedback}
      feedback={unavailable ? undefined : feedback}
      onConfirm={() => void handleConfirm()}
      onDismiss={() => {
        if (!inFlight.current) onDismiss();
      }}
    />
  );
}
