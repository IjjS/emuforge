import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import ContentLayout from '@cloudscape-design/components/content-layout';
import Header from '@cloudscape-design/components/header';
import Link from '@cloudscape-design/components/link';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import { useIsFetching, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';

import type { AreaConnection } from '../../../components/emulator-line';
import { EmptyPage } from '../../../components/empty-page';
import { ReadFailure, actionFailureItem, readFailureState, useAnnouncer } from '../../../components/failure-states';
import { usePageFlash, type FlashItem } from '../../../components/page-flash';
import { useShowsResources } from '../../../components/page-resources';
import { useFollow } from '../../../components/use-follow';
import { failureOf, usePageSignal } from '../../../components/use-token-listing';
import { ValueText } from '../../../components/value-text';
import type { ScreenPageProps } from '../../../screens';
import { ImageDetails } from '../components/image-details';
import { ReplicationStatusSection, SigningStatusSection } from '../components/image-statuses-section';
import { ImageTagsSection } from '../components/image-tags-section';
import { ManifestSection } from '../components/manifest-section';
import { ReferrersSection } from '../components/referrers-section';
import { RemoveTagDialog } from '../components/remove-tag-dialog';
import { ScanSection } from '../components/scan-section';
import { StorageClassSection } from '../components/storage-class-section';
import { readImage, removeTag } from '../image-api';
import { imageListingKey } from '../image-queries';
import { imageKey, useImage } from '../image-page-queries';
import { DELETE_IMAGE, DESCRIBE_IMAGES } from '../images-api';
import {
  REPOSITORIES_PATH,
  imageDigest,
  isImageDigest,
  isRepositoryName,
  repositoryName,
  repositoryPath,
} from '../paths';
import { START_IMAGE_SCAN, startImageScan } from '../scan-api';
import { UPDATE_IMAGE_STORAGE_CLASS, updateImageStorageClass } from '../storage-class-api';

type StorageTarget = Parameters<typeof updateImageStorageClass>[3];

export function ImagePage({ connection }: ScreenPageProps) {
  const [query] = useSearchParams();
  useShowsResources('images');
  const name = repositoryName(query);
  const digest = imageDigest(query);
  if (!isRepositoryName(name)) return <ImageNotFound />;
  if (!isImageDigest(digest)) return <ImageNotFound name={name} />;
  return <ImageView key={JSON.stringify([name, digest])} name={name} digest={digest} connection={connection} />;
}

function ImageNotFound({ name }: { name?: string }) {
  const handleFollow = useFollow();
  return (
    <EmptyPage title={name === undefined ? 'Repository not found' : 'Image not found'}>
      {name === undefined ? (
        <Link href={REPOSITORIES_PATH} onFollow={handleFollow}>
          Go to Repositories
        </Link>
      ) : (
        <Link href={repositoryPath(name)} onFollow={handleFollow}>
          Go to repository
        </Link>
      )}
    </EmptyPage>
  );
}

function ImageView({ name, digest, connection }: { name: string; digest: string; connection: AreaConnection }) {
  const endpoint = connection.engineOrigin;
  const flash = usePageFlash();
  const queryClient = useQueryClient();
  const pageSignal = usePageSignal();
  const key = imageKey(name, digest);
  const readsInFlight = useIsFetching({ queryKey: key });
  const read = useImage(endpoint, name, digest);
  const found = !read.isError && read.data?.kind === 'found' ? read.data.image : undefined;
  const failure = read.isError
    ? readFailureState(failureOf(read.error, DESCRIBE_IMAGES), connection, 'image')
    : undefined;
  const failureText = failure?.firstText;
  const [announcement, announce] = useAnnouncer();
  const [refreshAnnouncement, announceRefresh] = useAnnouncer();
  const [refreshing, setRefreshing] = useState(false);
  const [removal, setRemoval] = useState<{ tag: string; onlyTag: boolean }>();
  const [removePending, setRemovePending] = useState(false);
  const [removeUnavailable, setRemoveUnavailable] = useState<string>();
  const [removeFeedback, setRemoveFeedback] = useState<FlashItem>();
  const removing = useRef(false);
  const [storagePending, setStoragePending] = useState<StorageTarget>();
  const [storageUnavailable, setStorageUnavailable] = useState(false);
  const updatingStorage = useRef(false);
  const [scanPending, setScanPending] = useState(false);
  const [scanUnavailable, setScanUnavailable] = useState(false);
  const startingScan = useRef(false);
  const [findingsRevision, setFindingsRevision] = useState(0);
  const [referrersRevision, setReferrersRevision] = useState(0);

  useEffect(() => {
    announce(failureText ?? '');
  }, [announce, failureText]);

  useEffect(() => {
    // Referrers starts its first-page read on remount, after the render's fetching snapshot.
    if (!refreshing || readsInFlight > 0 || queryClient.isFetching({ queryKey: imageKey(name, digest) }) > 0) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- The page reads settling ends explicit refresh feedback.
    setRefreshing(false);
    announceRefresh('Image refresh complete.');
  }, [announceRefresh, digest, name, queryClient, readsInFlight, refreshing]);

  function handleRefresh() {
    if (refreshing) return;
    setRefreshing(true);
    announceRefresh('Refreshing image.');
    setFindingsRevision((revision) => revision + 1);
    setReferrersRevision((revision) => revision + 1);
    void queryClient.refetchQueries({
      queryKey: key,
      type: 'active',
      // Remounting referrers reads its first page. For scan, keep the first page's observer.
      predicate: ({ queryKey }) => {
        const section = queryKey[key.length];
        return section !== 'referrers' && (section !== 'scan' || queryKey[key.length + 1] === null);
      },
    });
  }

  function invalidateImageListing() {
    void queryClient.invalidateQueries({ queryKey: imageListingKey(name, 'all').slice(0, 3) });
  }

  function handleRemove(tag: string) {
    setRemoveFeedback(undefined);
    setRemoval({ tag, onlyTag: found?.imageTags.length === 1 });
  }

  async function handleConfirmRemove() {
    if (endpoint === undefined || removal === undefined || removing.current || removeUnavailable !== undefined) return;
    const { tag } = removal;
    const signal = pageSignal();
    removing.current = true;
    setRemovePending(true);
    setRemoveFeedback(undefined);
    let operation = DELETE_IMAGE;

    try {
      const result = await removeTag(endpoint, name, digest, tag, signal);
      if (signal.aborted) return;

      if (result.kind === 'moved') {
        setRemoveFeedback({
          type: 'error',
          content: (
            <>
              Tag <ValueText kind="name" value={tag} /> no longer names this image. Nothing was removed.
            </>
          ),
        });
        void read.refetch();
      } else if (result.kind === 'refused') {
        setRemoveFeedback(
          result.code === undefined
            ? {
                type: 'error',
                header: `${DELETE_IMAGE} failed`,
                content: result.reason ?? 'The emulator did not report the tag as removed.',
              }
            : actionFailureItem(
                {
                  kind: 'other',
                  operation: DELETE_IMAGE,
                  code: result.code,
                  ...(result.reason === undefined ? {} : { message: result.reason }),
                },
                DELETE_IMAGE,
                endpoint,
              ),
        );
      } else {
        operation = DESCRIBE_IMAGES;
        const after = await readImage(endpoint, name, digest, signal);
        if (signal.aborted) return;
        setRemoval(undefined);
        if (after.kind === 'image-not-found') {
          flash.handOver(repositoryPath(name), [
            {
              type: 'success',
              content: (
                <>
                  Tag <ValueText kind="name" value={tag} /> removed. The image had no other tag and was deleted.
                </>
              ),
            },
          ]);
        } else {
          queryClient.setQueryData(imageKey(name, digest), after);
          flash.show([
            {
              type: 'success',
              content: (
                <>
                  Tag <ValueText kind="name" value={tag} /> removed.
                </>
              ),
            },
          ]);
        }
        invalidateImageListing();
      }
    } catch (error) {
      if (signal.aborted) return;
      const action = failureOf(error, operation);
      const item = actionFailureItem(action, action.operation, endpoint);
      setRemoveFeedback(
        action.kind === 'engine-did-not-answer' || action.kind === 'emulator-did-not-answer'
          ? {
              ...item,
              content: (
                <>
                  {action.operation} failed. {item.content}
                </>
              ),
            }
          : item,
      );
      if (action.kind === 'not-implemented') setRemoveUnavailable(action.operation);
    } finally {
      if (!signal.aborted) {
        removing.current = false;
        setRemovePending(false);
      }
    }
  }

  async function handleUpdateStorage(target: StorageTarget) {
    if (endpoint === undefined || updatingStorage.current || storageUnavailable) return;
    const signal = pageSignal();
    updatingStorage.current = true;
    setStoragePending(target);

    try {
      await updateImageStorageClass(endpoint, name, digest, target, signal);
      if (signal.aborted) return;
      void queryClient.invalidateQueries({ queryKey: imageKey(name, digest), exact: true });
      invalidateImageListing();
      const value = <ValueText kind="name" value={digest} />;
      flash.show([
        {
          type: 'success',
          content: target === 'ARCHIVE' ? <>Image {value} archived.</> : <>Restore of image {value} started.</>,
        },
      ]);
    } catch (error) {
      if (signal.aborted) return;
      const action = failureOf(error, UPDATE_IMAGE_STORAGE_CLASS);
      const item = actionFailureItem(action, UPDATE_IMAGE_STORAGE_CLASS, endpoint);
      flash.show([
        action.kind === 'engine-did-not-answer' || action.kind === 'emulator-did-not-answer'
          ? {
              ...item,
              content: (
                <>
                  {UPDATE_IMAGE_STORAGE_CLASS} failed. {item.content}
                </>
              ),
            }
          : item,
      ]);
      if (action.kind === 'not-implemented') setStorageUnavailable(true);
    } finally {
      if (!signal.aborted) {
        updatingStorage.current = false;
        setStoragePending(undefined);
      }
    }
  }

  async function handleStartScan() {
    if (endpoint === undefined || startingScan.current || scanUnavailable) return;
    const signal = pageSignal();
    startingScan.current = true;
    setScanPending(true);

    try {
      await startImageScan(endpoint, name, digest, signal);
      if (signal.aborted) return;
      const scanKey = [...imageKey(name, digest), 'scan'];
      const firstPage = { queryKey: [...scanKey, null], exact: true } as const;
      setFindingsRevision((revision) => revision + 1);
      void queryClient.invalidateQueries({ queryKey: scanKey, refetchType: 'none' });
      // A read started before StartImageScan succeeded can still report the old scan.
      await queryClient.cancelQueries(firstPage);
      if (signal.aborted) return;
      void queryClient.refetchQueries({ ...firstPage, type: 'active' });
      flash.show([
        {
          type: 'success',
          content: (
            <>
              Scan of <ValueText kind="name" value={digest} /> started.
            </>
          ),
        },
      ]);
    } catch (error) {
      if (signal.aborted) return;
      const action = failureOf(error, START_IMAGE_SCAN);
      const item = actionFailureItem(action, START_IMAGE_SCAN, endpoint);
      flash.show([
        action.kind === 'engine-did-not-answer' || action.kind === 'emulator-did-not-answer'
          ? {
              ...item,
              content: (
                <>
                  {START_IMAGE_SCAN} failed. {item.content}
                </>
              ),
            }
          : item,
      ]);
      if (action.kind === 'not-implemented') setScanUnavailable(true);
    } finally {
      if (!signal.aborted) {
        startingScan.current = false;
        setScanPending(false);
      }
    }
  }

  let content;
  if (!read.isError && read.data?.kind === 'repository-not-found') {
    content = <ImageNotFound />;
  } else if (!read.isError && read.data?.kind === 'image-not-found') {
    content = <ImageNotFound name={name} />;
  } else {
    content = (
      <ContentLayout
        header={
          <Header
            variant="h1"
            actions={
              found && (
                <Button loading={refreshing} onClick={handleRefresh}>
                  {refreshing ? 'Refreshing image' : 'Refresh'}
                </Button>
              )
            }
          >
            <ValueText kind="name" value={digest} />
          </Header>
        }
      >
        {found ? (
          <SpaceBetween size="l">
            <ImageDetails image={found} />
            <ImageTagsSection tags={found.imageTags} unavailableOperation={removeUnavailable} onRemove={handleRemove} />
            <StorageClassSection
              status={found.imageStatus}
              pending={storagePending}
              unavailable={storageUnavailable}
              onUpdate={(target) => void handleUpdateStorage(target)}
            />
            <ScanSection
              connection={connection}
              name={name}
              digest={digest}
              findingsRevision={findingsRevision}
              starting={scanPending}
              unavailable={scanUnavailable}
              onStart={() => void handleStartScan()}
            />
            <ManifestSection connection={connection} name={name} digest={digest} />
            <ReferrersSection key={referrersRevision} connection={connection} name={name} digest={digest} />
            <SigningStatusSection connection={connection} name={name} digest={digest} />
            <ReplicationStatusSection connection={connection} name={name} digest={digest} />
          </SpaceBetween>
        ) : (
          <Container>
            {failure ? (
              <ReadFailure state={failure} onRetry={() => void read.refetch()} />
            ) : (
              <Box textAlign="center">
                <StatusIndicator type="loading">Loading image</StatusIndicator>
              </Box>
            )}
          </Container>
        )}
      </ContentLayout>
    );
  }
  return (
    <>
      {content}
      {removal && (
        <RemoveTagDialog
          digest={digest}
          tag={removal.tag}
          onlyTag={removal.onlyTag}
          pending={removePending}
          unavailable={removeUnavailable !== undefined}
          feedback={removeFeedback}
          onConfirm={() => void handleConfirmRemove()}
          onDismiss={() => setRemoval(undefined)}
        />
      )}
      {announcement}
      {refreshAnnouncement}
    </>
  );
}
