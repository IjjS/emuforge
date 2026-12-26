import type { SpreadLevel } from '@aws-sdk/client-eks';
import Container from '@cloudscape-design/components/container';
import FormField from '@cloudscape-design/components/form-field';
import Header from '@cloudscape-design/components/header';
import Select from '@cloudscape-design/components/select';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Toggle from '@cloudscape-design/components/toggle';

import { ChoiceSelect } from '../../../components/choice-select';
import type { AreaConnection } from '../../../components/emulator-line';
import type { InstanceTypeChoice } from '../../../lib/instance-type-choices';
import { EMULATOR_DEFAULT, literalOption } from '../choices/fixed';
import { instanceTypeChoices, outpostChoices, placementGroupChoices } from '../choices/sources';
import type { SectionProps } from '../contracts';
import type { PlacementDraft, PlacementField } from './models';

const SPREAD_LEVELS = ['host', 'rack'] as const satisfies readonly SpreadLevel[];

function InstanceTypeField({
  label,
  optional = false,
  connection,
  value,
  error,
  onChange,
}: {
  label: string;
  optional?: boolean;
  connection: AreaConnection;
  value: InstanceTypeChoice | undefined;
  error?: string | undefined;
  onChange: (value: InstanceTypeChoice | undefined) => void;
}) {
  return (
    <FormField
      label={optional ? `${label} - optional` : label}
      description="These are EC2 instance types."
      errorText={error}
    >
      <ChoiceSelect
        ariaLabel={label}
        source={instanceTypeChoices(connection.engineOrigin)}
        connection={connection}
        things="instance types"
        placeholder="Choose an instance type"
        fixed={optional ? EMULATOR_DEFAULT.label : undefined}
        fixedDescription={optional ? EMULATOR_DEFAULT.description : undefined}
        triggerVariant="option"
        invalid={error !== undefined}
        value={value}
        onChange={onChange}
      />
    </FormField>
  );
}

function SpreadLevelField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: SpreadLevel | undefined;
  onChange: (value: SpreadLevel | undefined) => void;
}) {
  const options = [EMULATOR_DEFAULT, ...SPREAD_LEVELS.map((level) => literalOption(level, label.toLowerCase()))];
  return (
    <FormField label={`${label} - optional`}>
      <Select
        ariaLabel={label}
        triggerVariant="option"
        options={options}
        selectedOption={options.find((option) => option.value === (value ?? EMULATOR_DEFAULT.value)) ?? null}
        onChange={({ detail }) => onChange(SPREAD_LEVELS.find((level) => level === detail.selectedOption.value))}
      />
    </FormField>
  );
}

/** Where a new cluster's control plane goes, when it goes on an Outpost. */
export function PlacementSection({
  connection,
  draft,
  onChange,
  errors,
  disabled,
}: SectionProps<PlacementDraft, PlacementField>) {
  const change = (changes: Partial<PlacementDraft>) => onChange((current) => ({ ...current, ...changes }));

  return (
    <Container header={<Header variant="h2">Outpost placement - optional</Header>}>
      <div inert={disabled}>
        <SpaceBetween size="l">
          <Toggle
            checked={draft.enabled}
            description="You can set placement only while you create the cluster."
            onChange={({ detail }) => change({ enabled: detail.checked })}
          >
            Place the control plane on an Outpost
          </Toggle>
          {draft.enabled && (
            <SpaceBetween size="l">
              <FormField label="Outpost" errorText={errors.outpost}>
                <ChoiceSelect
                  ariaLabel="Outpost"
                  source={outpostChoices(connection.engineOrigin)}
                  connection={connection}
                  things="Outposts"
                  placeholder="Choose an Outpost"
                  triggerVariant="option"
                  invalid={errors.outpost !== undefined}
                  value={draft.outpost}
                  onChange={(outpost) => change({ outpost })}
                />
              </FormField>
              <InstanceTypeField
                label="Control plane instance type"
                connection={connection}
                value={draft.controlPlaneInstanceType}
                error={errors.controlPlaneInstanceType}
                onChange={(controlPlaneInstanceType) => change({ controlPlaneInstanceType })}
              />
              <FormField label="Control plane placement group - optional">
                <ChoiceSelect
                  ariaLabel="Control plane placement group"
                  source={placementGroupChoices(connection.engineOrigin)}
                  connection={connection}
                  things="placement groups"
                  fixed={EMULATOR_DEFAULT.label}
                  fixedDescription={EMULATOR_DEFAULT.description}
                  triggerVariant="option"
                  value={draft.placementGroup}
                  onChange={(placementGroup) => change({ placementGroup })}
                />
              </FormField>
              <SpreadLevelField
                label="Control plane spread level"
                value={draft.controlPlaneSpread}
                onChange={(controlPlaneSpread) => change({ controlPlaneSpread })}
              />
              <InstanceTypeField
                label="etcd instance type"
                optional
                connection={connection}
                value={draft.etcdInstanceType}
                onChange={(etcdInstanceType) => change({ etcdInstanceType })}
              />
              <SpreadLevelField
                label="etcd spread level"
                value={draft.etcdSpread}
                onChange={(etcdSpread) => change({ etcdSpread })}
              />
            </SpaceBetween>
          )}
        </SpaceBetween>
      </div>
    </Container>
  );
}
