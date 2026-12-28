import Button from '@cloudscape-design/components/button';
import Box from '@cloudscape-design/components/box';
import Container from '@cloudscape-design/components/container';
import Header from '@cloudscape-design/components/header';
import Link from '@cloudscape-design/components/link';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import { useState } from 'react';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import { creationDateText } from '../../../components/format-date';
import { nameIdentity } from '../../../components/name-identity';
import { NameText } from '../../../components/name-text';
import { useLoadedPageTitle, useShowsResources } from '../../../components/page-resources';
import { useFollow } from '../../../components/use-follow';
import type { ScreenPageProps } from '../../../screens';
import {
  editPath,
  identityFrom,
  listPath,
  NAMED_QUERIES_PATH,
  PREPARED_STATEMENTS_PATH,
  QUERY_EXECUTIONS_PATH,
  WORK_GROUPS_PATH,
} from '../paths';
import { useWorkGroup, type AthenaRead } from '../queries';
import { AthenaVisit } from '../shared/athena-visit';
import { AthenaReadFailure } from '../shared/read-failure';
import { useAthenaPage } from '../shared/visit';
import { isPrimaryWorkGroup, type WorkGroupDetail } from '../shared/work-groups';
import { DeleteDialog } from './delete-dialog';
import { copyPair, textPair, type Pair } from './pairs';
import { useDeleteWorkGroup, useIsWorkGroupAbsent, useSaveTags, useTagListing, useWorkGroupArn } from './queries';
import { clearRefusal, unavailableReason } from './refusals';
import { Section, WorkGroupSettings } from './settings';
import { StateText } from './state-text';
import { WorkGroupTags } from './tags';
import { Pairs } from './values';

function arnPair({ value, failure }: AthenaRead<string>): Pair {
  if (value !== undefined) return copyPair('ARN', value);
  return {
    label: 'ARN',
    value:
      failure === undefined ? (
        <StatusIndicator type="loading">Loading ARN…</StatusIndicator>
      ) : (
        'Not known without the account identity'
      ),
  };
}

function Details({ group, arn }: { group: WorkGroupDetail; arn: AthenaRead<string> }) {
  const { State: state, CreationTime: created } = group;
  return (
    <Section title="Details">
      <Pairs
        items={[
          state ? { label: 'State', value: <StateText state={state} /> } : textPair('State', state),
          textPair('Description', group.Description, 'text'),
          textPair('Created', created && creationDateText(created)),
          arnPair(arn),
        ]}
      />
    </Section>
  );
}

const SQL_LISTS = [
  { label: 'Query executions', path: QUERY_EXECUTIONS_PATH },
  { label: 'Named queries', path: NAMED_QUERIES_PATH },
  { label: 'Prepared statements', path: PREPARED_STATEMENTS_PATH },
] as const;

function SqlLinks({ name }: { name: string }) {
  const follow = useFollow();
  return (
    <Section title="SQL in this work group">
      <SpaceBetween direction="horizontal" size="l">
        {SQL_LISTS.map(({ label, path }) => (
          <Link key={path} href={listPath(path, name)} onFollow={follow}>
            {label}
          </Link>
        ))}
      </SpaceBetween>
    </Section>
  );
}

/** The way back to the list, from an address whose group is not shown. */
function WorkGroupsLink() {
  const follow = useFollow();
  return (
    <Link href={listPath(WORK_GROUPS_PATH)} onFollow={follow}>
      Go to work groups
    </Link>
  );
}

interface GroupReadFailureProps {
  failure: RequestFailure;
  isAbsent: boolean;
  onRetry: () => void;
}

/** Why the group could not be read, as returned, also once it is known to be gone. */
function GroupReadFailure({ failure, isAbsent, onRetry }: GroupReadFailureProps) {
  return (
    <Box textAlign="center">
      <SpaceBetween size="s">
        {isAbsent && <Box variant="strong">Work group not found.</Box>}
        <AthenaReadFailure failure={failure} things="work group" onRetry={onRetry} />
        <WorkGroupsLink />
      </SpaceBetween>
    </Box>
  );
}

function WorkGroupView({ name }: { name: string }) {
  const follow = useFollow();
  const read = useWorkGroup(name);
  const arn = useWorkGroupArn(name);
  const save = useSaveTags();
  const tags = useTagListing(arn.value, save.failure);
  // Held above what the reads show, so a deletion and its refusal outlast a read of the group that fails.
  const deletion = useDeleteWorkGroup();
  const [deleting, setDeleting] = useState(false);
  const [isDeleted, setIsDeleted] = useState(false);
  const { value: group, failure } = read;
  // A group deleted here is read once more while the page is left. Nothing has to be found out about it.
  const isAbsent = useIsWorkGroupAbsent(name, isDeleted ? undefined : failure);
  useLoadedPageTitle(group && nameIdentity(group.Name));

  const unread = group === undefined ? 'The work group is not loaded.' : undefined;
  const deleteReason = isPrimaryWorkGroup(name)
    ? 'The primary work group cannot be deleted.'
    : (unavailableReason(deletion.failure) ?? unread);

  // A read the emulator does not implement is not sent again. The others are refreshed without it.
  const groupUnsupported = unavailableReason(read.failure);
  const arnUnsupported = unavailableReason(arn.failure);
  const tagsUnsupported = arnUnsupported ?? unavailableReason(tags.failure);
  const refreshReason =
    groupUnsupported !== undefined && tagsUnsupported !== undefined
      ? `${groupUnsupported} ${tagsUnsupported}`
      : undefined;

  function handleRefresh() {
    if (groupUnsupported === undefined) read.refresh();
    if (arnUnsupported === undefined) arn.refresh();
    if (tagsUnsupported === undefined && arn.value !== undefined) tags.refresh();
  }

  return (
    <SpaceBetween size="l">
      <Header
        variant="h1"
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <Button
              iconName="refresh"
              ariaLabel="Refresh"
              disabled={refreshReason !== undefined}
              disabledReason={refreshReason}
              onClick={handleRefresh}
            />
            {!isAbsent && (
              <Button
                disabled={deleteReason !== undefined}
                disabledReason={deleteReason}
                onClick={() => {
                  clearRefusal(deletion);
                  setDeleting(true);
                }}
              >
                Delete
              </Button>
            )}
            {!isAbsent && (
              <Button
                variant="primary"
                href={editPath(WORK_GROUPS_PATH, name)}
                onFollow={follow}
                disabled={unread !== undefined}
                disabledReason={unread}
              >
                Edit
              </Button>
            )}
          </SpaceBetween>
        }
      >
        <NameText name={name} />
      </Header>
      {group === undefined ? (
        <Container>
          {failure === undefined ? (
            <Box textAlign="center">
              <StatusIndicator type="loading">Loading work group…</StatusIndicator>
            </Box>
          ) : (
            <GroupReadFailure failure={failure} isAbsent={isAbsent} onRetry={read.refresh} />
          )}
        </Container>
      ) : (
        <Details group={group} arn={arn} />
      )}
      {!isAbsent && <SqlLinks name={name} />}
      {group !== undefined && <WorkGroupSettings group={group} />}
      <WorkGroupTags name={name} arn={arn} listing={tags} save={save} />
      {deleting && (
        <DeleteDialog
          name={name}
          write={deletion}
          onDeleted={() => setIsDeleted(true)}
          onDismiss={() => setDeleting(false)}
        />
      )}
    </SpaceBetween>
  );
}

function UnnamedWorkGroup() {
  return (
    <SpaceBetween size="l">
      <Header variant="h1">Work group</Header>
      <Container>
        <SpaceBetween size="s">
          <Box>This address names no work group.</Box>
          <WorkGroupsLink />
        </SpaceBetween>
      </Container>
    </SpaceBetween>
  );
}

function WorkGroupVisit({ name }: { name: string | undefined }) {
  const { visit } = useAthenaPage();
  // Another visit starts with nothing revealed, selected or open.
  return name === undefined ? <UnnamedWorkGroup /> : <WorkGroupView key={visit.id} name={name} />;
}

export function WorkGroupPage({ connection, params }: Pick<ScreenPageProps, 'connection' | 'params'>) {
  useShowsResources('work groups');
  return (
    <AthenaVisit connection={connection}>
      <WorkGroupVisit name={identityFrom(params)} />
    </AthenaVisit>
  );
}
