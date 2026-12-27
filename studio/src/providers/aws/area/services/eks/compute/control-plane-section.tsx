import ColumnLayout from '@cloudscape-design/components/column-layout';
import Container from '@cloudscape-design/components/container';
import FormField from '@cloudscape-design/components/form-field';
import Header from '@cloudscape-design/components/header';
import Input from '@cloudscape-design/components/input';
import SpaceBetween from '@cloudscape-design/components/space-between';

import { literalOption } from '../choices/fixed';
import type { SectionProps } from '../contracts';
import {
  controlPlaneModel,
  SCORING_TYPES,
  WEIGHT_RULE,
  type ControlPlaneDraft,
  type ControlPlaneField,
} from './control-plane-model';
import { FixedField } from './fixed-field';
import { RowsField } from './rows-field';
import { UNSET, unsetOption } from './values';

type TextField = 'eventTtl' | 'minPort' | 'maxPort' | 'podGcThreshold' | 'autoscalerSyncPeriod';

/** Settings of the API server, the scheduler and the controller manager. */
export function ControlPlaneSection({
  subject,
  draft,
  onChange,
  errors,
  disabled,
}: SectionProps<ControlPlaneDraft, ControlPlaneField>) {
  const start = controlPlaneModel.initial(subject);
  const creating = subject.mode === 'create';
  const optional = creating ? ' - optional' : '';

  const text = (field: TextField, label: string, constraintText: string, numeric = false) => (
    <FormField
      label={`${label}${optional}`}
      constraintText={constraintText}
      {...(errors[field] !== undefined && { errorText: errors[field] })}
    >
      <Input
        value={draft[field]}
        disabled={disabled}
        {...(numeric && { inputMode: 'numeric' as const })}
        onChange={({ detail }) => onChange((current) => ({ ...current, [field]: detail.value }))}
      />
    </FormField>
  );

  return (
    <Container
      header={
        <Header
          variant="h2"
          {...(creating && { description: 'A field left empty is not sent, and the emulator uses its default.' })}
        >
          Control plane components
        </Header>
      }
    >
      <SpaceBetween size="xl">
        <SpaceBetween size="m">
          <Header variant="h3">API server</Header>
          {text('eventTtl', 'Event TTL', 'A duration, such as 60m or 1h.')}
          <ColumnLayout columns={2}>
            {text('minPort', 'Minimum node port', 'A whole number. Both ports are sent together.', true)}
            {text('maxPort', 'Maximum node port', 'A whole number. Both ports are sent together.', true)}
          </ColumnLayout>
        </SpaceBetween>
        <SpaceBetween size="m">
          <Header variant="h3">Scheduler</Header>
          <FixedField<ControlPlaneDraft['scoringType']>
            label="Scoring type"
            options={[
              ...(start.scoringType === UNSET ? [unsetOption(subject, 'Keep current setting')] : []),
              ...SCORING_TYPES.map((type) => literalOption(type, 'the scoring type')),
            ]}
            value={draft.scoringType}
            onChange={(scoringType) => onChange((current) => ({ ...current, scoringType }))}
            disabled={disabled}
          />
          <RowsField
            label={`Scoring resources${optional}`}
            description="The rows replace the whole list."
            constraintText={`Weight is a whole number. ${WEIGHT_RULE}`}
            item="resource"
            columns={[
              { key: 'name', label: 'Resource name' },
              { key: 'weight', label: 'Weight', numeric: true },
            ]}
            rows={draft.resources}
            onChange={(update) => onChange((current) => ({ ...current, resources: update(current.resources) }))}
            rowError={(index, key) => errors[`resources.${index}.${key}`]}
            empty={start.resources.length > 0 ? 'Sends an empty list.' : 'No resources'}
            disabled={disabled}
          />
        </SpaceBetween>
        <SpaceBetween size="m">
          <Header variant="h3">Controller manager</Header>
          {text('podGcThreshold', 'Terminated pod threshold', 'A whole number.', true)}
          {text('autoscalerSyncPeriod', 'Autoscaler sync period', 'A duration, such as 15s or 1m.')}
        </SpaceBetween>
      </SpaceBetween>
    </Container>
  );
}
