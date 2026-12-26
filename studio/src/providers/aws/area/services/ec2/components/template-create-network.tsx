import Box from '@cloudscape-design/components/box';
import Container from '@cloudscape-design/components/container';
import FormField from '@cloudscape-design/components/form-field';
import Header from '@cloudscape-design/components/header';
import type { SelectProps } from '@cloudscape-design/components/select';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import Tiles from '@cloudscape-design/components/tiles';
import type { Ref } from 'react';

import type { AreaConnection } from '../../../components/emulator-line';
import type { SecurityGroupChoice } from '../../../components/security-group-choices';
import type { VpcChoice } from '../../../lib/ec2-network-choices';
import { subnetChoices } from '../choices-queries';
import {
  templateGroupChoices,
  templateVpcChoices,
  templateZoneChoices,
  type TemplateParent,
} from '../template-create-choices';
import type { NetworkMode, TemplateErrors, TemplateForm } from '../template-create-form';
import { PUBLIC_IP_SETTING, TEMPLATE_SETTINGS } from '../template-create-settings';
import { Ec2ReadMultiselect, Ec2ReadSelect } from './ec2-read-choice';
import { unavailableRead } from './ec2-read-unavailable';
import { TemplateReadFailure } from './template-create-read-failure';
import { TemplateSettingField } from './template-create-setting';

const MODES: readonly { value: NetworkMode; label: string; description: string }[] = [
  {
    value: 'default',
    label: 'Default network',
    description: 'Launch in the default VPC. You can choose an Availability Zone and security groups.',
  },
  {
    value: 'subnet',
    label: 'Choose a subnet',
    description: 'Launch in one subnet of a VPC you choose, with one new network interface.',
  },
];

const GROUPS_CLEARED = 'The chosen security groups were cleared because the default VPC changed.';

interface GroupsFieldProps {
  connection: AreaConnection;
  vpcId: string | undefined;
  /** The parent to choose first, when none is chosen. */
  lockedBy?: string | undefined;
  held?: string | undefined;
  /** The VPC could not be read: groups already chosen can be removed, none is offered. */
  unavailable?: boolean;
  warning?: string | undefined;
  value: SecurityGroupChoice[];
  onChange: (groups: SecurityGroupChoice[]) => void;
}

function GroupsField({ connection, vpcId, unavailable = false, warning, ...field }: GroupsFieldProps) {
  const source = templateGroupChoices(connection.engineOrigin, vpcId);
  return (
    <FormField
      label="Security groups - optional"
      description="With none chosen, security groups are left out of the request."
      warningText={warning}
    >
      <Ec2ReadMultiselect<SecurityGroupChoice>
        source={unavailable ? { ...source, ready: true, read: () => Promise.resolve({ items: [] }) } : source}
        connection={connection}
        things="security groups"
        none={unavailable ? 'Security groups unavailable' : 'No security groups found.'}
        placeholder="Choose security groups"
        {...field}
      />
    </FormField>
  );
}

interface TemplateNetworkProps {
  connection: AreaConnection;
  form: TemplateForm;
  errors: TemplateErrors;
  defaultVpc: TemplateParent<VpcChoice | null>;
  /** The groups chosen for the default network were cleared, as they belong to an earlier default VPC. */
  clearedGroups: boolean;
  vpcRef: Ref<SelectProps.Ref>;
  subnetRef: Ref<SelectProps.Ref>;
  onChange: (update: Partial<TemplateForm>) => void;
}

/** Where the template launches: the default network, or one primary interface in a chosen subnet. */
export function TemplateNetwork({
  connection,
  form,
  errors,
  defaultVpc,
  clearedGroups,
  vpcRef,
  subnetRef,
  onChange,
}: TemplateNetworkProps) {
  const endpoint = connection.engineOrigin;
  const { vpc, subnet } = form;
  let groupsWarning = clearedGroups ? GROUPS_CLEARED : undefined;
  if (defaultVpc.failure !== undefined && form.defaultGroups.length > 0) {
    groupsWarning =
      unavailableRead(defaultVpc.failure) === undefined
        ? 'These groups can’t be checked against the default VPC. Retry, or remove them to create the template.'
        : 'These groups can’t be checked against the default VPC. Remove them to create the template.';
  }
  return (
    <Container header={<Header variant="h2">Network</Header>}>
      <SpaceBetween size="l">
        <FormField label="Network settings" stretch>
          <Tiles
            value={form.network}
            items={[...MODES]}
            onChange={({ detail }) => onChange({ network: detail.value === 'subnet' ? 'subnet' : 'default' })}
          />
        </FormField>
        {form.network === 'default' ? (
          <SpaceBetween size="l">
            <FormField label="Availability Zone - optional">
              <Ec2ReadSelect
                source={templateZoneChoices(endpoint)}
                connection={connection}
                things="Availability Zones"
                none="No Availability Zones found."
                fixed="Chosen by the emulator"
                fixedDescription="Leave the Availability Zone out of the request."
                triggerVariant="option"
                value={form.zone}
                onChange={(zone) => onChange({ zone })}
              />
            </FormField>
            {defaultVpc.value === null ? (
              <SpaceBetween size="xxs">
                <StatusIndicator type="warning">
                  No default VPC found. Choose a subnet to use another VPC.
                </StatusIndicator>
                {clearedGroups && <Box variant="small">{GROUPS_CLEARED}</Box>}
              </SpaceBetween>
            ) : (
              <GroupsField
                connection={connection}
                vpcId={defaultVpc.value?.id}
                held={defaultVpc.pending ? 'Loading the default VPC' : undefined}
                unavailable={defaultVpc.failure !== undefined}
                warning={groupsWarning}
                value={form.defaultGroups}
                onChange={(defaultGroups) =>
                  onChange({
                    defaultGroups,
                    defaultGroupsVpc:
                      defaultGroups.length === 0 ? undefined : (defaultVpc.value?.id ?? form.defaultGroupsVpc),
                  })
                }
              />
            )}
            {defaultVpc.failure !== undefined && (
              <TemplateReadFailure
                failure={defaultVpc.failure}
                connection={connection}
                thing="default VPC"
                onRetry={defaultVpc.retry}
              />
            )}
          </SpaceBetween>
        ) : (
          <SpaceBetween size="l">
            <FormField label="VPC" errorText={errors.vpc}>
              <Ec2ReadSelect
                selectRef={vpcRef}
                source={templateVpcChoices(endpoint)}
                connection={connection}
                things="VPCs"
                none="No VPCs found."
                placeholder="Choose a VPC"
                triggerVariant="option"
                invalid={errors.vpc !== undefined}
                value={vpc}
                onChange={(chosen) =>
                  // A subnet and a group belong to one VPC, so none of them fits another.
                  onChange(
                    chosen?.id === vpc?.id ? { vpc: chosen } : { vpc: chosen, subnet: undefined, subnetGroups: [] },
                  )
                }
              />
            </FormField>
            <FormField label="Subnet" description="The subnet sets the Availability Zone." errorText={errors.subnet}>
              <Ec2ReadSelect
                selectRef={subnetRef}
                source={subnetChoices(endpoint, vpc?.id)}
                connection={connection}
                things="subnets"
                none="No subnets found."
                placeholder="Choose a subnet"
                triggerVariant="option"
                lockedBy={vpc === undefined ? 'VPC' : undefined}
                invalid={errors.subnet !== undefined}
                value={subnet}
                onChange={(chosen) => onChange({ subnet: chosen })}
              />
            </FormField>
            <GroupsField
              connection={connection}
              vpcId={vpc?.id}
              lockedBy={vpc === undefined ? 'VPC' : undefined}
              value={form.subnetGroups}
              onChange={(subnetGroups) => onChange({ subnetGroups })}
            />
            <TemplateSettingField
              setting={PUBLIC_IP_SETTING}
              value={form.publicIp}
              onChange={(publicIp) => onChange({ publicIp })}
            />
          </SpaceBetween>
        )}
        <TemplateSettingField
          setting={TEMPLATE_SETTINGS.tenancy}
          value={form.tenancy}
          onChange={(tenancy) => onChange({ tenancy })}
        />
      </SpaceBetween>
    </Container>
  );
}
