import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import CopyToClipboard from '@cloudscape-design/components/copy-to-clipboard';
import Header from '@cloudscape-design/components/header';
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import { useMutation } from '@tanstack/react-query';
import { useRef, useState } from 'react';

import { refusalMessage, reportedServiceCode } from '../../../../../../lib/aws/request';
import { CopyValue } from '../../../components/copy-value';
import type { AreaConnection } from '../../../components/emulator-line';
import { actionFailureItem, CodeAndMessage, ReadFailure, readFailureState } from '../../../components/failure-states';
import { usePageFlash, type FlashItem } from '../../../components/page-flash';
import { failureOf, noEndpoint, usePageSignal } from '../../../components/use-token-listing';
import {
  DELETE_REGISTRY_POLICY,
  GET_REGISTRY_POLICY,
  PUT_REGISTRY_POLICY,
  deleteRegistryPolicy,
  putRegistryPolicy,
} from '../registry-policy-api';
import { useRegistryPolicy } from '../registry-policy-queries';
import {
  RegistryPolicyDialog,
  type RegistryPolicyDialogState,
  type RegistryPolicyWrite,
} from './registry-policy-dialog';

const unavailableReason = (operation: string) => `${operation} is not implemented by the emulator.`;

export function RegistryPolicySection({ connection }: { connection: AreaConnection }) {
  return <PolicySection key={connection.engineOrigin} connection={connection} />;
}

function PolicySection({ connection }: { connection: AreaConnection }) {
  const endpoint = connection.engineOrigin;
  const flash = usePageFlash();
  const signal = usePageSignal();
  const { read, refresh, refreshAfterWrite } = useRegistryPolicy(endpoint);
  const [dialog, setDialog] = useState<RegistryPolicyDialogState | null>(null);
  const [feedback, setFeedback] = useState<FlashItem>();
  const [unavailable, setUnavailable] = useState<string[]>([]);
  const writing = useRef(false);
  const refreshingEditor = dialog !== null && dialog.kind !== 'delete' && dialog.initial === undefined;

  if (refreshingEditor && read.isSuccess) {
    const expectedKind = dialog.kind === 'create' ? 'none' : 'set';
    if (read.data.kind !== expectedKind) {
      setDialog(null);
    } else {
      setDialog({ kind: dialog.kind, initial: read.data.kind === 'set' ? (read.data.policyText ?? '') : '' });
    }
  }

  const mutation = useMutation({
    mutationFn: async ({ write, writeSignal }: { write: RegistryPolicyWrite; writeSignal: AbortSignal }) => {
      const target = endpoint ?? noEndpoint();
      if (write.kind === 'delete') return deleteRegistryPolicy(target, writeSignal);
      await putRegistryPolicy(target, write.policyText, writeSignal);
      return { kind: 'saved' as const };
    },
    onSuccess: async (result, { writeSignal }) => {
      if (writeSignal.aborted) return;
      setDialog(null);
      flash.show([
        result.kind === 'missing'
          ? {
              type: 'error',
              header: 'Registry policy was not found.',
              content: <CodeAndMessage code={result.failure.code} message={result.failure.message} />,
            }
          : {
              type: 'success',
              content: result.kind === 'deleted' ? 'Registry policy deleted.' : 'Registry policy saved.',
            },
      ]);
      await refreshAfterWrite();
    },
    onError: (error, { write, writeSignal }) => {
      if (writeSignal.aborted) return;
      const deleting = write.kind === 'delete';
      const operation = deleting ? DELETE_REGISTRY_POLICY : PUT_REGISTRY_POLICY;
      const failure = failureOf(error, operation);
      const item = actionFailureItem(failure, operation, endpoint);
      if (failure.kind === 'not-implemented') {
        setUnavailable((current) => [...current, operation]);
        setFeedback(item);
        return;
      }
      const code =
        failure.kind === 'other'
          ? failure.code
          : failure.kind === 'access-denied'
            ? (reportedServiceCode(failure) ?? 'AccessDenied')
            : undefined;
      setFeedback({
        type: 'error',
        header: deleting ? 'Could not delete registry policy.' : 'Could not save registry policy.',
        content:
          code === undefined ? (
            <>
              {item.header} {item.content}
            </>
          ) : (
            <CodeAndMessage code={code} message={refusalMessage(failure)} />
          ),
      });
    },
    onSettled: () => {
      writing.current = false;
    },
  });

  function handleOpen(kind: RegistryPolicyDialogState['kind']) {
    if (dialog !== null || writing.current) return;
    setFeedback(undefined);
    setDialog({ kind });
    if (kind !== 'delete') refresh();
  }

  function handleDismiss() {
    if (!writing.current) setDialog(null);
  }

  function handleWrite(write: RegistryPolicyWrite) {
    if (writing.current) return;
    writing.current = true;
    setFeedback(undefined);
    mutation.mutate({ write, writeSignal: signal() });
  }

  const failure = read.isError ? failureOf(read.error, GET_REGISTRY_POLICY) : undefined;
  const readUnavailable = failure?.kind === 'not-implemented';
  const writeReason = unavailable.includes(PUT_REGISTRY_POLICY) ? unavailableReason(PUT_REGISTRY_POLICY) : undefined;
  const deleteReason = unavailable.includes(DELETE_REGISTRY_POLICY)
    ? unavailableReason(DELETE_REGISTRY_POLICY)
    : undefined;
  const readState = failure && readFailureState(failure, connection, 'registry policy');
  const recoveryHint =
    failure?.kind === 'engine-did-not-answer'
      ? 'Check that the EmuForge engine is running, then retry.'
      : failure?.kind === 'emulator-did-not-answer'
        ? 'Check that the local emulator is running on the configured port, then retry.'
        : undefined;
  const readStatus =
    readUnavailable && readState ? (
      <SpaceBetween size="xxs">
        <StatusIndicator type={readState.type}>{readState.first}</StatusIndicator>
        <Box variant="p">{readState.detail}</Box>
      </SpaceBetween>
    ) : readState ? (
      <ReadFailure
        state={
          recoveryHint === undefined
            ? readState
            : {
                ...readState,
                detail: (
                  <>
                    {readState.detail} {recoveryHint}
                  </>
                ),
              }
        }
        onRetry={refresh}
      />
    ) : (
      <StatusIndicator type="loading">Loading registry policy…</StatusIndicator>
    );
  const policy = read.data;
  // Keep the opening control mounted while the dialog uses it for focus restoration.
  const actionKind = dialog === null ? policy?.kind : dialog.kind === 'create' ? 'none' : 'set';

  return (
    <Container
      header={
        <Header
          variant="h2"
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button
                ariaLabel="Refresh registry policy"
                iconName="refresh"
                disabled={readUnavailable}
                disabledReason={readUnavailable ? unavailableReason(GET_REGISTRY_POLICY) : undefined}
                onClick={refresh}
              />
              {actionKind === 'none' && (
                <Button
                  disabled={writeReason !== undefined}
                  disabledReason={writeReason}
                  onClick={() => handleOpen('create')}
                >
                  Create registry policy
                </Button>
              )}
              {actionKind === 'set' && (
                <Button
                  ariaLabel="Edit registry policy"
                  disabled={writeReason !== undefined}
                  disabledReason={writeReason}
                  onClick={() => handleOpen('edit')}
                >
                  Edit
                </Button>
              )}
              {actionKind === 'set' && (
                <Button
                  ariaLabel="Delete registry policy"
                  disabled={deleteReason !== undefined}
                  disabledReason={deleteReason}
                  onClick={() => handleOpen('delete')}
                >
                  Delete
                </Button>
              )}
            </SpaceBetween>
          }
        >
          Registry policy
        </Header>
      }
    >
      {policy === undefined && !refreshingEditor && readStatus}
      {policy?.kind === 'none' && <Box>No registry policy</Box>}
      {policy?.kind === 'set' && (
        <SpaceBetween size="m">
          {policy.registryId !== undefined && (
            <KeyValuePairs
              items={[
                {
                  label: 'Registry ID',
                  value: <CopyValue label="Registry ID" kind="fixed" value={policy.registryId} />,
                },
              ]}
            />
          )}
          {policy.policyText !== undefined && (
            <SpaceBetween size="xs">
              <Header
                variant="h3"
                actions={
                  <CopyToClipboard
                    textToCopy={policy.policyText}
                    copyButtonText="Copy"
                    copyButtonAriaLabel="Copy policy document"
                    copySuccessText="Policy document copied"
                    copyErrorText="Policy document could not be copied"
                    popoverRenderWithPortal={false}
                  />
                }
              >
                Policy document
              </Header>
              <Box variant="pre" nativeAttributes={{ style: { whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' } }}>
                {policy.policyText}
              </Box>
            </SpaceBetween>
          )}
        </SpaceBetween>
      )}
      {dialog !== null && (
        <RegistryPolicyDialog
          dialog={dialog}
          pending={mutation.isPending}
          unavailable={dialog.kind === 'delete' ? deleteReason : writeReason}
          feedback={feedback}
          readStatus={refreshingEditor ? readStatus : null}
          onDismiss={handleDismiss}
          onWrite={handleWrite}
        />
      )}
    </Container>
  );
}
