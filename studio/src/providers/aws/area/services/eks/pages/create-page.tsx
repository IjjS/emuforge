import Header from '@cloudscape-design/components/header';
import SpaceBetween from '@cloudscape-design/components/space-between';

import type { AreaConnection } from '../../../components/emulator-line';
import { NameText } from '../../../components/name-text';
import { usePageFlash } from '../../../components/page-flash';
import { useShowsResources } from '../../../components/page-resources';
import type { ScreenPageProps } from '../../../screens';
import { clusterPath, CLUSTERS_PATH, CREATE_CLUSTER_TITLE, type EditorSubject } from '../contracts';
import { ClusterForm } from '../editor/cluster-form';
import { createInput, type EditorDraft } from '../editor/model';
import { useCreateCluster, useVisit } from '../queries';

const NEW_CLUSTER: EditorSubject = { mode: 'create' };

export function CreateClusterPage({ connection }: Pick<ScreenPageProps, 'connection'>) {
  useShowsResources('clusters');
  return (
    <SpaceBetween size="l">
      <Header variant="h1" description="Choose a role and subnets for the cluster.">
        {CREATE_CLUSTER_TITLE}
      </Header>
      <NewCluster key={connection.engineOrigin} connection={connection} />
    </SpaceBetween>
  );
}

function NewCluster({ connection }: { connection: AreaConnection }) {
  const flash = usePageFlash();
  const startVisit = useVisit(NEW_CLUSTER.mode);
  const write = useCreateCluster(connection.engineOrigin);

  function handleSend(draft: EditorDraft) {
    const isCurrentVisit = startVisit();
    write.submit(createInput(draft), ({ name }) => {
      if (!isCurrentVisit()) return;
      flash.handOver(clusterPath(name), [
        {
          type: 'success',
          content: (
            <>
              Creation requested for <NameText name={name} />.
            </>
          ),
        },
      ]);
    });
  }

  return (
    <ClusterForm
      connection={connection}
      subject={NEW_CLUSTER}
      write={write}
      leaveTo={CLUSTERS_PATH}
      onSend={handleSend}
    />
  );
}
