import Header from '@cloudscape-design/components/header';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useRef, useState } from 'react';

import type { AreaConnection } from '../../../components/emulator-line';
import { actionFailureItem } from '../../../components/failure-states';
import { nameIdentity } from '../../../components/name-identity';
import { usePageFlash, type FlashItem, type FlashResult } from '../../../components/page-flash';
import { useShowsResources } from '../../../components/page-resources';
import { failureOf, usePageSignal } from '../../../components/use-token-listing';
import { SubnetGroupForm } from '../components/subnet-group-form';
import { acceptedNote } from '../db-snapshot-accepted';
import { CREATE_SUBNET_GROUP_TITLE, SUBNET_GROUPS_PATH, SUBNET_GROUPS_TITLE } from '../format';
import { SUBNET_GROUP_OPERATIONS, type NewSubnetGroup } from '../subnet-group-api';
import { useSubnetGroupActions } from '../subnet-group-queries';

/** What the list says of a created group: the name the emulator gave it, or that it gave none. */
function createdItems(name: string | undefined): FlashResult {
  return name === undefined
    ? [
        { type: 'success', content: 'DB subnet group created.' },
        { type: 'info', content: 'The emulator did not return the name of the new DB subnet group.' },
      ]
    : [{ type: 'success', content: `DB subnet group ${nameIdentity(name)} created.` }];
}

/** `/aws/rds/db-subnet-groups/create`: a created group leads back to the list, by the name the emulator gave it. */
export function SubnetGroupCreatePage({ connection }: { connection: AreaConnection }) {
  useShowsResources(SUBNET_GROUPS_TITLE);
  const { engineOrigin } = connection;
  const flash = usePageFlash();
  const pageSignal = usePageSignal();
  const { create } = useSubnetGroupActions(engineOrigin);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<FlashItem>();
  const [unavailable, setUnavailable] = useState(false);
  // A press while an earlier one is in flight sends nothing.
  const inFlight = useRef(false);

  const handleCreate = async (group: NewSubnetGroup) => {
    if (inFlight.current) return;
    const signal = pageSignal();
    inFlight.current = true;
    setPending(true);
    try {
      const name = await create(group, signal);
      if (signal.aborted) return;
      flash.handOver(SUBNET_GROUPS_PATH, createdItems(name), acceptedNote(SUBNET_GROUP_OPERATIONS.create));
    } catch (error) {
      if (signal.aborted) return;
      const refused = failureOf(error, SUBNET_GROUP_OPERATIONS.create);
      if (refused.kind === 'not-implemented') setUnavailable(true);
      setFailure(actionFailureItem(refused, `Create DB subnet group ${nameIdentity(group.name)}`, engineOrigin));
    } finally {
      if (!signal.aborted) {
        inFlight.current = false;
        setPending(false);
      }
    }
  };

  return (
    <SpaceBetween size="l">
      <Header
        variant="h1"
        description="A DB subnet group is the set of subnets a DB instance or DB cluster is placed in."
      >
        {CREATE_SUBNET_GROUP_TITLE}
      </Header>
      <SubnetGroupForm
        connection={connection}
        pending={pending}
        failure={failure}
        unavailable={unavailable}
        onTry={() => setFailure(undefined)}
        onCreate={(group) => void handleCreate(group)}
      />
    </SpaceBetween>
  );
}
