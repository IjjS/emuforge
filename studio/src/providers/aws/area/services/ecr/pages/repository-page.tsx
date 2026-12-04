import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import ContentLayout from '@cloudscape-design/components/content-layout';
import Header from '@cloudscape-design/components/header';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';

import { EmptyPage } from '../../../components/empty-page';
import { ReadFailure, readFailureState, useAnnouncer } from '../../../components/failure-states';
import { usePageFlash } from '../../../components/page-flash';
import { useShowsResources } from '../../../components/page-resources';
import { useFollow } from '../../../components/use-follow';
import { failureOf } from '../../../components/use-token-listing';
import { ValueText } from '../../../components/value-text';
import type { ScreenPageProps } from '../../../screens';
import { DeleteRepositoryDialog } from '../components/delete-repository-dialog';
import { ImagesTable } from '../components/images-table';
import { RepositoryDetails, RepositoryTags } from '../components/repository-details';
import { useImagesListing } from '../image-queries';
import type { ImageChoice } from '../images-api';
import { editRepositoryPath, isRepositoryName, REPOSITORIES_PATH, repositoryName } from '../paths';
import { useRepository, useRepositoryTags } from '../queries';
import { DESCRIBE_REPOSITORIES, LIST_REPOSITORY_TAGS } from '../repositories-api';

type ConnectionProps = Pick<ScreenPageProps, 'connection'>;

export function RepositoryPage({ connection }: ConnectionProps) {
  useShowsResources('repositories');
  const [search] = useSearchParams();
  const name = repositoryName(search);
  if (!isRepositoryName(name)) return <RepositoryNotFound />;
  return <RepositoryView key={name} name={name} connection={connection} />;
}

function RepositoryNotFound() {
  return <EmptyPage title="Repository not found">Open a repository from Repositories.</EmptyPage>;
}

function RepositoryView({ name, connection }: ConnectionProps & { name: string }) {
  const endpoint = connection.engineOrigin;
  const flash = usePageFlash();
  const handleFollow = useFollow();
  const [announcement, announce] = useAnnouncer();
  const [choice, setChoice] = useState<ImageChoice>('all');
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteUnavailable, setDeleteUnavailable] = useState(false);
  const read = useRepository(endpoint, name);
  const repository = !read.isError && read.data?.kind === 'found' ? read.data.repository : undefined;
  const arn = repository?.repositoryArn;
  const tags = useRepositoryTags(endpoint, arn);
  const images = useImagesListing(endpoint, repository === undefined ? undefined : name, choice);

  const failure = read.isError
    ? readFailureState(failureOf(read.error, DESCRIBE_REPOSITORIES), connection, 'repository')
    : undefined;
  const tagsFailure = tags.isError
    ? readFailureState(failureOf(tags.error, LIST_REPOSITORY_TAGS), connection, 'resource tags')
    : undefined;
  const failureText = failure?.firstText ?? tagsFailure?.firstText;

  useEffect(() => {
    announce(failureText ?? '');
  }, [announce, failureText]);

  function handleRefresh() {
    void read.refetch();
    if (arn !== undefined) void tags.refetch();
    images.refresh();
  }

  function handleChoiceChange(next: ImageChoice) {
    if (next === choice) return;
    images.goToPage(1);
    setChoice(next);
  }

  function handleDeleted(deletedName: string) {
    setDeleteOpen(false);
    flash.handOver(REPOSITORIES_PATH, [
      {
        type: 'success',
        content: (
          <>
            Repository <ValueText kind="name" value={deletedName} /> deleted.
          </>
        ),
      },
    ]);
  }

  if (read.data?.kind === 'not-found' && !read.isError) return <RepositoryNotFound />;

  return (
    <ContentLayout
      header={
        <Header
          variant="h1"
          actions={
            repository && (
              <SpaceBetween direction="horizontal" size="xs">
                <Button ariaLabel="Refresh" iconName="refresh" onClick={handleRefresh} />
                <Button href={editRepositoryPath(name)} onFollow={handleFollow}>
                  Edit
                </Button>
                <Button
                  disabled={deleteUnavailable}
                  disabledReason="DeleteRepository is not implemented by the emulator."
                  onClick={() => setDeleteOpen(true)}
                >
                  Delete
                </Button>
              </SpaceBetween>
            )
          }
        >
          <ValueText kind="name" value={name} />
        </Header>
      }
    >
      {repository === undefined ? (
        <Container>
          {failure ? (
            <ReadFailure state={failure} onRetry={() => void read.refetch()} />
          ) : (
            <Box textAlign="center">
              <StatusIndicator type="loading">Loading repository</StatusIndicator>
            </Box>
          )}
        </Container>
      ) : (
        <SpaceBetween size="l">
          <RepositoryDetails repository={repository} />
          <RepositoryTags
            tags={tags.data}
            loading={arn !== undefined && tags.isPending}
            failure={tagsFailure}
            onRetry={() => void tags.refetch()}
          />
          <ImagesTable
            connection={connection}
            name={name}
            listing={images}
            choice={choice}
            onChoiceChange={handleChoiceChange}
          />
        </SpaceBetween>
      )}
      {endpoint !== undefined && deleteOpen && (
        <DeleteRepositoryDialog
          endpoint={endpoint}
          name={name}
          onDeleted={handleDeleted}
          onDismiss={() => setDeleteOpen(false)}
          onUnavailable={() => setDeleteUnavailable(true)}
        />
      )}
      {announcement}
    </ContentLayout>
  );
}
