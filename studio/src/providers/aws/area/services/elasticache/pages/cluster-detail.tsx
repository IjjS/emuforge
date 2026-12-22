import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import ContentLayout from '@cloudscape-design/components/content-layout';
import Header from '@cloudscape-design/components/header';
import Link from '@cloudscape-design/components/link';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import { useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router';

import type { AreaConnection } from '../../../components/emulator-line';
import { NameText } from '../../../components/name-text';
import { useShowsResources } from '../../../components/page-resources';
import { useFollow } from '../../../components/use-follow';
import type { ScreenPageProps } from '../../../screens';
import { ClusterDetails } from '../components/read-details';
import { ClusterReadFailure } from '../components/read-failure';
import { ClusterTags } from '../components/read-tags';
import { CLUSTERS_PATH, clusterIdFromParam, clusterPath } from '../paths';
import { useCluster, useClusterTags } from '../queries';

const TRANSITION_STATUSES = new Set(['creating', 'modifying', 'deleting', 'rebooting cluster nodes', 'snapshotting']);

export function ClusterDetailPage({ connection, params }: ScreenPageProps) {
  useShowsResources('cache clusters');
  const id = clusterIdFromParam(params.cluster_id);
  return <ClusterVisit key={JSON.stringify([connection.engineOrigin, id])} id={id} connection={connection} />;
}

function ClusterVisit({ id, connection }: { id: string | undefined; connection: AreaConnection }) {
  const follow = useFollow();
  const navigate = useNavigate();
  const { search, hash } = useLocation();
  const reading = useCluster(connection.engineOrigin, id);
  const storedCluster = reading.value?.found === true ? reading.value.cluster : undefined;
  const storedId = storedCluster?.CacheClusterId;
  const isAlias = storedId !== undefined && storedId !== id;
  const cluster = isAlias ? undefined : storedCluster;
  const arn = cluster?.ARN || undefined;
  const tags = useClusterTags(connection.engineOrigin, arn);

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

  return (
    <ContentLayout
      header={
        <Header
          variant="h1"
          description={
            cluster?.CacheClusterStatus !== undefined && TRANSITION_STATUSES.has(cluster.CacheClusterStatus)
              ? 'Refresh to check the cluster status.'
              : undefined
          }
          actions={
            <Button
              iconName="refresh"
              ariaLabel="Refresh"
              onClick={handleRefresh}
              disabled={reading.failure?.kind === 'not-implemented'}
            />
          }
        >
          <NameText name={storedId ?? id} none="Cache cluster" />
        </Header>
      }
    >
      {cluster !== undefined ? (
        <SpaceBetween size="l">
          <ClusterDetails cluster={cluster} />
          <ClusterTags arn={arn} connection={connection} reading={tags} />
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
    </ContentLayout>
  );
}
