import Button, { type ButtonProps } from '@cloudscape-design/components/button';
import ContentLayout from '@cloudscape-design/components/content-layout';
import Header from '@cloudscape-design/components/header';
import Link from '@cloudscape-design/components/link';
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

/** Why "Edit" is unavailable for a pool whose MFA is not off (requirement, "Which pools S4 edits"). */
const NOT_EDITABLE_REASON =
  'Studio cannot edit this user pool yet. Multi-factor authentication is on for this user pool.';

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
  // The emulator always gives `MfaConfiguration` (every probe's read shows it), so a read without it is not drawn
  // differently: `isEditable` is false for it, as for a pool whose MFA is on.
  const editable = isEditable(pool);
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
              <Button
                {...(editable
                  ? { href: editUserPoolPath(pool.id), onFollow: follow }
                  : { disabled: true, disabledReason: NOT_EDITABLE_REASON })}
              >
                Edit
              </Button>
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
      <SpaceBetween size="l">
        <SpaceBetween size="l" direction="horizontal">
          <Link href={usersPath(pool.id)} onFollow={follow}>
            Users
          </Link>
          <Link href={clientsPath(pool.id)} onFollow={follow}>
            User pool clients
          </Link>
        </SpaceBetween>
        <PoolDetails pool={pool} />
      </SpaceBetween>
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
