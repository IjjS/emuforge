import Container from '@cloudscape-design/components/container';
import FormField from '@cloudscape-design/components/form-field';
import Header from '@cloudscape-design/components/header';
import Input, { type InputProps } from '@cloudscape-design/components/input';
import RadioGroup from '@cloudscape-design/components/radio-group';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Textarea, { type TextareaProps } from '@cloudscape-design/components/textarea';
import type { ReactNode, Ref } from 'react';

import type { AreaConnection } from '../../../components/emulator-line';
import { Code } from '../../../components/failure-states';
import type { RoleChoice } from '../../../components/role-choices';
import {
  RATE_NUMBER_RULE,
  rateExpression,
  RULE_DESCRIPTION_RULE,
  type RateUnit,
  type RuleField,
  type RuleForm,
} from '../rule-form';
import { RoleField } from './role-field';

const SCHEDULE_KINDS = [
  {
    value: 'rate',
    label: 'Fixed rate',
    description: 'Runs again each time the number of minutes, hours or days has passed.',
  },
  {
    value: 'cron',
    label: 'Cron expression',
    description: 'Runs at the times a cron expression of six fields names, such as cron(0 12 * * ? *).',
  },
];
const RATE_UNITS: ReadonlyArray<{ value: RateUnit; label: string }> = [
  { value: 'minute', label: 'Minutes' },
  { value: 'hour', label: 'Hours' },
  { value: 'day', label: 'Days' },
];
interface RuleFieldsProps {
  connection: AreaConnection;
  form: RuleForm;
  errors: Partial<Record<RuleField, string>>;
  shown: boolean;
  onChange: (patch: Partial<RuleForm>) => void;
  defaultBus: boolean | undefined;
  bothOffered?: boolean;
  disabled?: boolean;
  refs?: {
    description?: Ref<TextareaProps.Ref>;
    pattern?: Ref<TextareaProps.Ref>;
    rate?: Ref<InputProps.Ref>;
    cron?: Ref<InputProps.Ref>;
  };
  initialRole?: RoleChoice | undefined;
  descriptionOptional?: boolean;
  beforeDescription?: ReactNode;
  afterDescription?: ReactNode;
  children?: ReactNode;
}

export function RuleFields({
  connection,
  form,
  errors,
  shown,
  onChange,
  defaultBus,
  bothOffered = false,
  disabled = false,
  refs,
  initialRole,
  descriptionOptional = false,
  beforeDescription,
  afterDescription,
  children,
}: RuleFieldsProps) {
  return (
    <>
      <Container header={<Header variant="h2">Rule settings</Header>}>
        <SpaceBetween size="l">
          {beforeDescription}
          <FormField
            label={descriptionOptional ? 'Description - optional' : 'Description'}
            constraintText={RULE_DESCRIPTION_RULE}
            errorText={shown && errors.description}
          >
            <Textarea
              ref={refs?.description}
              value={form.description}
              readOnly={disabled}
              onChange={({ detail }) => onChange({ description: detail.value })}
            />
          </FormField>
          {afterDescription}
          <RoleField
            connection={connection}
            start={initialRole}
            value={form.role}
            onChange={(role) => onChange({ role })}
            noneDescription="The rule has no role."
            disabled={disabled}
          />
        </SpaceBetween>
      </Container>
      <Container header={<Header variant="h2">Trigger</Header>}>
        <SpaceBetween size="l">
          <FormField
            label="What starts the rule"
            description={defaultBus === false && 'Schedules are available only on the default event bus.'}
          >
            <RadioGroup
              value={form.trigger}
              readOnly={disabled}
              items={[
                {
                  value: 'pattern',
                  label: 'Event pattern',
                  description: 'Runs for each event on the bus that matches the pattern.',
                },
                {
                  value: 'schedule',
                  label: 'Schedule',
                  description:
                    'Runs at a fixed rate or at the times of a cron expression. The emulator accepts a schedule only on the default event bus.',
                  disabled: defaultBus !== true,
                },
                ...(bothOffered
                  ? [
                      {
                        value: 'both',
                        label: 'Event pattern and schedule',
                        description:
                          'The rule holds both, as one made outside Studio can. What the emulator does with both was not observed.',
                        disabled: defaultBus !== true,
                      },
                    ]
                  : []),
              ]}
              onChange={({ detail }) => {
                const { value } = detail;
                if (value === 'pattern' || value === 'schedule' || value === 'both') onChange({ trigger: value });
              }}
            />
          </FormField>
          {form.trigger !== 'schedule' && (
            <>
              <FormField
                label="Event pattern"
                description={
                  <>
                    List the source values you want to match in an array, such as{' '}
                    <Code>{'{"source":["shop.checkout"]}'}</Code>.
                  </>
                }
                constraintText="A JSON object of up to 2048 characters."
                errorText={shown && errors.pattern}
              >
                <Textarea
                  ref={refs?.pattern}
                  ariaRequired
                  value={form.pattern}
                  readOnly={disabled}
                  spellcheck={false}
                  rows={5}
                  onChange={({ detail }) => onChange({ pattern: detail.value })}
                />
              </FormField>
              {children}
            </>
          )}
          {form.trigger !== 'pattern' && (
            <>
              <FormField label="Schedule type">
                <RadioGroup
                  value={form.scheduleKind}
                  items={SCHEDULE_KINDS}
                  readOnly={disabled}
                  onChange={({ detail }) => onChange({ scheduleKind: detail.value === 'cron' ? 'cron' : 'rate' })}
                />
              </FormField>
              {form.scheduleKind === 'rate' ? (
                <SpaceBetween size="m">
                  <FormField label="Rate" constraintText={RATE_NUMBER_RULE} errorText={shown && errors.rate}>
                    <Input
                      ref={refs?.rate}
                      ariaRequired
                      inputMode="numeric"
                      value={form.rate}
                      readOnly={disabled}
                      onChange={({ detail }) => onChange({ rate: detail.value })}
                    />
                  </FormField>
                  <FormField label="Unit">
                    <RadioGroup
                      value={form.unit}
                      readOnly={disabled}
                      items={RATE_UNITS.map((unit) => ({
                        ...unit,
                        ...(!errors.rate && { description: rateExpression(form.rate, unit.value) }),
                      }))}
                      onChange={({ detail }) => {
                        const unit = RATE_UNITS.find(({ value }) => value === detail.value);
                        if (unit) onChange({ unit: unit.value });
                      }}
                    />
                  </FormField>
                </SpaceBetween>
              ) : (
                <FormField label="Cron expression" errorText={shown && errors.cron}>
                  <Input
                    ref={refs?.cron}
                    ariaRequired
                    value={form.cron}
                    readOnly={disabled}
                    spellcheck={false}
                    onChange={({ detail }) => onChange({ cron: detail.value })}
                  />
                </FormField>
              )}
            </>
          )}
        </SpaceBetween>
      </Container>
    </>
  );
}
