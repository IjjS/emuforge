import Button from '@cloudscape-design/components/button';
import ButtonDropdown from '@cloudscape-design/components/button-dropdown';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useState, type ReactNode } from 'react';

import type { AreaConnection } from '../../../components/emulator-line';
import type { PageFlash } from '../../../components/page-flash';
import type { Tag } from '../../../components/tags';
import type { useStreamPropertyEdits } from '../pages/settings-changes';
import { STREAM_PROPERTY_ACTIONS, type StreamProperty } from '../settings-state';
import type { StreamTagsState } from '../stream-queries';
import type { StreamDetails } from '../streams-api';
import { addStreamTags, removeStreamTags, UPDATE_OPERATIONS } from '../update-api';
import { DeleteStreamDialog } from './delete-stream-dialog';
import { ManageTagsDialog } from './manage-tags-dialog';
import { ModeDialog } from './mode-dialog';
import { RetentionDialog } from './retention-dialog';
import { ShardCountDialog } from './shard-count-dialog';

interface StreamActionsProps {
  stream: StreamDetails | undefined;
  connection: AreaConnection;
  tags: StreamTagsState;
  propertyEdits: ReturnType<typeof useStreamPropertyEdits>;
  refresh: () => void;
  refreshLimits: () => void;
  accountLimits: ReactNode;
  refreshing?: boolean;
  refreshTags: () => void;
  flash: PageFlash;
  onDeleted: (name: string) => void;
}

type OpenDialog = { kind: 'delete'; name: string } | { kind: 'tags'; name: string; initialTags: readonly Tag[] };

const STREAM_PROPERTIES: StreamProperty[] = ['retention', 'shards', 'mode'];

function changeActions(reasons: Record<StreamProperty, string | undefined>, tags: StreamTagsState) {
  const tagReason =
    tags.kind === 'loading' ? 'Loading tags' : tags.kind === 'failed' ? 'Tags could not be read.' : undefined;
  return [
    ...STREAM_PROPERTIES.map((id) => ({ id, text: STREAM_PROPERTY_ACTIONS[id], reason: reasons[id] })),
    { id: 'tags', text: 'Manage tags', reason: tagReason },
  ].map(({ id, text, reason }) => ({
    id,
    text,
    ...(reason === undefined ? {} : { disabled: true, disabledReason: reason }),
  }));
}

export function StreamActions({
  stream,
  connection,
  tags,
  propertyEdits,
  refresh,
  refreshLimits,
  accountLimits,
  refreshing = false,
  refreshTags,
  flash,
  onDeleted,
}: StreamActionsProps) {
  const [openDialog, setOpenDialog] = useState<OpenDialog>();
  const endpoint = connection.engineOrigin;

  function handleOpen(kind: string) {
    switch (kind) {
      case 'retention':
      case 'shards':
      case 'mode':
        propertyEdits.open(kind);
        break;
      case 'tags':
        if (stream !== undefined && tags.kind === 'ready') {
          setOpenDialog({ kind, name: stream.name, initialTags: tags.tags });
        }
        break;
    }
  }

  function handleDismiss() {
    setOpenDialog(undefined);
  }

  function handleSaved(message: string) {
    const tagsChanged = openDialog?.kind === 'tags';
    const capacityChanged = propertyEdits.dialog?.kind === 'shards' || propertyEdits.dialog?.kind === 'mode';
    if (tagsChanged) handleDismiss();
    else propertyEdits.dismiss();
    flash.show([{ type: 'success', content: message }]);
    if (tagsChanged) refreshTags();
    else refresh();
    if (capacityChanged) refreshLimits();
  }

  const propertyDialog = propertyEdits.dialog;
  const propertyDialogProps = { endpoint, onSaved: handleSaved, onDismiss: propertyEdits.dismiss };

  return (
    <>
      {(stream !== undefined || refreshing) && (
        <SpaceBetween direction="horizontal" size="xs">
          <Button
            iconName="refresh"
            ariaLabel="Refresh"
            onClick={() => {
              refresh();
              refreshLimits();
            }}
          />
          {stream !== undefined && (
            <>
              <ButtonDropdown
                items={changeActions(propertyEdits.reasons, tags)}
                onItemClick={({ detail }) => handleOpen(detail.id)}
              >
                Actions
              </ButtonDropdown>
              <Button onClick={() => setOpenDialog({ kind: 'delete', name: stream.name })}>Delete</Button>
            </>
          )}
        </SpaceBetween>
      )}
      {openDialog?.kind === 'delete' && (
        <DeleteStreamDialog
          name={openDialog.name}
          connection={connection}
          onDeleted={(name) => {
            handleDismiss();
            onDeleted(name);
          }}
          onDismiss={handleDismiss}
        />
      )}
      {propertyDialog?.kind === 'retention' && <RetentionDialog {...propertyDialogProps} {...propertyDialog} />}
      {propertyDialog?.kind === 'shards' && (
        <ShardCountDialog {...propertyDialogProps} {...propertyDialog} accountLimits={accountLimits} />
      )}
      {propertyDialog?.kind === 'mode' && (
        <ModeDialog {...propertyDialogProps} {...propertyDialog} accountLimits={accountLimits} />
      )}
      {openDialog?.kind === 'tags' && (
        <ManageTagsDialog
          endpoint={endpoint}
          onSaved={handleSaved}
          onDismiss={handleDismiss}
          initialTags={openDialog.initialTags}
          state={tags}
          removeTags={(at, keys, signal) => removeStreamTags(at, openDialog.name, keys, signal)}
          putTags={(at, changes, signal) => addStreamTags(at, openDialog.name, changes, signal)}
          operations={{ remove: UPDATE_OPERATIONS.removeStreamTags, put: UPDATE_OPERATIONS.addStreamTags }}
          savedMessage={`Tags of ${openDialog.name} saved.`}
          onPartialSave={(message) => {
            flash.show([{ type: 'error', content: message, announcedInDialog: true }]);
            refreshTags();
          }}
        />
      )}
    </>
  );
}
