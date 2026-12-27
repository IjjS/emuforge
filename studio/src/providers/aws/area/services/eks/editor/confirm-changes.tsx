import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import SpaceBetween from '@cloudscape-design/components/space-between';

import { AreaModal } from '../../../components/area-modal';
import { NameText } from '../../../components/name-text';
import type { ChangeConfirmation } from '../contracts';

function Consequence({ name, change }: { name: string; change: ChangeConfirmation }) {
  switch (change.kind) {
    case 'authentication':
      return (
        <Box variant="p">
          The authentication mode of <NameText name={name} /> changes from {change.from} to {change.to}. You cannot
          return to the earlier authentication mode.
        </Box>
      );
    case 'customer-routed-egress':
      return (
        <Box variant="p">
          The control plane egress mode of <NameText name={name} /> changes to CUSTOMER_ROUTED. You cannot switch
          directly from CUSTOMER_ROUTED to AWS_MANAGED.
        </Box>
      );
  }
}

/** Asks once about every change of an edit that the cluster cannot simply take back. */
export function ConfirmChanges({
  name,
  changes,
  visible,
  onConfirm,
  onDismiss,
}: {
  name: string;
  changes: readonly ChangeConfirmation[];
  visible: boolean;
  onConfirm: () => void;
  onDismiss: () => void;
}) {
  return (
    <AreaModal
      visible={visible}
      header="Confirm changes"
      closeAriaLabel="Close dialog"
      onDismiss={onDismiss}
      footer={
        <Box float="right">
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" onClick={onDismiss}>
              Keep editing
            </Button>
            <Button variant="primary" onClick={onConfirm}>
              Confirm and save
            </Button>
          </SpaceBetween>
        </Box>
      }
    >
      <SpaceBetween size="s">
        {changes.map((change) => (
          <Consequence key={change.kind} name={name} change={change} />
        ))}
      </SpaceBetween>
    </AreaModal>
  );
}
