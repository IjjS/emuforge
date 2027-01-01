import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import Header from '@cloudscape-design/components/header';
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';
import Link from '@cloudscape-design/components/link';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import { useMemo, useRef, useState } from 'react';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import { CopyValue } from '../../../components/copy-value';
import type { AreaConnection } from '../../../components/emulator-line';
import {
  actionFailureItem,
  readFailureState,
  useAnnouncer,
  type ReadFailureState,
} from '../../../components/failure-states';
import { nameIdentity } from '../../../components/name-identity';
import { NameText } from '../../../components/name-text';
import { usePageFlash, type FlashItem } from '../../../components/page-flash';
import { useShowsResources } from '../../../components/page-resources';
import { useFollow } from '../../../components/use-follow';
import { failureOf, usePageSignal } from '../../../components/use-token-listing';
import { ValueText } from '../../../components/value-text';
import type { ScreenPageProps } from '../../../screens';
import { RdsReadFailure } from '../components/db-snapshot-read-failure';
import { ParameterEditorDialog } from '../components/parameter-editor-dialog';
import { ParametersTable } from '../components/parameters-table';
import { refreshGuidance, useAcceptedOperation } from '../db-snapshot-accepted';
import { unsupportedReason } from '../db-snapshot-unsupported';
import { NONE } from '../format';
import {
  PARAMETER_GROUP_OPERATIONS,
  type GroupParameter,
  type ParameterChange,
  type ParameterGroup,
  type ParameterGroupKind,
} from '../parameter-group-api';
import { PARAMETER_GROUP_WORDS } from '../parameter-group-kinds';
import { useParameterGroup, useParameterGroupActions, useParameterListing } from '../parameter-group-queries';

// One parameter group of one kind (issue 582): the group read by its name, and its parameters read a page at a time,
// each apart from the other, so one read that fails leaves what the other shows.

const NOT_FOUND: readonly string[] = [
  'DBParameterGroupNotFound',
  'DBParameterGroupNotFoundFault',
  'DBClusterParameterGroupNotFound',
  'DBClusterParameterGroupNotFoundFault',
];

const isMissing = (failure: RequestFailure | undefined) =>
  failure?.kind === 'other' && NOT_FOUND.includes(failure.code);

function failureStateOf(failure: RequestFailure, connection: AreaConnection, thing: string): ReadFailureState {
  const state = readFailureState(failure, connection, thing);
  const words = `Could not load ${thing}.`;
  return failure.kind === 'other' && !state.recovery ? { ...state, first: words, firstText: words } : state;
}

function GroupDetails({ group }: { group: ParameterGroup }) {
  return (
    <KeyValuePairs
      columns={3}
      minColumnWidth={220}
      ariaLabel="Group details"
      items={[
        { label: 'Family', value: <ValueText kind="name" value={group.family} none={NONE} /> },
        { label: 'Description', value: <ValueText kind="text" value={group.description} none={NONE} /> },
        { label: 'ARN', value: <CopyValue label="ARN" value={group.arn} none={NONE} /> },
      ]}
    />
  );
}

function NotFound({ kind }: { kind: ParameterGroupKind }) {
  const { one, many, listPath } = PARAMETER_GROUP_WORDS[kind];
  const handleFollow = useFollow();
  return (
    <Container>
      <Box textAlign="center" color="inherit">
        <SpaceBetween size="xxs">
          <Box variant="strong" color="inherit">
            {one} not found
          </Box>
          <Box variant="p" color="inherit">
            The emulator holds no {one} with this name.
          </Box>
          <Link href={listPath} onFollow={handleFollow}>
            View {many}
          </Link>
        </SpaceBetween>
      </Box>
    </Container>
  );
}

function ParameterGroupPage({ kind, connection, params }: ScreenPageProps & { kind: ParameterGroupKind }) {
  const { one, many } = PARAMETER_GROUP_WORDS[kind];
  const operation = PARAMETER_GROUP_OPERATIONS[kind].modify;
  useShowsResources(many);
  const name = params['name'] ?? '';
  const { engineOrigin } = connection;
  const { value: group, failure: groupFailure, refresh: refreshGroup } = useParameterGroup(kind, engineOrigin, name);
  const listing = useParameterListing(kind, engineOrigin, name);
  const { modify } = useParameterGroupActions(kind, engineOrigin);
  const [acceptedHere, acceptForParameters] = useAcceptedOperation(listing.items);
  const groupAnswer = useMemo(() => (group === undefined ? undefined : [group]), [group]);
  const [acceptedOfGroup, acceptForGroup] = useAcceptedOperation(groupAnswer);
  const flash = usePageFlash();
  const pageSignal = usePageSignal();
  const [announcement, announce] = useAnnouncer();
  const [selectedName, setSelectedName] = useState<string>();
  const [editing, setEditing] = useState<GroupParameter>();
  const [refusal, setRefusal] = useState<FlashItem>();
  const [pending, setPending] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  // A press while an earlier one is in flight sends nothing.
  const inFlight = useRef(false);

  const showPage = (page: number) => {
    if (page !== listing.currentPage) setSelectedName(undefined);
    listing.goToPage(page);
  };
  const refreshAll = () => {
    refreshGroup();
    showPage(1);
  };
  // "Refresh" sends both reads; one the emulator does not implement is left out, and with both it is unavailable.
  const groupUnsupported = unsupportedReason(groupFailure);
  const parametersUnsupported = unsupportedReason(listing.failure);
  const refreshReason =
    groupUnsupported !== undefined && parametersUnsupported !== undefined
      ? `${groupUnsupported} ${parametersUnsupported}`
      : undefined;
  const handleRefresh = () => {
    if (groupUnsupported === undefined) refreshGroup();
    if (parametersUnsupported === undefined) showPage(1);
  };

  const missing = group === null || isMissing(groupFailure);
  const groupState = groupFailure === undefined || missing ? undefined : failureStateOf(groupFailure, connection, one);
  const parametersState =
    listing.failure === undefined || missing ? undefined : failureStateOf(listing.failure, connection, 'parameters');

  // Kept from the previous render, as React's own pattern for it, so each change is acted on once.
  const failureLine =
    [...new Set([groupState?.firstText, parametersState?.firstText].filter(Boolean))].join(' ') || undefined;
  const [seenFailure, setSeenFailure] = useState<string>();
  if (seenFailure !== failureLine) {
    setSeenFailure(failureLine);
    if (failureLine !== undefined) announce(failureLine);
  }
  const connectionKind = connection.result?.kind;
  const [seenConnection, setSeenConnection] = useState(connectionKind);
  if (seenConnection !== connectionKind) {
    setSeenConnection(connectionKind);
    // A restarted emulator may no longer accept the markers of its previous list.
    if (connectionKind === 'connected' && (seenConnection !== undefined || failureLine !== undefined)) refreshAll();
  }

  const handleSave = async (change: ParameterChange) => {
    if (inFlight.current) return;
    const signal = pageSignal();
    inFlight.current = true;
    setPending(true);
    setRefusal(undefined);
    try {
      const saved = await modify(name, change, signal);
      if (signal.aborted) return;
      setEditing(undefined);
      acceptForParameters(operation);
      acceptForGroup(operation);
      flash.show([
        { type: 'success', content: `Parameter ${nameIdentity(change.name)} saved in ${nameIdentity(saved)}.` },
      ]);
    } catch (error) {
      if (signal.aborted) return;
      const refused = failureOf(error, operation);
      const item = actionFailureItem(refused, `Edit parameter ${nameIdentity(change.name)}`, engineOrigin);
      if (refused.kind === 'not-implemented') {
        setUnavailable(true);
        setEditing(undefined);
        flash.show([item]);
      } else {
        setRefusal(item);
      }
    } finally {
      if (!signal.aborted) {
        inFlight.current = false;
        setPending(false);
      }
    }
  };

  let details;
  if (groupFailure !== undefined && groupState !== undefined) {
    details = (
      <RdsReadFailure
        failure={groupFailure}
        state={groupState}
        guidance={refreshGuidance(acceptedOfGroup, one)}
        onRetry={refreshGroup}
      />
    );
  } else if (group === undefined || group === null) {
    details = (
      <Box textAlign="center" color="inherit">
        <StatusIndicator type="loading">Loading {one}</StatusIndicator>
      </Box>
    );
  } else {
    details = <GroupDetails group={group} />;
  }

  return (
    <SpaceBetween size="l">
      <Header
        variant="h1"
        actions={
          <Button
            iconName="refresh"
            ariaLabel="Refresh"
            disabled={refreshReason !== undefined}
            {...(refreshReason === undefined ? {} : { disabledReason: refreshReason })}
            onClick={handleRefresh}
          />
        }
      >
        <NameText name={name} />
      </Header>
      {missing ? (
        <NotFound kind={kind} />
      ) : (
        <SpaceBetween size="l">
          <Container header={<Header variant="h2">Group details</Header>}>{details}</Container>
          <ParametersTable
            listing={listing}
            onPage={showPage}
            failure={
              listing.failure &&
              parametersState && (
                <RdsReadFailure
                  failure={listing.failure}
                  state={parametersState}
                  guidance={refreshGuidance(acceptedHere, 'parameters')}
                  onRetry={listing.refresh}
                />
              )
            }
            selectedName={selectedName}
            onSelect={setSelectedName}
            unavailable={unavailable ? `The emulator does not implement ${operation}.` : undefined}
            onEdit={(parameter) => {
              setRefusal(undefined);
              setEditing(parameter);
            }}
          />
        </SpaceBetween>
      )}
      {editing !== undefined && (
        <ParameterEditorDialog
          groupName={name}
          parameter={editing}
          pending={pending}
          refusal={refusal}
          onSave={(change) => void handleSave(change)}
          onDismiss={() => setEditing(undefined)}
        />
      )}
      {announcement}
    </SpaceBetween>
  );
}

/** `/aws/rds/db-parameter-groups/group/{name}`. */
export function DbParameterGroupPage(props: ScreenPageProps) {
  return <ParameterGroupPage kind="db" {...props} />;
}

/** `/aws/rds/db-cluster-parameter-groups/group/{name}`. */
export function ClusterParameterGroupPage(props: ScreenPageProps) {
  return <ParameterGroupPage kind="cluster" {...props} />;
}
