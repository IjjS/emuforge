import Box from '@cloudscape-design/components/box';
import ColumnLayout from '@cloudscape-design/components/column-layout';
import ExpandableSection from '@cloudscape-design/components/expandable-section';
import FormField from '@cloudscape-design/components/form-field';
import Input, { type InputProps } from '@cloudscape-design/components/input';
import SpaceBetween from '@cloudscape-design/components/space-between';
import type { ReactNode, Ref } from 'react';

import { CPU_PAIR, WHOLE_NUMBER, type FixedSettings, type TemplateForm } from '../template-create-form';
import { TEMPLATE_SETTINGS } from '../template-create-settings';
import { TemplateSettingField } from './template-create-setting';

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <SpaceBetween size="s">
      <Box variant="h3">{title}</Box>
      <ColumnLayout columns={2}>{children}</ColumnLayout>
    </SpaceBetween>
  );
}

interface NumberFieldProps {
  label: string;
  rule: string;
  value: string;
  error: string | undefined;
  inputRef: Ref<InputProps.Ref>;
  onChange: (value: string) => void;
}

function NumberField({ label, rule, value, error, inputRef, onChange }: NumberFieldProps) {
  return (
    <FormField label={label} constraintText={rule} errorText={error}>
      <Input
        ref={inputRef}
        value={value}
        inputMode="numeric"
        autoComplete={false}
        invalid={error !== undefined}
        onChange={({ detail }) => onChange(detail.value)}
      />
    </FormField>
  );
}

export type AdvancedNumber = 'coreCount' | 'threadsPerCore' | 'hopLimit';

interface TemplateAdvancedProps {
  form: TemplateForm;
  errors: Partial<Record<AdvancedNumber, string>>;
  refs: Record<AdvancedNumber, Ref<InputProps.Ref>>;
  expanded: boolean;
  onExpand: (expanded: boolean) => void;
  onChange: (update: Partial<TemplateForm>) => void;
}

/** The compute, metadata, maintenance and placement settings few templates need, closed at first. */
export function TemplateAdvanced({ form, errors, refs, expanded, onExpand, onChange }: TemplateAdvancedProps) {
  const setting = <K extends keyof FixedSettings>(name: K) => (
    <TemplateSettingField
      setting={TEMPLATE_SETTINGS[name]}
      value={form[name] as NonNullable<FixedSettings[K]> | undefined}
      onChange={(value) => onChange({ [name]: value })}
    />
  );
  const number = (name: AdvancedNumber, label: string, rule: string) => (
    <NumberField
      label={label}
      rule={rule}
      value={form[name]}
      error={errors[name]}
      inputRef={refs[name]}
      onChange={(value) => onChange({ [name]: value })}
    />
  );
  return (
    <ExpandableSection
      variant="container"
      headingTagOverride="h2"
      headerText="Advanced settings - optional"
      headerDescription="Compute, metadata, maintenance and capacity."
      expanded={expanded}
      onChange={({ detail }) => onExpand(detail.expanded)}
    >
      <SpaceBetween size="l">
        <Group title="Compute">
          {setting('monitoring')}
          {setting('ebsOptimized')}
          {number('coreCount', 'Core count', CPU_PAIR)}
          {number('threadsPerCore', 'Threads per core', CPU_PAIR)}
          {setting('cpuCredits')}
          {setting('enclave')}
        </Group>
        <Group title="Instance metadata">
          {setting('metadataTokens')}
          {number('hopLimit', 'Metadata response hop limit', WHOLE_NUMBER)}
          {setting('metadataTags')}
        </Group>
        <Group title="Maintenance and capacity">
          {setting('autoRecovery')}
          {setting('hostnameType')}
          {setting('marketType')}
          {setting('capacityReservationPreference')}
        </Group>
      </SpaceBetween>
    </ExpandableSection>
  );
}
