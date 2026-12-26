import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import Header from '@cloudscape-design/components/header';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Tabs from '@cloudscape-design/components/tabs';
import { useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';

import type { AreaConnection } from '../../../components/emulator-line';
import { nameIdentity } from '../../../components/name-identity';
import { NameText } from '../../../components/name-text';
import { usePageFlash } from '../../../components/page-flash';
import { useShowsResources } from '../../../components/page-resources';
import { useFollow } from '../../../components/use-follow';
import type { ScreenPageProps } from '../../../screens';
import { RecordState } from '../activity/parts';
import { ActivitySection } from '../activity/section';
import { useKeptUnavailable } from '../activity/use-activity';
import { CLUSTERS_PATH, EDIT_CLUSTER_TITLE, editClusterPath, type ClusterSectionProps } from '../contracts';
import { Configuration } from '../detail/configuration';
import { ManagedOverview, RegistrationOverview } from '../detail/overview';
import { DeleteCluster, DeregisterCluster } from '../detail/remove-cluster';
import { useSubmittedUpdateId } from '../editor/handoff';
import { ClusterEncryptionSection } from '../labels/cluster-encryption-section';
import { ClusterTagsSection } from '../labels/cluster-tags-section';
import { useCluster } from '../queries';
import { useRegistrationReceipt } from '../registration/handoff';
import { ActivationReceipt } from '../registration/receipt';
import type { ClusterRecord } from '../requests/clusters';
import { isRegisteredCluster } from '../requests/readings';

export function ClusterPage({ connection, params }: ScreenPageProps) {
  useShowsResources('clusters');
  const name = params.name ?? '';
  // Another cluster or target is another visit, with nothing of this one.
  return <ClusterVisit key={JSON.stringify([connection.engineOrigin, name])} connection={connection} name={name} />;
}

const CONFIGURATION = 'configuration';
const ACTIVITY = 'activity';

function ClusterVisit({ connection, name }: { connection: AreaConnection; name: string }) {
  const follow = useFollow();
  const flash = usePageFlash();
  // Once DescribeCluster answers 501, no refresh, section or write of this visit asks for it again.
  const record = useKeptUnavailable();
  const read = record.kept(useCluster(record.unavailable ? undefined : connection.engineOrigin, name));
  const [refreshes, setRefreshes] = useState(0);
  const [receipt, clearReceipt] = useRegistrationReceipt();
  const handedOver = useSubmittedUpdateId();
  // Kept here, since a later result takes the place of the note that brought it.
  const [submittedUpdateId, setSubmittedUpdateId] = useState(handedOver);
  const [tab, setTab] = useState(handedOver === undefined ? CONFIGURATION : ACTIVITY);
  const content = useRef<HTMLDivElement>(null);

  // A write can be answered after its section, or this whole visit, is gone. The section's result still counts while
  // the visit lasts. A return to the same cluster is a visit of its own, with callbacks of its own.
  const lasting = useRef(false);
  useLayoutEffect(() => {
    lasting.current = true;
    return () => {
      lasting.current = false;
    };
  }, []);

  // The tags and the activity have reads of their own, so they stay while the record cannot be read again.
  const [latest, setLatest] = useState<ClusterRecord>();
  const current = read.value?.found ? read.value.value : undefined;
  if (current !== undefined && current !== latest) setLatest(current);
  if (read.value?.found === false && latest !== undefined) setLatest(undefined);
  const known = current ?? latest;
  const registered = known !== undefined && isRegisteredCluster(known);
  const managed = known !== undefined && !registered;

  function handleRemoved(request: 'Deletion' | 'Deregistration') {
    if (!lasting.current) return;
    flash.handOver(CLUSTERS_PATH, [
      {
        type: 'success',
        content: (
          <>
            {request} requested for <NameText name={name} />.
          </>
        ),
      },
    ]);
  }

  const shared: Omit<ClusterSectionProps, 'cluster'> = {
    connection,
    refreshes,
    onRefreshCluster: read.refresh,
    onResult: (result) => {
      if (lasting.current) flash.show(result);
    },
  };

  let overview = (
    <Container>
      <RecordState read={read} connection={connection} resource="cluster" clusterName={name} missing={null}>
        {() => null}
      </RecordState>
    </Container>
  );
  if (current !== undefined) {
    overview = isRegisteredCluster(current) ? (
      <RegistrationOverview cluster={current} />
    ) : (
      <ManagedOverview cluster={current} />
    );
  }

  return (
    <SpaceBetween size="l">
      <Header
        variant="h1"
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <Button
              iconName="refresh"
              ariaLabel="Refresh"
              disabled={read.failure?.kind === 'not-implemented'}
              onClick={() => {
                read.refresh();
                setRefreshes((count) => count + 1);
              }}
            />
            {registered && (
              <DeregisterCluster
                connection={connection}
                name={name}
                onAccepted={() => handleRemoved('Deregistration')}
              />
            )}
            {managed && (
              <DeleteCluster connection={connection} name={name} onAccepted={() => handleRemoved('Deletion')} />
            )}
            {managed && (
              <Button href={editClusterPath(name)} onFollow={follow}>
                {EDIT_CLUSTER_TITLE}
              </Button>
            )}
          </SpaceBetween>
        }
      >
        <NameText name={name} />
      </Header>
      <div ref={content} role="group" aria-label={`Cluster ${nameIdentity(name)}`} tabIndex={-1}>
        <SpaceBetween size="l">
          {receipt !== undefined && (
            <ActivationReceipt
              receipt={receipt}
              onDismiss={() => {
                // The dialog gives focus back to a button that goes too. What is left takes it after that.
                flushSync(clearReceipt);
                content.current?.focus();
              }}
            />
          )}
          {overview}
          {registered && <ClusterTagsSection {...shared} cluster={known} />}
          {managed && (
            <Tabs
              ariaLabel="Cluster sections"
              activeTabId={tab}
              onChange={({ detail }) => setTab(detail.activeTabId)}
              tabs={[
                {
                  id: CONFIGURATION,
                  label: 'Configuration',
                  contentRenderStrategy: 'lazy',
                  content: (
                    <SpaceBetween size="l">
                      {current === undefined ? (
                        <Box color="text-body-secondary">The configuration shows once the cluster is read again.</Box>
                      ) : (
                        <Configuration cluster={current} />
                      )}
                      {/* Hidden and not removed while the record cannot be read, since its open dialog, shown outside
                          this element, holds the chosen key and the answer still to come. */}
                      <div key="encryption" hidden={current === undefined}>
                        <ClusterEncryptionSection
                          {...shared}
                          cluster={known}
                          onUpdateSubmitted={(id) => {
                            if (lasting.current) setSubmittedUpdateId(id);
                          }}
                          // Its button cannot take focus back while hidden. This region stays through every reread.
                          focusFallback={current === undefined ? content : undefined}
                        />
                      </div>
                    </SpaceBetween>
                  ),
                },
                {
                  id: ACTIVITY,
                  label: 'Updates and insights',
                  // Once opened it stays, so a selection and a pending change outlast a look at another tab.
                  contentRenderStrategy: 'lazy',
                  content: <ActivitySection {...shared} cluster={known} submittedUpdateId={submittedUpdateId} />,
                },
                {
                  id: 'tags',
                  label: 'Tags',
                  contentRenderStrategy: 'lazy',
                  content: <ClusterTagsSection {...shared} cluster={known} />,
                },
              ]}
            />
          )}
        </SpaceBetween>
      </div>
    </SpaceBetween>
  );
}
