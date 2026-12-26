import Alert from '@cloudscape-design/components/alert';
import FormField from '@cloudscape-design/components/form-field';
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';
import { useState } from 'react';

import { ChoiceSelect } from '../../../components/choice-select';
import type { AreaConnection } from '../../../components/emulator-line';
import { ValueText } from '../../../components/value-text';
import type { ElasticAddress } from '../address-api';
import { addressIdentity, displacedAddress } from '../address-format';
import { NONE } from '../format';
import type { InstanceSource } from '../instance-source-api';
import { instanceSourceChoices } from '../instance-source-queries';
import { AddressDialog, type AddressDialogStatus } from './address-dialog';

interface AddressAssociateDialogProps extends AddressDialogStatus {
  connection: AreaConnection;
  endpoint: string | undefined;
  address: ElasticAddress;
  /** The addresses as last read; `undefined` while they may be behind, so nothing is said from them. */
  addresses: readonly ElasticAddress[] | undefined;
  /** `displaced` is the address the dialog said the association displaces. */
  onConfirm: (instanceId: string, displaced: ElasticAddress | undefined) => void;
}

export function AddressAssociateDialog({
  connection,
  endpoint,
  address,
  addresses,
  onConfirm,
  ...status
}: AddressAssociateDialogProps) {
  const [instance, setInstance] = useState<InstanceSource>();
  const displaced =
    instance === undefined || addresses === undefined ? undefined : displacedAddress(addresses, instance);

  return (
    <AddressDialog
      {...status}
      header="Associate address"
      action="Associate address"
      ready={instance !== undefined}
      onConfirm={() => {
        if (instance !== undefined) onConfirm(instance.id, displaced);
      }}
    >
      <KeyValuePairs
        columns={2}
        minColumnWidth={220}
        items={[
          { label: 'Public IP address', value: <ValueText kind="fixed" value={address.publicIp} none={NONE} /> },
          { label: 'Allocation ID', value: <ValueText kind="name" value={address.allocationId} none={NONE} /> },
        ]}
      />
      <FormField label="Instance" description="The address goes to the instance’s primary private IP address.">
        <ChoiceSelect
          source={instanceSourceChoices(endpoint)}
          connection={connection}
          things="instances"
          none="No instances found."
          ariaLabel="Instance"
          placeholder="Choose an instance"
          triggerVariant="option"
          held={status.pending ? 'Associating address' : undefined}
          value={instance}
          onChange={setInstance}
        />
      </FormField>
      {instance?.publicIp !== undefined && (
        <Alert type="warning" header={`Current public IP address: ${instance.publicIp}`}>
          This replaces the instance’s current public IP address.
          {displaced !== undefined && (
            <>
              {' '}
              <ValueText
                kind="text"
                value={`${addressIdentity(displaced)} will be disassociated from it and will stay allocated.`}
              />
            </>
          )}
        </Alert>
      )}
    </AddressDialog>
  );
}
