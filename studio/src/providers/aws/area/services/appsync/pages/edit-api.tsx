import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import ContentLayout from '@cloudscape-design/components/content-layout';
import Header from '@cloudscape-design/components/header';
import StatusIndicator from '@cloudscape-design/components/status-indicator';

import { useShowsResources } from '../../../components/page-resources';
import type { ScreenPageProps } from '../../../screens';
import { AppSyncReadFailure, MissingGraphqlApi } from '../components/read-failure';
import { ReadFields } from '../components/read-value';
import { editDraft } from '../forms/draft';
import { EDIT_API_TITLE, GRAPHQL_APIS_TITLE } from '../paths';
import { useGraphqlApi } from '../queries';
import { ApiForm } from './create-api';

export function EditApiPage({ connection, params }: ScreenPageProps) {
  useShowsResources(GRAPHQL_APIS_TITLE);
  const id = params.api_id ?? '';
  return <EditVisit key={JSON.stringify([connection.engineOrigin, id])} connection={connection} id={id} />;
}

function EditVisit({ connection, id }: { connection: ScreenPageProps['connection']; id: string }) {
  const reading = useGraphqlApi(connection.engineOrigin, id);
  const api = reading.value?.found ? reading.value.api : undefined;

  return (
    <ContentLayout
      header={
        <Header
          variant="h1"
          actions={
            !api && (
              <Button
                iconName="refresh"
                ariaLabel="Refresh"
                onClick={reading.refresh}
                disabled={reading.failure?.kind === 'not-implemented'}
              />
            )
          }
        >
          {EDIT_API_TITLE}
        </Header>
      }
    >
      {api ? (
        <ApiForm
          connection={connection}
          initial={editDraft(api)}
          target={{ mode: 'edit', id, arn: api.arn || undefined }}
          context={
            <Container>
              <ReadFields fields={[{ label: 'API ID', value: id, kind: 'name', copy: true }]} />
            </Container>
          }
        />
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
