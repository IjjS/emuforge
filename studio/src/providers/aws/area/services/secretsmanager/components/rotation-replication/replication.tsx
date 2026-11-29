import type { ReplicationStatusType } from '@aws-sdk/client-secrets-manager';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import FormField from '@cloudscape-design/components/form-field';
import Header from '@cloudscape-design/components/header';
import Input from '@cloudscape-design/components/input';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Table from '@cloudscape-design/components/table';
import { useState } from 'react';

import { ChoiceSelect } from '../../../../components/choice-select';
import { CopyValue } from '../../../../components/copy-value';
import { ValueText } from '../../../../components/value-text';
import { regionChoices, regionOfArn, type RegionChoice } from '../../region-choices';
import { REMOVE_REPLICA, REPLICATE_SECRET, removeReplica, replicateSecret } from '../../rotation-replication-api';
import { ChangeDialog, type ChangeDialogContext } from './change-dialog';

function AddReplicaDialog({
  arn,
  replicas,
  ...context
}: ChangeDialogContext & { arn: string | undefined; replicas: readonly ReplicationStatusType[] }) {
  const [region, setRegion] = useState<RegionChoice>();
  const [key, setKey] = useState('');
  const [tried, setTried] = useState(false);
  const pending = context.action.pending !== undefined;
  // The secret's own Region is refused by the emulator and a Region it has a replica in adds nothing.
  const own = regionOfArn(arn);
  const taken = [...(own === undefined ? [] : [own]), ...replicas.flatMap(({ Region }) => (Region ? [Region] : []))];
  return (
    <ChangeDialog
      {...context}
      operation={REPLICATE_SECRET}
      title="Add replica"
      submit="Add replica"
      result="Replication request accepted."
      check={() => {
        setTried(true);
        return region !== undefined;
      }}
      send={(endpoint, signal) =>
        replicateSecret(
          endpoint,
          context.name,
          { Region: region?.code ?? '', ...(key.trim() !== '' && { KmsKeyId: key.trim() }) },
          signal,
        )
      }
    >
      <FormField label="Replica Region" errorText={tried && region === undefined ? 'Choose a Region.' : undefined}>
        <ChoiceSelect<RegionChoice>
          source={regionChoices(context.connection.engineOrigin, taken)}
          connection={context.connection}
          things="Regions"
          none="No other Region of the emulator"
          placeholder="Choose a Region"
          held={pending ? 'The replica is being added.' : undefined}
          ariaLabel="Replica Region"
          invalid={tried && region === undefined}
          value={region}
          onChange={(choice) => {
            // A key belongs to one Region: a key typed for another is not carried over.
            if (choice?.code !== region?.code) setKey('');
            setRegion(choice);
          }}
        />
      </FormField>
      <FormField
        label="KMS key of the replica - optional"
        description={
          region === undefined
            ? 'Choose a Region first'
            : `A key id, ARN or alias of ${region.code}. Leave it empty to send no key.`
        }
      >
        <Input value={key} onChange={({ detail }) => setKey(detail.value)} disabled={pending || region === undefined} />
      </FormField>
    </ChangeDialog>
  );
}

function RemoveReplicaDialog({ region, ...context }: ChangeDialogContext & { region: string }) {
  const [confirmation, setConfirmation] = useState('');
  const { name } = context;
  return (
    <ChangeDialog
      {...context}
      operation={REMOVE_REPLICA}
      title="Remove replica"
      submit="Remove replica"
      result="Replica removed."
      valid={confirmation === name}
      send={(endpoint, signal) => removeReplica(endpoint, name, region, signal)}
    >
      <Box>
        Remove the replica of {name} from {region}? This permanently deletes the replica and its data from that Region
        in your local emulator.
      </Box>
      <FormField label={`Type ${name} to confirm.`}>
        <Input
          value={confirmation}
          onChange={({ detail }) => setConfirmation(detail.value)}
          disabled={context.action.pending !== undefined}
        />
      </FormField>
    </ChangeDialog>
  );
}

type ReplicaEdit = { kind: 'add' } | { kind: 'remove'; region: string };

const promotionNote = (
  <Box color="text-body-secondary">Promotion requires a connection to the replica Region. Studio uses us-east-1.</Box>
);

function replicaStatus({ Status, StatusMessage }: ReplicationStatusType) {
  return (
    <SpaceBetween size="xxs">
      <ValueText kind="fixed" value={Status} />
      {StatusMessage && <ValueText kind="text" value={StatusMessage} />}
    </SpaceBetween>
  );
}

function replicaKey({ KmsKeyId }: ReplicationStatusType) {
  return <CopyValue label="Replica encryption key" value={KmsKeyId} none="-" />;
}

export function Replication({
  arn,
  replicas,
  scheduled,
  compact,
  ...props
}: Omit<ChangeDialogContext, 'onClose'> & {
  arn: string | undefined;
  replicas: ReplicationStatusType[];
  scheduled: boolean;
  compact: boolean;
}) {
  const { action } = props;
  const [edit, setEdit] = useState<ReplicaEdit>();
  const context = { ...props, onClose: () => setEdit(undefined) };
  const handleOpen = (target: ReplicaEdit) => {
    action.clearFailure();
    setEdit(target);
  };
  const blocked = (operation: string) => action.pending !== undefined || action.disabled(operation);
  const removeAction = ({ Region }: ReplicationStatusType) =>
    !scheduled &&
    Region && (
      <Button
        ariaLabel={`Remove replica in ${Region}`}
        disabled={blocked(REMOVE_REPLICA)}
        onClick={() => handleOpen({ kind: 'remove', region: Region })}
      >
        Remove
      </Button>
    );

  return (
    <>
      <Table
        variant="container"
        header={
          <Header
            variant="h2"
            actions={
              !scheduled && (
                <Button disabled={blocked(REPLICATE_SECRET)} onClick={() => handleOpen({ kind: 'add' })}>
                  Add
                </Button>
              )
            }
          >
            Regional replicas
          </Header>
        }
        items={replicas}
        trackBy="Region"
        wrapLines
        empty={<Box textAlign="center">This secret has no replicas.</Box>}
        columnDefinitions={
          compact
            ? [
                {
                  id: 'replica',
                  header: 'Replica',
                  cell: (replica) => (
                    <SpaceBetween size="xs">
                      <Box variant="strong">
                        <ValueText kind="fixed" value={replica.Region} />
                      </Box>
                      {replicaStatus(replica)}
                      {removeAction(replica)}
                      <Box>
                        <Box variant="small">Encryption key</Box>
                        {replicaKey(replica)}
                      </Box>
                      {promotionNote}
                    </SpaceBetween>
                  ),
                },
              ]
            : [
                {
                  id: 'region',
                  header: 'Region',
                  isRowHeader: true,
                  cell: ({ Region }) => <ValueText kind="fixed" value={Region} />,
                },
                { id: 'status', header: 'Status', cell: replicaStatus },
                { id: 'key', header: 'Encryption key', cell: replicaKey },
                {
                  id: 'actions',
                  header: 'Actions',
                  cell: (replica) => (
                    <SpaceBetween size="xxs">
                      {removeAction(replica)}
                      {promotionNote}
                    </SpaceBetween>
                  ),
                },
              ]
        }
      />
      {edit?.kind === 'add' && <AddReplicaDialog {...context} arn={arn} replicas={replicas} />}
      {edit?.kind === 'remove' && <RemoveReplicaDialog {...context} region={edit.region} />}
    </>
  );
}
