import Button, { type ButtonProps } from '@cloudscape-design/components/button';
import ContentLayout from '@cloudscape-design/components/content-layout';
import Header from '@cloudscape-design/components/header';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useEffect, useRef, useState } from 'react';

import { usePageFlash } from '../../../components/page-flash';
import { useShowsResources } from '../../../components/page-resources';
import { NameText } from '../../../components/name-text';
import { useFollow } from '../../../components/use-follow';
import type { ScreenPageProps } from '../../../screens';
import { DeleteUserPoolDialog, type PoolToDelete } from '../components/delete-user-pool-dialog';
import { PoolDetails } from '../components/pool-details';
import { PoolGate } from '../components/pool-gate';
import { clientsPath, editUserPoolPath, POOL_ID_PARAM, USER_POOLS_PATH, usersPath } from '../paths';
import { isEditable, type UserPool } from '../pool-api';

// S3 a user pool (issue 134, requirement S3, design task 1 and task 5): the pool's settings and tags, the way to its
// users and clients, "Edit" while Studio can edit it (its MFA is off), and "Delete".

export function UserPoolPage({ connection, params }: ScreenPageProps) {
  useShowsResources('user pools');
  const poolId = params[POOL_ID_PARAM] ?? '';
  return (
    <PoolGate connection={connection} poolId={poolId}>
      {({ pool, refresh, refreshing }) => (
        <PoolView endpoint={connection.engineOrigin} pool={pool} refresh={refresh} refreshing={refreshing} />
      )}
    </PoolGate>
  );
}

function PoolView({
  endpoint,
  pool,
  refresh,
  refreshing,
}: {
  endpoint: string | undefined;
  pool: UserPool;
  refresh: () => void;
  refreshing: boolean;
}) {
  const follow = useFollow();
  const flash = usePageFlash();
  const [deleting, setDeleting] = useState(false);
  const [deleteUnavailable, setDeleteUnavailable] = useState(false);
  const deleteButton = useRef<ButtonProps.Ref>(null);
  const restoreFocus = useRef(false);

  useEffect(() => {
    if (deleting || !restoreFocus.current) return;
    restoreFocus.current = false;
    deleteButton.current?.focus();
  }, [deleting]);

  const handleDeleted = (deleted: PoolToDelete) => {
    flash.handOver(USER_POOLS_PATH, [
      {
        type: 'success',
        content: (
          <>
            User pool <NameText name={deleted.name ?? deleted.id} /> deleted.
          </>
        ),
      },
    ]);
  };

  return (
    <ContentLayout
      header={
        <Header
          variant="h1"
          actions={
            <SpaceBetween size="xs" direction="horizontal">
              <Button ariaLabel="Refresh" iconName="refresh" loading={refreshing} onClick={refresh} />
              <Button href={usersPath(pool.id)} onFollow={follow}>
                Users
              </Button>
              <Button href={clientsPath(pool.id)} onFollow={follow}>
                User pool clients
              </Button>
              {isEditable(pool) && (
                <Button href={editUserPoolPath(pool.id)} onFollow={follow}>
                  Edit
                </Button>
              )}
              <Button ref={deleteButton} disabled={endpoint === undefined} onClick={() => setDeleting(true)}>
                Delete
              </Button>
            </SpaceBetween>
          }
        >
          <NameText name={pool.name ?? pool.id} />
        </Header>
      }
    >
      <PoolDetails pool={pool} />
      {deleting && endpoint !== undefined && (
        <DeleteUserPoolDialog
          endpoint={endpoint}
          pool={{ id: pool.id, name: pool.name }}
          protectionOn={pool.deletionProtection === 'ACTIVE'}
          unavailable={deleteUnavailable}
          onUnavailable={() => setDeleteUnavailable(true)}
          onDeleted={handleDeleted}
          onDismiss={() => {
            restoreFocus.current = true;
            setDeleting(false);
          }}
        />
      )}
    </ContentLayout>
  );
}
