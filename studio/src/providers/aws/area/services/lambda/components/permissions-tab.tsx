import Alert from '@cloudscape-design/components/alert';
import Box from '@cloudscape-design/components/box';
import Button, { type ButtonProps } from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import Header from '@cloudscape-design/components/header';
import Link from '@cloudscape-design/components/link';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import type { InputProps } from '@cloudscape-design/components/input';
import { useId, useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';

import {
  refusalMessage,
  reportedServiceCode,
  type RequestFailure,
  UNREADABLE_ANSWER,
} from '../../../../../../lib/aws/request';
import { AreaModal } from '../../../components/area-modal';
import type { AreaConnection } from '../../../components/emulator-line';
import { actionFailureItem, Code, readFailureState } from '../../../components/failure-states';
import { useFollow } from '../../../components/use-follow';
import { ValueText } from '../../../components/value-text';
import { ADD_PERMISSION, GET_POLICY, REMOVE_PERMISSION, UNREADABLE_POLICY } from '../policy-api';
import {
  CONDITION_FIELDS,
  INITIAL_PERMISSION,
  PERMISSION_FIELDS,
  permissionFieldError,
  permissionFields,
  type PermissionDraft,
} from '../policy-form';
import type { useFunctionPolicy } from '../policy-queries';
import { PermissionAddFields } from './permission-add-fields';
import { PermissionStatement } from './permission-statement';

type Policy = ReturnType<typeof useFunctionPolicy>;
type Refusal = { failure: RequestFailure };
type Dialog = { kind: 'add'; draft: PermissionDraft } | { kind: 'remove'; statementId: string };

function CanRecoverConnection({ failure }: { failure: RequestFailure }) {
  const follow = useFollow();
  return failure.kind === 'engine-did-not-answer' || failure.kind === 'emulator-did-not-answer' ? (
    <Link href="/" onFollow={follow}>
      Connection status
    </Link>
  ) : null;
}

function PolicyReadFailure({
  failure,
  connection,
  onRetry,
}: {
  failure: RequestFailure;
  connection: AreaConnection;
  onRetry: () => void;
}) {
  const state = readFailureState(failure, connection, 'policy');
  const unsupported = failure.kind === 'not-implemented';
  const isUnreadable =
    failure.operation === GET_POLICY && failure.kind === 'other' && failure.code === UNREADABLE_ANSWER;
  return (
    <SpaceBetween size="xs">
      <StatusIndicator type={state.type}>{unsupported ? state.first : 'Could not load policy.'}</StatusIndicator>
      {isUnreadable ? (
        UNREADABLE_POLICY
      ) : (
        <SpaceBetween size="xxs">
          {failure.kind !== 'other' && !unsupported && state.first}
          {failure.operation !== GET_POLICY && !unsupported && (
            <div>
              <Code>{failure.operation}</Code>
            </div>
          )}
          <div>{state.detail}</div>
        </SpaceBetween>
      )}
      <CanRecoverConnection failure={failure} />
      {!unsupported && (
        <div>
          <Button onClick={onRetry}>Retry</Button>
        </div>
      )}
    </SpaceBetween>
  );
}

function PolicyWriteFailure({
  refusal,
  action,
  stale,
  connection,
}: {
  refusal: Refusal;
  action: 'add' | 'remove';
  stale: boolean;
  connection: AreaConnection;
}) {
  const { failure } = refusal;
  const titleId = useId();
  const detailId = useId();
  const notice = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    notice.current?.focus({ preventScroll: true });
    notice.current?.scrollIntoView?.({ block: 'start', inline: 'nearest' });
  }, [refusal]);

  const state = actionFailureItem(failure, failure.operation, connection.engineOrigin);
  const code = reportedServiceCode(failure);
  return (
    <div ref={notice} role="group" tabIndex={-1} aria-labelledby={titleId} aria-describedby={detailId}>
      <Alert
        type={state.type === 'info' ? 'info' : 'error'}
        header={<span id={titleId}>Could not {action} permission.</span>}
      >
        <div id={detailId}>
          <SpaceBetween size="xs">
            {failure.kind !== 'other' && <div>{state.header}</div>}
            {failure.kind !== 'other' && code !== undefined && (
              <div>
                <Code>{code}</Code>
              </div>
            )}
            {failure.kind === 'other' ? (
              <Box>
                <Code>{failure.code}</Code>
                {refusalMessage(failure) !== undefined && (
                  <>
                    : <ValueText kind="text" value={refusalMessage(failure)} />
                  </>
                )}
              </Box>
            ) : (
              state.content
            )}
            <CanRecoverConnection failure={failure} />
            {stale && <div>Close this dialog and refresh the policy before trying again.</div>}
          </SpaceBetween>
        </div>
      </Alert>
    </div>
  );
}

export function PermissionsTab({
  name,
  connection,
  policy,
}: {
  name: string;
  connection: AreaConnection;
  policy: Policy;
}) {
  const [dialog, setDialog] = useState<Dialog>();
  const [refusal, setRefusal] = useState<Refusal>();
  const [checked, setChecked] = useState(false);
  const fieldRefs = useRef<Partial<Record<keyof PermissionDraft, InputProps.Ref | null>>>({});
  const opener = useRef<HTMLElement | null>(null);
  const dismissed = useRef(false);
  const refreshButton = useRef<ButtonProps.Ref>(null);
  const actions = useRef<HTMLDivElement>(null);
  const canRefresh = policy.failure?.kind !== 'not-implemented';
  const canAdd = policy.usable && !policy.pending && !policy.blockedOperations.includes(ADD_PERMISSION);
  const canRemove = policy.usable && !policy.pending && !policy.blockedOperations.includes(REMOVE_PERMISSION);

  useLayoutEffect(() => {
    if (dialog !== undefined || !dismissed.current) return;
    dismissed.current = false;
    const previous = opener.current;
    if (previous?.isConnected && !previous.matches(':disabled, [aria-disabled="true"]')) {
      previous.focus();
    } else if (canRefresh) {
      refreshButton.current?.focus();
    } else {
      actions.current?.focus();
    }
  }, [dialog, canRefresh]);

  function open(next: Dialog) {
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setRefusal(undefined);
    setChecked(false);
    setDialog(next);
  }

  function close() {
    dismissed.current = true;
    setDialog(undefined);
  }

  async function handleSubmit() {
    if (dialog === undefined || policy.pending) return;
    if (dialog.kind === 'add') {
      const invalid = [...PERMISSION_FIELDS, ...CONDITION_FIELDS].find(
        (field) => permissionFieldError(field, dialog.draft[field.key]) !== undefined,
      );
      if (invalid !== undefined) {
        flushSync(() => setChecked(true));
        fieldRefs.current[invalid.key]?.focus();
        return;
      }
    }

    const result = await policy.submit(
      dialog.kind === 'add'
        ? { operation: ADD_PERMISSION, fields: permissionFields(dialog.draft) }
        : { operation: REMOVE_PERMISSION, statementId: dialog.statementId },
    );
    if (result === undefined) return;
    if (result.failure === undefined) {
      close();
    } else {
      if (dialog.kind === 'add') policy.rememberDraft(dialog.draft);
      setRefusal({ failure: result.failure });
    }
  }

  const writeAllowed = dialog?.kind === 'add' ? canAdd : canRemove && refusal === undefined;
  const feedback = policy.loading ? (
    <StatusIndicator type="loading">Loading policy</StatusIndicator>
  ) : policy.failure ? (
    <PolicyReadFailure connection={connection} failure={policy.failure} onRetry={policy.refresh} />
  ) : policy.data?.kind === 'absent' ? (
    <Box>This function has no resource-based policy.</Box>
  ) : policy.data?.statements.length === 0 ? (
    <Box>This policy has no statements.</Box>
  ) : undefined;

  return (
    <SpaceBetween size="m">
      <Container
        disableContentPaddings={feedback === undefined}
        header={
          <Header
            variant="h2"
            actions={
              <div ref={actions} tabIndex={-1}>
                <SpaceBetween direction="horizontal" size="xs">
                  <Button
                    ref={refreshButton}
                    iconName="refresh"
                    loading={policy.loading && canRefresh}
                    disabled={!canRefresh || policy.pending}
                    onClick={policy.refresh}
                  >
                    Refresh policy
                  </Button>
                  <Button
                    variant="primary"
                    disabled={!canAdd}
                    onClick={() => open({ kind: 'add', draft: policy.draft ?? INITIAL_PERMISSION })}
                  >
                    Add permission
                  </Button>
                </SpaceBetween>
              </div>
            }
          >
            Resource-based policy
          </Header>
        }
      >
        {feedback}
      </Container>
      {!policy.loading &&
        !policy.failure &&
        policy.data?.kind === 'present' &&
        policy.data.statements.map((statement) => (
          <PermissionStatement
            key={statement.Sid}
            statement={statement}
            actions={
              <Button
                ariaLabel={`Remove permission ${statement.Sid}`}
                disabled={!canRemove}
                onClick={() => open({ kind: 'remove', statementId: statement.Sid })}
              >
                Remove permission
              </Button>
            }
          />
        ))}
      {dialog && (
        <AreaModal
          visible
          header={dialog.kind === 'add' ? 'Add permission' : 'Remove permission'}
          closeAriaLabel="Close"
          onDismiss={() => {
            if (!policy.pending) close();
          }}
          footer={
            <Box float="right">
              <SpaceBetween direction="horizontal" size="xs">
                <Button variant="link" disabled={policy.pending} onClick={close}>
                  Cancel
                </Button>
                <Button
                  variant="primary"
                  loading={policy.pending}
                  disabled={!policy.pending && !writeAllowed}
                  onClick={() => void handleSubmit()}
                >
                  {dialog.kind === 'add' ? 'Add permission' : 'Remove permission'}
                </Button>
              </SpaceBetween>
            </Box>
          }
        >
          <SpaceBetween size="m">
            {refusal && (
              <PolicyWriteFailure refusal={refusal} action={dialog.kind} stale={policy.stale} connection={connection} />
            )}
            {dialog.kind === 'add' ? (
              <PermissionAddFields
                draft={dialog.draft}
                pending={policy.pending}
                checked={checked}
                onFieldRef={(key, input) => {
                  fieldRefs.current[key] = input;
                }}
                onChange={(draft) => {
                  setDialog({ kind: 'add', draft });
                  if (refusal !== undefined || policy.draft !== undefined) policy.rememberDraft(draft);
                }}
              />
            ) : (
              <Box variant="p">
                Remove statement <ValueText kind="name" value={dialog.statementId} /> from the resource-based policy of{' '}
                <ValueText kind="name" value={name} />?
              </Box>
            )}
          </SpaceBetween>
        </AreaModal>
      )}
    </SpaceBetween>
  );
}
