import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import ContentLayout from '@cloudscape-design/components/content-layout';
import Header from '@cloudscape-design/components/header';
import Link from '@cloudscape-design/components/link';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';

import { NameText } from '../../../components/name-text';
import { useShowsResources } from '../../../components/page-resources';
import { useFollow } from '../../../components/use-follow';
import type { ScreenPageProps } from '../../../screens';
import { IdentityDetails } from '../components/identity-details';
import { IdentityReadFailure } from '../components/identity-read-failure';
import { IDENTITIES_PATH, identityNameFromParam } from '../paths';
import { useEmailIdentity } from '../queries';

function IdentityMissing({ name }: { name: string | undefined }) {
  const follow = useFollow();
  return (
    <Container>
      <SpaceBetween size="s">
        <Box>
          Email identity
          {name === undefined ? null : (
            <>
              {' '}
              <NameText name={name} />
            </>
          )}{' '}
          was not found.
        </Box>
        <Link href={IDENTITIES_PATH} onFollow={follow}>
          Back to email identities
        </Link>
      </SpaceBetween>
    </Container>
  );
}

export function IdentityPage({ connection, params }: ScreenPageProps) {
  useShowsResources('email identities');
  const name = identityNameFromParam(params.name);
  const reading = useEmailIdentity(connection.engineOrigin, name);
  const identity = reading.value?.found === true ? reading.value.identity : undefined;

  return (
    <ContentLayout
      header={
        <Header
          variant="h1"
          actions={
            name === undefined ? undefined : (
              <Button
                iconName="refresh"
                ariaLabel="Refresh"
                onClick={reading.refresh}
                disabled={reading.failure?.kind === 'not-implemented'}
              />
            )
          }
        >
          <NameText name={name} none="Email identity" />
        </Header>
      }
    >
      {name !== undefined && identity !== undefined ? (
        <IdentityDetails name={name} identity={identity} />
      ) : reading.loading ? (
        <Container>
          <Box textAlign="center">
            <StatusIndicator type="loading">Loading email identity</StatusIndicator>
          </Box>
        </Container>
      ) : reading.failure !== undefined ? (
        <Container>
          <IdentityReadFailure
            failure={reading.failure}
            connection={connection}
            resource="email identity"
            onRetry={reading.refresh}
          />
        </Container>
      ) : (
        <IdentityMissing name={name} />
      )}
    </ContentLayout>
  );
}
