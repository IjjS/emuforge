import Alert from '@cloudscape-design/components/alert';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';
import Link from '@cloudscape-design/components/link';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import { useRef, useState } from 'react';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import { AreaModal } from '../../../components/area-modal';
import type { AreaConnection } from '../../../components/emulator-line';
import { actionFailureItem } from '../../../components/failure-states';
import { useFollow } from '../../../components/use-follow';
import { failureOf, usePageSignal } from '../../../components/use-token-listing';
import { ValueText } from '../../../components/value-text';
import { useTargetAccess } from '../queries';
import { allowTargetAccess, type SavedTargetAccess, type TargetAccessGrantResult } from '../target-access-api';

const verdictText = {
  allowed: 'Allowed for this rule',
  denied: 'An explicit deny blocks this rule.',
  unknown: 'Studio cannot determine access from this policy.',
  'destination-missing': 'The destination was not found.',
  unsupported: 'This target type does not support access checks in Studio.',
  changed: 'The rule or target changed. Refresh the rule before trying again.',
} as const;

type Submission =
  | Exclude<TargetAccessGrantResult, { kind: 'confirmed' }>
  | { kind: 'saving' }
  | { kind: 'check-failed'; failure: RequestFailure };

interface TargetAccessDialogProps {
  connection: AreaConnection & { engineOrigin: string };
  target: SavedTargetAccess;
  changed?: boolean | undefined;
  canGrant: boolean;
  onDismiss: () => void;
  onRefreshRule: () => void;
  onConfirmed: () => void;
}

function AccessFailure({ failure, endpoint }: { failure: RequestFailure; endpoint: string }) {
  const item = actionFailureItem(failure, failure.operation, endpoint);
  const follow = useFollow();
  const recovery =
    failure.kind === 'engine-did-not-answer'
      ? 'Check that the EmuForge engine is running.'
      : failure.kind === 'emulator-did-not-answer'
        ? 'Check that the local emulator is running and reachable from the engine.'
        : undefined;
  return (
    <Alert type={item.type === 'info' ? 'info' : 'error'} header={item.header}>
      <SpaceBetween size="xxs">
        {item.content}
        {recovery && (
          <Box variant="p">
            {recovery}{' '}
            <Link href="/" onFollow={follow}>
              Connection status
            </Link>
          </Box>
        )}
      </SpaceBetween>
    </Alert>
  );
}

export function TargetAccessDialog({
  connection,
  target,
  changed = false,
  canGrant,
  onDismiss,
  onRefreshRule,
  onConfirmed,
}: TargetAccessDialogProps) {
  const endpoint = connection.engineOrigin;
  const [submission, setSubmission] = useState<Submission>();
  const [unavailableWrite, setUnavailableWrite] = useState<RequestFailure>();
  const busy = useRef(false);
  const pageSignal = usePageSignal();
  const read = useTargetAccess(changed || submission ? undefined : endpoint, target);

  const saving = submission?.kind === 'saving';
  const verdict = changed ? 'changed' : (submission?.kind ?? read.value?.kind);
  const grant = !changed && read.value?.kind === 'missing' ? read.value.grant : undefined;
  const accepted = submission?.kind === 'unconfirmed';
  const refused = submission?.kind === 'refused';
  const failure = submission && 'failure' in submission ? submission.failure : read.failure;
  const readUnavailable =
    verdict === 'check-failed' ? failure?.kind === 'not-implemented' : read.failure?.kind === 'not-implemented';

  function handleCheck() {
    if (busy.current || readUnavailable) return;
    setSubmission(undefined);
    read.refresh();
  }

  async function handleGrant() {
    if (busy.current || !canGrant || grant === undefined || unavailableWrite) return;
    busy.current = true;
    const signal = pageSignal();
    setSubmission({ kind: 'saving' });
    try {
      const result = await allowTargetAccess(endpoint, target, signal);
      if (signal.aborted) return;
      if (result.kind === 'confirmed') {
        onConfirmed();
        return;
      }
      if (result.kind === 'refused' && result.failure.kind === 'not-implemented') {
        setUnavailableWrite(result.failure);
      }
      setSubmission(result);
    } catch (error) {
      if (!signal.aborted) setSubmission({ kind: 'check-failed', failure: failureOf(error, 'Check access') });
    } finally {
      busy.current = false;
    }
  }

  function handleDismiss() {
    if (!busy.current) onDismiss();
  }

  return (
    <AreaModal
      visible
      size="medium"
      header="EventBridge access"
      closeAriaLabel="Close dialog"
      onDismiss={handleDismiss}
      footer={
        <Box float="right">
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" disabled={saving} onClick={handleDismiss}>
              Cancel
            </Button>
            {verdict === 'changed' && !saving ? (
              <Button variant="primary" onClick={onRefreshRule}>
                Refresh rule
              </Button>
            ) : (
              <Button
                variant={grant || saving ? 'normal' : 'primary'}
                disabled={saving || readUnavailable}
                loading={read.loading}
                loadingText="Checking access"
                onClick={handleCheck}
              >
                Check again
              </Button>
            )}
            {(grant || saving || (refused && unavailableWrite)) && (
              <Button
                variant="primary"
                disabled={!canGrant || changed || unavailableWrite !== undefined}
                loading={saving}
                loadingText="Saving permission"
                onClick={() => void handleGrant()}
              >
                Allow EventBridge
              </Button>
            )}
          </SpaceBetween>
        </Box>
      }
    >
      <SpaceBetween size="m">
        <Box variant="p">This checks the target policy. It does not confirm delivery.</Box>
        <KeyValuePairs
          columns={1}
          items={[
            { label: 'Target ID', value: <ValueText kind="name" value={target.targetId} /> },
            { label: 'Target ARN', value: <ValueText kind="address" value={target.targetArn} /> },
            { label: 'Rule ARN', value: <ValueText kind="address" value={target.ruleArn} /> },
          ]}
        />
        {read.loading && <StatusIndicator type="loading">Checking access</StatusIndicator>}
        {saving && <StatusIndicator type="loading">Saving permission</StatusIndicator>}
        {verdict && verdict in verdictText && (
          <StatusIndicator type={verdict === 'allowed' ? 'success' : 'warning'}>
            {verdictText[verdict as keyof typeof verdictText]}
          </StatusIndicator>
        )}
        {grant && (
          <SpaceBetween size="s">
            <StatusIndicator type="warning">Permission needed</StatusIndicator>
            <Box variant="p">Add a statement for this rule and keep the existing statements.</Box>
            <KeyValuePairs
              columns={1}
              items={[
                { label: 'Principal', value: <ValueText kind="address" value={grant.principal} /> },
                { label: 'Actions', value: <ValueText kind="fixed" value={grant.actions.join(', ')} /> },
                { label: 'Resource', value: <ValueText kind="address" value={grant.resource} /> },
                { label: 'Rule scope', value: <ValueText kind="address" value={grant.sourceArn} /> },
              ]}
            />
          </SpaceBetween>
        )}
        {refused && (
          <Alert type="error">
            Could not save permission for <ValueText kind="name" value={target.targetId} />.
          </Alert>
        )}
        {accepted && (
          <Alert type="warning">The write succeeded, but Studio could not confirm access. Check again.</Alert>
        )}
        {accepted && 'access' in submission && submission.access.kind !== 'missing' && (
          <Box variant="p">{verdictText[submission.access.kind]}</Box>
        )}
        {failure && <AccessFailure failure={failure} endpoint={endpoint} />}
        {grant && unavailableWrite && <AccessFailure failure={unavailableWrite} endpoint={endpoint} />}
      </SpaceBetween>
    </AreaModal>
  );
}
