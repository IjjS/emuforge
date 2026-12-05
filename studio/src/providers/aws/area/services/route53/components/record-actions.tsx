import Button from '@cloudscape-design/components/button';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useState } from 'react';

import type { AreaConnection } from '../../../components/emulator-line';
import { NameText } from '../../../components/name-text';
import { usePageFlash } from '../../../components/page-flash';
import { editBlock, isZoneOwnRecord, type RecordRow } from '../records-api';
import type { HostedZoneDetails } from '../zones-api';
import { DeleteRecordDialog } from './delete-record-dialog';
import { RecordDialog } from './record-dialog';

interface RecordActionsProps {
  zone: HostedZoneDetails | undefined;
  selected: RecordRow | undefined;
  connection: AreaConnection;
  onChanged: () => void;
}

type OpenDialog = { action: 'create' } | { action: 'edit' | 'delete'; row: RecordRow };

function editReason(row: RecordRow | undefined): string | undefined {
  if (row === undefined) return undefined;
  const prefix = "Studio's record form does not edit";
  switch (editBlock(row)) {
    case 'alias':
      return `${prefix} an alias record.`;
    case 'routing': {
      const kind = row.routing.kind;
      const routing = kind === 'CIDR' ? kind : kind?.toLowerCase();
      return `${prefix} a record with ${routing === undefined ? 'a routing policy' : `${routing} routing`}.`;
    }
    case 'traffic policy instance':
      return `${prefix} a record of a traffic policy instance.`;
    case undefined:
      return undefined;
  }
}

const successVerb = { create: 'created', edit: 'saved', delete: 'deleted' } as const;

export function RecordActions({ zone, selected, connection, onChanged }: RecordActionsProps) {
  const flash = usePageFlash();
  const [dialog, setDialog] = useState<OpenDialog & { zone: HostedZoneDetails }>();
  const endpoint = connection.engineOrigin;
  const ready = zone !== undefined && endpoint !== undefined;
  const editUnavailable = editReason(selected);
  const deleteUnavailable =
    zone && selected && isZoneOwnRecord(selected, zone.name)
      ? 'A hosted zone keeps its own NS and SOA records.'
      : undefined;

  function handleOpen(next: OpenDialog) {
    if (ready) setDialog({ ...next, zone });
  }

  function handleDismiss() {
    setDialog(undefined);
  }

  function handleChanged(name: string, type: RecordRow['type']) {
    if (dialog === undefined) return;
    handleDismiss();
    flash.show([
      {
        type: 'success',
        content: (
          <>
            Record <NameText name={name} /> {type} {successVerb[dialog.action]}.
          </>
        ),
      },
    ]);
    onChanged();
  }

  return (
    <>
      <SpaceBetween direction="horizontal" size="xs">
        <Button
          disabled={!ready || selected === undefined || editUnavailable !== undefined}
          disabledReason={ready ? editUnavailable : undefined}
          onClick={() => selected !== undefined && handleOpen({ action: 'edit', row: selected })}
        >
          Edit
        </Button>
        <Button
          disabled={!ready || selected === undefined || deleteUnavailable !== undefined}
          disabledReason={ready ? deleteUnavailable : undefined}
          onClick={() => selected !== undefined && handleOpen({ action: 'delete', row: selected })}
        >
          Delete
        </Button>
        <Button variant="primary" disabled={!ready} onClick={() => handleOpen({ action: 'create' })}>
          Create record
        </Button>
      </SpaceBetween>
      {endpoint !== undefined &&
        dialog !== undefined &&
        (dialog.action === 'delete' ? (
          <DeleteRecordDialog
            endpoint={endpoint}
            zoneId={dialog.zone.id}
            row={dialog.row}
            onChanged={handleChanged}
            onDismiss={handleDismiss}
          />
        ) : (
          <RecordDialog
            endpoint={endpoint}
            zoneId={dialog.zone.id}
            zoneName={dialog.zone.name}
            {...(dialog.action === 'edit' ? { row: dialog.row } : {})}
            onChanged={handleChanged}
            onDismiss={handleDismiss}
          />
        ))}
    </>
  );
}
