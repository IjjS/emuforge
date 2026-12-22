import Button from '@cloudscape-design/components/button';
import ButtonDropdown from '@cloudscape-design/components/button-dropdown';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useState } from 'react';

import type { AreaConnection } from '../../../components/emulator-line';
import type { PageFlash } from '../../../components/page-flash';
import type { Tag } from '../../../components/tags';
import { isActive, isOnDemand } from '../format';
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
  refresh: () => void;
  refreshing?: boolean;
  refreshTags: () => void;
  flash: PageFlash;
  onDeleted: (name: string) => void;
}

type OpenDialog =
  | { kind: 'delete'; name: string }
  | { kind: 'retention'; name: string; hours: number }
  | { kind: 'shards'; name: string; open: number }
  | { kind: 'mode'; name: string; arn: string; mode: 'ON_DEMAND' | 'PROVISIONED' | null }
  | { kind: 'tags'; name: string; initialTags: readonly Tag[] };

function changeActions(stream: StreamDetails, tags: StreamTagsState) {
  const inactive = isActive(stream.status) ? undefined : 'Available once the stream is active.';
  const retentionReason = inactive ?? (stream.retentionHours === undefined ? 'Retention is unavailable.' : undefined);
  const shardReason =
    inactive ??
    (isOnDemand(stream.mode)
      ? 'An on-demand stream sets its own shard count.'
      : stream.openShardCount === undefined
        ? 'The open shard count is unavailable.'
        : undefined);
  const modeReason = inactive ?? (stream.arn === undefined ? 'The stream ARN is unavailable.' : undefined);
  const tagReason =
    tags.kind === 'loading' ? 'Loading tags' : tags.kind === 'failed' ? 'Tags could not be read.' : undefined;
  return [
    { id: 'retention', text: 'Edit retention', reason: retentionReason },
    { id: 'shards', text: 'Change shard count', reason: shardReason },
    { id: 'mode', text: 'Change mode', reason: modeReason },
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
  refresh,
  refreshing = false,
  refreshTags,
  flash,
  onDeleted,
}: StreamActionsProps) {
  const [openDialog, setOpenDialog] = useState<OpenDialog>();
  const endpoint = connection.engineOrigin;

  function handleOpen(kind: string) {
    if (stream === undefined) return;
    const { name, retentionHours, openShardCount, arn, mode } = stream;
    switch (kind) {
      case 'retention':
        if (retentionHours !== undefined) setOpenDialog({ kind, name, hours: retentionHours });
        break;
      case 'shards':
        if (openShardCount !== undefined) setOpenDialog({ kind, name, open: openShardCount });
        break;
      case 'mode':
        if (arn !== undefined)
          setOpenDialog({ kind, name, arn, mode: mode === 'ON_DEMAND' || mode === 'PROVISIONED' ? mode : null });
        break;
      case 'tags':
        if (tags.kind === 'ready') setOpenDialog({ kind, name, initialTags: tags.tags });
        break;
    }
  }

  function handleDismiss() {
    setOpenDialog(undefined);
  }

  function handleSaved(message: string) {
    handleDismiss();
    flash.show([{ type: 'success', content: message }]);
    if (openDialog?.kind === 'tags') refreshTags();
    else refresh();
  }

  const dialogProps = { endpoint, onSaved: handleSaved, onDismiss: handleDismiss };

  return (
    <>
      {(stream !== undefined || refreshing) && (
        <SpaceBetween direction="horizontal" size="xs">
          <Button iconName="refresh" ariaLabel="Refresh" onClick={refresh} />
          {stream !== undefined && (
            <>
              <ButtonDropdown items={changeActions(stream, tags)} onItemClick={({ detail }) => handleOpen(detail.id)}>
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
      {openDialog?.kind === 'retention' && <RetentionDialog {...dialogProps} {...openDialog} />}
      {openDialog?.kind === 'shards' && <ShardCountDialog {...dialogProps} {...openDialog} />}
      {openDialog?.kind === 'mode' && <ModeDialog {...dialogProps} {...openDialog} />}
      {openDialog?.kind === 'tags' && (
        <ManageTagsDialog
          {...dialogProps}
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
