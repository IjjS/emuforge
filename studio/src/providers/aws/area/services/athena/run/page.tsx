import ContentLayout from '@cloudscape-design/components/content-layout';
import Header from '@cloudscape-design/components/header';
import { useEffect, useState } from 'react';

import { useShowsResources } from '../../../components/page-resources';
import type { ScreenPageProps } from '../../../screens';
import { AthenaVisit } from '../shared/athena-visit';
import { useWorkGroupScope } from '../shared/scope';
import { useAthenaPage, type QueryDraft } from '../shared/visit';
import { RUN_QUERY_TITLE } from './draft';
import { RunForm } from './run-form';

/** One form with what it opened with. Another `form` number is another, empty form. */
interface Editor {
  form: number;
  visit: number;
  handed: QueryDraft | undefined;
  /** The group its own field is moving it to. */
  movingTo?: string;
}

/**
 * Another group is another visit, and a visit starts a new form. The one exception is a group chosen in the form
 * itself, which keeps what was entered.
 */
function Editors() {
  const { visit } = useAthenaPage();
  const scope = useWorkGroupScope();
  const { id, draft } = visit;
  const [editor, setEditor] = useState<Editor>({ form: 0, visit: id, handed: draft });
  if (editor.visit !== id) {
    const { form, handed, movingTo } = editor;
    const isMoved = movingTo !== undefined && movingTo === scope.requested;
    setEditor(isMoved ? { form, visit: id, handed } : { form: form + 1, visit: id, handed: draft });
  }

  // The browser can show a document it left again as it was. A query handed over is not to come back with it.
  useEffect(() => {
    const drop = () =>
      setEditor((held) =>
        held.handed === undefined ? held : { form: held.form + 1, visit: held.visit, handed: undefined },
      );
    window.addEventListener('pagehide', drop);
    return () => window.removeEventListener('pagehide', drop);
  }, []);

  const choose = (name: string) => {
    setEditor({ ...editor, movingTo: name });
    scope.choose(name);
  };
  return <RunForm key={editor.form} scope={{ ...scope, choose }} handed={editor.handed} />;
}

export function RunQueryPage({ connection }: Pick<ScreenPageProps, 'connection'>) {
  useShowsResources('query executions');
  return (
    <AthenaVisit connection={connection}>
      <ContentLayout header={<Header variant="h1">{RUN_QUERY_TITLE}</Header>}>
        <Editors />
      </ContentLayout>
    </AthenaVisit>
  );
}
