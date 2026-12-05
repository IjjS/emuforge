import Button from '@cloudscape-design/components/button';
import { useState } from 'react';

import type { AreaConnection } from '../../../components/emulator-line';
import { usePageFlash } from '../../../components/page-flash';
import type { ZoneTag } from '../tags-api';
import { ManageTagsDialog } from './manage-tags-dialog';

interface TagsActionsProps {
  zoneId: string;
  tags: ZoneTag[] | undefined;
  connection: AreaConnection;
  onChanged: () => void;
}

export function TagsActions({ zoneId, tags, connection, onChanged }: TagsActionsProps) {
  const [editing, setEditing] = useState<ZoneTag[]>();
  const flash = usePageFlash();

  function dismiss() {
    setEditing(undefined);
  }

  function handleSaved() {
    dismiss();
    flash.show([{ type: 'success', content: 'Tags saved.' }]);
    onChanged();
  }

  return (
    <>
      <Button disabled={tags === undefined} onClick={() => setEditing(tags)}>
        Manage tags
      </Button>
      {editing !== undefined && (
        <ManageTagsDialog
          zoneId={zoneId}
          tags={editing}
          endpoint={connection.engineOrigin}
          onSaved={handleSaved}
          onDismiss={dismiss}
        />
      )}
    </>
  );
}
