import type { ReactNode } from 'react';

import { ConfirmNameDialog } from '../../../components/confirm-name-dialog';
import { nameIdentity } from '../../../components/name-identity';
import { NameText } from '../../../components/name-text';
import type { CacheCluster } from '../api';
import type { destructiveChanges } from '../modify-api';
import { ReplicationGroup } from './action-modal';

export function ModifyConfirmation({
  cluster,
  effects: { nodes, token },
  pending,
  blocked,
  onConfirm,
  onDismiss,
}: {
  cluster: CacheCluster;
  effects: ReturnType<typeof destructiveChanges>;
  pending: boolean;
  blocked: boolean;
  onConfirm: () => void;
  onDismiss: () => void;
}) {
  const id = cluster.CacheClusterId;
  const name = <NameText name={id} />;
  const questions: ReactNode[] = [];
  if (nodes.length > 0) {
    questions.push(
      <>
        Remove nodes {nodes.map(nameIdentity).join(', ')} from {name} in your local emulator?
      </>,
    );
  }
  if (token === 'remove') questions.push(<>Remove the token from {name} in your local emulator?</>);
  if (token === 'replace') questions.push(<>Replace the token on {name} in your local emulator?</>);
  return (
    <ConfirmNameDialog
      visible
      header={questions.length === 1 ? questions[0] : <>Save changes to {name}?</>}
      body={
        <>
          {questions.length > 1 &&
            questions.map((question, index) => (
              <span key={index}>
                {question}
                <br />
              </span>
            ))}
          <ReplicationGroup name={cluster.ReplicationGroupId} />
        </>
      }
      label={`Type ${nameIdentity(id)} to confirm.`}
      name={id}
      action={
        questions.length > 1
          ? 'Save changes'
          : nodes.length > 0
            ? 'Remove nodes'
            : token === 'remove'
              ? 'Remove token'
              : 'Replace token'
      }
      pending={pending}
      unavailable={blocked ? 'Refresh to check the cluster status.' : undefined}
      onConfirm={onConfirm}
      onDismiss={onDismiss}
    />
  );
}
