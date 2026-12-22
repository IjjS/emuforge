import Alert from '@cloudscape-design/components/alert';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useEffectEvent, useRef, useState } from 'react';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import { AreaModal } from '../../../components/area-modal';
import { DialogRefusal } from '../../../components/dialog-refusal';
import type { AreaConnection } from '../../../components/emulator-line';
import { actionFailureItem, CodeAndMessage, ReadFailure, readFailureState } from '../../../components/failure-states';
import { failureOf, usePageSignal } from '../../../components/use-token-listing';
import { ValueText } from '../../../components/value-text';
import { startingRuleAuthentication, updateRuleInput, type RuleAuthentication } from '../rule-form';
import { DESCRIBE_RULES, UPDATE_RULE, updateRule } from '../rules-api';
import { invalidateRuleQueries, useRule } from '../rules-queries';
import { RuleAuthFields } from './rule-auth-fields';

interface EditRuleDialogProps {
  prefix: string;
  connection: AreaConnection;
  onDismiss: () => void;
  /** Reports dispatch so the list can retire an earlier validation. */
  onSubmitting?: () => void;
  /** Closes the dialog, announces success and starts the list again from page one. */
  onUpdated: (prefix: string) => void;
  /** Keeps Edit unavailable on the list after a 501 for its read or write. */
  onUnavailable: (operation: typeof DESCRIBE_RULES | typeof UPDATE_RULE) => void;
}

type SaveProblem =
  | { kind: 'not-found' }
  | { kind: 'credential-not-found'; failure: Extract<RequestFailure, { kind: 'other' }> }
  | { kind: 'refused'; failure: RequestFailure };

export function EditRuleDialog(props: EditRuleDialogProps) {
  return <EditRule key={JSON.stringify([props.connection.engineOrigin, props.prefix])} {...props} />;
}

function EditRule({ prefix, connection, onDismiss, onSubmitting, onUpdated, onUnavailable }: EditRuleDialogProps) {
  const endpoint = connection.engineOrigin;
  const queryClient = useQueryClient();
  const pageSignal = usePageSignal();
  const read = useRule(endpoint, prefix);
  const [draft, setDraft] = useState<RuleAuthentication>();
  const [pending, setPending] = useState(false);
  const [problem, setProblem] = useState<SaveProblem>();
  const inFlight = useRef(false);

  const rule = read.data?.kind === 'found' ? read.data.rule : undefined;
  const hasAuthentication =
    rule !== undefined && (rule.credentialArn !== undefined || rule.customRoleArn !== undefined);
  const storedPrefix = rule?.ecrRepositoryPrefix;
  const value = draft ?? startingRuleAuthentication(rule ?? {});
  const input =
    rule !== undefined && hasAuthentication && storedPrefix !== undefined
      ? updateRuleInput(storedPrefix, rule, value)
      : undefined;
  const readFailure = read.isError ? failureOf(read.error, DESCRIBE_RULES) : undefined;
  const refused = problem?.kind === 'refused' ? problem.failure : undefined;
  const feedback = refused && actionFailureItem(refused, UPDATE_RULE, endpoint);
  const missingSubmission = problem?.kind === 'not-found' ? problem : undefined;
  const missing = read.data?.kind === 'not-found' || missingSubmission !== undefined;
  const unavailableRead = readFailure?.kind === 'not-implemented';
  const unavailableSave = refused?.kind === 'not-implemented';
  const unchanged =
    hasAuthentication && storedPrefix !== undefined && input === undefined && !missing && !unavailableSave;

  const reportUnavailableRead = useEffectEvent(() => onUnavailable(DESCRIBE_RULES));
  useEffect(() => {
    if (unavailableRead) reportUnavailableRead();
  }, [unavailableRead]);

  async function handleSave() {
    if (
      inFlight.current ||
      input === undefined ||
      endpoint === undefined ||
      storedPrefix === undefined ||
      unavailableSave ||
      missing
    )
      return;

    const signal = pageSignal();
    inFlight.current = true;
    setPending(true);
    setProblem(undefined);
    try {
      onSubmitting?.();
      const result = await updateRule(endpoint, input, signal);
      if (signal.aborted) return;
      if (result.kind !== 'updated') {
        setProblem({ ...result });
        return;
      }
      await invalidateRuleQueries(queryClient, endpoint, storedPrefix);
      if (!signal.aborted) onUpdated(storedPrefix);
    } catch (error) {
      if (signal.aborted) return;
      const failure = failureOf(error, UPDATE_RULE);
      setProblem({ kind: 'refused', failure });
      if (failure.kind === 'not-implemented') onUnavailable(UPDATE_RULE);
    } finally {
      if (!signal.aborted) {
        inFlight.current = false;
        setPending(false);
      }
    }
  }

  function handleDismiss() {
    if (!inFlight.current) onDismiss();
  }

  const readState = readFailure && readFailureState(readFailure, connection, 'pull through cache rule');
  let readGuidance: string | undefined;
  if (readFailure?.kind === 'engine-did-not-answer') readGuidance = `${DESCRIBE_RULES} failed. Check the engine.`;
  if (readFailure?.kind === 'emulator-did-not-answer') readGuidance = `${DESCRIBE_RULES} failed. Check the emulator.`;
  if (readFailure?.kind === 'other') readGuidance = `${DESCRIBE_RULES} failed.`;
  const credentialError =
    problem?.kind === 'credential-not-found' ? (
      <>
        {UPDATE_RULE} failed. <CodeAndMessage code={problem.failure.code} message={problem.failure.message} />
      </>
    ) : undefined;

  const missingAlert = (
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
  );

  return (
    <AreaModal
      visible
      header="Edit pull through cache rule"
      closeAriaLabel="Close"
      onDismiss={handleDismiss}
      footer={
        <Box float="right">
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" disabled={pending} onClick={handleDismiss}>
              Cancel
            </Button>
            {(rule === undefined || hasAuthentication) && (
              <Button
                variant="primary"
                disabled={input === undefined || missing || unavailableSave}
                disabledReason={unchanged ? 'Change the credential or role to save.' : undefined}
                loading={pending}
                loadingText="Saving changes"
                onClick={() => void handleSave()}
              >
                Save changes
              </Button>
            )}
          </SpaceBetween>
        </Box>
      }
    >
      <SpaceBetween size="l">
        {read.isPending && <StatusIndicator type="loading">Loading pull through cache rule…</StatusIndicator>}
        {readState &&
          (unavailableRead ? (
            <div role="alert">
              <Alert type="info" header={readState.first}>
                {readState.detail}
              </Alert>
            </div>
          ) : (
            <ReadFailure
              state={
                readGuidance === undefined
                  ? readState
                  : {
                      ...readState,
                      detail: (
                        <>
                          {readGuidance} {readState.detail}
                        </>
                      ),
                    }
              }
              onRetry={() => void read.refetch()}
            />
          ))}
        {rule && (
          <KeyValuePairs
            columns={2}
            items={[
              { label: 'ECR repository prefix', value: <ValueText kind="name" value={storedPrefix} /> },
              { label: 'Upstream registry URL', value: <ValueText kind="address" value={rule.upstreamRegistryUrl} /> },
            ]}
          />
        )}
        {rule && !hasAuthentication && (
          <Box>
            This rule was created without a credential or role. Create an authenticated rule to change these settings.
          </Box>
        )}
        {rule && hasAuthentication && (
          <RuleAuthFields
            connection={connection}
            value={value}
            stored={rule}
            disabled={pending || missing}
            credentialError={credentialError}
            onChange={(next) => {
              setDraft(next);
              if (problem?.kind === 'credential-not-found' && next.credential?.arn !== value.credential?.arn) {
                setProblem(undefined);
              }
            }}
          />
        )}
        {missing &&
          (missingSubmission === undefined ? (
            <div role="alert">{missingAlert}</div>
          ) : (
            <DialogRefusal occurrence={missingSubmission}>{missingAlert}</DialogRefusal>
          ))}
        {feedback && (
          <DialogRefusal occurrence={problem}>
            <Alert type={feedback.type} header={feedback.header}>
              {refused.kind === 'engine-did-not-answer' && `${UPDATE_RULE} failed. Check the engine.`}
              {refused.kind === 'emulator-did-not-answer' && `${UPDATE_RULE} failed. Check the emulator. `}
              {feedback.content}
            </Alert>
          </DialogRefusal>
        )}
      </SpaceBetween>
    </AreaModal>
  );
}
