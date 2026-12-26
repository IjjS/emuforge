import Box from '@cloudscape-design/components/box';
import Container from '@cloudscape-design/components/container';
import Header from '@cloudscape-design/components/header';
import Link from '@cloudscape-design/components/link';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useState } from 'react';

import type { AreaConnection } from '../../../components/emulator-line';
import { NameText } from '../../../components/name-text';
import { usePageFlash } from '../../../components/page-flash';
import { useShowsResources } from '../../../components/page-resources';
import { useFollow } from '../../../components/use-follow';
import type { ScreenPageProps } from '../../../screens';
import { RecordState } from '../activity/parts';
import { clusterPath, EDIT_CLUSTER_TITLE, type EditorSubject } from '../contracts';
import { ClusterForm } from '../editor/cluster-form';
import { updateNote } from '../editor/handoff';
import { updateChanges, type EditorDraft } from '../editor/model';
import { useCluster, useUpdateClusterConfig, useVisit } from '../queries';
import type { ClusterRecord } from '../requests/clusters';
import { isRegisteredCluster } from '../requests/readings';

export function EditClusterPage({ connection, params }: ScreenPageProps) {
  useShowsResources('clusters');
  const name = params.name ?? '';
  return (
    <SpaceBetween size="l">
      <Header variant="h1" description="Only changed settings are sent.">
        {EDIT_CLUSTER_TITLE}
      </Header>
      <OpenCluster key={JSON.stringify([connection.engineOrigin, name])} connection={connection} name={name} />
    </SpaceBetween>
  );
}

/** Reads the cluster once for the form, which keeps its starting values whatever a later read answers. */
function OpenCluster({ connection, name }: { connection: AreaConnection; name: string }) {
  const follow = useFollow();
  const read = useCluster(connection.engineOrigin, name);
  const [opened, setOpened] = useState<ClusterRecord>();
  if (opened === undefined && read.value?.found) setOpened(read.value.value);

  if (opened !== undefined && !isRegisteredCluster(opened)) {
    return <ManagedCluster connection={connection} cluster={opened} />;
  }
  return (
    <Container>
      <RecordState read={read} connection={connection} resource="cluster" clusterName={name} missing={null}>
        {() => (
          <SpaceBetween size="xs">
            <Box>Registered clusters have no cluster settings to edit.</Box>
            <Link href={clusterPath(name)} onFollow={follow}>
              Back to cluster
            </Link>
          </SpaceBetween>
        )}
      </RecordState>
    </Container>
  );
}

function ManagedCluster({ connection, cluster }: { connection: AreaConnection; cluster: ClusterRecord }) {
  const { name } = cluster;
  const [subject] = useState<EditorSubject>({ mode: 'edit', cluster });
  const flash = usePageFlash();
  const startVisit = useVisit(name);
  const write = useUpdateClusterConfig(connection.engineOrigin, name);

  function handleSend(draft: EditorDraft, start: EditorDraft) {
    const isCurrentVisit = startVisit();
    write.submit(updateChanges(start, draft), ({ id }) => {
      if (!isCurrentVisit()) return;
      flash.handOver(
        clusterPath(name),
        [
          {
            type: 'success',
            content: (
              <>
                Update {id} requested for <NameText name={name} />.
              </>
            ),
          },
        ],
        updateNote(id),
      );
    });
  }

  return (
    <ClusterForm
      connection={connection}
      subject={subject}
      write={write}
      leaveTo={clusterPath(name)}
      onSend={handleSend}
    />
  );
}
