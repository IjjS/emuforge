import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import Header from '@cloudscape-design/components/header';
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';
import type { SelectProps } from '@cloudscape-design/components/select';
import { useEffect, useRef, useState } from 'react';

import { CopyValue } from '../../../components/copy-value';
import type { AreaConnection } from '../../../components/emulator-line';
import type { KmsKeyChoice } from '../../../components/kms-key-choices';
import { NameText } from '../../../components/name-text';
import { ValueText } from '../../../components/value-text';
import type { EncryptionSectionProps } from '../contracts';
import { useAssociateEncryption, type EksWrite } from '../queries';
import { isRegisteredCluster } from '../requests/readings';
import type { UpdateRecord } from '../requests/updates';
import { ActionDialog } from './action-dialog';
import { KeyField } from './key-field';
import { unavailableReason } from './unavailable-reason';

/**
 * The key a managed cluster's secrets use, or the way to associate one. A registration has neither. A result reaches
 * the page's callbacks even when this section is gone by then, so the page drops one of a visit that has ended.
 */
export function ClusterEncryptionSection(props: EncryptionSectionProps) {
  const { connection, cluster } = props;
  if (isRegisteredCluster(cluster)) return null;
  // Another cluster or engine starts without the dialog and the refusal of this one.
  return <EncryptionOfCluster key={JSON.stringify([connection.engineOrigin, cluster.name, cluster.arn])} {...props} />;
}

function EncryptionOfCluster({ connection, cluster, onResult, onUpdateSubmitted }: EncryptionSectionProps) {
  const { name, encryptionConfig = [] } = cluster;
  const association = useAssociateEncryption(connection.engineOrigin, name);
  const [open, setOpen] = useState(false);
  const region = useRef<HTMLDivElement>(null);
  const submitted = useRef(false);
  const associated = encryptionConfig.length > 0;
  const unavailable = unavailableReason(association.failure);

  // The button that opened the dialog goes once the key is read back. Its focus stays in the section.
  useEffect(() => {
    if (!associated || !submitted.current) return;
    submitted.current = false;
    if (document.activeElement === document.body) region.current?.focus();
  }, [associated]);

  function handleAssociate(keyArn: string) {
    association.submit(keyArn, ({ id }) => {
      submitted.current = true;
      onResult([{ type: 'success', content: `Update ${id} requested for ${name}.` }]);
      onUpdateSubmitted(id);
      setOpen(false);
    });
  }

  return (
    <div ref={region} role="group" aria-label="Secrets encryption" tabIndex={-1}>
      <Container
        header={
          <Header
            variant="h2"
            actions={
              !associated && (
                <Button
                  disabled={unavailable !== undefined}
                  disabledReason={unavailable}
                  onClick={() => {
                    association.clear();
                    setOpen(true);
                  }}
                >
                  Associate encryption key
                </Button>
              )
            }
          >
            Secrets encryption
          </Header>
        }
      >
        {associated ? (
          <KeyValuePairs
            columns={2}
            items={encryptionConfig.flatMap(({ provider, resources }) => [
              { label: 'KMS key ARN', value: <CopyValue label="KMS key ARN" value={provider?.keyArn} none="–" /> },
              {
                label: 'Encrypted resources',
                value: <ValueText kind="fixed" value={resources?.join(', ')} none="–" />,
              },
            ])}
          />
        ) : (
          <Box color="text-body-secondary">No KMS key is associated with secrets.</Box>
        )}
      </Container>
      {open && (
        <AssociateKeyDialog
          connection={connection}
          name={name}
          write={association}
          onAssociate={handleAssociate}
          onDismiss={() => setOpen(false)}
        />
      )}
    </div>
  );
}

interface AssociateKeyDialogProps {
  connection: AreaConnection;
  name: string;
  write: Pick<EksWrite<string, UpdateRecord>, 'pending' | 'failure'>;
  onAssociate: (keyArn: string) => void;
  onDismiss: () => void;
}

function AssociateKeyDialog({ connection, name, write, onAssociate, onDismiss }: AssociateKeyDialogProps) {
  const [key, setKey] = useState<KmsKeyChoice>();
  const [tried, setTried] = useState(false);
  const select = useRef<SelectProps.Ref>(null);

  function handleSubmit() {
    setTried(true);
    if (key === undefined) select.current?.focus();
    else onAssociate(key.arn);
  }

  return (
    <ActionDialog
      header="Associate encryption key"
      action="Associate key"
      pendingText="Associating key"
      failedTitle="Could not associate the key."
      write={write}
      onSubmit={handleSubmit}
      onDismiss={onDismiss}
    >
      <div inert={write.pending}>
        <KeyField
          connection={connection}
          value={key}
          onChange={setKey}
          error={tried && key === undefined ? 'Choose a KMS key.' : undefined}
          selectRef={select}
        />
      </div>
      {key !== undefined && (
        <Box>
          <Box variant="awsui-key-label">KMS key ARN</Box>
          <ValueText kind="address" value={key.arn} />
        </Box>
      )}
      <div>
        Associate this key with secrets on <NameText name={name} />? You cannot associate a second key.
      </div>
    </ActionDialog>
  );
}
