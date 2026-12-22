import { ConfirmNameDialog } from '../../../components/confirm-name-dialog';
import { nameIdentity } from '../../../components/name-identity';
import { NameText } from '../../../components/name-text';
import type { CacheCluster } from '../api';
import { ReplicationGroup, type ActionDialogState } from './action-modal';

interface ActionConfirmationProps extends ActionDialogState {
  cluster: CacheCluster;
  tagKey?: string | undefined;
  onConfirm: () => void;
}

export function ActionConfirmation({
  cluster,
  tagKey,
  pending,
  blocked,
  feedback,
  onDismiss,
  onConfirm,
}: ActionConfirmationProps) {
  const id = cluster.CacheClusterId;
  const name = tagKey ?? id;
  return (
    <ConfirmNameDialog
      visible
      header={
        tagKey === undefined ? (
          <>
            Delete cache cluster <NameText name={id} />?
          </>
        ) : (
          <>
            Remove tag <NameText name={tagKey} /> from <NameText name={id} /> in your local emulator?
          </>
        )
      }
      body={
        <>
          {tagKey === undefined && (
            <>
              This removes <NameText name={id} /> and its nodes from your local emulator without a final snapshot.
              {cluster.ReplicationGroupId && <br />}
            </>
          )}
          <ReplicationGroup name={cluster.ReplicationGroupId} />
        </>
      }
      name={name}
      label={`Type ${nameIdentity(name)} to confirm.`}
      multiline={tagKey?.includes('\n') === true}
      action={tagKey === undefined ? 'Delete' : 'Remove tag'}
      pending={pending}
      unavailable={blocked ? (feedback ?? 'Refresh to check availability.') : undefined}
      feedback={blocked ? undefined : feedback}
      onDismiss={onDismiss}
      onConfirm={onConfirm}
    />
  );
}
