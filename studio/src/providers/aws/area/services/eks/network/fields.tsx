import AttributeEditor from '@cloudscape-design/components/attribute-editor';
import Button from '@cloudscape-design/components/button';
import FormField from '@cloudscape-design/components/form-field';
import Input from '@cloudscape-design/components/input';
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';
import type { MultiselectProps } from '@cloudscape-design/components/multiselect';
import Select from '@cloudscape-design/components/select';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useEffect, useEffectEvent, useRef, type ReactNode } from 'react';

import { ChoiceMultiselect } from '../../../components/choice-multiselect';
import { ChoiceSelect } from '../../../components/choice-select';
import type { ChoiceOption } from '../../../components/use-paged-choices';
import { ValueText } from '../../../components/value-text';
import { EMULATOR_DEFAULT, literalOption, switchOptions } from '../choices/fixed';
import { clusterRoleChoices, groupChoices, subnetChoices, vpcChoices } from '../choices/sources';
import type { SectionProps } from '../contracts';
import { markUnlisted, useHeldChoices } from './held-choices';
import { HeldFailure } from './held-failure';
import {
  chooseIpFamily,
  chooseVpc,
  GROUP_RULE,
  networkModel,
  replacementErrors,
  SUBNET_RULE,
  type NetworkDraft,
  type NetworkField,
} from './model';

// `IdentityFields` and `NetworkFields` share one draft and `networkModel`. They bring no container, so the page can
// place other sections between them.

type NetworkSectionProps = SectionProps<NetworkDraft, NetworkField>;

const EGRESS_MODES = ['AWS_MANAGED', 'CUSTOMER_ROUTED', 'CUSTOMER_ISOLATED'] as const;
const IP_FAMILIES = ['ipv4', 'ipv6'] as const;
const CIDR_LIST: ChoiceOption = {
  value: 'list',
  label: 'Choose CIDRs',
  description: 'Sends the CIDRs below. Without any, sends an empty list.',
};
/** Stands for a setting the cluster did not return. */
const NOT_RETURNED: ChoiceOption = {
  value: '',
  label: 'Not returned by the emulator',
  description: 'Leave this setting out of the request.',
};

function Fields({ disabled, children }: { disabled: boolean; children: ReactNode }) {
  return (
    <fieldset disabled={disabled} style={{ border: 0, margin: 0, padding: 0, minInlineSize: 0 }}>
      <SpaceBetween size="l">{children}</SpaceBetween>
    </fieldset>
  );
}

interface FixedFieldProps<Value extends string> {
  label: string;
  value: Value;
  options: readonly ChoiceOption[];
  onChange: (value: Value) => void;
  disabled: boolean;
  description?: string;
  constraint?: string;
  error?: string | undefined;
  invalid?: boolean;
}

/** A choice from a fixed set, whose option values are those of `Value`. */
function FixedField<Value extends string>(props: FixedFieldProps<Value>) {
  const { label, value, options, onChange, disabled, description, constraint, error, invalid = false } = props;
  return (
    <FormField label={label} description={description} constraintText={constraint} errorText={error}>
      <Select
        selectedOption={options.find((option) => option.value === value) ?? null}
        options={options}
        triggerVariant="option"
        disabled={disabled}
        invalid={invalid || error !== undefined}
        onChange={({ detail }) => onChange(detail.selectedOption.value as Value)}
      />
    </FormField>
  );
}

/** The cluster's name and role. An existing cluster shows them and cannot change them. */
export function IdentityFields({ connection, subject, draft, onChange, errors, disabled }: NetworkSectionProps) {
  if (subject.mode === 'edit') {
    return (
      <KeyValuePairs
        columns={2}
        items={[
          { label: 'Cluster name', value: <ValueText kind="name" value={draft.name} /> },
          { label: 'Cluster role', value: <ValueText kind="address" value={draft.role?.arn} none="–" /> },
        ]}
      />
    );
  }
  return (
    <Fields disabled={disabled}>
      <FormField label="Cluster name" errorText={errors.name}>
        <Input
          value={draft.name}
          disabled={disabled}
          ariaRequired
          onChange={({ detail }) => onChange((current) => ({ ...current, name: detail.value }))}
        />
      </FormField>
      <FormField
        label="Cluster role"
        description="The emulator accepts a role whatever its trust policy allows."
        errorText={errors.role}
      >
        <ChoiceSelect
          source={clusterRoleChoices(connection.engineOrigin)}
          connection={connection}
          things="roles"
          placeholder="Choose a role"
          triggerVariant="option"
          invalid={errors.role !== undefined}
          value={draft.role}
          onChange={(role) => onChange((current) => ({ ...current, role }))}
        />
      </FormField>
    </Fields>
  );
}

/** Replace the choices `found` tells more about. Returns `choices` itself when it tells nothing new. */
function withDetails<T extends { id: string }>(choices: readonly T[], found: ReadonlyMap<string, T>): readonly T[] {
  const detailed = choices.map((choice) => found.get(choice.id) ?? choice);
  return detailed.some((choice, index) => choice !== choices[index]) ? detailed : choices;
}

function SubnetAndGroupFields({ connection, subject, draft, onChange, errors }: NetworkSectionProps) {
  const endpoint = connection.engineOrigin;
  const vpcId = draft.vpc?.id;
  const start = networkModel.initial(subject);
  const startSubnets = start.subnets.map(({ id }) => id);
  const startGroups = start.securityGroups.map(({ id }) => id);
  const subnetSource = subnetChoices(endpoint, vpcId);
  const groupSource = groupChoices(endpoint, vpcId);
  const heldSubnets = useHeldChoices(subnetSource, startSubnets);
  const heldGroups = useHeldChoices(groupSource, startGroups);
  const subnetPicker = useRef<MultiselectProps.Ref>(null);
  const groupPicker = useRef<MultiselectProps.Ref>(null);

  // A cluster returns IDs alone. The draft takes in what the lists add, such as the zones its rule needs.
  const addDetails = useEffectEvent((subnets: typeof heldSubnets.found, groups: typeof heldGroups.found) => {
    onChange((current) => {
      const next = {
        subnets: subnets ? withDetails(current.subnets, subnets) : current.subnets,
        securityGroups: groups ? withDetails(current.securityGroups, groups) : current.securityGroups,
      };
      return next.subnets === current.subnets && next.securityGroups === current.securityGroups
        ? current
        : { ...current, ...next };
    });
  });
  useEffect(() => {
    if (heldSubnets.found !== undefined || heldGroups.found !== undefined) {
      addDetails(heldSubnets.found, heldGroups.found);
    }
  }, [heldSubnets.found, heldGroups.found]);

  const replacement = replacementErrors(draft);
  const subnetError = errors.subnets ?? replacement.subnets;
  const groupError = errors.securityGroups ?? replacement.securityGroups;
  const lockedBy = vpcId === undefined ? 'VPC' : undefined;
  const offersDefault = subject.mode === 'create' && !draft.replaceGroups;

  return (
    <>
      <FormField
        label="Subnets"
        constraintText={subnetError === SUBNET_RULE ? undefined : SUBNET_RULE}
        errorText={subnetError}
      >
        <ChoiceMultiselect
          multiselectRef={subnetPicker}
          source={markUnlisted(subnetSource, startSubnets, heldSubnets.found)}
          connection={connection}
          things="subnets"
          placeholder="Choose subnets"
          none="No subnets in this VPC"
          lockedBy={lockedBy}
          invalid={subnetError !== undefined}
          value={draft.subnets}
          onChange={(subnets) => onChange((current) => ({ ...current, subnets, replaceSubnets: false }))}
        />
        <HeldFailure held={heldSubnets} connection={connection} things="subnets" pickerRef={subnetPicker} />
      </FormField>
      <FormField
        label="Security groups"
        constraintText={groupError === GROUP_RULE ? undefined : GROUP_RULE}
        errorText={groupError}
      >
        <ChoiceMultiselect
          multiselectRef={groupPicker}
          source={markUnlisted(groupSource, startGroups, heldGroups.found)}
          connection={connection}
          things="security groups"
          placeholder="Choose security groups"
          none="No security groups in this VPC"
          fixed={offersDefault ? EMULATOR_DEFAULT.label : undefined}
          fixedDescription={EMULATOR_DEFAULT.description}
          lockedBy={lockedBy}
          invalid={groupError !== undefined}
          value={draft.securityGroups}
          onChange={(securityGroups) => onChange((current) => ({ ...current, securityGroups, replaceGroups: false }))}
        />
        {draft.replaceGroups && (
          <Button
            variant="inline-link"
            formAction="none"
            onClick={() => {
              onChange((current) => ({ ...current, securityGroups: [], replaceGroups: false }));
              groupPicker.current?.focus();
            }}
          >
            {EMULATOR_DEFAULT.label}
          </Button>
        )}
        <HeldFailure held={heldGroups} connection={connection} things="security groups" pickerRef={groupPicker} />
      </FormField>
    </>
  );
}

function PublicCidrField({ subject, draft, onChange, errors, disabled }: NetworkSectionProps) {
  const cidrs = draft.publicAccessCidrs;
  const change = (publicAccessCidrs: NetworkDraft['publicAccessCidrs']) =>
    onChange((current) => ({ ...current, publicAccessCidrs }));
  const rows = (cidrs ?? []).map((value, index) => ({ value, index }));

  return (
    <SpaceBetween size="s">
      {subject.mode === 'create' && (
        <FixedField
          label="Public access CIDRs"
          description="The list is kept while public access is off."
          options={[EMULATOR_DEFAULT, CIDR_LIST]}
          value={cidrs === undefined ? '' : 'list'}
          disabled={disabled}
          onChange={(choice) => change(choice === 'list' ? (cidrs ?? ['']) : undefined)}
        />
      )}
      {(subject.mode === 'edit' || cidrs !== undefined) && (
        <AttributeEditor
          items={rows}
          addButtonText="Add CIDR"
          removeButtonText="Remove"
          removeButtonAriaLabel={({ index }) => `Remove public access CIDR ${String(index + 1)}`}
          empty="The list is empty."
          disableAddButton={disabled}
          isItemRemovable={() => !disabled}
          onAddButtonClick={() => change([...(cidrs ?? []), ''])}
          onRemoveButtonClick={({ detail }) => change(cidrs?.filter((_, index) => index !== detail.itemIndex))}
          definition={[
            {
              label: subject.mode === 'edit' ? 'Public access CIDR' : 'CIDR',
              errorText: ({ index }) => errors[`publicAccessCidrs.${index}`],
              control: ({ value, index }) => (
                <Input
                  value={value}
                  disabled={disabled}
                  placeholder="203.0.113.0/24"
                  onChange={({ detail }) =>
                    change(cidrs?.map((cidr, position) => (position === index ? detail.value : cidr)))
                  }
                />
              ),
            },
          ]}
        />
      )}
    </SpaceBetween>
  );
}

/** The VPC scope with its subnets and groups, then endpoint access, egress and, on a new cluster, IP settings. */
export function NetworkFields(props: NetworkSectionProps) {
  const { connection, subject, draft, onChange, errors, disabled } = props;
  const start = networkModel.initial(subject);
  const creating = subject.mode === 'create';
  const unset = (startValue: string) => (creating ? [EMULATOR_DEFAULT] : startValue === '' ? [NOT_RETURNED] : []);
  const egressModes = EGRESS_MODES.filter(
    (mode) => !(start.egressMode === 'CUSTOMER_ROUTED' && mode === 'AWS_MANAGED'),
  );

  return (
    <Fields disabled={disabled}>
      {creating ? (
        <FormField
          label="VPC"
          description="Limits the subnets and security groups to choose from."
          errorText={errors.vpc}
        >
          <ChoiceSelect
            source={vpcChoices(connection.engineOrigin)}
            connection={connection}
            things="VPCs"
            placeholder="Choose a VPC"
            triggerVariant="option"
            invalid={errors.vpc !== undefined}
            value={draft.vpc}
            onChange={(vpc) => {
              if (vpc !== undefined) onChange((current) => chooseVpc(current, vpc));
            }}
          />
        </FormField>
      ) : (
        <KeyValuePairs items={[{ label: 'VPC', value: <ValueText kind="name" value={draft.vpc?.id} none="–" /> }]} />
      )}
      <SubnetAndGroupFields {...props} />
      <FixedField
        label="Public access"
        options={[...unset(start.publicAccess), ...switchOptions('public access')]}
        value={draft.publicAccess}
        disabled={disabled}
        error={errors.endpointAccess}
        onChange={(publicAccess) => onChange((current) => ({ ...current, publicAccess }))}
      />
      <FixedField
        label="Private access"
        options={[...unset(start.privateAccess), ...switchOptions('private access')]}
        value={draft.privateAccess}
        disabled={disabled}
        invalid={errors.endpointAccess !== undefined}
        onChange={(privateAccess) => onChange((current) => ({ ...current, privateAccess }))}
      />
      <PublicCidrField {...props} />
      <FixedField
        label="Control plane egress mode"
        constraint="You cannot switch directly from CUSTOMER_ROUTED to AWS_MANAGED."
        options={[...unset(start.egressMode), ...egressModes.map((mode) => literalOption(mode, 'egress mode'))]}
        value={draft.egressMode}
        disabled={disabled}
        onChange={(egressMode) => onChange((current) => ({ ...current, egressMode }))}
      />
      {creating && (
        <FixedField
          label="IP family"
          options={[EMULATOR_DEFAULT, ...IP_FAMILIES.map((family) => literalOption(family, 'IP family'))]}
          value={draft.ipFamily}
          disabled={disabled}
          onChange={(ipFamily) => onChange((current) => chooseIpFamily(current, ipFamily))}
        />
      )}
      {creating && draft.ipFamily !== 'ipv6' && (
        <FormField
          label="Service IPv4 range"
          description="Leave it empty to use the emulator default."
          constraintText="Use a private IPv4 range with a /12 to /24 prefix outside the VPC range."
        >
          <Input
            value={draft.serviceCidr}
            disabled={disabled}
            onChange={({ detail }) => onChange((current) => ({ ...current, serviceCidr: detail.value }))}
          />
        </FormField>
      )}
    </Fields>
  );
}
