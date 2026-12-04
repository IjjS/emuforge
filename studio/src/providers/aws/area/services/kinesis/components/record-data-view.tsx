import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useMemo, useState } from 'react';

import { AreaModal } from '../../../components/area-modal';
import { CopyValue } from '../../../components/copy-value';
import { ValueText } from '../../../components/value-text';
import { recordData, RECORD_PREVIEW_LENGTH } from '../record-data';

// Size the payload from the space available in the column or dialog.
const payloadStyle = { contain: 'inline-size' };

export function RecordDataView({ bytes }: { bytes: Uint8Array }) {
  const data = useMemo(() => recordData(bytes), [bytes]);
  const [open, setOpen] = useState(false);
  const valueKind = data.kind === 'text' ? 'text' : 'name';
  const truncated = data.length > RECORD_PREVIEW_LENGTH;
  const encoding = data.kind === 'base64' && (
    <Box color="text-body-secondary">Shown as base64: this data is not UTF-8 text.</Box>
  );

  function handleClose() {
    setOpen(false);
  }

  return (
    <SpaceBetween size="xxs">
      <div style={payloadStyle}>
        <ValueText kind={valueKind} value={data.preview} none="-" />
      </div>
      {encoding}
      {truncated && (
        <>
          <Box color="text-body-secondary">
            First {RECORD_PREVIEW_LENGTH} characters of {data.length}.
          </Box>
          <Button variant="inline-link" onClick={() => setOpen(true)}>
            Show all
          </Button>
        </>
      )}
      {open && (
        <AreaModal
          visible
          header="Record data"
          closeAriaLabel="Close dialog"
          onDismiss={handleClose}
          footer={
            <Box float="right">
              <Button onClick={handleClose}>Close</Button>
            </Box>
          }
        >
          <SpaceBetween size="s">
            {encoding}
            <div style={payloadStyle}>
              <CopyValue kind={valueKind} label="data" value={data.value} />
            </div>
          </SpaceBetween>
        </AreaModal>
      )}
    </SpaceBetween>
  );
}
