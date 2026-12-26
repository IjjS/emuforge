import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import Header from '@cloudscape-design/components/header';
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';
import type { SelectProps } from '@cloudscape-design/components/select';
import { useEffect, useEffectEvent, useRef, useState, type RefObject } from 'react';

import { CopyValue } from '../../../components/copy-value';
import type { AreaConnection } from '../../../components/emulator-line';
import type { KmsKeyChoice } from '../../../components/kms-key-choices';
import { NameText } from '../../../components/name-text';
import { ValueText } from '../../../components/value-text';
import { useHeldAnswers } from '../activity/use-activity';
import type { EncryptionSectionProps } from '../contracts';
import { EKS_KEYS, useAssociateEncryption, type EksWrite } from '../queries';
import type { RecordRead } from '../requests/client';
import type { ClusterRecord } from '../requests/clusters';
import { isRegisteredCluster } from '../requests/readings';
import type { UpdateRecord } from '../requests/updates';
import { ActionDialog } from './action-dialog';
import { KeyField } from './key-field';
import { showsAssociationResult } from './models';
import { unavailableReason } from './unavailable-reason';

export interface ClusterEncryptionSectionProps extends EncryptionSectionProps {
  /**
   * What takes focus when the dialog closes, handed over only while the page hides this section. The button that
   * opened the dialog cannot take it then. An accepted association reads the cluster again, so what is named here has
   * to outlast that read.
   */
  focusFallback?: RefObject<{ focus: () => void } | null> | undefined;
}

/**
 * The key a managed cluster's secrets use, or the way to associate one. A registration has neither. A result reaches
 * the page's callbacks even when this section is gone by then, so the page drops one of a visit that has ended.
 */
export function ClusterEncryptionSection(props: ClusterEncryptionSectionProps) {
  const { connection, cluster } = props;
  if (isRegisteredCluster(cluster)) return null;
  // Another cluster or engine starts without the dialog and the refusal of this one.
  return <EncryptionOfCluster key={JSON.stringify([connection.engineOrigin, cluster.name, cluster.arn])} {...props} />;
}

interface RequestedAssociation {
  updateId: string;
  /** The records read before the association was accepted, which say nothing of how it ended. */
  outdated: ReadonlySet<ClusterRecord>;
}

function EncryptionOfCluster({
  connection,
  cluster,
  onRefreshCluster,
  onResult,
  onUpdateSubmitted,
  focusFallback,
}: ClusterEncryptionSectionProps) {
  const { name, encryptionConfig = [] } = cluster;
  const association = useAssociateEncryption(connection.engineOrigin, name);
  const [open, setOpen] = useState(false);
  const heldAnswers = useHeldAnswers();
  const [requested, setRequested] = useState<RequestedAssociation>();
  const region = useRef<HTMLDivElement>(null);
  const opened = useRef(false);
  const returnsFocus = useRef(false);
  const associated = encryptionConfig.length > 0;
  const { failure } = association;

  // For good, so a later update of the cluster does not bring the request back.
  if (requested !== undefined && !requested.outdated.has(cluster) && showsAssociationResult(cluster)) {
    setRequested(undefined);
  }
  const awaited =
    requested === undefined ? undefined : `Update ${requested.updateId} requested. Refresh to read the key.`;
  const unavailable = unavailableReason(failure) ?? awaited;

  // A refusal can mean the cluster has a key by now, and a lost answer can hide an accepted association.
  const readAgain = useEffectEvent(onRefreshCluster);
  useEffect(() => {
    if (failure !== undefined && failure.kind !== 'not-implemented') readAgain();
  }, [failure]);

  // Settled once for each closing, so focus the user moves later stays where it is.
  useEffect(() => {
    if (open || !returnsFocus.current) return;
    returnsFocus.current = false;
    const focused = document.activeElement;
    if (focused === document.body || region.current?.contains(focused)) focusFallback?.current?.focus();
  }, [open, focusFallback]);

  // The button that opened the dialog goes once the key is read back. Its focus stays in the section, or comes to it
  // once the section shows again.
  const hidden = focusFallback !== undefined;
  useEffect(() => {
    if (open || hidden || !associated || !opened.current) return;
    opened.current = false;
    if (document.activeElement === document.body) region.current?.focus();
  }, [open, hidden, associated]);

  function handleAssociate(keyArn: string) {
    association.submit(keyArn, ({ id }) => {
      const held = [...heldAnswers(EKS_KEYS.cluster(name))] as (RecordRead<ClusterRecord, 'cluster'> | undefined)[];
      setRequested({
        updateId: id,
        outdated: new Set(held.flatMap((answer) => (answer?.found ? [answer.value] : []))),
      });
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
                    opened.current = true;
                    returnsFocus.current = true;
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
          <Box color="text-body-secondary">{awaited ?? 'No KMS key is associated with secrets.'}</Box>
        )}
      </Container>
      {open && (
        <AssociateKeyDialog
          connection={connection}
          name={name}
          write={association}
          blocked={associated ? 'A KMS key is already associated with secrets.' : undefined}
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
  /** Why no key can be associated, once a read shows one that came from elsewhere. */
  blocked: string | undefined;
  onAssociate: (keyArn: string) => void;
  onDismiss: () => void;
}

function AssociateKeyDialog({ connection, name, write, blocked, onAssociate, onDismiss }: AssociateKeyDialogProps) {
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
      blocked={blocked}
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
