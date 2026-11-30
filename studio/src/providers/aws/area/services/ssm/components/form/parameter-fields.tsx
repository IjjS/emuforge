import type { ParameterMetadata, ParameterType } from '@aws-sdk/client-ssm';
import Box from '@cloudscape-design/components/box';
import Container from '@cloudscape-design/components/container';
import FormField from '@cloudscape-design/components/form-field';
import Header from '@cloudscape-design/components/header';
import Input from '@cloudscape-design/components/input';
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';
import Select, { type SelectProps } from '@cloudscape-design/components/select';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import Textarea from '@cloudscape-design/components/textarea';
import type { Ref } from 'react';

import type { RequestFailure } from '../../../../../../../lib/aws/request';

import { ChoiceSelect, NOT_IN_LIST } from '../../../../components/choice-select';
import { DocumentField } from '../../../../components/document-field';
import type { AreaConnection } from '../../../../components/emulator-line';
import { kmsKeyChoices, type KmsKeyChoice } from '../../../../components/kms-key-choices';
import { TagsField, type TagsFieldRef } from '../../../../components/tags-field';
import type { ChoiceSource } from '../../../../components/use-paged-choices';
import { ValueText } from '../../../../components/value-text';
import type { TagRowError } from '../../../../lib/tag-rows';
import { imageChoices, type ImageChoice } from '../../image-choices';
import {
  DATA_TYPES,
  TIERS,
  takesPolicies,
  valueLimit,
  type ParameterDataType,
  type ParameterDraft,
  type ParameterTier,
} from './parameter-draft';
import type { StartKey } from './start-key';

const TYPES: readonly { value: ParameterType; description: string }[] = [
  { value: 'String', description: 'Text, stored as given.' },
  { value: 'StringList', description: 'Values separated by commas.' },
  { value: 'SecureString', description: 'Text encrypted with a KMS key.' },
];

const TIER_DESCRIPTIONS: Record<ParameterTier, string> = {
  Standard: 'Values up to 4096 characters. No policies.',
  Advanced: 'Values up to 8192 characters, with policies.',
  'Intelligent-Tiering': 'The emulator stores Standard, or Advanced when the value or policies need it.',
};

const DATA_TYPE_DESCRIPTIONS: Record<ParameterDataType, string> = {
  text: 'Any text.',
  'aws:ec2:image': 'The value is an image the emulator holds.',
};

const SAVING = 'The parameter is being saved.';
const KEY_DESCRIPTION = 'Only enabled symmetric keys can encrypt a parameter in the emulator.';
const CREATE_DEFAULT_KEY = 'No key is sent. The parameter reports the key alias/aws/ssm.';
const EDIT_DEFAULT_KEY = 'The parameter is set back to its default key, alias/aws/ssm.';
export const ADVANCED_STAYS = 'An Advanced parameter cannot go back to Standard.';
export const NAME_CONSTRAINT = 'No spaces. Cannot begin with aws or ssm.';

export interface ParameterErrors {
  name?: string;
  value?: string;
  image?: string;
  policies?: string;
}

function chosen<Value extends string>(
  options: readonly { value: Value; description: string }[],
  value: Value,
): SelectProps.Option {
  const option = options.find((candidate) => candidate.value === value);
  return { value, label: value, ...(option === undefined ? {} : { description: option.description }) };
}

/** The keys the emulator takes, with the start of an edit noted when the list lacks it. */
function keySource(endpoint: string | undefined, start: StartKey | undefined): ChoiceSource<KmsKeyChoice> {
  const source = kmsKeyChoices(endpoint, { spec: 'SYMMETRIC_DEFAULT' });
  if (start?.unlisted !== true) return source;
  return {
    ...source,
    optionOf: (choice) => {
      const option = source.optionOf(choice);
      return choice === start.choice ? { ...option, description: NOT_IN_LIST } : option;
    },
  };
}

export interface PresentValueRead {
  value: string | undefined;
  loading: boolean;
  failure: RequestFailure | undefined;
}

function PresentValue({ read }: { read: PresentValueRead | undefined }) {
  if (read?.failure !== undefined) {
    return (
      <StatusIndicator type="error">
        {read.failure.kind === 'not-implemented'
          ? 'Not implemented by the emulator: GetParameter'
          : 'The value could not be read.'}
      </StatusIndicator>
    );
  }
  if (read?.value === undefined) return <StatusIndicator type="loading">Loading value…</StatusIndicator>;
  return (
    <Box variant="span" nativeAttributes={{ style: { whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' } }}>
      {read.value}
    </Box>
  );
}

export function ParameterFields({
  draft,
  metadata,
  errors,
  tagErrors,
  disabled,
  connection,
  presentValue,
  keyChoice,
  startKey,
  imageRef,
  tagsRef,
  onChange,
  onKeyChange,
}: {
  draft: ParameterDraft;
  metadata?: ParameterMetadata | undefined;
  errors: ParameterErrors;
  tagErrors: readonly (TagRowError | undefined)[] | undefined;
  disabled: boolean;
  connection: AreaConnection;
  /** The value an edit replaces, read from the emulator; never given for a SecureString. */
  presentValue?: PresentValueRead | undefined;
  /** The key chosen, or `undefined` for "Default key". */
  keyChoice: KmsKeyChoice | undefined;
  /** The key an edit starts on. */
  startKey: StartKey | undefined;
  imageRef: Ref<SelectProps.Ref>;
  tagsRef: Ref<TagsFieldRef>;
  onChange: <Field extends keyof ParameterDraft>(field: Field, value: ParameterDraft[Field]) => void;
  onKeyChange: (choice: KmsKeyChoice | undefined) => void;
}) {
  const editing = metadata !== undefined;
  const secure = draft.type === 'SecureString';
  const imageValue = !editing && draft.type === 'String' && draft.dataType === 'aws:ec2:image';
  const advancedStart = editing && metadata.Tier === 'Advanced';
  const limit = valueLimit(draft.tier);
  const endpoint = connection.engineOrigin;
  const valueGuidance = [
    editing && 'Leave it empty to keep the present value. Saving creates a new version.',
    draft.type === 'StringList' && 'Enter a comma-separated list.',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <SpaceBetween size="l">
      <Container header={<Header variant="h2">Name and value</Header>}>
        <SpaceBetween size="m">
          {!editing && (
            <FormField label="Name" constraintText={NAME_CONSTRAINT} errorText={errors.name}>
              <Input
                value={draft.name}
                onChange={({ detail }) => onChange('name', detail.value)}
                autoComplete={false}
                disabled={disabled}
              />
            </FormField>
          )}
          {!editing && (
            <FormField label="Type">
              <Select
                selectedOption={chosen(TYPES, draft.type)}
                options={TYPES.map(({ value, description }) => ({ value, label: value, description }))}
                onChange={({ detail }) => {
                  const type = TYPES.find(({ value }) => value === detail.selectedOption.value);
                  if (type !== undefined) onChange('type', type.value);
                }}
                disabled={disabled}
              />
            </FormField>
          )}
          {editing && (
            <KeyValuePairs
              columns={2}
              items={[
                { label: 'Name', value: <ValueText kind="name" value={draft.name} /> },
                { label: 'Type', value: metadata.Type ?? '-' },
                { label: 'Data type', value: metadata.DataType ?? '-' },
                ...(metadata.Type === 'SecureString'
                  ? []
                  : [{ label: 'Present value', value: <PresentValue read={presentValue} /> }]),
              ]}
            />
          )}
          {secure && (
            <FormField label="KMS key" description={KEY_DESCRIPTION}>
              <ChoiceSelect<KmsKeyChoice>
                source={keySource(endpoint, startKey)}
                connection={connection}
                things="KMS keys"
                ariaLabel="KMS key"
                fixed="Default key"
                fixedDescription={editing ? EDIT_DEFAULT_KEY : CREATE_DEFAULT_KEY}
                held={disabled ? SAVING : undefined}
                value={keyChoice}
                triggerVariant={startKey?.unlisted === true && keyChoice === startKey.choice ? 'option' : undefined}
                onChange={onKeyChange}
              />
            </FormField>
          )}
          {!editing && draft.type === 'String' && (
            <FormField label="Data type">
              <Select
                selectedOption={{
                  value: draft.dataType,
                  label: draft.dataType,
                  description: DATA_TYPE_DESCRIPTIONS[draft.dataType],
                }}
                options={DATA_TYPES.map((value) => ({
                  value,
                  label: value,
                  description: DATA_TYPE_DESCRIPTIONS[value],
                }))}
                onChange={({ detail }) => {
                  const dataType = DATA_TYPES.find((value) => value === detail.selectedOption.value);
                  if (dataType !== undefined) onChange('dataType', dataType);
                }}
                disabled={disabled}
              />
            </FormField>
          )}
          {imageValue ? (
            <FormField label="Value" errorText={errors.image}>
              <ChoiceSelect<ImageChoice>
                source={imageChoices(endpoint)}
                connection={connection}
                things="images"
                ariaLabel="Value"
                placeholder="Choose an image"
                none="No images in the emulator"
                invalid={errors.image !== undefined}
                selectRef={imageRef}
                held={disabled ? SAVING : undefined}
                value={draft.image}
                onChange={(image) => onChange('image', image)}
              />
            </FormField>
          ) : (
            <FormField
              label={editing ? 'New value' : 'Value'}
              description={valueGuidance || undefined}
              constraintText={`Up to ${String(limit)} characters.`}
              errorText={errors.value}
            >
              <Textarea
                value={draft.value}
                onChange={({ detail }) => onChange('value', detail.value)}
                autoComplete={false}
                spellcheck={false}
                disabled={disabled}
              />
            </FormField>
          )}
        </SpaceBetween>
      </Container>
      <Container header={<Header variant="h2">Parameter settings</Header>}>
        <SpaceBetween size="m">
          {advancedStart ? (
            <FormField label="Tier" description={ADVANCED_STAYS}>
              <Box variant="span">{metadata.Tier}</Box>
            </FormField>
          ) : (
            <FormField
              label="Tier"
              description="Choose Advanced or Intelligent-Tiering to configure parameter policies."
            >
              <Select
                selectedOption={{ value: draft.tier, label: draft.tier, description: TIER_DESCRIPTIONS[draft.tier] }}
                options={TIERS.map((tier) => ({ value: tier, label: tier, description: TIER_DESCRIPTIONS[tier] }))}
                onChange={({ detail }) => {
                  const tier = TIERS.find((value) => value === detail.selectedOption.value);
                  if (tier !== undefined) onChange('tier', tier);
                }}
                disabled={disabled}
              />
            </FormField>
          )}
          <FormField label="Description" description="Optional. Enter what the parameter is for.">
            <Textarea
              value={draft.description}
              onChange={({ detail }) => onChange('description', detail.value)}
              disabled={disabled}
            />
          </FormField>
          <FormField
            label="Allowed pattern"
            description="Optional. Enter a regular expression that the value must match."
          >
            <Input
              value={draft.pattern}
              onChange={({ detail }) => onChange('pattern', detail.value)}
              disabled={disabled}
            />
          </FormField>
          {(advancedStart || takesPolicies(draft.tier)) && (
            <DocumentField
              label="Parameter policies"
              description="Optional. Enter a JSON array of policy objects."
              value={draft.policies}
              errorText={errors.policies}
              onChange={(policies) => onChange('policies', policies)}
              disabled={disabled}
              rows={8}
            />
          )}
        </SpaceBetween>
      </Container>
      {!editing && (
        <TagsField
          ref={tagsRef}
          rows={draft.tags}
          onChange={(tags) => onChange('tags', tags)}
          errors={tagErrors}
          disabled={disabled}
        />
      )}
    </SpaceBetween>
  );
}
