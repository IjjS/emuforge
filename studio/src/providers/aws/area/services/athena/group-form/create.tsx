import Header from '@cloudscape-design/components/header';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useState } from 'react';

import { NameText } from '../../../components/name-text';
import { useShowsResources } from '../../../components/page-resources';
import type { ScreenPageProps } from '../../../screens';
import { hasErrors } from '../advanced/collections';
import { itemPath, listPath, WORK_GROUPS_PATH } from '../paths';
import { AthenaVisit } from '../shared/athena-visit';
import { useAthenaPage } from '../shared/visit';
import { groupDraft, groupErrors, isChanged, newWorkGroup } from './draft';
import { GroupFields } from './group-fields';
import { useCreateWorkGroup } from './queries';
import { CREATE_WORK_GROUP_TITLE } from './titles';
import { WriteForm } from './write-form';

function NewWorkGroupForm() {
  const { visit } = useAthenaPage();
  const [draft, setDraft] = useState(() => groupDraft());
  const create = useCreateWorkGroup();
  const errors = groupErrors(draft);

  function handleSubmit() {
    const input = newWorkGroup(draft);
    create.submit(input, () =>
      visit.leave(itemPath(WORK_GROUPS_PATH, input.Name), [
        {
          type: 'success',
          content: (
            <>
              Work group <NameText name={input.Name} /> created.
            </>
          ),
        },
      ]),
    );
  }

  return (
    <WriteForm
      submitLabel={CREATE_WORK_GROUP_TITLE}
      action={CREATE_WORK_GROUP_TITLE}
      pendingText="Creating work group"
      unsure="The work group may have been created. Check the list of work groups before you try again."
      invalid={hasErrors(errors)}
      changed={isChanged(draft)}
      write={create}
      leaveTo={listPath(WORK_GROUPS_PATH)}
      onSubmit={handleSubmit}
    >
      {(showErrors) => <GroupFields draft={draft} onChange={setDraft} errors={showErrors ? errors : undefined} />}
    </WriteForm>
  );
}

function CreateVisit() {
  const { visit } = useAthenaPage();
  return (
    <SpaceBetween size="l">
      <Header
        variant="h1"
        description="Only the name is required. The emulator chooses a default for what you leave out."
      >
        {CREATE_WORK_GROUP_TITLE}
      </Header>
      <NewWorkGroupForm key={visit.id} />
    </SpaceBetween>
  );
}

export function CreateWorkGroupPage({ connection }: Pick<ScreenPageProps, 'connection'>) {
  useShowsResources('work groups');
  return (
    <AthenaVisit connection={connection}>
      <CreateVisit />
    </AthenaVisit>
  );
}
