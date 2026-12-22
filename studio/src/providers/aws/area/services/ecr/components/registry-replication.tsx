import type { PutReplicationConfigurationCommandInput, ReplicationDestination } from '@aws-sdk/client-ecr';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import Header from '@cloudscape-design/components/header';
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Table from '@cloudscape-design/components/table';
import { useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import { CopyValue } from '../../../components/copy-value';
import type { AreaConnection } from '../../../components/emulator-line';
import { usePageFlash } from '../../../components/page-flash';
import { failureOf, usePageSignal } from '../../../components/use-token-listing';
import { ValueText } from '../../../components/value-text';
import { DESCRIBE_REGISTRY, PUT_REPLICATION, putReplication, type ReplicationRead } from '../registry-replication-api';
import { invalidateReplication, useReplication } from '../registry-replication-queries';
import { ReplicationDialog } from './registry-replication-dialog';
import { ReplicationReadFeedback } from './registry-replication-feedback';

const destinationColumns = [
  {
    id: 'region',
    header: 'Region',
    cell: ({ region }: ReplicationDestination) => <ValueText kind="fixed" value={region} none="-" />,
  },
  {
    id: 'registryId',
    header: 'Registry ID',
    cell: ({ registryId }: ReplicationDestination) => <ValueText kind="name" value={registryId} none="-" />,
  },
];

function ReplicationValues({ data }: { data: ReplicationRead }) {
  return (
    <SpaceBetween size="l">
      <KeyValuePairs
        columns={1}
        items={[
          {
            label: 'Registry ID',
            value: <CopyValue label="Registry ID" kind="name" value={data.registryId} none="-" />,
          },
        ]}
      />
      {data.rules === undefined && <Box color="text-body-secondary">No replication configuration</Box>}
      {data.rules?.length === 0 && <Box color="text-body-secondary">No replication rules</Box>}
      {data.rules?.map((rule, index) => (
        <section key={index} aria-label={`Rule ${index + 1}`}>
          <SpaceBetween size="s">
            <Header variant="h3">Rule {index + 1}</Header>
            {(rule.destinations?.length ?? 0) === 0 ? (
              <Box color="text-body-secondary">No destinations</Box>
            ) : (
              <Table
                variant="embedded"
                ariaLabels={{ tableLabel: `Destinations for rule ${index + 1}` }}
                items={rule.destinations ?? []}
                columnDefinitions={destinationColumns}
              />
            )}
            {(rule.repositoryFilters?.length ?? 0) === 0 ? (
              <Box color="text-body-secondary">No repository filters</Box>
            ) : (
              <KeyValuePairs
                items={[
                  {
                    label: 'Repository prefixes',
                    value: (
                      <ul>
                        {rule.repositoryFilters?.map(({ filter }, position) => (
                          <li key={position}>
                            <ValueText kind="text" value={filter} none="-" />
                          </li>
                        ))}
                      </ul>
                    ),
                  },
                ]}
              />
            )}
          </SpaceBetween>
        </section>
      ))}
    </SpaceBetween>
  );
}

export function RegistryReplicationSection({ connection }: { connection: AreaConnection }) {
  return <ReplicationSection key={connection.engineOrigin ?? ''} connection={connection} />;
}

function ReplicationSection({ connection }: { connection: AreaConnection }) {
  const endpoint = connection.engineOrigin;
  const queryClient = useQueryClient();
  const pageSignal = usePageSignal();
  const flash = usePageFlash();
  const read = useReplication(endpoint);
  const [editing, setEditing] = useState(false);
  const [pending, setPending] = useState(false);
  const [writeFailure, setWriteFailure] = useState<{ failure: RequestFailure }>();
  const saving = useRef(false);
  const readUnavailable = read.failure?.kind === 'not-implemented';
  const writeUnavailable = writeFailure?.failure.kind === 'not-implemented';

  function handleEdit() {
    if (read.data === undefined || writeUnavailable || editing) return;
    setWriteFailure(undefined);
    read.refresh();
    setEditing(true);
  }

  async function handleSave(input: PutReplicationConfigurationCommandInput) {
    if (endpoint === undefined || saving.current || writeUnavailable) return;
    const signal = pageSignal();
    saving.current = true;
    setPending(true);
    setWriteFailure(undefined);
    try {
      await putReplication(endpoint, input, signal);
      if (signal.aborted) return;
      await invalidateReplication(queryClient, endpoint);
      if (signal.aborted) return;
      setEditing(false);
      flash.show([{ type: 'success', content: 'Replication saved.' }]);
      read.refresh();
    } catch (error) {
      if (!signal.aborted) setWriteFailure({ failure: failureOf(error, PUT_REPLICATION) });
    } finally {
      if (!signal.aborted) {
        saving.current = false;
        setPending(false);
      }
    }
  }

  return (
    <Container
      header={
        <Header
          variant="h2"
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button
                ariaLabel="Refresh replication"
                iconName="refresh"
                disabled={readUnavailable}
                disabledReason={
                  readUnavailable ? `${DESCRIBE_REGISTRY} is not implemented by the emulator.` : undefined
                }
                onClick={read.refresh}
              />
              <Button
                ariaLabel="Edit replication"
                disabled={read.data === undefined || writeUnavailable}
                disabledReason={
                  writeUnavailable
                    ? `${PUT_REPLICATION} is not implemented by the emulator.`
                    : 'Replication settings must load first.'
                }
                onClick={handleEdit}
              >
                Edit
              </Button>
            </SpaceBetween>
          }
        >
          Replication
        </Header>
      }
    >
      {read.data === undefined ? (
        <ReplicationReadFeedback connection={connection} failure={read.failure} onRetry={read.refresh} />
      ) : (
        <ReplicationValues data={read.data} />
      )}
      {editing && (
        <ReplicationDialog
          connection={connection}
          ready={read.data !== undefined}
          rules={read.data?.rules}
          readFailure={read.failure}
          writeRefusal={writeFailure}
          pending={pending}
          onRetry={read.refresh}
          onDismiss={() => {
            if (!saving.current) setEditing(false);
          }}
          onSave={(input) => void handleSave(input)}
        />
      )}
    </Container>
  );
}
