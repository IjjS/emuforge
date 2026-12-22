import type { PendingModifiedValues } from '@aws-sdk/client-elasticache';
import Alert, { type AlertProps } from '@cloudscape-design/components/alert';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import ContentLayout from '@cloudscape-design/components/content-layout';
import Form from '@cloudscape-design/components/form';
import Header from '@cloudscape-design/components/header';
import Link from '@cloudscape-design/components/link';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useRef, useState, type RefObject } from 'react';
import { useLocation, useNavigate } from 'react-router';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import type { AreaConnection } from '../../../components/emulator-line';
import { actionFailureItem } from '../../../components/failure-states';
import { nameIdentity } from '../../../components/name-identity';
import { NameText } from '../../../components/name-text';
import { usePageFlash } from '../../../components/page-flash';
import { useShowsResources } from '../../../components/page-resources';
import { useFollow } from '../../../components/use-follow';
import { failureOf, usePageSignal } from '../../../components/use-token-listing';
import type { ScreenPageProps } from '../../../screens';
import { isClusterAvailable, type CacheCluster } from '../api';
import { ModifyConfirmation } from '../components/modify-confirmation';
import { ModifyConfiguration, ModifyNetwork, ModifyNodes, ModifyToken } from '../components/modify-fields';
import { ClusterReadFailure } from '../components/read-failure';
import { MODIFY_CLUSTER, destructiveChanges, modifyCluster, modifyRequest, sameModifyBaseline } from '../modify-api';
import { useModifyFields } from '../modify-fields';
import { CLUSTERS_PATH, MODIFY_CLUSTER_TITLE, clusterIdFromParam, clusterPath, modifyClusterPath } from '../paths';
import { clusterKey, clustersKey, useCluster } from '../queries';

type ClusterReading = ReturnType<typeof useCluster>;
type Snapshot = { cluster: CacheCluster; generation: number };

function hasPendingChanges(pending: PendingModifiedValues | undefined): boolean {
  const { CacheNodeIdsToRemove, LogDeliveryConfigurations, ScaleConfig, ...settings } = pending ?? {};
  return (
    Object.values(settings).some((value) => value !== undefined && value !== '') ||
    (CacheNodeIdsToRemove?.length ?? 0) > 0 ||
    (LogDeliveryConfigurations?.length ?? 0) > 0 ||
    ScaleConfig?.ScalePercentage !== undefined ||
    ScaleConfig?.ScaleIntervalMinutes !== undefined
  );
}

export function ModifyClusterPage({ connection, params }: ScreenPageProps) {
  useShowsResources('cache clusters');
  const id = clusterIdFromParam(params.cluster_id);
  return <ModifyVisit key={JSON.stringify([connection.engineOrigin, id])} id={id} connection={connection} />;
}

function ModifyVisit({ id, connection }: { id: string | undefined; connection: AreaConnection }) {
  const reading = useCluster(connection.engineOrigin, id);
  const follow = useFollow();
  const navigate = useNavigate();
  const { search, hash } = useLocation();
  const [start, setStart] = useState<Snapshot>();
  const [reloading, setReloading] = useState(false);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<RequestFailure>();
  const busyRef = useRef(false);
  const cluster = reading.value?.found ? reading.value.cluster : undefined;
  const storedId = cluster?.CacheClusterId;
  const isAlias = storedId !== undefined && storedId !== id;
  const available = reading.fresh && !isAlias && isClusterAvailable(cluster);

  if (cluster !== undefined && available && (start === undefined || reloading)) {
    setStart({ cluster, generation: (start?.generation ?? 0) + 1 });
    if (reloading) setReloading(false);
  }

  useEffect(() => {
    if (storedId !== undefined && isAlias) {
      void navigate({ pathname: modifyClusterPath(storedId), search, hash }, { replace: true });
    }
  }, [storedId, isAlias, navigate, search, hash]);

  const stale = start !== undefined && cluster !== undefined && !sameModifyBaseline(start.cluster, cluster);
  function handleRefresh() {
    if (busyRef.current) return;
    if (stale) setReloading(true);
    reading.refresh();
  }

  return (
    <ContentLayout
      header={
        <Header
          variant="h1"
          actions={
            <Button
              iconName="refresh"
              ariaLabel="Refresh"
              onClick={handleRefresh}
              disabled={pending || reading.failure?.kind === 'not-implemented'}
            />
          }
        >
          {MODIFY_CLUSTER_TITLE}
        </Header>
      }
    >
      <SpaceBetween size="l">
        {reading.failure !== undefined && (
          <Container>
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
          </Container>
        )}
        {(reading.loading || isAlias) && (
          <Box nativeAttributes={{ role: 'status' }}>
            <StatusIndicator type="loading">Loading cache cluster</StatusIndicator>
          </Box>
        )}
        {reading.value?.found === false && (
          <Container>
            <SpaceBetween size="s">
              <Box>
                Cache cluster <NameText name={id} /> was not found.
              </Box>
              <Link href={CLUSTERS_PATH} onFollow={follow}>
                Back to cache clusters
              </Link>
            </SpaceBetween>
          </Container>
        )}
        {cluster !== undefined && !isAlias && !available && (
          <Alert type="info">
            <SpaceBetween size="xs">
              <Box>Status: {cluster.CacheClusterStatus ?? '-'}</Box>
              <Box>Refresh to check the cluster status.</Box>
            </SpaceBetween>
          </Alert>
        )}
        {stale && (
          <Alert type="warning">The current settings changed. Refresh to start editing the new settings.</Alert>
        )}
        {start !== undefined && !isAlias ? (
          <ModifyEditor
            key={start.generation}
            connection={connection}
            start={start.cluster}
            latest={cluster}
            canWrite={available && !stale && !reloading}
            reading={reading}
            pending={pending}
            setPending={setPending}
            failure={failure}
            setFailure={setFailure}
            busyRef={busyRef}
          />
        ) : id !== undefined ? (
          <Button variant="link" href={clusterPath(storedId ?? id)} onFollow={follow}>
            Cancel
          </Button>
        ) : null}
      </SpaceBetween>
    </ContentLayout>
  );
}

function ModifyEditor({
  connection,
  start,
  latest,
  canWrite,
  reading,
  pending,
  setPending,
  failure,
  setFailure,
  busyRef,
}: {
  connection: AreaConnection;
  start: CacheCluster;
  latest: CacheCluster | undefined;
  canWrite: boolean;
  reading: ClusterReading;
  pending: boolean;
  setPending: (value: boolean) => void;
  failure: RequestFailure | undefined;
  setFailure: (value: RequestFailure | undefined) => void;
  busyRef: RefObject<boolean>;
}) {
  const navigate = useNavigate();
  const flash = usePageFlash();
  const pageSignal = usePageSignal();
  const queryClient = useQueryClient();
  const endpoint = connection.engineOrigin;
  const id = start.CacheClusterId;
  const detail = clusterPath(id);
  const fields = useModifyFields(endpoint, start, latest);
  const display = { ...start, PendingModifiedValues: (latest ?? start).PendingModifiedValues };
  const [token, setToken] = useState('');
  const [revealed, setRevealed] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const failureRef = useRef<AlertProps.Ref>(null);
  const saveReasonId = useId();
  const saveReason = fields.differs ? undefined : 'Change a setting to save.';
  const title = `Could not modify cache cluster ${nameIdentity(id)}.`;
  const feedback = failure && actionFailureItem(failure, title, endpoint);
  const needsToken = fields.strategy === 'SET' || fields.strategy === 'ROTATE';
  const tokenError = needsToken && token === '' ? 'Enter a new auth token.' : undefined;
  const blocked =
    !canWrite || fields.blocked || !fields.differs || tokenError !== undefined || failure?.kind === 'not-implemented';
  const effects = destructiveChanges(start, fields.changes);
  const needsConfirmation = effects.nodes.length > 0 || effects.token !== undefined;
  const props = { connection, cluster: display, fields };

  useEffect(() => {
    if (failure !== undefined) failureRef.current?.focus();
  }, [failure]);

  function clearToken() {
    setToken('');
    setRevealed(false);
  }

  async function handleSave(confirmed: boolean) {
    if (busyRef.current || blocked || endpoint === undefined) return;
    if (needsConfirmation && !confirmed) {
      setConfirming(true);
      return;
    }

    busyRef.current = true;
    setPending(true);
    setFailure(undefined);
    const input = modifyRequest(start, fields.changes, token);
    const signal = pageSignal();
    clearToken();
    try {
      const storedId = await modifyCluster(endpoint, input, signal);
      if (signal.aborted) return;
      flash.handOver(clusterPath(storedId), [
        { type: 'success', content: `Changes requested for ${nameIdentity(storedId)}.` },
      ]);
      void queryClient.invalidateQueries({ queryKey: clustersKey(), refetchType: 'none' });
      void queryClient.invalidateQueries({ queryKey: clusterKey(storedId), refetchType: 'none' });
    } catch (error) {
      if (signal.aborted) return;
      setConfirming(false);
      setFailure(failureOf(error, MODIFY_CLUSTER));
    } finally {
      busyRef.current = false;
      if (!signal.aborted) setPending(false);
    }
  }

  return (
    <>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void handleSave(false);
        }}
      >
        <Form
          actions={
            <SpaceBetween direction="horizontal" size="xs" alignItems="center">
              <Button
                variant="link"
                formAction="none"
                disabled={pending}
                onClick={() => {
                  if (!busyRef.current) {
                    clearToken();
                    void navigate(detail);
                  }
                }}
              >
                Cancel
              </Button>
              {saveReason !== undefined && (
                <Box color="text-body-secondary" nativeAttributes={{ id: saveReasonId }}>
                  {saveReason}
                </Box>
              )}
              <Button
                variant="primary"
                formAction="submit"
                {...(saveReason === undefined ? {} : { ariaDescribedby: saveReasonId })}
                disabled={blocked || confirming}
                loading={pending}
                loadingText="Requesting changes"
              >
                Save changes
              </Button>
            </SpaceBetween>
          }
        >
          <SpaceBetween size="l">
            <Box>
              This requests immediate changes.
              {hasPendingChanges(display.PendingModifiedValues) && ' Check pending changes before saving.'}
            </Box>
            {feedback !== undefined && (
              <div role="alert">
                <Alert
                  ref={failureRef}
                  type={feedback.type}
                  header={failure?.kind === 'other' ? title : feedback.header}
                >
                  {feedback.content}
                </Alert>
              </div>
            )}
            <ModifyConfiguration {...props} />
            <ModifyNodes
              {...props}
              readingNodes={!reading.fresh}
              onReadNodes={() => {
                if (!busyRef.current) reading.refresh();
              }}
            />
            <ModifyNetwork {...props} />
            <ModifyToken
              cluster={display}
              fields={fields}
              token={token}
              revealed={revealed}
              pending={pending}
              error={pending ? undefined : tokenError}
              onToken={setToken}
              onReveal={setRevealed}
              onClear={clearToken}
            />
          </SpaceBetween>
        </Form>
      </form>
      {confirming && (needsConfirmation || pending) && (
        <ModifyConfirmation
          cluster={start}
          effects={effects}
          pending={pending}
          blocked={blocked}
          onConfirm={() => void handleSave(true)}
          onDismiss={() => {
            if (!busyRef.current) setConfirming(false);
          }}
        />
      )}
    </>
  );
}
