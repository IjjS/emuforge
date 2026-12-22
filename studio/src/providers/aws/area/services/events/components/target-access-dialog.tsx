import Alert from '@cloudscape-design/components/alert';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';
import Link from '@cloudscape-design/components/link';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import { useEffect, useRef, useState } from 'react';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import { AreaModal } from '../../../components/area-modal';
import { DialogRefusal } from '../../../components/dialog-refusal';
import type { AreaConnection } from '../../../components/emulator-line';
import { actionFailureItem } from '../../../components/failure-states';
import { useFollow } from '../../../components/use-follow';
import { failureOf, usePageSignal } from '../../../components/use-token-listing';
import { ValueText } from '../../../components/value-text';
import { useTargetAccess } from '../queries';
import {
  allowTargetAccess,
  type SavedTargetAccess,
  type TargetAccess,
  type TargetAccessGrantResult,
} from '../target-access-api';

export type TargetAccessVerdict = TargetAccess['kind'] | 'check-failed' | 'refused' | 'unconfirmed';

const verdictText = {
  allowed: 'Allowed for this rule',
  missing: 'Permission needed',
  denied: 'An explicit deny blocks this rule.',
  unknown: 'Studio cannot determine access from this policy.',
  'destination-missing': 'The destination was not found.',
  unsupported: 'This target type does not support access checks in Studio.',
  changed: 'The rule or target changed. Refresh the rule before trying again.',
  'check-failed': 'Access check failed',
  refused: 'Permission could not be saved',
  unconfirmed: 'Access could not be confirmed',
} satisfies Record<TargetAccessVerdict, string>;

export function TargetAccessStatus({ verdict }: { verdict: TargetAccessVerdict }) {
  const type =
    verdict === 'allowed' ? 'success' : verdict === 'check-failed' || verdict === 'refused' ? 'error' : 'warning';
  return <StatusIndicator type={type}>{verdictText[verdict]}</StatusIndicator>;
}

type Submission =
  | Exclude<TargetAccessGrantResult, { kind: 'confirmed' }>
  | { kind: 'saving' }
  | { kind: 'check-failed'; failure: RequestFailure };

interface TargetAccessDialogProps {
  connection: AreaConnection & { engineOrigin: string };
  target: SavedTargetAccess;
  compact?: boolean;
  changed?: boolean | undefined;
  canGrant: boolean;
  onDismiss: () => void;
  onResult: (target: SavedTargetAccess, verdict: TargetAccessVerdict) => void;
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
  compact = false,
  changed = false,
  canGrant,
  onDismiss,
  onResult,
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
  const verdict = changed ? 'changed' : (submission?.kind ?? read.value?.kind ?? (read.failure && 'check-failed'));
  const grant = !changed && read.value?.kind === 'missing' ? read.value.grant : undefined;
  const accepted = submission?.kind === 'unconfirmed';
  const refused = submission?.kind === 'refused';
  const failure = submission && 'failure' in submission ? submission.failure : read.failure;
  const readUnavailable =
    verdict === 'check-failed' ? failure?.kind === 'not-implemented' : read.failure?.kind === 'not-implemented';

  useEffect(() => {
    if (!changed && verdict !== undefined && verdict !== 'saving') onResult(target, verdict);
  }, [changed, onResult, target, verdict]);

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
      setSubmission({ ...result });
    } catch (error) {
      if (!signal.aborted) setSubmission({ kind: 'check-failed', failure: failureOf(error, 'Check access') });
    } finally {
      busy.current = false;
    }
  }

  function handleDismiss() {
    if (!busy.current) onDismiss();
  }

  const refreshRule = verdict === 'changed' && !saving;
  const showAllow = grant !== undefined || saving || (refused && unavailableWrite !== undefined);
  const allowDisabled = !canGrant || changed || unavailableWrite !== undefined;
  const allowPrimary = showAllow && (saving || !allowDisabled);
  const dismissPrimary = !allowPrimary && !refreshRule;
  const dismiss = (
    <Button
      key="dismiss"
      variant={dismissPrimary ? 'primary' : 'normal'}
      fullWidth={compact}
      disabled={saving}
      onClick={handleDismiss}
    >
      {verdict === 'allowed' ? 'Close' : 'Cancel'}
    </Button>
  );
  const check = refreshRule ? (
    <Button key="refresh" variant="primary" fullWidth={compact} onClick={onRefreshRule}>
      Refresh rule
    </Button>
  ) : (
    <Button
      key="check"
      variant="link"
      fullWidth={compact}
      disabled={saving || readUnavailable}
      loading={read.loading}
      loadingText="Checking access"
      onClick={handleCheck}
    >
      Check again
    </Button>
  );
  const allow = showAllow && (
    <Button
      key="allow"
      variant={allowPrimary ? 'primary' : 'normal'}
      fullWidth={compact}
      disabled={allowDisabled}
      loading={saving}
      loadingText="Saving permission"
      onClick={() => void handleGrant()}
    >
      Allow EventBridge
    </Button>
  );
  const [primary, ...secondary] = allowPrimary
    ? [allow, check, dismiss]
    : refreshRule
      ? [check, allow, dismiss]
      : [dismiss, allow, check];
  const sharedResource = grant?.resource === target.targetArn;

  return (
    <AreaModal
      visible
      size="medium"
      header="EventBridge access"
      closeAriaLabel="Close dialog"
      onDismiss={handleDismiss}
      footer={
        <Box {...(!compact && { float: 'right' as const })}>
          <SpaceBetween direction={compact ? 'vertical' : 'horizontal'} size="xs">
            {compact ? [primary, ...secondary] : [...secondary.reverse(), primary]}
          </SpaceBetween>
        </Box>
      }
    >
      <SpaceBetween size="s">
        {read.loading && <StatusIndicator type="loading">Checking access</StatusIndicator>}
        {saving && <StatusIndicator type="loading">Saving permission</StatusIndicator>}
        {verdict &&
          verdict !== 'saving' &&
          verdict !== 'refused' &&
          verdict !== 'unconfirmed' &&
          (submission !== undefined &&
          submission.kind === verdict &&
          verdict !== 'check-failed' &&
          verdict !== 'allowed' ? (
            <DialogRefusal occurrence={submission}>
              <TargetAccessStatus verdict={verdict} />
            </DialogRefusal>
          ) : (
            <TargetAccessStatus verdict={verdict} />
          ))}
        <Box variant="p">This checks the target policy. It does not confirm delivery.</Box>
        <SpaceBetween size="xxs">
          <Box variant="h3">Target and rule</Box>
          <KeyValuePairs
            items={[
              { label: 'Target ID', value: <ValueText kind="name" value={target.targetId} /> },
              {
                label: sharedResource ? 'Target ARN and resource' : 'Target ARN',
                value: <ValueText kind="address" value={target.targetArn} />,
              },
              {
                label: grant ? 'Rule ARN (grant scope)' : 'Rule ARN',
                value: <ValueText kind="address" value={grant?.sourceArn ?? target.ruleArn} />,
              },
            ]}
          />
        </SpaceBetween>
        {grant && (
          <SpaceBetween size="xxs">
            <Box variant="h3">Will add</Box>
            <KeyValuePairs
              items={[
                { label: 'Principal', value: <ValueText kind="address" value={grant.principal} /> },
                { label: 'Actions', value: <ValueText kind="fixed" value={grant.actions.join(', ')} /> },
                ...(!sharedResource
                  ? [{ label: 'Resource', value: <ValueText kind="address" value={grant.resource} /> }]
                  : []),
              ]}
            />
          </SpaceBetween>
        )}
        {refused || accepted || (submission?.kind === 'check-failed' && failure) ? (
          <DialogRefusal occurrence={submission}>
            <SpaceBetween size="s">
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
            </SpaceBetween>
          </DialogRefusal>
        ) : (
          failure && <AccessFailure failure={failure} endpoint={endpoint} />
        )}
        {grant && unavailableWrite && <AccessFailure failure={unavailableWrite} endpoint={endpoint} />}
        {grant && <Box variant="p">Add a statement for this rule and keep the existing statements.</Box>}
      </SpaceBetween>
    </AreaModal>
  );
}
