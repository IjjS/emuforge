import Header from '@cloudscape-design/components/header';
import SpaceBetween from '@cloudscape-design/components/space-between';

import { useShowsResources } from '../../../components/page-resources';
import type { ScreenPageProps } from '../../../screens';
import { TemplateFormPage } from '../components/template-form-page';

export function CreateTemplatePage({ connection }: ScreenPageProps) {
  useShowsResources('repository creation templates');
  return (
    <SpaceBetween size="l">
      <Header variant="h1">Create repository creation template</Header>
      <TemplateFormPage key={connection.engineOrigin} connection={connection} />
    </SpaceBetween>
  );
}
