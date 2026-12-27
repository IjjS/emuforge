import Box from '@cloudscape-design/components/box';
import Button, { type ButtonProps } from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import ContentLayout from '@cloudscape-design/components/content-layout';
import Header from '@cloudscape-design/components/header';
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';
import Link from '@cloudscape-design/components/link';
import Pagination from '@cloudscape-design/components/pagination';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import Table, { type TableProps } from '@cloudscape-design/components/table';
import { useLayoutEffect, useRef, useState, type Ref } from 'react';

import { CopyValue } from '../../../components/copy-value';
import type { AreaConnection } from '../../../components/emulator-line';
import { actionFailureItem, readFailureState, useAnnouncer } from '../../../components/failure-states';
import { NameText } from '../../../components/name-text';
import { usePageFlash } from '../../../components/page-flash';
import { useShowsResources } from '../../../components/page-resources';
import { useFollow } from '../../../components/use-follow';
import { failureOf, usePageSignal, type TokenListing } from '../../../components/use-token-listing';
import { ValueText } from '../../../components/value-text';
import type { ScreenPageProps } from '../../../screens';
import { DeleteGroupDialog, type GroupTarget } from '../components/delete-group-dialog';
import { DeleteRuleDialog } from '../components/delete-rule-dialog';
import { Ec2ReadButton, Ec2ReadFailure } from '../components/ec2-read-action';
import { unavailableRead } from '../components/ec2-read-unavailable';
import { ResourceTagDialog } from '../components/resource-tag-dialog';
import { ResourceTagTable } from '../components/resource-tag-table';
import { EDIT_RULE_TITLE, RuleEditor, type RuleBlock } from '../components/rule-editor';
import { volumeOutage } from '../components/volume-outage';
import { VolumeOutage } from '../components/volume-read-failure';
import {
  addRuleHref,
  ADD_RULE_TITLE,
  NONE,
  securityGroupHref,
  SECURITY_GROUPS_PATH,
  SECURITY_GROUPS_WORD,
} from '../format';
import { revokeOperation, type RuleToDelete, type SecurityGroup, type SecurityGroupRule } from '../group-api';
import { DEFAULT_GROUP_NAME, directionText, peerText, portRangeText, protocolText } from '../group-format';
import { useDeleteRule, useRuleListing, useSecurityGroup } from '../group-queries';
import { EC2_KEYS } from '../queries';
import { useResourceTagFocus } from '../resource-tag-focus';
import { useResourceTagWrites } from '../resource-tag-queries';
import { isEditable, MISSING_DETAILS, sharesFields, type EditableRule } from '../rule-form';
import { useRuleEdit } from '../rule-queries';

// A security group's page, S6 (issue 553, design task 4): read by `GroupIds`, so an id the emulator does not hold is
// "Security group not found", and its rules a page of `DescribeSecurityGroupRules` at a time, inbound and outbound in
// one table; a failed read of the rules fails the "Rules" section alone. "Delete" of the group leads to S4 with its
// result; "Delete" of a rule reads the rules again. "Edit rule" replaces one rule in place (issue 868): its editor and
// its save belong to the visit, so what was typed stays while the group and the rules are read again under it. So do
// the actions of "Tags", which shows what the group's own read returned.

const RULES_DESCRIPTION = 'The inbound and outbound rules of this group.';
const SELECT_ONE_RULE = 'Select one rule.';
const MISSING_FOR_DELETE = 'This rule is missing details needed to delete it.';
const NO_RULE_ID = 'Rule without an ID';
/** Room for an ID on one line within the cell's padding; the table scrolls on a narrow page. */
const ID_MIN_WIDTH = '28ch';
const DEFAULT_REASON = 'The default security group cannot be deleted.';

function Details({ group }: { group: SecurityGroup }) {
  return (
    <Container header={<Header variant="h2">Security group details</Header>}>
      <KeyValuePairs
        columns={3}
        minColumnWidth={220}
        ariaLabel="Security group details"
        items={[
          { label: 'Group ID', value: <CopyValue label="Group ID" value={group.id} kind="name" none={NONE} /> },
          { label: 'Name', value: <ValueText kind="name" value={group.name} none={NONE} /> },
          { label: 'Description', value: <ValueText kind="text" value={group.description} none={NONE} /> },
          { label: 'VPC ID', value: <ValueText kind="name" value={group.vpcId} none={NONE} /> },
          { label: 'ARN', value: <CopyValue label="ARN" value={group.arn} kind="address" none={NONE} /> },
        ]}
      />
    </Container>
  );
}

interface RulesProps {
  group: SecurityGroup;
  listing: TokenListing<SecurityGroupRule>;
  connection: AreaConnection;
  /** Why no rule can be edited now: the emulator lacks the operation. */
  editUnavailable: string | undefined;
  /** A save is in flight. */
  editPending: boolean;
  onEdit: (rule: EditableRule) => void;
  editRef: Ref<ButtonProps.Ref>;
  /** The selected row, kept by the visit: the table goes while the connection is lost. */
  selectedId: string | undefined;
  onSelect: (id: string | undefined) => void;
}

function Rules({
  group,
  listing,
  connection,
  editUnavailable,
  editPending,
  onEdit,
  editRef,
  selectedId,
  onSelect,
}: RulesProps) {
  const handleFollow = useFollow();
  const flash = usePageFlash();
  const pageSignal = usePageSignal();
  const remove = useDeleteRule(connection.engineOrigin);
  const [deleting, setDeleting] = useState<SecurityGroupRule & RuleToDelete>();
  const [pending, setPending] = useState(false);
  const { items, failure, refresh, currentPage, goToPage } = listing;
  const rows = items ?? [];
  // A rule the answer gave no ID is told from the others by its place.
  const keyOf = (rule: SecurityGroupRule) => (rule.id === '' ? `#${String(rows.indexOf(rule))}` : rule.id);
  const selected = rows.find((row) => keyOf(row) === selectedId);

  let editReason = editUnavailable;
  let deleteReason: string | undefined;
  if (selected === undefined) {
    editReason ??= SELECT_ONE_RULE;
    deleteReason = SELECT_ONE_RULE;
  } else {
    if (!isEditable(selected)) editReason ??= MISSING_DETAILS;
    if (selected.id === '' || selected.egress === undefined) deleteReason = MISSING_FOR_DELETE;
  }

  const handleConfirm = () => {
    if (deleting === undefined || pending) {
      return;
    }
    const rule = deleting;
    const signal = pageSignal();
    setPending(true);
    remove(group.id, rule, signal).then(
      () => {
        if (signal.aborted) return;
        setPending(false);
        setDeleting(undefined);
        onSelect(undefined);
        flash.show([{ type: 'success', content: `Deleted the rule ${rule.id}` }]);
      },
      (error: unknown) => {
        if (signal.aborted) return;
        setPending(false);
        setDeleting(undefined);
        flash.show([
          actionFailureItem(
            failureOf(error, revokeOperation(rule.egress)),
            `Deleting the rule ${rule.id}`,
            connection.engineOrigin,
          ),
        ]);
      },
    );
  };

  const columns: TableProps.ColumnDefinition<SecurityGroupRule>[] = [
    {
      id: 'direction',
      header: 'Direction',
      cell: (rule) => <ValueText kind="fixed" value={directionText(rule)} none={NONE} />,
    },
    {
      id: 'protocol',
      header: 'Protocol',
      cell: (rule) => <ValueText kind="fixed" value={protocolText(rule.protocol)} none={NONE} />,
    },
    {
      id: 'ports',
      header: 'Port range',
      cell: (rule) => <ValueText kind="fixed" value={portRangeText(rule)} none={NONE} />,
    },
    {
      id: 'peer',
      header: 'Source or destination',
      minWidth: ID_MIN_WIDTH,
      cell: (rule) =>
        rule.peer?.kind === 'group' ? (
          <Link href={securityGroupHref(rule.peer.value)} onFollow={handleFollow}>
            <ValueText kind="name" value={rule.peer.value} />
          </Link>
        ) : (
          <ValueText kind="name" value={peerText(rule)} none={NONE} />
        ),
    },
    {
      id: 'description',
      header: 'Description',
      cell: (rule) => <ValueText kind="text" value={rule.description} none={NONE} />,
    },
    {
      id: 'id',
      header: 'Rule ID',
      minWidth: ID_MIN_WIDTH,
      isRowHeader: true,
      cell: (rule) => <ValueText kind="name" value={rule.id} none={NONE} />,
    },
  ];

  let empty = null;
  if (failure !== undefined) {
    empty = (
      <Ec2ReadFailure failure={failure} state={readFailureState(failure, connection, 'rules')} onRetry={refresh} />
    );
  } else if (items !== undefined && items.length === 0) {
    empty = listing.pastEnd ? (
      <Box textAlign="center" color="inherit">
        <Box variant="strong" color="inherit">
          No more rules
        </Box>
      </Box>
    ) : (
      <Box textAlign="center" color="inherit">
        <SpaceBetween size="xxs">
          <Box variant="strong" color="inherit">
            No rules
          </Box>
          <Box variant="p" color="inherit">
            This group has no rule.
          </Box>
        </SpaceBetween>
        <Box margin={{ top: 's' }}>
          <Button href={addRuleHref(group.id)} onFollow={handleFollow}>
            {ADD_RULE_TITLE}
          </Button>
        </Box>
      </Box>
    );
  }

  return (
    <>
      <Table<SecurityGroupRule>
        variant="container"
        items={rows}
        trackBy={keyOf}
        selectionType="single"
        selectedItems={selected === undefined ? [] : [selected]}
        onSelectionChange={({ detail }) => {
          const [rule] = detail.selectedItems;
          onSelect(rule === undefined ? undefined : keyOf(rule));
        }}
        ariaLabels={{
          selectionGroupLabel: 'Rule selection',
          itemSelectionLabel: (_, rule) => (rule.id === '' ? NO_RULE_ID : rule.id),
        }}
        columnDefinitions={columns}
        wrapLines
        loading={failure === undefined && items === undefined}
        loadingText="Loading rules"
        empty={empty}
        header={
          <Header
            variant="h2"
            description={RULES_DESCRIPTION}
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button
                  ref={editRef}
                  disabled={editReason !== undefined || editPending}
                  disabledReason={editReason}
                  onClick={() => {
                    if (selected !== undefined && isEditable(selected)) {
                      onEdit(selected);
                    }
                  }}
                >
                  {EDIT_RULE_TITLE}
                </Button>
                <Button
                  disabled={deleteReason !== undefined}
                  disabledReason={deleteReason}
                  onClick={() => {
                    if (selected !== undefined && selected.id !== '' && selected.egress !== undefined) {
                      setDeleting({ ...selected, egress: selected.egress });
                    }
                  }}
                >
                  Delete rule
                </Button>
                <Button href={addRuleHref(group.id)} onFollow={handleFollow}>
                  {ADD_RULE_TITLE}
                </Button>
              </SpaceBetween>
            }
          >
            Rules
          </Header>
        }
        pagination={
          <Pagination
            currentPageIndex={currentPage}
            pagesCount={listing.pagesCount}
            openEnd={listing.openEnd}
            disabled={items === undefined}
            ariaLabels={{
              nextPageLabel: 'Next page of rules',
              previousPageLabel: 'Previous page of rules',
              pageLabel: (page) => `Page ${String(page)} of rules`,
            }}
            onChange={({ detail }) => {
              onSelect(undefined);
              goToPage(detail.currentPageIndex);
            }}
          />
        }
      />
      <DeleteRuleDialog
        rule={deleting}
        groupName={group.name === '' ? group.id : group.name}
        pending={pending}
        onConfirm={handleConfirm}
        onDismiss={() => {
          setDeleting(undefined);
        }}
      />
    </>
  );
}

/** "Security group not found", with Cloudscape's empty-state pattern, in the place of the sections. */
function NotFound() {
  const handleFollow = useFollow();
  return (
    <Container>
      <Box textAlign="center" color="inherit">
        <SpaceBetween size="xxs">
          <Box variant="strong" color="inherit">
            Security group not found
          </Box>
          <Box variant="p" color="inherit">
            The emulator holds no security group with this ID.
          </Box>
          <Link href={SECURITY_GROUPS_PATH} onFollow={handleFollow}>
            View security groups
          </Link>
        </SpaceBetween>
      </Box>
    </Container>
  );
}

/** `/aws/ec2/security-groups/group/{id}`: one visit per group and engine, which keeps nothing of another. */
export function GroupPage({ connection, params }: ScreenPageProps) {
  useShowsResources(SECURITY_GROUPS_WORD);
  const id = params['id'] ?? '';
  return <GroupVisit key={JSON.stringify([id, connection.engineOrigin])} connection={connection} id={id} />;
}

/**
 * The group `id` and its rules, read on every opening and refresh, once the connection is lost, and again once it is
 * back, so after an emulator restart the page shows "Security group not found".
 */
function GroupVisit({ connection, id }: { connection: AreaConnection; id: string }) {
  const flash = usePageFlash();
  const pageSignal = usePageSignal();
  const [announcement, announce] = useAnnouncer();
  const reading = useSecurityGroup(connection.engineOrigin, id);
  const rules = useRuleListing(connection.engineOrigin, id);
  const [deleting, setDeleting] = useState<GroupTarget>();
  const [selectedRule, setSelectedRule] = useState<string>();
  const [editing, setEditing] = useState<EditableRule>();
  const [editOutdated, setEditOutdated] = useState(false);
  const edit = useRuleEdit(connection.engineOrigin, id, pageSignal, () => setEditing(undefined));
  const { clearUnsupported } = edit;
  const tagWrites = useResourceTagWrites(connection.engineOrigin, EC2_KEYS.securityGroup(id), pageSignal);
  const { value: read, failure, refresh } = reading;
  const refreshRules = rules.refresh;
  const group = read?.found === true ? read.group : undefined;
  const failureState = failure === undefined ? undefined : readFailureState(failure, connection, 'security group');
  // Nothing can be read until the connection is back, and then the page reads again by itself.
  const outage = volumeOutage(connection, 'security group');

  // Every "Retry" and "Refresh": a read answered with 501 is not asked for again until a lost connection is back.
  const readAgain = () => {
    if (unavailableRead(failure) === undefined) refresh();
    if (unavailableRead(rules.failure) === undefined) refreshRules();
  };

  // Kept from the previous render, as React's own pattern for it, so each change is acted on once.
  const [seenFailureLine, setSeenFailureLine] = useState<string>();
  const failureLine = failureState?.firstText;
  const connected = connection.result?.kind === 'connected';
  const [seenConnected, setSeenConnected] = useState(connected);
  const down = connection.result !== undefined && !connected;
  const [wasDown, setWasDown] = useState(down);
  if (down && !wasDown) {
    // What was read before is no longer known to hold: the page says why it cannot be read.
    setWasDown(true);
    readAgain();
  }
  if (failureLine !== seenFailureLine) {
    setSeenFailureLine(failureLine);
    if (failureLine !== undefined) {
      announce(failureLine);
    }
  }
  if (connected !== seenConnected) {
    setSeenConnected(connected);
    if (connected && wasDown) {
      setWasDown(false);
      clearUnsupported();
      tagWrites.clearUnsupported();
      refresh();
      refreshRules();
    } else if (connected && (failure !== undefined || rules.failure !== undefined)) {
      readAgain();
    }
  }

  // The group as last read in this visit: its rules are a read of their own and stay while the group's is made again.
  const [known, setKnown] = useState(group);
  if (group !== undefined && group !== known) {
    setKnown(group);
  }
  if (read?.found === false && known !== undefined) {
    setKnown(undefined);
    setEditing(undefined);
  }

  // The rule being edited follows its latest reading, but for one that lacks what an edit needs. Once a reading gave it
  // fields that no longer mean what was typed in them, the edit is outdated and follows nothing, though a later reading
  // has the first ones again: only a new edit can be saved.
  const latest = editing === undefined ? undefined : rules.items?.find((rule) => rule.id === editing.id);
  if (editing !== undefined && latest !== undefined && latest !== editing && !editOutdated) {
    if (!sharesFields(editing, latest)) setEditOutdated(true);
    else if (isEditable(latest)) setEditing(latest);
  }
  // Its values are the rule's own only while the group and the rules are read and hold it, whole.
  let editBlock: RuleBlock | undefined;
  if (failure !== undefined) editBlock = { kind: 'failed', thing: 'security group', failure };
  else if (rules.failure !== undefined) editBlock = { kind: 'failed', thing: 'rules', failure: rules.failure };
  else if (group === undefined || rules.items === undefined) editBlock = { kind: 'reading' };
  else if (latest === undefined) editBlock = { kind: 'missing' };
  else if (!isEditable(latest)) editBlock = { kind: 'incomplete' };
  else if (editOutdated) editBlock = { kind: 'changed', now: latest };

  // A closed editor gives focus back to the button that opened it. When an outage took that button away, focus goes to
  // the one in its place, or to the page's title while there are no rules to edit.
  const editButton = useRef<ButtonProps.Ref>(null);
  const title = useRef<HTMLSpanElement>(null);
  const editorOpen = editing !== undefined && known !== undefined;
  const wasOpen = useRef(false);
  useLayoutEffect(() => {
    if (wasOpen.current && !editorOpen && document.activeElement === document.body) {
      (editButton.current ?? title.current)?.focus();
    }
    wasOpen.current = editorOpen;
  }, [editorOpen]);
  const holdTagButton = useResourceTagFocus(tagWrites, title);

  let details;
  if (outage !== undefined) {
    details = (
      <Container>
        <VolumeOutage state={outage} />
      </Container>
    );
  } else if (failure !== undefined && failureState !== undefined) {
    details = (
      <Container>
        <Ec2ReadFailure failure={failure} state={failureState} onRetry={readAgain} />
      </Container>
    );
  } else if (read === undefined) {
    details = (
      <Container>
        <Box textAlign="center" color="inherit">
          <StatusIndicator type="loading">Loading security group</StatusIndicator>
        </Box>
      </Container>
    );
  } else if (group === undefined) {
    details = <NotFound />;
  } else {
    details = <Details group={group} />;
  }
  // Under a failed read of the group its "Retry" reads both, and the rules show only while they have rows: the emulator
  // answers no rules for a group it no longer holds, which is not a group without rules.
  const showsRules =
    outage === undefined &&
    known !== undefined &&
    read?.found !== false &&
    (failure === undefined || (rules.items !== undefined && rules.items.length > 0));

  const name = group === undefined || group.name === '' ? undefined : group.name;
  const deleteReason = group?.name === DEFAULT_GROUP_NAME ? DEFAULT_REASON : undefined;

  const handleDeleted = (deleted: GroupTarget) => {
    setDeleting(undefined);
    flash.handOver(SECURITY_GROUPS_PATH, [{ type: 'success', content: `Deleted security group ${deleted.name}` }]);
  };

  return (
    <>
      <ContentLayout
        header={
          <Header
            variant="h1"
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                {outage === undefined ? (
                  <Ec2ReadButton iconName="refresh" ariaLabel="Refresh" failure={failure} onRead={readAgain} />
                ) : (
                  <Button iconName="refresh" ariaLabel="Refresh" disabled />
                )}
                {outage === undefined && group !== undefined && (
                  <Button
                    disabled={deleteReason !== undefined}
                    disabledReason={deleteReason}
                    onClick={() => {
                      if (deleteReason === undefined) {
                        setDeleting({ id: group.id, name: name ?? group.id });
                      }
                    }}
                  >
                    Delete group
                  </Button>
                )}
              </SpaceBetween>
            }
          >
            <span ref={title} tabIndex={-1}>
              <NameText name={name ?? id} />
            </span>
          </Header>
        }
      >
        <SpaceBetween size="l">
          {details}
          {showsRules && (
            <Rules
              group={known}
              listing={rules}
              connection={connection}
              editUnavailable={edit.unsupported && `Not implemented by the emulator (${edit.unsupported.operation}).`}
              editPending={edit.pending}
              onEdit={(rule) => {
                edit.clearRefusal();
                setEditOutdated(false);
                setEditing(rule);
              }}
              editRef={editButton}
              selectedId={selectedRule}
              onSelect={setSelectedRule}
            />
          )}
          {outage === undefined && group !== undefined && (
            <ResourceTagTable
              tags={group.tags ?? []}
              target={{ id: group.id, name }}
              writes={tagWrites}
              holdButton={holdTagButton}
            />
          )}
        </SpaceBetween>
      </ContentLayout>
      <ResourceTagDialog
        writes={tagWrites}
        resource={{
          word: 'security group',
          idLabel: 'Group ID',
          tags: group && (group.tags ?? []),
          gone: read?.found === false,
          failure,
          onRetry: readAgain,
        }}
        connection={connection}
      />
      {editorOpen && (
        <RuleEditor
          key={editing.id}
          group={known}
          rule={editing}
          block={editBlock}
          outdated={editOutdated}
          onRetry={readAgain}
          connection={connection}
          pending={edit.pending}
          refusal={edit.refusal}
          onSave={(replacement) => void edit.submit(editing.id, replacement)}
          onCancel={() => setEditing(undefined)}
        />
      )}
      <DeleteGroupDialog
        group={deleting}
        connection={connection}
        onDeleted={handleDeleted}
        onDismiss={() => {
          setDeleting(undefined);
        }}
      />
      {announcement}
    </>
  );
}
