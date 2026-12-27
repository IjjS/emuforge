import Container from '@cloudscape-design/components/container';
import Header from '@cloudscape-design/components/header';
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';
import SpaceBetween from '@cloudscape-design/components/space-between';

import { CopyValue } from '../../../components/copy-value';
import { ValueText } from '../../../components/value-text';
import type { ElasticAddress } from '../address-api';
import { addressName, RELEASE_BLOCKED } from '../address-format';
import { NONE } from '../format';

/** Every value the emulator gave for the address selected in the list. */
export function AddressDetails({ address }: { address: ElasticAddress }) {
  const id = (label: string, value: string | undefined) => ({
    label,
    value: <CopyValue label={label} kind="name" value={value} none={NONE} />,
  });
  const fixed = (label: string, value: string | undefined) => ({
    label,
    value: <ValueText kind="fixed" value={value} none={NONE} />,
  });
  return (
    <Container
      header={
        <Header variant="h2" description={address.associationId === undefined ? undefined : RELEASE_BLOCKED}>
          {`Details of ${addressName(address)}`}
        </Header>
      }
    >
      <KeyValuePairs
        ariaLabel="Address details"
        columns={3}
        minColumnWidth={220}
        items={[
          id('Public IP address', address.publicIp),
          id('Allocation ID', address.allocationId),
          id('Association ID', address.associationId),
          id('Instance ID', address.instanceId),
          id('Network interface ID', address.interfaceId),
          id('Private IP address', address.privateIp),
          fixed('Domain', address.domain),
          fixed('Public IPv4 pool', address.pool),
          fixed('Network border group', address.borderGroup),
          {
            label: 'Tags',
            value:
              address.tags.length === 0 ? (
                NONE
              ) : (
                <SpaceBetween size="xxs">
                  {address.tags.map(({ key, value }) => (
                    <div key={key}>
                      <ValueText kind="text" value={`${key}: ${value}`} />
                    </div>
                  ))}
                </SpaceBetween>
              ),
          },
        ]}
      />
    </Container>
  );
}
