import Header from '@cloudscape-design/components/header';
import SpaceBetween from '@cloudscape-design/components/space-between';

import { useShowsResources } from '../../../components/page-resources';
import type { ScreenPageProps } from '../../../screens';
import { TemplateFormPage } from '../components/template-form-page';
import { useTemplate } from '../template-queries';
import { TemplateReadState } from '../template-read-state';

export function EditTemplatePage({ connection, params }: ScreenPageProps) {
  useShowsResources('repository creation templates');
  const prefix = params.prefix ?? '';
  const state = useTemplate(connection.engineOrigin, prefix);
  return (
    <SpaceBetween size="l">
      <Header variant="h1">Edit repository creation template</Header>
      {state.kind === 'found' ? (
        <TemplateFormPage
          key={JSON.stringify([connection.engineOrigin, prefix])}
          connection={connection}
          template={state.template}
        />
      ) : (
        <TemplateReadState prefix={prefix} state={state} />
      )}
    </SpaceBetween>
  );
}
