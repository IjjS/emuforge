import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import ContentLayout from '@cloudscape-design/components/content-layout';
import Header from '@cloudscape-design/components/header';
import StatusIndicator from '@cloudscape-design/components/status-indicator';

import { NameText } from '../../../components/name-text';
import { useShowsResources } from '../../../components/page-resources';
import type { ScreenPageProps } from '../../../screens';
import { GraphqlApiDetails } from '../components/read-details';
import { AppSyncReadFailure, MissingGraphqlApi } from '../components/read-failure';
import { GRAPHQL_APIS_TITLE } from '../paths';
import { useGraphqlApi } from '../queries';

export function ApiDetailPage({ connection, params }: ScreenPageProps) {
  useShowsResources(GRAPHQL_APIS_TITLE);
  const id = params.api_id ?? '';
  return <ApiVisit key={JSON.stringify([connection.engineOrigin, id])} connection={connection} id={id} />;
}

function ApiVisit({ connection, id }: { connection: ScreenPageProps['connection']; id: string }) {
  const reading = useGraphqlApi(connection.engineOrigin, id);
  const api = reading.value?.found ? reading.value.api : undefined;

  return (
    <ContentLayout
      header={
        <Header
          variant="h1"
          actions={
            <Button
              iconName="refresh"
              ariaLabel="Refresh"
              onClick={reading.refresh}
              disabled={reading.failure?.kind === 'not-implemented'}
            />
          }
        >
          <NameText name={id} none="GraphQL API" />
        </Header>
      }
    >
      {api ? (
        <GraphqlApiDetails api={api} />
      ) : (
        <Container>
          {reading.loading && (
            <Box textAlign="center" nativeAttributes={{ role: 'status' }}>
              <StatusIndicator type="loading">Loading GraphQL API</StatusIndicator>
            </Box>
          )}
          {reading.failure && (
            <AppSyncReadFailure
              failure={reading.failure}
              connection={connection}
              resource="GraphQL API"
              onRetry={reading.refresh}
            />
          )}
          {reading.value?.found === false && <MissingGraphqlApi id={id} />}
        </Container>
      )}
    </ContentLayout>
  );
}
