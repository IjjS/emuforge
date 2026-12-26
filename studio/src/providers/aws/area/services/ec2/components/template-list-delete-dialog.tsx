import Box from '@cloudscape-design/components/box';
import StatusIndicator from '@cloudscape-design/components/status-indicator';

import { ConfirmDialog } from '../../../components/confirm-dialog';
import { DialogRefusal } from '../../../components/dialog-refusal';
import { NameText } from '../../../components/name-text';
import type { FlashItem } from '../../../components/page-flash';
import { ValueText } from '../../../components/value-text';
import type { LaunchTemplate } from '../template-list-api';
import { DELETE_TEMPLATE_TITLE } from '../template-list-format';

interface TemplateDeleteDialogProps {
  template: Pick<LaunchTemplate, 'id' | 'name'>;
  pending: boolean;
  failure: FlashItem | undefined;
  onConfirm: () => void;
  onDismiss: () => void;
}

export function TemplateDeleteDialog({ template, pending, failure, onConfirm, onDismiss }: TemplateDeleteDialogProps) {
  return (
    <ConfirmDialog
      visible
      header={`${DELETE_TEMPLATE_TITLE}?`}
      body={
        <>
          {template.name !== undefined && (
            <>
              <NameText name={template.name} />{' '}
            </>
          )}
          <ValueText kind="name" value={template.name === undefined ? template.id : `(${template.id})`} />
          <Box variant="span" display="block" margin={{ top: 'xs' }}>
            Deleting this launch template removes its versions. Instances already launched from it remain.
          </Box>
          {failure !== undefined && (
            <Box variant="span" display="block" margin={{ top: 's' }}>
              <DialogRefusal as="span" occurrence={failure}>
                <StatusIndicator type="error">{failure.header}</StatusIndicator> {failure.content}
              </DialogRefusal>
            </Box>
          )}
        </>
      }
      word={template.id}
      action={DELETE_TEMPLATE_TITLE}
      pending={pending}
      onConfirm={onConfirm}
      onDismiss={onDismiss}
    />
  );
}
