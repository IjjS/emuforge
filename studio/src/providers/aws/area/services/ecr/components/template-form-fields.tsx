import AttributeEditor from '@cloudscape-design/components/attribute-editor';
import Box from '@cloudscape-design/components/box';
import Checkbox from '@cloudscape-design/components/checkbox';
import Container from '@cloudscape-design/components/container';
import FormField from '@cloudscape-design/components/form-field';
import Header from '@cloudscape-design/components/header';
import Input from '@cloudscape-design/components/input';
import RadioGroup from '@cloudscape-design/components/radio-group';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Textarea from '@cloudscape-design/components/textarea';

import type { AreaConnection } from '../../../components/emulator-line';
import { TagsField } from '../../../components/tags-field';
import { ValueText } from '../../../components/value-text';
import {
  APPLICATIONS,
  DESCRIPTION_RULE,
  EDIT_FILTER_RULE,
  ENCRYPTION_TYPES,
  FILTER_LIMIT,
  FILTER_RULE,
  LIFECYCLE_POLICY_RULE,
  MUTABILITY_MODES,
  PREFIX_RULE,
  REPOSITORY_POLICY_RULE,
  TAG_LIMIT,
  hasExclusions,
  withTemplateEncryption,
  type TemplateFormErrors,
  type TemplateFormValue,
} from '../template-form';
import { TemplateKeyField, TemplateRoleField } from './template-form-choices';

const APPLICATION_GUIDANCE = 'Leave all choices clear to send an empty list.';
const TAG_LIMIT_GUIDANCE = 'You can add up to 50 tags.';
const TAG_KEY_GUIDANCE =
  'Use unique, nonempty keys of up to 128 characters without the aws: prefix. Values can have up to 256 characters.';

type TemplateFormFieldsProps = {
  connection: AreaConnection;
  value: TemplateFormValue;
  start: TemplateFormValue;
  onChange: (value: TemplateFormValue) => void;
  errors: TemplateFormErrors | undefined;
  edit: boolean;
  pending: boolean;
};

export function TemplateFormFields({
  connection,
  value,
  start,
  onChange,
  errors,
  edit,
  pending,
}: TemplateFormFieldsProps) {
  const choiceProps = { connection, value, start, onChange, disabled: pending };
  const filtersNeedExclusionMode = !edit && !hasExclusions(value.imageTagMutability);
  const filtersDisabled = pending || filtersNeedExclusionMode;
  const repeatedApplications = edit && new Set(start.appliedFor).size !== start.appliedFor.length;
  const filterRows = value.filters.map((filter, index) => ({ filter, index }));

  return (
    <SpaceBetween size="l">
      <Container header={<Header variant="h2">Template settings</Header>}>
        <SpaceBetween size="l">
          <FormField label="Prefix" constraintText={edit ? undefined : PREFIX_RULE} errorText={errors?.prefix}>
            {edit ? (
              <ValueText kind="address" value={value.prefix} />
            ) : (
              <Input
                value={value.prefix}
                disabled={pending}
                autoComplete={false}
                spellcheck={false}
                onChange={({ detail }) => onChange({ ...value, prefix: detail.value })}
              />
            )}
          </FormField>
          <FormField label="Description" constraintText={DESCRIPTION_RULE} errorText={errors?.description}>
            <Input
              value={value.description}
              disabled={pending}
              onChange={({ detail }) => onChange({ ...value, description: detail.value })}
            />
          </FormField>
          <FormField label="Applied for" stretch constraintText={APPLICATION_GUIDANCE}>
            <SpaceBetween size="xs">
              {APPLICATIONS.map((application) => (
                <Checkbox
                  key={application}
                  checked={value.appliedFor.includes(application)}
                  description={`Include ${application} in Applied for.`}
                  disabled={pending}
                  onChange={({ detail }) =>
                    onChange({
                      ...value,
                      appliedFor: detail.checked
                        ? [...value.appliedFor, application]
                        : value.appliedFor.filter((item) => item !== application),
                    })
                  }
                >
                  {application}
                </Checkbox>
              ))}
              {repeatedApplications && (
                <Box color="text-body-secondary">
                  Stored applications: <ValueText kind="text" value={start.appliedFor.join(', ')} />
                </Box>
              )}
            </SpaceBetween>
          </FormField>
          <TemplateRoleField {...choiceProps} />
        </SpaceBetween>
      </Container>
      <Container header={<Header variant="h2">Image tags and encryption</Header>}>
        <SpaceBetween size="l">
          <FormField label="Image tag mutability">
            <RadioGroup
              value={value.imageTagMutability}
              items={MUTABILITY_MODES.map((mode) => ({
                value: mode,
                label: mode,
                description: `Set image tag mutability to ${mode}.`,
                disabled: pending,
              }))}
              onChange={({ detail }) => {
                const mode = MUTABILITY_MODES.find((item) => item === detail.value);
                if (mode !== undefined) onChange({ ...value, imageTagMutability: mode });
              }}
            />
          </FormField>
          <div data-template-filter-list-error={errors?.filterList === undefined ? undefined : ''}>
            <FormField
              label="Exclusion filters"
              stretch
              errorText={errors?.filterList}
              constraintText={
                <SpaceBetween size="xxs">
                  <div>{FILTER_RULE}</div>
                  {filtersNeedExclusionMode && (
                    <div>Choose MUTABLE_WITH_EXCLUSION or IMMUTABLE_WITH_EXCLUSION first.</div>
                  )}
                  {edit && <div>{EDIT_FILTER_RULE}</div>}
                </SpaceBetween>
              }
            >
              <AttributeEditor
                items={filterRows}
                addButtonText="Add filter"
                removeButtonText="Remove filter"
                removeButtonAriaLabel={({ index }) => `Remove filter ${String(index + 1)}`}
                disableAddButton={filtersDisabled || filterRows.length >= FILTER_LIMIT}
                isItemRemovable={() => !filtersDisabled}
                onAddButtonClick={() => onChange({ ...value, filters: [...value.filters, ''] })}
                onRemoveButtonClick={({ detail }) =>
                  onChange({
                    ...value,
                    filters: value.filters.filter((_, index) => index !== detail.itemIndex),
                  })
                }
                definition={[
                  {
                    label: 'Filter',
                    errorText: ({ index }) => (filtersDisabled ? undefined : errors?.filters?.[index]),
                    control: ({ filter, index }) => (
                      <Input
                        value={filter}
                        disabled={filtersDisabled}
                        autoComplete={false}
                        spellcheck={false}
                        onChange={({ detail }) =>
                          onChange({
                            ...value,
                            filters: value.filters.map((item, at) => (at === index ? detail.value : item)),
                          })
                        }
                      />
                    ),
                  },
                  { label: 'Filter type', control: () => <ValueText kind="fixed" value="WILDCARD" /> },
                ]}
              />
            </FormField>
          </div>
          <FormField label="Encryption">
            <RadioGroup
              value={value.encryptionType}
              items={ENCRYPTION_TYPES.map((type) => ({
                value: type,
                label: type,
                description:
                  type === 'AES256' ? 'Use AES256 without a key selection.' : 'Use KMS with an optional key ARN.',
                disabled: pending,
              }))}
              onChange={({ detail }) => {
                const type = ENCRYPTION_TYPES.find((item) => item === detail.value);
                if (type !== undefined) onChange(withTemplateEncryption(value, start, type));
              }}
            />
          </FormField>
          <TemplateKeyField {...choiceProps} />
        </SpaceBetween>
      </Container>
      <FormField
        stretch
        errorText={errors?.tagList}
        constraintText={
          <>
            {TAG_LIMIT_GUIDANCE} {TAG_KEY_GUIDANCE}
          </>
        }
      >
        <TagsField
          header="Resource tags"
          numberRemoveButtons
          rows={value.tags}
          disabled={pending}
          maxRows={TAG_LIMIT}
          errors={errors?.tags?.errors}
          valueErrors={errors?.tags?.valueErrors}
          onChange={(tags) => onChange({ ...value, tags })}
        />
      </FormField>
      <Container header={<Header variant="h2">Policies</Header>}>
        <SpaceBetween size="l">
          <FormField
            label="Repository policy"
            constraintText={REPOSITORY_POLICY_RULE}
            errorText={errors?.repositoryPolicy}
            stretch
          >
            <Textarea
              value={value.repositoryPolicy}
              disabled={pending}
              rows={4}
              spellcheck={false}
              onChange={({ detail }) => onChange({ ...value, repositoryPolicy: detail.value })}
            />
          </FormField>
          <FormField
            label="Lifecycle policy"
            constraintText={LIFECYCLE_POLICY_RULE}
            errorText={errors?.lifecyclePolicy}
            stretch
          >
            <Textarea
              value={value.lifecyclePolicy}
              disabled={pending}
              rows={4}
              spellcheck={false}
              onChange={({ detail }) => onChange({ ...value, lifecyclePolicy: detail.value })}
            />
          </FormField>
        </SpaceBetween>
      </Container>
    </SpaceBetween>
  );
}
