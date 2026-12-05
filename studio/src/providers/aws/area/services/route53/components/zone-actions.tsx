import Button from '@cloudscape-design/components/button';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useState } from 'react';
import { useNavigate } from 'react-router';

import type { AreaConnection } from '../../../components/emulator-line';
import { usePageFlash } from '../../../components/page-flash';
import { ValueText } from '../../../components/value-text';
import { ZONES_PATH } from '../paths';
import type { HostedZoneDetails } from '../zones-api';
import { CommentDialog } from './comment-dialog';
import { DeleteZoneDialog } from './delete-zone-dialog';

interface ZoneActionsProps {
  zone: HostedZoneDetails | undefined;
  connection: AreaConnection;
  onChanged: () => void;
}

interface OpenDialog {
  action: 'comment' | 'delete';
  zone: HostedZoneDetails;
}

export function ZoneActions({ zone, connection, onChanged }: ZoneActionsProps) {
  const [dialog, setDialog] = useState<OpenDialog>();
  const flash = usePageFlash();
  const navigate = useNavigate();

  function open(action: OpenDialog['action']) {
    if (zone !== undefined) setDialog({ action, zone });
  }

  function dismiss() {
    setDialog(undefined);
  }

  function handleSaved() {
    dismiss();
    flash.show([{ type: 'success', content: 'Comment saved.' }]);
    onChanged();
  }

  function handleDeleted(name: string) {
    dismiss();
    flash.handOver(ZONES_PATH, [
      {
        type: 'success',
        content: (
          <>
            Hosted zone <ValueText kind="name" value={name} /> deleted.
          </>
        ),
      },
    ]);
  }

  function handleGone() {
    dismiss();
    void navigate(ZONES_PATH);
  }

  return (
    <>
      <SpaceBetween direction="horizontal" size="xs">
        <Button disabled={zone === undefined} onClick={() => open('comment')}>
          Edit comment
        </Button>
        <Button disabled={zone === undefined} onClick={() => open('delete')}>
          Delete
        </Button>
      </SpaceBetween>
      {dialog?.action === 'comment' && (
        <CommentDialog
          zoneId={dialog.zone.id}
          comment={dialog.zone.comment}
          endpoint={connection.engineOrigin}
          onSaved={handleSaved}
          onDismiss={dismiss}
        />
      )}
      {dialog?.action === 'delete' && (
        <DeleteZoneDialog
          id={dialog.zone.id}
          name={dialog.zone.name}
          connection={connection}
          onDeleted={handleDeleted}
          onGone={handleGone}
          onDismiss={dismiss}
        />
      )}
    </>
  );
}
