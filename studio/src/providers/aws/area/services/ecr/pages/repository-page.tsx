import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import ContentLayout from '@cloudscape-design/components/content-layout';
import Header from '@cloudscape-design/components/header';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';

import { EmptyPage } from '../../../components/empty-page';
import { actionFailureItem, ReadFailure, readFailureState, useAnnouncer } from '../../../components/failure-states';
import { usePageFlash, type FlashItem } from '../../../components/page-flash';
import { useShowsResources } from '../../../components/page-resources';
import { useFollow } from '../../../components/use-follow';
import { failureOf } from '../../../components/use-token-listing';
import { ValueText } from '../../../components/value-text';
import type { ScreenPageProps } from '../../../screens';
import { DeletePolicyDialog, type PolicyKind } from '../components/delete-policy-dialog';
import { DeleteRepositoryDialog } from '../components/delete-repository-dialog';
import { ImagesTable } from '../components/images-table';
import { LifecyclePolicySection } from '../components/lifecycle-policy-section';
import { LifecyclePreview } from '../components/lifecycle-preview';
import { RepositoryDetails, RepositoryTags } from '../components/repository-details';
import { RepositoryPolicySection } from '../components/repository-policy-section';
import { useImagesListing } from '../image-queries';
import type { ImageChoice } from '../images-api';
import { START_LIFECYCLE_POLICY_PREVIEW } from '../lifecycle-api';
import { editRepositoryPath, isRepositoryName, REPOSITORIES_PATH, repositoryName } from '../paths';
import { useStartLifecyclePolicyPreview } from '../policy-queries';
import { ECR_KEYS, useRepository, useRepositoryTags } from '../queries';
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
  const queryClient = useQueryClient();
  const flash = usePageFlash();
  const handleFollow = useFollow();
  const [announcement, announce] = useAnnouncer();
  const [choice, setChoice] = useState<ImageChoice>('all');
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteUnavailable, setDeleteUnavailable] = useState(false);
  const [policyToDelete, setPolicyToDelete] = useState<PolicyKind>();
  const [unavailablePolicyDeletes, setUnavailablePolicyDeletes] = useState<Partial<Record<PolicyKind, boolean>>>({});
  const [started, setStarted] = useState(0);
  const [previewUnavailable, setPreviewUnavailable] = useState(false);
  const previewStarting = useRef(false);
  const startPreview = useStartLifecyclePolicyPreview(endpoint, name);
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
    if (repository === undefined) return;
    void queryClient.refetchQueries({ type: 'active', queryKey: ECR_KEYS.repositoryPolicy(endpoint, name) });
    void queryClient.refetchQueries({ type: 'active', queryKey: ECR_KEYS.lifecyclePolicy(endpoint, name) });
    // Refresh the current preview page and filter, which are owned by LifecyclePreview.
    void queryClient.refetchQueries({
      type: 'active',
      queryKey: ECR_KEYS.lifecyclePreview(endpoint, name, started, 'all', undefined).slice(0, 5),
    });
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

  function handlePolicyDeleted(kind: PolicyKind) {
    setPolicyToDelete(undefined);
    flash.show([
      {
        type: 'success',
        content: (
          <>
            {kind === 'repository' ? 'Repository' : 'Lifecycle'} policy of <ValueText kind="name" value={name} />{' '}
            deleted.
          </>
        ),
      },
    ]);
  }

  function handlePolicyDeleteUnavailable(kind: PolicyKind, item: FlashItem) {
    setPolicyToDelete(undefined);
    setUnavailablePolicyDeletes((current) => ({ ...current, [kind]: true }));
    flash.show([item]);
  }

  function handlePreviewStarted() {
    flash.show([
      {
        type: 'success',
        content: (
          <>
            Preview of <ValueText kind="name" value={name} /> started.
          </>
        ),
      },
    ]);
    setStarted((current) => current + 1);
  }

  function handleStartPreview() {
    if (previewStarting.current || previewUnavailable) return;
    previewStarting.current = true;
    startPreview.mutate(undefined, {
      onSuccess: () => {
        previewStarting.current = false;
        handlePreviewStarted();
      },
      onError: (error) => {
        previewStarting.current = false;
        const failure = failureOf(error, START_LIFECYCLE_POLICY_PREVIEW);
        if (failure.kind === 'not-implemented') setPreviewUnavailable(true);
        flash.show([actionFailureItem(failure, START_LIFECYCLE_POLICY_PREVIEW, endpoint)]);
      },
    });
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
          <RepositoryPolicySection
            connection={connection}
            name={name}
            deleteUnavailable={unavailablePolicyDeletes.repository === true}
            onDelete={() => setPolicyToDelete('repository')}
          />
          <LifecyclePolicySection
            connection={connection}
            name={name}
            deleteUnavailable={unavailablePolicyDeletes.lifecycle === true}
            onDelete={() => setPolicyToDelete('lifecycle')}
            onStartPreview={handleStartPreview}
            previewPending={startPreview.isPending}
            previewUnavailable={previewUnavailable}
          />
          <LifecyclePreview endpoint={endpoint} connection={connection} name={name} started={started} />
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
      {endpoint !== undefined && policyToDelete !== undefined && (
        <DeletePolicyDialog
          endpoint={endpoint}
          name={name}
          kind={policyToDelete}
          onDeleted={() => handlePolicyDeleted(policyToDelete)}
          onDismiss={() => setPolicyToDelete(undefined)}
          onUnavailable={(item) => handlePolicyDeleteUnavailable(policyToDelete, item)}
        />
      )}
      {announcement}
    </ContentLayout>
  );
}
