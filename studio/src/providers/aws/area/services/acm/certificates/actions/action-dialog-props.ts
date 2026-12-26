import type { ReactNode } from 'react';

import type { AreaConnection } from '../../../../components/emulator-line';

/** What the dialog of one action on the open certificate is given. */
export interface ActionDialogProps {
  arn: string;
  connection: AreaConnection;
  unsupported: boolean;
  onUnsupported: (operation: string) => void;
  /** The emulator accepted the action: show `result`, close the dialog and read the certificate again. */
  onDone: (result: ReactNode) => void;
  onDismiss: () => void;
}
