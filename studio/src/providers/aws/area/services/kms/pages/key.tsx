import type { KeyMetadata } from '@aws-sdk/client-kms';
import Box from '@cloudscape-design/components/box';
import Button, { type ButtonProps } from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import ContentLayout from '@cloudscape-design/components/content-layout';
import Header from '@cloudscape-design/components/header';
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';
import Link, { type LinkProps } from '@cloudscape-design/components/link';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import Tabs from '@cloudscape-design/components/tabs';
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';

import { CopyValue } from '../../../components/copy-value';
import { ReadFailure } from '../../../components/failure-states';
import { creationDateText } from '../../../components/format-date';
import { useShowsResources } from '../../../components/page-resources';
import { useFollow } from '../../../components/use-follow';
import { ValueText } from '../../../components/value-text';
import { regionText } from '../../../lib/region-names';
import type { ScreenPageProps } from '../../../screens';
import { KMS_OPERATIONS } from '../api';
import { Access } from '../components/access/access';
import { KeyConfiguration } from '../components/key-configuration';
import { Labels } from '../components/labels/labels';
import { KeyState } from '../components/lifecycle/key-state';
import { Lifecycle } from '../components/lifecycle/lifecycle';
import { useLifecycleAction, type LifecycleAction } from '../components/lifecycle/use-lifecycle-action';
import { KeyMaterial } from '../components/material/key-material';
import { confirmedImport, type MaterialPlace, type SelectedImport } from '../components/material/material-change';
import { MaterialNotice, materialAnnouncement, type HeldImport } from '../components/material/material-notice';
import { useReplicaMaterial } from '../components/material/use-replica-material';
import { ChangeNotice, changeAnnouncement } from '../components/replicas/change-notice';
import type { KeyPlace } from '../components/replicas/regional-change';
import { RelatedKeys } from '../components/replicas/related-keys';
import { Rotation } from '../components/rotation/rotation';
import { KEY_LIST_PATH, regionalPath } from '../paths';
import { connectionFailure, KMS_KEYS, readFailureState, useKmsKey, useShownKey } from '../queries';
import { useKeyChanges } from '../reconcile';
import { DEFAULT_REGION } from '../region';
import { RegionSection } from '../region-field';
import { useRegionScope } from '../region-scope';

type ReadKey = KeyMetadata & { KeyId: string };

function revealBelowStickyBreadcrumbs(target: HTMLElement) {
  const layout = target.closest('main');
  let row = layout?.querySelector<HTMLElement>('nav[aria-label="Breadcrumbs"]') ?? null;
  while (row !== null && row !== layout && getComputedStyle(row).position !== 'sticky') row = row.parentElement;
  if (row !== null && row !== layout && target.getBoundingClientRect().top < row.getBoundingClientRect().bottom) {
    target.scrollIntoView?.({ block: 'center', inline: 'nearest' });
  }
}

function KeyDetails({
  action,
  metadata,
  home,
  statusNote,
}: {
  action: LifecycleAction;
  metadata: ReadKey;
  /** The Region the key is read and changed in. */
  home: string;
  statusNote: string | undefined;
}) {
  const deletion =
    metadata.DeletionDate === undefined
      ? []
      : [{ label: 'Deletion date', value: creationDateText(metadata.DeletionDate) }];
  return (
    <Container
      header={
        <Header variant="h2" actions={<Lifecycle action={action} metadata={metadata} region={home} />}>
          Key metadata
        </Header>
      }
    >
      <SpaceBetween size="l">
        <KeyValuePairs
          ariaLabel="Key identifiers"
          items={[
            { label: 'Key ID', value: <CopyValue label="Key ID" kind="name" value={metadata.KeyId} /> },
            { label: 'ARN', value: <CopyValue label="ARN" value={metadata.Arn} none="–" /> },
          ]}
        />
        <KeyValuePairs
          ariaLabel="Key properties"
          columns={3}
          minColumnWidth={220}
          items={[
            {
              label: 'Status',
              value: (
                <SpaceBetween size="xxxs">
                  <KeyState state={metadata.KeyState} />
                  {statusNote !== undefined && <Box variant="small">{statusNote}</Box>}
                </SpaceBetween>
              ),
            },
            { label: 'Key spec', value: <ValueText kind="fixed" value={metadata.KeySpec} none="–" /> },
            { label: 'Key usage', value: <ValueText kind="fixed" value={metadata.KeyUsage} none="–" /> },
            { label: 'Origin', value: <ValueText kind="fixed" value={metadata.Origin} none="–" /> },
            { label: 'Created', value: creationDateText(metadata.CreationDate) },
            ...deletion,
          ]}
        />
        <KeyValuePairs
          items={[{ label: 'Description', value: <ValueText kind="text" value={metadata.Description} none="–" /> }]}
        />
      </SpaceBetween>
    </Container>
  );
}

function KeyVisit({
  connection,
  keyId,
  region,
  attempted,
  refreshButton,
}: Pick<ScreenPageProps, 'connection'> & {
  keyId: string;
  /** The accepted signing Region, `undefined` for the default of an address without one. */
  region: string | undefined;
  /** The Region was read on request while the frame reported the connection down, so the key is read too. */
  attempted: boolean;
  refreshButton: RefObject<ButtonProps.Ref | null>;
}) {
  const handleFollow = useFollow();
  const queryClient = useQueryClient();
  const [retriedConnection, setRetriedConnection] = useState<ScreenPageProps['connection']['result']>(
    attempted ? connection.result : undefined,
  );
  const [refreshing, setRefreshing] = useState(false);
  const returnLink = useRef<LinkProps.Ref>(null);
  const panels = useRef<HTMLDivElement>(null);
  const hasShownMetadata = useRef(false);
  const retryRequested = useRef(false);
  const retryHadFocus = useRef(false);
  const captureRetryFocus = useCallback((region: HTMLDivElement | null) => {
    if (region === null) return;
    retryHadFocus.current = false;
    return () => {
      // Capture focus before the successful read removes the Retry button.
      const focused = region.ownerDocument.activeElement;
      retryHadFocus.current =
        retryRequested.current && focused instanceof HTMLButtonElement && region.contains(focused);
      retryRequested.current = false;
    };
  }, []);
  const noticeHadFocus = useRef(false);
  const captureNoticeFocus = useCallback((notice: HTMLDivElement | null) => {
    if (notice === null) return;
    return () => {
      noticeHadFocus.current = notice.contains(notice.ownerDocument.activeElement);
    };
  }, []);
  const offline = connectionFailure(connection, KMS_OPERATIONS.describeKey);
  if (retriedConnection !== undefined && retriedConnection !== connection.result) setRetriedConnection(undefined);
  const attemptedRetry = retriedConnection !== undefined && retriedConnection === connection.result;
  const canRead = offline === undefined || attemptedRetry;
  const read = useKmsKey(connection.engineOrigin, keyId, canRead, region);
  // A new query generation cannot confirm the write with a cached or already in-flight answer.
  const action = useLifecycleAction(connection, keyId, read.refresh, region);
  const confirmReadback = action.confirmReadback;
  // An accepted regional change is held here, above the panels, which a missing key takes away.
  const changes = useKeyChanges(connection);
  const { outstanding } = changes;
  const confirmingChange = outstanding?.phase === 'reading';
  const home = region ?? DEFAULT_REGION;
  const { engineOrigin } = connection;
  const { observe } = read;
  const showKey = useShownKey();
  const place = useMemo<KeyPlace>(
    () => ({
      source: { keyId, region, observe },
      home,
      observeRelated: (relatedId, relatedRegion) => () =>
        showKey([...KMS_KEYS.related(relatedId, relatedRegion), engineOrigin]),
      refreshRelated: () => void queryClient.invalidateQueries({ queryKey: KMS_KEYS.relatedTo(keyId) }),
    }),
    [engineOrigin, home, keyId, observe, queryClient, region, showKey],
  );
  // One more after each readback of a change of the material, whose records and rotations then start again.
  const [materialRevision, setMaterialRevision] = useState(0);
  // An accepted import into a replica that its readback did not show is held here too, for as long as the page.
  const [heldImport, setHeldImport] = useState<HeldImport>();
  const materialPlace = useMemo<MaterialPlace>(
    () => ({
      source: place.source,
      home,
      observeRelated: place.observeRelated,
      refresh: () => setMaterialRevision((current) => current + 1),
      holdUnverified: (selected: SelectedImport | undefined) =>
        setHeldImport(selected === undefined ? undefined : { selected, confirmed: undefined }),
    }),
    [home, place],
  );
  useLayoutEffect(() => {
    if (read.key !== undefined) confirmReadback();
  }, [confirmReadback, read.key]);
  const [openedPanels, setOpenedPanels] = useState(canRead);
  if (canRead && !openedPanels) setOpenedPanels(true);
  // A failed reread reports its error above the panels while the current visit keeps its last metadata.
  const [lastKey, setLastKey] = useState<typeof read.key>();
  if (read.key !== undefined && read.key !== lastKey) setLastKey(read.key);
  const metadata = read.key === undefined ? lastKey : read.key;
  const keyMissing = metadata === null;
  const replica = useReplicaMaterial(engineOrigin, materialPlace, metadata, canRead, materialRevision);
  if (heldImport !== undefined && heldImport.confirmed === undefined && replica.answer !== undefined) {
    const confirmed = confirmedImport(heldImport.selected, replica.answer);
    if (confirmed !== undefined) setHeldImport({ ...heldImport, confirmed });
  }
  const failure = !canRead || (offline !== undefined && refreshing) ? offline : read.failure;
  const statusNote = action.confirmingState
    ? failure === undefined || refreshing
      ? 'Last known. Confirming current state…'
      : 'Last known. Studio could not confirm the current state.'
    : undefined;
  const retainedMetadataFailed = failure !== undefined && metadata !== undefined && metadata !== null;
  // A later connection check can replace the visible diagnosis for the same failed read.
  const initialMetadataFailed = metadata === undefined && read.failure !== undefined;
  const metadataAnnouncement = retainedMetadataFailed
    ? 'Key metadata could not be refreshed. Showing the last successful read.'
    : initialMetadataFailed
      ? 'Key metadata could not be loaded. Choose Retry to try again.'
      : '';
  const showPanels = openedPanels && !keyMissing;
  const busy = action.pending !== undefined || action.confirmingState;
  const writesEnabled = offline === undefined && metadata !== undefined && !keyMissing;
  useLayoutEffect(() => {
    if (metadata !== undefined && metadata !== null) hasShownMetadata.current = true;
    if (!keyMissing || !hasShownMetadata.current) return;

    // Portal cleanup may restore the opener in the now hidden settings.
    const frame = requestAnimationFrame(() => {
      const focused = document.activeElement;
      if (focused !== document.body && !panels.current?.contains(focused)) return;
      returnLink.current?.focus();
      const target = document.activeElement;
      if (target instanceof HTMLAnchorElement) revealBelowStickyBreadcrumbs(target);
    });
    return () => cancelAnimationFrame(frame);
  }, [keyMissing, metadata]);
  useLayoutEffect(() => {
    if (failure !== undefined || read.key === undefined || !retryHadFocus.current) return;
    retryHadFocus.current = false;
    if (document.activeElement !== document.body) return;
    refreshButton.current?.focus();
    const focused = document.activeElement;
    if (focused instanceof HTMLButtonElement) revealBelowStickyBreadcrumbs(focused);
  }, [failure, read.key, refreshButton]);

  useLayoutEffect(() => {
    // A confirmed change takes its Refresh or Retry away.
    if (outstanding !== undefined || !noticeHadFocus.current) return;
    noticeHadFocus.current = false;
    if (document.activeElement === document.body) refreshButton.current?.focus();
  }, [heldImport, outstanding, refreshButton]);

  const handleRefresh = () => {
    if (refreshing || confirmingChange) return;
    if (offline !== undefined) setRetriedConnection(connection.result);
    if (outstanding === undefined) {
      setRefreshing(true);
      // Keep the previous metadata mounted while this visit's query reads again.
      const detail = { queryKey: [...KMS_KEYS.detail(keyId, region), connection.engineOrigin] };
      void queryClient
        .cancelQueries(detail)
        .then(() => queryClient.invalidateQueries(detail))
        .finally(() => setRefreshing(false));
      place.refreshRelated();
    } else {
      // The readback of an outstanding change describes this key and its related keys again.
      changes.resume();
    }
    const panelReads = [
      KMS_KEYS.aliases(keyId, region),
      KMS_KEYS.tags(keyId, region),
      KMS_KEYS.policyNames(keyId, region),
      KMS_KEYS.defaultPolicy(keyId, region),
      KMS_KEYS.grants(keyId, region),
      KMS_KEYS.rotationStatus(keyId, region),
      KMS_KEYS.rotationHistory(keyId, region),
      KMS_KEYS.materials(keyId, region),
    ];
    for (const queryKey of panelReads) {
      void queryClient.invalidateQueries({ queryKey });
    }
  };

  return (
    <ContentLayout
      header={
        <Header
          variant="h1"
          description={`Region: ${regionText(region ?? DEFAULT_REGION)}`}
          actions={
            <Button
              ref={refreshButton}
              iconName="refresh"
              ariaLabel="Refresh"
              loading={refreshing || confirmingChange}
              loadingText="Refreshing key metadata"
              onClick={handleRefresh}
            />
          }
        >
          Key details
        </Header>
      }
    >
      <div className="aws-area-announcer" role="status" aria-atomic="true">
        {refreshing ? '' : metadataAnnouncement}
      </div>
      <div className="aws-area-announcer" role="status" aria-label="Requested change status" aria-atomic="true">
        {outstanding === undefined ? materialAnnouncement(heldImport) : changeAnnouncement(outstanding)}
      </div>
      <SpaceBetween size="l">
        {outstanding !== undefined && (
          <div ref={captureNoticeFocus}>
            <ChangeNotice change={outstanding} connection={connection} onResume={handleRefresh} />
          </div>
        )}
        {heldImport !== undefined && (
          <div key={heldImport.confirmed ?? 'unverified'} ref={captureNoticeFocus}>
            <MaterialNotice
              held={heldImport}
              answer={replica.answer}
              reading={replica.reading || refreshing || confirmingChange}
              onRefresh={handleRefresh}
              onDismiss={() => setHeldImport(undefined)}
            />
          </div>
        )}
        {failure !== undefined && (
          <div ref={captureRetryFocus}>
            <Container>
              <ReadFailure
                state={readFailureState(failure, connection, `key (${failure.operation})`)}
                onRetry={() => {
                  if (refreshing) return;
                  retryRequested.current = true;
                  handleRefresh();
                }}
              />
            </Container>
          </div>
        )}
        {read.key === null && (
          <Container>
            <Box textAlign="center">
              <SpaceBetween size="xs">
                <Box variant="strong">Key not found</Box>
                <Link ref={returnLink} href={regionalPath(KEY_LIST_PATH, region)} onFollow={handleFollow}>
                  View customer managed keys
                </Link>
              </SpaceBetween>
            </Box>
          </Container>
        )}
        {showPanels && metadata === undefined && failure === undefined && (
          <Container>
            <SpaceBetween size="xxs">
              <StatusIndicator type="loading">Loading key…</StatusIndicator>
              <Box>Changes are available after the key metadata loads.</Box>
            </SpaceBetween>
          </Container>
        )}
        {openedPanels && (
          // A missing-key read hides the panels. The visit still owns any pending writes.
          <div key="key-settings" ref={panels} hidden={!showPanels}>
            <Tabs
              ariaLabel="Key settings"
              tabs={[
                {
                  id: 'details',
                  label: 'Details',
                  contentRenderStrategy: 'lazy',
                  content:
                    metadata !== undefined && metadata !== null ? (
                      <SpaceBetween size="l">
                        <KeyDetails
                          action={
                            confirmingChange && !action.confirmingState ? { ...action, confirmingState: true } : action
                          }
                          metadata={metadata as ReadKey}
                          home={home}
                          statusNote={statusNote}
                        />
                        <KeyConfiguration metadata={metadata} />
                        <KeyMaterial
                          connection={connection}
                          metadata={metadata}
                          place={materialPlace}
                          changes={changes}
                          replica={replica}
                          revision={materialRevision}
                          busy={busy}
                        />
                        <RelatedKeys
                          connection={connection}
                          metadata={metadata}
                          place={place}
                          changes={changes}
                          busy={busy}
                        />
                      </SpaceBetween>
                    ) : null,
                },
                {
                  id: 'labels',
                  label: 'Labels',
                  contentRenderStrategy: 'eager',
                  content: (
                    <Labels
                      connection={connection}
                      keyId={keyId}
                      region={region}
                      writesEnabled={writesEnabled}
                      keyMissing={keyMissing}
                      metadata={metadata ?? undefined}
                    />
                  ),
                },
                {
                  id: 'access',
                  label: 'Access',
                  contentRenderStrategy: 'lazy',
                  content: (
                    <Access
                      connection={connection}
                      keyId={keyId}
                      region={region}
                      writesEnabled={writesEnabled}
                      keyMissing={keyMissing}
                      metadata={metadata ?? undefined}
                    />
                  ),
                },
                {
                  id: 'rotation',
                  label: 'Rotation',
                  contentRenderStrategy: 'lazy',
                  content: (
                    <Rotation
                      connection={connection}
                      keyId={keyId}
                      region={region}
                      keySpec={metadata?.KeySpec}
                      writesEnabled={writesEnabled}
                      rotated={{
                        metadata: metadata ?? undefined,
                        place: materialPlace,
                        changes,
                        revision: materialRevision,
                        busy: busy || refreshing || failure !== undefined,
                      }}
                    />
                  ),
                },
              ]}
            />
          </div>
        )}
      </SpaceBetween>
    </ContentLayout>
  );
}

export function KeyPage({ connection, params }: ScreenPageProps) {
  useShowsResources('keys');
  const keyId = params.keyid ?? '';
  const scope = useRegionScope(connection);
  const accepted = scope.status === 'accepted';
  const refreshButton = useRef<ButtonProps.Ref>(null);
  const regionHadFocus = useRef(false);
  const captureRegionFocus = useCallback((section: HTMLDivElement | null) => {
    if (section === null) return;
    return () => {
      regionHadFocus.current = section.contains(section.ownerDocument.activeElement);
    };
  }, []);
  useLayoutEffect(() => {
    // An accepted Region replaces the field it was chosen in with the key.
    if (!accepted || !regionHadFocus.current) return;
    regionHadFocus.current = false;
    if (document.activeElement === document.body) refreshButton.current?.focus();
  }, [accepted]);

  if (!accepted) {
    return (
      <ContentLayout header={<Header variant="h1">Key details</Header>}>
        <div ref={captureRegionFocus}>
          <Container>
            <RegionSection connection={connection} scope={scope} />
          </Container>
        </div>
      </ContentLayout>
    );
  }
  return (
    <KeyVisit
      key={JSON.stringify([keyId, connection.engineOrigin, scope.visit])}
      connection={connection}
      keyId={keyId}
      region={scope.region}
      attempted={scope.attempted}
      refreshButton={refreshButton}
    />
  );
}
