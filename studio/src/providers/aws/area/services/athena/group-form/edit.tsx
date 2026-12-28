import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import Header from '@cloudscape-design/components/header';
import Link from '@cloudscape-design/components/link';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import { useState } from 'react';

import { DiscardDialog } from '../../../components/discard-dialog';
import { nameIdentity } from '../../../components/name-identity';
import { NameText } from '../../../components/name-text';
import { useLoadedPageTitle, useShowsResources } from '../../../components/page-resources';
import { useFollow } from '../../../components/use-follow';
import type { ScreenPageProps } from '../../../screens';
import { hasErrors } from '../advanced/collections';
import { WORK_GROUPS_TITLE } from '../entries';
import { identityFrom, itemPath, listPath, WORK_GROUPS_PATH } from '../paths';
import { useWorkGroup, type AthenaRead } from '../queries';
import { AthenaVisit } from '../shared/athena-visit';
import { AthenaReadFailure } from '../shared/read-failure';
import { useAthenaPage } from '../shared/visit';
import type { WorkGroupDetail } from '../shared/work-groups';
import { groupDraft, groupErrors, isChanged, workGroupChanges, type GroupDraft } from './draft';
import { GroupFields } from './group-fields';
import { useUpdateWorkGroup } from './queries';
import { EDIT_WORK_GROUP_TITLE } from './titles';
import { WriteForm } from './write-form';

/** The way back to the list, from an address whose group cannot be edited. */
function WorkGroupsLink() {
  const follow = useFollow();
  return (
    <Link href={listPath(WORK_GROUPS_PATH)} onFollow={follow}>
      {WORK_GROUPS_TITLE}
    </Link>
  );
}

/** The group's place while there is nothing of it to edit. */
function PendingGroup({ failure, refresh }: Pick<AthenaRead<WorkGroupDetail>, 'failure' | 'refresh'>) {
  return (
    <Container>
      {failure === undefined ? (
        <Box textAlign="center" nativeAttributes={{ role: 'status' }}>
          <StatusIndicator type="loading">Loading work group…</StatusIndicator>
        </Box>
      ) : (
        <SpaceBetween size="s" alignItems="center">
          <AthenaReadFailure failure={failure} things="work group" onRetry={refresh} />
          <WorkGroupsLink />
        </SpaceBetween>
      )}
    </Container>
  );
}

interface EditFormProps {
  /** The group as the form opened with it. */
  saved: WorkGroupDetail;
  draft: GroupDraft;
  changed: boolean;
  onChange: (draft: GroupDraft) => void;
  update: ReturnType<typeof useUpdateWorkGroup>;
}

function EditForm({ saved, draft, changed, onChange, update }: EditFormProps) {
  const { visit } = useAthenaPage();
  const detail = itemPath(WORK_GROUPS_PATH, saved.Name);
  const errors = groupErrors(draft, saved);

  function handleSubmit() {
    const changes = workGroupChanges(draft, saved);
    if (changes === undefined) return;
    update.submit(changes, () =>
      visit.leave(detail, [
        {
          type: 'success',
          content: (
            <>
              Work group <NameText name={saved.Name} /> updated.
            </>
          ),
        },
      ]),
    );
  }

  return (
    <WriteForm
      submitLabel="Save changes"
      action="Update work group"
      pendingText="Saving changes"
      unsure="The changes may have been saved. Refresh to see what the work group holds now."
      invalid={hasErrors(errors)}
      changed={changed}
      blocked={changed ? undefined : 'No changes to save.'}
      write={update}
      leaveTo={detail}
      onSubmit={handleSubmit}
    >
      {(showErrors) => (
        <GroupFields saved={saved} draft={draft} onChange={onChange} errors={showErrors ? errors : undefined} />
      )}
    </WriteForm>
  );
}

/** The form keeps what it opened with until "Refresh" opens it again from a new read. */
function EditWorkGroup({ name }: { name: string }) {
  const read = useWorkGroup(name);
  const { value, failure } = read;
  const update = useUpdateWorkGroup();
  const [editing, setEditing] = useState<{ saved: WorkGroupDetail; draft: GroupDraft }>();
  /** The answer that "Refresh" left behind. It is still there until the new read starts. */
  const [left, setLeft] = useState<WorkGroupDetail>();
  const [discarding, setDiscarding] = useState(false);
  if (editing === undefined && value !== undefined && value !== left) {
    setEditing({ saved: value, draft: groupDraft(value) });
  }
  useLoadedPageTitle(editing && `${EDIT_WORK_GROUP_TITLE} ${nameIdentity(name)}`);
  const changed = editing !== undefined && isChanged(editing.draft, editing.saved);

  function reopen() {
    setLeft(value);
    setEditing(undefined);
    update.clear();
    read.refresh();
  }

  return (
    <SpaceBetween size="l">
      <Header
        variant="h1"
        description="Only what you change is sent."
        actions={
          <Button
            iconName="refresh"
            ariaLabel="Refresh"
            disabled={update.pending || failure?.kind === 'not-implemented'}
            onClick={() => {
              if (changed) setDiscarding(true);
              else reopen();
            }}
          />
        }
      >
        {EDIT_WORK_GROUP_TITLE} <NameText name={name} />
      </Header>
      {editing === undefined ? (
        <PendingGroup failure={failure} refresh={read.refresh} />
      ) : (
        <EditForm
          saved={editing.saved}
          draft={editing.draft}
          changed={changed}
          onChange={(draft) => setEditing({ ...editing, draft })}
          update={update}
        />
      )}
      <DiscardDialog
        visible={discarding}
        onAnswer={(answer) => {
          setDiscarding(false);
          if (answer === 'discard') reopen();
        }}
      />
    </SpaceBetween>
  );
}

function UnnamedWorkGroup() {
  return (
    <SpaceBetween size="l">
      <Header variant="h1">{EDIT_WORK_GROUP_TITLE}</Header>
      <Container>
        <SpaceBetween size="s">
          <Box>This address names no work group.</Box>
          <WorkGroupsLink />
        </SpaceBetween>
      </Container>
    </SpaceBetween>
  );
}

function EditVisit({ name }: { name: string | undefined }) {
  const { visit } = useAthenaPage();
  // Another visit starts from its own read, with nothing entered.
  return name === undefined ? <UnnamedWorkGroup /> : <EditWorkGroup key={visit.id} name={name} />;
}

export function EditWorkGroupPage({ connection, params }: Pick<ScreenPageProps, 'connection' | 'params'>) {
  useShowsResources('work groups');
  return (
    <AthenaVisit connection={connection}>
      <EditVisit name={identityFrom(params)} />
    </AthenaVisit>
  );
}
