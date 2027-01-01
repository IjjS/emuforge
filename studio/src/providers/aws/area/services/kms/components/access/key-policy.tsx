import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import Header from '@cloudscape-design/components/header';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import type { TextareaProps } from '@cloudscape-design/components/textarea';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useLayoutEffect, useRef, useState } from 'react';

import { DiscardDialog } from '../../../../components/discard-dialog';
import { DocumentField } from '../../../../components/document-field';
import type { AreaConnection } from '../../../../components/emulator-line';
import { ReadFailure } from '../../../../components/failure-states';
import { failureOf, noEndpoint } from '../../../../components/use-token-listing';
import { ACCESS_OPERATIONS, getDefaultPolicy, hasDefaultPolicy, putDefaultPolicy } from '../../access-api';
import { connectionFailure, KMS_KEYS, readFailureState } from '../../queries';
import { AccessDialog } from './access-dialog';
import { ActionNotice } from './action-notice';
import type { AccessProps } from './access';
import { useAccessAction } from './use-access-action';
import { useFocusAfterDialog } from './use-focus-after-dialog';

const { listPolicies, getPolicy, putPolicy } = ACCESS_OPERATIONS;

function useDefaultPolicy(connection: AreaConnection, keyId: string, region: string | undefined) {
  const client = useQueryClient();
  const [attemptedRetry, setAttemptedRetry] = useState(false);
  const endpoint = connection.engineOrigin;
  const offline = connectionFailure(connection, listPolicies);
  if (offline === undefined && attemptedRetry) setAttemptedRetry(false);
  const enabled = endpoint !== undefined && (offline === undefined || attemptedRetry);
  const namesKey = [...KMS_KEYS.policyNames(keyId, region), endpoint];
  const policyKey = [...KMS_KEYS.defaultPolicy(keyId, region), endpoint];
  const names = useQuery({
    queryKey: namesKey,
    queryFn: ({ signal }) => hasDefaultPolicy(endpoint ?? noEndpoint(), keyId, signal, region),
    enabled,
    retry: false,
    gcTime: 0,
  });
  const policy = useQuery({
    queryKey: policyKey,
    queryFn: ({ signal }) => getDefaultPolicy(endpoint ?? noEndpoint(), keyId, signal, region),
    enabled: enabled && names.data === true,
    retry: false,
    gcTime: 0,
  });

  const failure = names.isError
    ? failureOf(names.error, listPolicies)
    : policy.isError && names.data === true
      ? failureOf(policy.error, getPolicy)
      : attemptedRetry
        ? undefined
        : offline;

  function refresh() {
    void client.invalidateQueries({ queryKey: namesKey, exact: true });
    void client.invalidateQueries({ queryKey: policyKey, exact: true });
  }

  function retry() {
    if (offline !== undefined) setAttemptedRetry(true);
    refresh();
  }

  return {
    document: names.data === true ? policy.data : undefined,
    fetching: names.isFetching || (names.data === true && policy.isFetching),
    loading: names.data === undefined || (names.data && policy.data === undefined),
    failure,
    failureCount: names.isError ? names.errorUpdateCount : policy.errorUpdateCount,
    refresh,
    retry,
  };
}

export function KeyPolicy({ connection, keyId, region, writesEnabled = true, keyMissing = false }: AccessProps) {
  const policy = useDefaultPolicy(connection, keyId, region);
  const failure = policy.failure;
  const recovery =
    failure === undefined
      ? undefined
      : readFailureState(failure, connection, `default key policy (${failure.operation})`);
  const action = useAccessAction(connection, writesEnabled, keyMissing);
  const [draft, setDraft] = useState<{ original: string; text: string }>();
  const [syntaxError, setSyntaxError] = useState<{ message: string }>();
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const textarea = useRef<TextareaProps.Ref>(null);
  const discardOpener = useRef<Element | null>(null);
  const restoreEditorFocus = useRef(false);
  const heading = useFocusAfterDialog(!keyMissing && draft !== undefined);
  const pending = action.pending === putPolicy;

  if (keyMissing) {
    if (draft !== undefined) setDraft(undefined);
    if (confirmDiscard) setConfirmDiscard(false);
  }

  useLayoutEffect(() => {
    if (syntaxError !== undefined) textarea.current?.focus();
  }, [syntaxError]);

  useLayoutEffect(() => {
    if (confirmDiscard || !restoreEditorFocus.current) return;
    restoreEditorFocus.current = false;
    // The alert's focus target loses its tabindex when the discard dialog takes focus.
    const focused = document.activeElement;
    if (focused === document.body || focused !== discardOpener.current) textarea.current?.focus();
  }, [confirmDiscard]);

  function handleSave() {
    if (draft === undefined) return;
    try {
      JSON.parse(draft.text);
    } catch (error) {
      action.clearFailure();
      setSyntaxError({
        message: error instanceof SyntaxError ? `Invalid JSON. ${error.message}` : 'Enter valid JSON.',
      });
      return;
    }
    void action.run(
      putPolicy,
      (endpoint, signal) => putDefaultPolicy(endpoint, keyId, draft.text, signal, region),
      'Key policy saved.',
      () => {
        setDraft(undefined);
        policy.refresh();
      },
    );
  }

  function handleDismiss() {
    if (draft?.text !== draft?.original) {
      discardOpener.current = document.activeElement;
      setConfirmDiscard(true);
    } else {
      setDraft(undefined);
    }
  }

  return (
    <Container
      header={
        <Header
          variant="h2"
          actions={
            <Button
              disabled={
                action.disabled(putPolicy) ||
                policy.failure !== undefined ||
                policy.fetching ||
                policy.document === undefined
              }
              onClick={() => {
                if (policy.document === undefined) return;
                action.clearFailure();
                setSyntaxError(undefined);
                setDraft({ original: policy.document, text: policy.document });
              }}
            >
              Edit key policy
            </Button>
          }
        >
          <span ref={heading} tabIndex={-1}>
            Key policy
          </span>
        </Header>
      }
    >
      <div className="aws-area-announcer" role="status" aria-atomic="true">
        {recovery !== undefined && (
          <span key={`${failure?.operation}:${policy.failureCount}`}>Key policy. {recovery.firstText}</span>
        )}
      </div>
      <SpaceBetween size="m">
        {action.unavailable.has(putPolicy) && draft === undefined && (
          <ActionNotice
            failure={{ kind: 'not-implemented', operation: putPolicy }}
            endpoint={connection.engineOrigin}
          />
        )}
        {recovery !== undefined ? (
          <ReadFailure state={recovery} onRetry={policy.retry} />
        ) : policy.loading ? (
          <StatusIndicator type="loading">Loading key policy…</StatusIndicator>
        ) : policy.document === undefined ? (
          <Box color="text-body-secondary">This key has no default policy.</Box>
        ) : (
          <Box variant="code" nativeAttributes={{ style: { whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' } }}>
            {policy.document}
          </Box>
        )}
      </SpaceBetween>
      {!keyMissing && draft !== undefined && (
        <AccessDialog
          title="Edit key policy"
          submitLabel="Save policy"
          size="large"
          pending={pending}
          disabled={action.disabled(putPolicy)}
          disconnected={action.disconnected}
          onDismiss={handleDismiss}
          onSubmit={handleSave}
        >
          <DocumentField
            label="Policy document"
            value={draft.text}
            onChange={(text) => {
              setSyntaxError(undefined);
              setDraft({ ...draft, text });
            }}
            errorText={syntaxError?.message}
            disabled={pending}
            textareaRef={textarea}
            rows={16}
          />
          {action.failure !== undefined && (
            <ActionNotice failure={action.failure} endpoint={connection.engineOrigin} focusOnFailure />
          )}
        </AccessDialog>
      )}
      <DiscardDialog
        visible={!keyMissing && confirmDiscard}
        onAnswer={(answer) => {
          restoreEditorFocus.current = answer === 'keep';
          setConfirmDiscard(false);
          if (answer === 'discard') setDraft(undefined);
        }}
      />
    </Container>
  );
}
