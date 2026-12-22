import Button from '@cloudscape-design/components/button';
import Header from '@cloudscape-design/components/header';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useState } from 'react';

import { useShowsResources } from '../../../components/page-resources';
import { useFollow } from '../../../components/use-follow';
import type { ScreenPageProps } from '../../../screens';
import { DeleteTemplateDialog } from '../components/delete-template-dialog';
import { TemplateDetails } from '../components/template-details';
import { DELETE_TEMPLATE } from '../template-api';
import { editTemplatePath } from '../template-paths';
import { useTemplate } from '../template-queries';
import { TemplateReadState } from '../template-read-state';

export function TemplatePage({ connection, params }: ScreenPageProps) {
  useShowsResources('repository creation templates');
  const prefix = params.prefix ?? '';
  const endpoint = connection.engineOrigin;
  return <TemplateVisit key={JSON.stringify([endpoint, prefix])} endpoint={endpoint} prefix={prefix} />;
}

function TemplateVisit({ endpoint, prefix }: { endpoint: string | undefined; prefix: string }) {
  const state = useTemplate(endpoint, prefix);
  const handleFollow = useFollow();
  const [confirmPrefix, setConfirmPrefix] = useState<string>();
  const [deleteUnavailable, setDeleteUnavailable] = useState(false);
  const found = state.kind === 'found' ? state : undefined;

  return (
    <SpaceBetween size="l">
      <Header
        variant="h1"
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <Button iconName="refresh" ariaLabel="Refresh" onClick={state.refresh} />
            {found && (
              <Button href={editTemplatePath(found.template.prefix)} onFollow={handleFollow}>
                Edit
              </Button>
            )}
            {found && (
              <Button
                disabled={deleteUnavailable}
                disabledReason={`${DELETE_TEMPLATE} is not implemented by the emulator.`}
                onClick={() => setConfirmPrefix(found.template.prefix)}
              >
                Delete
              </Button>
            )}
          </SpaceBetween>
        }
      >
        Repository creation template
      </Header>
      {state.kind === 'found' ? (
        <TemplateDetails registryId={state.registryId} template={state.template} />
      ) : (
        <TemplateReadState prefix={prefix} state={state} />
      )}
      {endpoint !== undefined && confirmPrefix !== undefined && (
        <DeleteTemplateDialog
          endpoint={endpoint}
          prefix={confirmPrefix}
          onUnavailable={() => setDeleteUnavailable(true)}
          onDismiss={() => setConfirmPrefix(undefined)}
        />
      )}
    </SpaceBetween>
  );
}
