import FormField from '@cloudscape-design/components/form-field';
import type { IpDiscovery, NetworkType } from '@aws-sdk/client-elasticache';

import { ChoiceMultiselect } from '../../../components/choice-multiselect';
import { ChoiceSelect, optional } from '../../../components/choice-select';
import type { AreaConnection } from '../../../components/emulator-line';
import type { SecurityGroupChoice } from '../../../components/security-group-choices';
import { discoveryTypesFor, networkTypesFor, securityGroupsShareVpc, type SubnetGroupChoice } from '../choice-api';
import { clusterSecurityGroupChoices, subnetGroupChoices } from '../choice-sources';
import { NONE, USE_DEFAULT } from '../form-options';
import { FormOptionField } from './form-option-field';

const NETWORK = [
  { value: 'ipv4', label: 'ipv4', description: 'Request IPv4 addresses.' },
  { value: 'ipv6', label: 'ipv6', description: 'Request IPv6 addresses.' },
  { value: 'dual_stack', label: 'dual_stack', description: 'Request both address families.' },
] as const;

const DISCOVERY = [
  { value: 'ipv4', label: 'ipv4', description: 'Request IPv4 for discovery.' },
  { value: 'ipv6', label: 'ipv6', description: 'Request IPv6 for discovery.' },
] as const;

export function SubnetGroupField({
  connection,
  value,
  onChange,
}: {
  connection: AreaConnection;
  value: SubnetGroupChoice | undefined;
  onChange: (value: SubnetGroupChoice | undefined) => void;
}) {
  return (
    <FormField label="Subnet group - optional">
      <ChoiceSelect
        connection={connection}
        source={subnetGroupChoices(connection.engineOrigin)}
        things="subnet groups"
        none="No subnet groups available"
        fixed={NONE.label}
        fixedDescription={NONE.description}
        value={value}
        onChange={onChange}
      />
    </FormField>
  );
}

export function SecurityGroupsField({
  connection,
  vpcId,
  value,
  onChange,
  creating,
  held,
  lockedBy,
  error,
  onOpen,
}: {
  connection: AreaConnection;
  vpcId: string | undefined;
  value: SecurityGroupChoice[];
  onChange: (value: SecurityGroupChoice[]) => void;
  creating: boolean;
  held?: string | undefined;
  lockedBy?: string | undefined;
  error?: string | undefined;
  onOpen?: (() => void) | undefined;
}) {
  return (
    <FormField
      label={creating ? 'Security groups - optional' : 'Security groups'}
      {...optional({ errorText: error })}
      constraintText={
        creating
          ? 'Choose security groups in one VPC.'
          : 'Choose at least one security group to replace the current selection.'
      }
    >
      <ChoiceMultiselect
        connection={connection}
        source={clusterSecurityGroupChoices(connection.engineOrigin, vpcId, value, !creating)}
        things="security groups"
        none="No security groups available"
        placeholder="Choose security groups"
        held={held}
        lockedBy={lockedBy}
        onOpen={onOpen}
        value={value}
        onChange={(groups) => {
          // Modify can start with IDs whose VPC is only known after a separate EC2 read.
          if (!creating || securityGroupsShareVpc(groups)) onChange(groups);
        }}
      />
    </FormField>
  );
}

export function NetworkTypeField({
  subnet,
  value,
  onChange,
}: {
  subnet: SubnetGroupChoice | undefined;
  value: NetworkType | undefined;
  onChange: (value: NetworkType | undefined) => void;
}) {
  return (
    <FormOptionField
      label="Network type - optional"
      options={NETWORK.filter(({ value }) => networkTypesFor(subnet).includes(value))}
      fixed={USE_DEFAULT}
      value={value}
      onChange={onChange}
    />
  );
}

export function DiscoveryField({
  network,
  subnet,
  value,
  onChange,
  creating,
  disabled = false,
}: {
  network: NetworkType | undefined;
  subnet?: SubnetGroupChoice | undefined;
  value: IpDiscovery | undefined;
  onChange: (value: IpDiscovery | undefined) => void;
  creating: boolean;
  disabled?: boolean;
}) {
  return (
    <FormOptionField
      label={creating ? 'IP discovery - optional' : 'IP discovery'}
      disabled={disabled}
      keepUnlisted={!creating}
      placeholder={creating ? undefined : 'Choose IP discovery'}
      options={DISCOVERY.filter(({ value }) => discoveryTypesFor(network, subnet).includes(value))}
      {...(creating ? { fixed: USE_DEFAULT } : {})}
      value={value}
      onChange={onChange}
    />
  );
}
