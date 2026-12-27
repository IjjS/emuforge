import Box from '@cloudscape-design/components/box';
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';

import { ValueText } from '../../../components/value-text';
import type { ElasticAddress } from '../address-api';
import { NONE } from '../format';
import { AddressDialog, type AddressDialogStatus } from './address-dialog';

interface AddressDisassociateDialogProps extends AddressDialogStatus {
  address: ElasticAddress;
  onConfirm: () => void;
}

export function AddressDisassociateDialog({ address, onConfirm, ...status }: AddressDisassociateDialogProps) {
  // An association made outside Studio can reach a network interface that no instance has.
  const target =
    address.instanceId === undefined
      ? { label: 'Network interface ID', value: address.interfaceId }
      : { label: 'Instance ID', value: address.instanceId };
  return (
    <AddressDialog {...status} header="Disassociate address?" action="Disassociate address" onConfirm={onConfirm}>
      <Box variant="p">The address stays allocated, so you can associate it again.</Box>
      <KeyValuePairs
        columns={2}
        minColumnWidth={220}
        items={[
          { label: 'Public IP address', value: <ValueText kind="fixed" value={address.publicIp} none={NONE} /> },
          { label: target.label, value: <ValueText kind="name" value={target.value} none={NONE} /> },
        ]}
      />
    </AddressDialog>
  );
}
