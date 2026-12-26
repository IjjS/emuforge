import Alert from '@cloudscape-design/components/alert';
import Box from '@cloudscape-design/components/box';
import FormField from '@cloudscape-design/components/form-field';
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';
import type { SelectProps } from '@cloudscape-design/components/select';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import { useEffect, useRef, useState } from 'react';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import type { AreaConnection } from '../../../components/emulator-line';
import type { ReadFailureState } from '../../../components/failure-states';
import { ValueText } from '../../../components/value-text';
import type { ElasticAddress } from '../address-api';
import { addressIdentity, displacedAddress } from '../address-format';
import { NONE } from '../format';
import type { InstanceSource } from '../instance-source-api';
import { instanceSourceChoices } from '../instance-source-queries';
import { AddressDialog, type AddressDialogStatus } from './address-dialog';
import { Ec2ReadButton } from './ec2-read-action';
import { Ec2ReadSelect } from './ec2-read-choice';
import { unavailableRead } from './ec2-read-unavailable';

interface AddressAssociateDialogProps extends AddressDialogStatus {
  connection: AreaConnection;
  endpoint: string | undefined;
  address: ElasticAddress;
  /** The addresses as last read; `undefined` while they may be behind: nothing is said from them, or confirmed. */
  addresses: readonly ElasticAddress[] | undefined;
  /** The addresses are being read again. */
  reading: boolean;
  /** Why they could not be read again, and how the page words it. */
  readFailure: { failure: RequestFailure; state: ReadFailureState } | undefined;
  onReadAgain: () => void;
  /** `displaced` is the address the dialog said the association displaces. */
  onConfirm: (instanceId: string, displaced: ElasticAddress | undefined) => void;
}

export function AddressAssociateDialog({
  connection,
  endpoint,
  address,
  addresses,
  reading,
  readFailure,
  onReadAgain,
  onConfirm,
  ...status
}: AddressAssociateDialogProps) {
  const [instance, setInstance] = useState<InstanceSource>();
  const displaced =
    instance === undefined || addresses === undefined ? undefined : displacedAddress(addresses, instance);
  const fresh = addresses !== undefined;

  const instanceRef = useRef<SelectProps.Ref>(null);
  const retried = useRef(false);
  useEffect(() => {
    if (!fresh || !retried.current) return;
    retried.current = false;
    // "Retry" went with the failure it stood in; focus it left nowhere goes back to the field.
    if (document.activeElement === document.body) instanceRef.current?.focus();
  }, [fresh]);

  return (
    <AddressDialog
      {...status}
      header="Associate address"
      action="Associate address"
      ready={instance !== undefined && fresh}
      onConfirm={() => {
        if (instance !== undefined && fresh) onConfirm(instance.id, displaced);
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
      <div>
        <FormField label="Instance" description="The address goes to the instance’s primary private IP address.">
          <Ec2ReadSelect
            source={instanceSourceChoices(endpoint)}
            connection={connection}
            things="instances"
            none="No instances found."
            ariaLabel="Instance"
            placeholder="Choose an instance"
            triggerVariant="option"
            selectRef={instanceRef}
            held={status.pending ? 'Associating address' : undefined}
            value={instance}
            onChange={setInstance}
          />
        </FormField>
        {/* Both regions stay mounted, so what appears in them after a choice or a read is announced. */}
        <div aria-live="polite" aria-atomic="true">
          {instance?.publicIp !== undefined && (
            <Box margin={{ top: 'm' }}>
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
            </Box>
          )}
        </div>
        <div aria-live="polite">
          {readFailure !== undefined && (
            <Box margin={{ top: 'm' }}>
              <Alert
                type={readFailure.state.type === 'info' ? 'info' : 'error'}
                header={readFailure.state.first}
                action={
                  <Ec2ReadButton
                    failure={readFailure.failure}
                    loading={reading}
                    onRead={() => {
                      retried.current = true;
                      onReadAgain();
                    }}
                  >
                    Retry
                  </Ec2ReadButton>
                }
              >
                <SpaceBetween size="xxs">
                  {readFailure.state.detail}
                  {unavailableRead(readFailure.failure) === undefined && (
                    <span>An address can be associated once the Elastic IP addresses are read again.</span>
                  )}
                </SpaceBetween>
              </Alert>
            </Box>
          )}
          {readFailure === undefined && !fresh && instance !== undefined && !status.pending && (
            <Box margin={{ top: 'm' }}>
              {reading ? (
                <StatusIndicator type="loading">Reading the Elastic IP addresses again…</StatusIndicator>
              ) : (
                <StatusIndicator type="pending">
                  Waiting for the connection to read the Elastic IP addresses again.
                </StatusIndicator>
              )}
            </Box>
          )}
        </div>
      </div>
    </AddressDialog>
  );
}
