import Header from '@cloudscape-design/components/header';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useRef, useState } from 'react';

import type { AreaConnection } from '../../../components/emulator-line';
import { actionFailureItem } from '../../../components/failure-states';
import { nameIdentity } from '../../../components/name-identity';
import { usePageFlash, type FlashItem, type FlashResult } from '../../../components/page-flash';
import { useShowsResources } from '../../../components/page-resources';
import { failureOf, usePageSignal } from '../../../components/use-token-listing';
import { ParameterGroupForm } from '../components/parameter-group-form';
import { ParameterGroupFlashLink } from '../components/parameter-group-link';
import { acceptedNote } from '../db-snapshot-accepted';
import { PARAMETER_GROUP_OPERATIONS, type NewParameterGroup, type ParameterGroupKind } from '../parameter-group-api';
import { PARAMETER_GROUP_WORDS } from '../parameter-group-kinds';
import { useParameterGroupActions } from '../parameter-group-queries';

interface CreatePageProps {
  connection: AreaConnection;
}

/** What the list says of a created group: the name the emulator gave it, as the link to its page, or that it gave none. */
function createdItems(kind: ParameterGroupKind, name: string | undefined): FlashResult {
  const { one } = PARAMETER_GROUP_WORDS[kind];
  return name === undefined
    ? [
        { type: 'success', content: `${one} created.` },
        { type: 'info', content: `The emulator did not return the name of the new ${one}.` },
      ]
    : [
        {
          type: 'success',
          content: (
            <>
              {one} <ParameterGroupFlashLink kind={kind} name={name} /> created.
            </>
          ),
        },
      ];
}

/** "Create" of `kind`: a created group leads back to its list, whose flash links to it by the name the emulator gave it. */
function ParameterGroupCreatePage({ kind, connection }: CreatePageProps & { kind: ParameterGroupKind }) {
  const { one, many, createTitle, purpose, listPath } = PARAMETER_GROUP_WORDS[kind];
  const operation = PARAMETER_GROUP_OPERATIONS[kind].create;
  useShowsResources(many);
  const { engineOrigin } = connection;
  const flash = usePageFlash();
  const pageSignal = usePageSignal();
  const { create } = useParameterGroupActions(kind, engineOrigin);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<FlashItem>();
  const [unavailable, setUnavailable] = useState(false);
  // A press while an earlier one is in flight sends nothing.
  const inFlight = useRef(false);

  const handleCreate = async (group: NewParameterGroup) => {
    if (inFlight.current) return;
    const signal = pageSignal();
    inFlight.current = true;
    setPending(true);
    try {
      const name = await create(group, signal);
      if (signal.aborted) return;
      flash.handOver(listPath, createdItems(kind, name), acceptedNote(operation));
    } catch (error) {
      if (signal.aborted) return;
      const refused = failureOf(error, operation);
      if (refused.kind === 'not-implemented') setUnavailable(true);
      setFailure(actionFailureItem(refused, `Create ${one} ${nameIdentity(group.name)}`, engineOrigin));
    } finally {
      if (!signal.aborted) {
        inFlight.current = false;
        setPending(false);
      }
    }
  };

  return (
    <SpaceBetween size="l">
      <Header variant="h1" description={purpose}>
        {createTitle}
      </Header>
      <ParameterGroupForm
        kind={kind}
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

export function DbParameterGroupCreatePage({ connection }: CreatePageProps) {
  return <ParameterGroupCreatePage kind="db" connection={connection} />;
}

export function ClusterParameterGroupCreatePage({ connection }: CreatePageProps) {
  return <ParameterGroupCreatePage kind="cluster" connection={connection} />;
}
