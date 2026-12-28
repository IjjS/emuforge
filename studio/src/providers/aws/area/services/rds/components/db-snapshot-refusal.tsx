import Alert from '@cloudscape-design/components/alert';

import { DialogRefusal } from '../../../components/dialog-refusal';
import type { FlashItem } from '../../../components/page-flash';

/** A refused submission inside its dialog, which stays open with what was entered. A new item is a new refusal. */
export function RefusalAlert({ refusal }: { refusal: FlashItem }) {
  return (
    <DialogRefusal occurrence={refusal}>
      <Alert type={refusal.type} header={refusal.header}>
        {refusal.content}
      </Alert>
    </DialogRefusal>
  );
}
