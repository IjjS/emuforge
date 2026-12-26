import Box from '@cloudscape-design/components/box';
import StatusIndicator from '@cloudscape-design/components/status-indicator';

import { ConfirmDialog } from '../../../components/confirm-dialog';
import { DialogRefusal } from '../../../components/dialog-refusal';
import type { FlashItem } from '../../../components/page-flash';
import { ValueText } from '../../../components/value-text';
import type { CatalogueImage } from '../image-api';

interface ImageDeregisterDialogProps {
  image: CatalogueImage;
  pending: boolean;
  failure: FlashItem | undefined;
  onConfirm: () => void;
  onDismiss: () => void;
}

export function ImageDeregisterDialog({ image, pending, failure, onConfirm, onDismiss }: ImageDeregisterDialogProps) {
  const { id, name, snapshotIds } = image;
  return (
    <ConfirmDialog
      visible
      header="Deregister image?"
      body={
        <>
          Deregister this image and keep its snapshots. After deregistration, the image lists and the launch form will
          no longer offer{' '}
          {name === undefined ? (
            <ValueText kind="name" value={id} />
          ) : (
            <>
              <ValueText kind="name" value={name} /> (<ValueText kind="name" value={id} />)
            </>
          )}
          .
          {snapshotIds.length > 0 && (
            <Box variant="span" display="block" margin={{ top: 's' }}>
              Snapshots that will be kept:
              {snapshotIds.map((snapshotId, index) => (
                <Box key={index} variant="span" display="block">
                  <ValueText kind="name" value={snapshotId} />
                </Box>
              ))}
            </Box>
          )}
          {failure !== undefined && (
            <Box variant="span" display="block" margin={{ top: 's' }}>
              <DialogRefusal as="span" occurrence={failure}>
                <StatusIndicator type="error">{failure.header}</StatusIndicator> {failure.content}
              </DialogRefusal>
            </Box>
          )}
        </>
      }
      word={id}
      action="Deregister image"
      pending={pending}
      pendingText="Deregistering image"
      onConfirm={onConfirm}
      onDismiss={onDismiss}
    />
  );
}
