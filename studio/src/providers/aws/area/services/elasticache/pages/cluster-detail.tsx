import Alert from '@cloudscape-design/components/alert';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import ContentLayout from '@cloudscape-design/components/content-layout';
import Header from '@cloudscape-design/components/header';
import Link from '@cloudscape-design/components/link';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import type { AreaConnection } from '../../../components/emulator-line';
import { DialogRefusal } from '../../../components/dialog-refusal';
import { actionFailureItem } from '../../../components/failure-states';
import { nameIdentity } from '../../../components/name-identity';
import { NameText } from '../../../components/name-text';
import { usePageFlash } from '../../../components/page-flash';
import { useShowsResources } from '../../../components/page-resources';
import { useFollow } from '../../../components/use-follow';
import { failureOf, usePageSignal } from '../../../components/use-token-listing';
import type { TagRow } from '../../../lib/tag-rows';
import type { ScreenPageProps } from '../../../screens';
import { ACTION_OPERATIONS, hasTagKey } from '../actions-api';
import { useClusterAction, type ClusterAction } from '../actions-queries';
import { isClusterAvailable, type CacheCluster } from '../api';
import { ActionConfirmation } from '../components/action-confirmation';
import { ActionReboot } from '../components/action-reboot';
import { ActionTagEditor } from '../components/action-tag-editor';
import { ActionTags } from '../components/action-tags';
import { ClusterDetails } from '../components/read-details';
import { ClusterReadFailure } from '../components/read-failure';
import { ClusterTags } from '../components/read-tags';
import { CLUSTERS_PATH, clusterIdFromParam, clusterPath, modifyClusterPath } from '../paths';
import { useCluster, useClusterTags } from '../queries';

const TRANSITION_STATUSES = new Set(['creating', 'modifying', 'deleting', 'rebooting cluster nodes', 'snapshotting']);

type Dialog = { cluster: CacheCluster } & (
  { kind: 'reboot' | 'delete' } | { kind: 'saveTag'; initial?: TagRow } | { kind: 'removeTag'; key: string }
);

function actionMessages(action: ClusterAction, id: string) {
  switch (action.kind) {
    case 'reboot': {
      const nodes = action.nodes.map(nameIdentity).join(', ');
      return { attempt: `reboot nodes ${nodes} on ${id}`, accepted: `Reboot requested for ${nodes} on ${id}.` };
    }
    case 'delete':
      return { attempt: `delete cache cluster ${id}`, accepted: `Deletion requested for ${id}.` };
    case 'saveTag': {
      const key = nameIdentity(action.tag.key);
      return { attempt: `save tag ${key}`, accepted: `Tag ${key} saved.` };
    }
    case 'removeTag': {
      const key = nameIdentity(action.key);
      return { attempt: `remove tag ${key}`, accepted: `Tag ${key} removed.` };
    }
  }
}

export function ClusterDetailPage({ connection, params }: ScreenPageProps) {
  useShowsResources('cache clusters');
  const id = clusterIdFromParam(params.cluster_id);
  return <ClusterVisit key={JSON.stringify([connection.engineOrigin, id])} id={id} connection={connection} />;
}

function ClusterVisit({ id, connection }: { id: string | undefined; connection: AreaConnection }) {
  const follow = useFollow();
  const navigate = useNavigate();
  const flash = usePageFlash();
  const pageSignal = usePageSignal();
  const inFlight = useRef(false);
  const [dialog, setDialog] = useState<Dialog>();
  const [failure, setFailure] = useState<{ reason: RequestFailure; title: string }>();
  const [unavailable, setUnavailable] = useState<ReadonlySet<ClusterAction['kind']>>(() => new Set());
  const mutation = useClusterAction();
  const { search, hash } = useLocation();
  const reading = useCluster(connection.engineOrigin, id);
  const missing = reading.value?.found === false;
  const storedCluster = reading.value?.found === true ? reading.value.cluster : undefined;
  const storedId = storedCluster?.CacheClusterId;
  const isAlias = storedId !== undefined && storedId !== id;
  const cluster = isAlias ? undefined : storedCluster;
  const arn = cluster?.ARN || undefined;
  const [lastArn, setLastArn] = useState<string>();
  if (reading.fresh && arn !== lastArn) setLastArn(arn);
  // A refresh can start both reads together. A settled detail read decides which ARN belongs to the cluster.
  const tags = useClusterTags(connection.engineOrigin, reading.fresh ? arn : lastArn);
  const canWrite = reading.fresh && isClusterAvailable(cluster);
  const canTag = canWrite && arn !== undefined && tags.fresh;
  const status = cluster?.CacheClusterStatus;
  const writeReason =
    cluster === undefined || canWrite
      ? undefined
      : status === undefined
        ? 'The emulator did not report the cluster status.'
        : `Cluster status: ${status}.`;

  useEffect(() => {
    // The emulator accepts lookups in a different case. Use the stored ID for the route and its breadcrumbs.
    if (storedId !== undefined && storedId !== id) {
      void navigate({ pathname: clusterPath(storedId), search, hash }, { replace: true });
    }
  }, [storedId, id, navigate, search, hash]);

  function handleRefresh() {
    reading.refresh();
    tags.refresh();
  }

  function handleOpen(next: Dialog) {
    if (!canWrite || inFlight.current || unavailable.has(next.kind)) return;
    if ((next.kind === 'saveTag' || next.kind === 'removeTag') && !canTag) return;
    setFailure(undefined);
    setDialog(next);
    if (next.kind === 'reboot') reading.refresh();
  }

  function handleDismiss() {
    if (!inFlight.current) setDialog(undefined);
  }

  async function handleAction(action: ClusterAction) {
    const endpoint = connection.engineOrigin;
    if (
      !canWrite ||
      cluster === undefined ||
      endpoint === undefined ||
      inFlight.current ||
      unavailable.has(action.kind)
    ) {
      return;
    }
    if (action.kind === 'saveTag' || action.kind === 'removeTag') {
      if (!canTag || action.arn !== arn || arn !== dialog?.cluster.ARN) return;
      const existing =
        action.kind === 'removeTag' ? action.key : dialog.kind === 'saveTag' ? dialog.initial?.key : undefined;
      if (existing !== undefined && !hasTagKey(tags.value ?? [], existing)) return;
    }
    if (
      action.kind === 'reboot' &&
      (action.nodes.length === 0 ||
        action.nodes.some((id) => !cluster.CacheNodes?.some((node) => node.CacheNodeId === id)))
    ) {
      return;
    }
    const clusterId = cluster.CacheClusterId;
    const messages = actionMessages(action, nameIdentity(clusterId));
    const signal = pageSignal();
    inFlight.current = true;
    setFailure(undefined);
    try {
      await mutation.run({ action, endpoint, id: clusterId, signal });
      if (signal.aborted) return;
      const result = [{ type: 'success', content: messages.accepted }] as const;
      if (action.kind === 'delete') {
        flash.handOver(CLUSTERS_PATH, result);
      } else {
        flash.show(result);
        handleRefresh();
      }
      mutation.invalidate(clusterId, arn);
      setDialog(undefined);
    } catch (error) {
      if (signal.aborted) return;
      const reason = failureOf(error, ACTION_OPERATIONS[action.kind]);
      const title = `Could not ${messages.attempt}.`;
      setFailure({ reason, title });
      if (reason.kind === 'not-implemented') {
        setUnavailable((previous) => new Set([...previous, action.kind]));
        flash.show([{ ...actionFailureItem(reason, title, endpoint), announcedInDialog: true }]);
      }
    } finally {
      inFlight.current = false;
    }
  }

  const item = failure && actionFailureItem(failure.reason, failure.title, connection.engineOrigin);
  const feedback = item && (
    <DialogRefusal occurrence={failure}>
      <Alert type={item.type} header={failure.reason.kind === 'other' ? failure.title : item.header}>
        {item.content}
      </Alert>
    </DialogRefusal>
  );
  const dialogState = { pending: mutation.pending, feedback, onDismiss: handleDismiss };
  const tagRows = tags.value ?? [];

  return (
    <ContentLayout
      header={
        <Header
          variant="h1"
          description={
            status !== undefined && TRANSITION_STATUSES.has(status) ? 'Refresh to check the cluster status.' : undefined
          }
          actions={
            missing ? undefined : (
              <SpaceBetween direction="horizontal" size="xs">
                <Button
                  iconName="refresh"
                  ariaLabel="Refresh"
                  onClick={handleRefresh}
                  disabled={reading.failure?.kind === 'not-implemented'}
                />
                <Button
                  {...(storedId === undefined ? {} : { href: modifyClusterPath(storedId) })}
                  onFollow={follow}
                  disabled={!canWrite || mutation.pending}
                  disabledReason={writeReason}
                >
                  Modify
                </Button>
                <Button
                  disabled={!canWrite || mutation.pending || unavailable.has('reboot')}
                  disabledReason={writeReason}
                  onClick={() => cluster !== undefined && handleOpen({ kind: 'reboot', cluster })}
                >
                  Reboot nodes
                </Button>
                <Button
                  disabled={!canWrite || mutation.pending || unavailable.has('delete')}
                  disabledReason={writeReason}
                  onClick={() => cluster !== undefined && handleOpen({ kind: 'delete', cluster })}
                >
                  Delete
                </Button>
              </SpaceBetween>
            )
          }
        >
          <NameText name={storedId ?? id} none="Cache cluster" />
        </Header>
      }
    >
      {cluster !== undefined ? (
        <SpaceBetween size="l">
          <ClusterDetails cluster={cluster} />
          {canTag ? (
            <ActionTags
              tags={tagRows}
              saveDisabled={mutation.pending || unavailable.has('saveTag')}
              removeDisabled={mutation.pending || unavailable.has('removeTag')}
              onAdd={() => handleOpen({ kind: 'saveTag', cluster })}
              onEdit={(initial) => handleOpen({ kind: 'saveTag', cluster, initial })}
              onRemove={(key) => handleOpen({ kind: 'removeTag', cluster, key })}
            />
          ) : (
            <ClusterTags arn={arn} connection={connection} reading={tags} />
          )}
        </SpaceBetween>
      ) : (
        <Container>
          {reading.failure !== undefined ? (
            <ClusterReadFailure
              failure={reading.failure}
              connection={connection}
              resource="cache cluster"
              title={
                <>
                  Could not load cache cluster <NameText name={id} />.
                </>
              }
              onRetry={handleRefresh}
            />
          ) : reading.loading || isAlias ? (
            <Box textAlign="center" nativeAttributes={{ role: 'status' }}>
              <StatusIndicator type="loading">Loading cache cluster</StatusIndicator>
            </Box>
          ) : (
            <SpaceBetween size="s">
              <Box>
                Cache cluster <NameText name={id} /> was not found.
              </Box>
              <Link href={CLUSTERS_PATH} onFollow={follow}>
                Back to cache clusters
              </Link>
            </SpaceBetween>
          )}
        </Container>
      )}
      {dialog?.kind === 'reboot' && (
        <ActionReboot
          {...dialogState}
          blocked={unavailable.has('reboot')}
          cluster={dialog.cluster}
          reading={reading}
          connection={connection}
          onConfirm={(nodes) => void handleAction({ kind: 'reboot', nodes })}
        />
      )}
      {dialog?.kind === 'delete' && (
        <ActionConfirmation
          {...dialogState}
          blocked={!canWrite || unavailable.has('delete')}
          cluster={cluster ?? dialog.cluster}
          onConfirm={() => void handleAction({ kind: 'delete' })}
        />
      )}
      {dialog?.kind === 'saveTag' && (
        <ActionTagEditor
          {...dialogState}
          blocked={
            !canTag ||
            arn !== dialog.cluster.ARN ||
            unavailable.has('saveTag') ||
            (dialog.initial !== undefined && !hasTagKey(tagRows, dialog.initial.key))
          }
          initial={dialog.initial ?? { key: '', value: '' }}
          editing={dialog.initial !== undefined}
          tags={tagRows}
          onConfirm={(tag) => arn !== undefined && void handleAction({ kind: 'saveTag', arn, tag })}
        />
      )}
      {dialog?.kind === 'removeTag' && (
        <ActionConfirmation
          {...dialogState}
          blocked={
            !canTag || arn !== dialog.cluster.ARN || unavailable.has('removeTag') || !hasTagKey(tagRows, dialog.key)
          }
          cluster={cluster ?? dialog.cluster}
          tagKey={dialog.key}
          onConfirm={() => arn !== undefined && void handleAction({ kind: 'removeTag', arn, key: dialog.key })}
        />
      )}
    </ContentLayout>
  );
}
