import AttributeEditor from '@cloudscape-design/components/attribute-editor';
import Container from '@cloudscape-design/components/container';
import FormField from '@cloudscape-design/components/form-field';
import Header from '@cloudscape-design/components/header';
import Input, { type InputProps } from '@cloudscape-design/components/input';
import RadioGroup from '@cloudscape-design/components/radio-group';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Toggle from '@cloudscape-design/components/toggle';
import type { ImageTagMutability } from '@aws-sdk/client-ecr';
import { useImperativeHandle, useRef, type ReactNode, type Ref } from 'react';

import { TagsField, type TagsFieldRef } from '../../../components/tags-field';
import type { TagRowsCheck } from '../../../lib/tag-rows';
import { tagMutabilityText } from '../format';
import {
  addExclusionFilter,
  FILTER_RULE,
  hasExclusions,
  MAX_EXCLUSION_FILTERS,
  MAX_RESOURCE_TAGS,
  withMutability,
  type RepositorySettings,
} from '../repository-form';

const MUTABILITY_DESCRIPTIONS: Record<ImageTagMutability, string> = {
  MUTABLE: 'A push to a tag that an image already has moves the tag to the new image.',
  IMMUTABLE: 'A push to a tag that an image already has is refused.',
  MUTABLE_WITH_EXCLUSION: 'Tags can be moved, except the tags that match an exclusion filter.',
  IMMUTABLE_WITH_EXCLUSION: 'Tags cannot be moved, except the tags that match an exclusion filter.',
};
const MUTABILITY_ITEMS = Object.entries(MUTABILITY_DESCRIPTIONS).map(([value, description]) => ({
  value,
  label: tagMutabilityText(value),
  description,
}));

export interface RepositoryFormFieldsRef extends TagsFieldRef {
  focusFilter: (index: number) => void;
}

interface RepositoryFormFieldsProps {
  settings: RepositorySettings;
  onChange: (settings: RepositorySettings) => void;
  disabled?: boolean;
  filterErrors?: readonly (string | undefined)[] | undefined;
  tagCheck?: TagRowsCheck | undefined;
  beforeResourceTags?: ReactNode;
  ref?: Ref<RepositoryFormFieldsRef>;
}

export function RepositoryFormFields({
  settings,
  onChange,
  disabled = false,
  filterErrors,
  tagCheck,
  beforeResourceTags,
  ref,
}: RepositoryFormFieldsProps) {
  const filterInputs = useRef(new Map<number, InputProps.Ref>());
  const pendingFilterFocus = useRef<number | null>(null);
  const tagsRef = useRef<TagsFieldRef>(null);
  useImperativeHandle(
    ref,
    () => ({
      focusFilter: (index) => filterInputs.current.get(index)?.focus(),
      focusKey: (index) => tagsRef.current?.focusKey(index),
      focusValue: (index) => tagsRef.current?.focusValue(index),
    }),
    [],
  );

  const atFilterLimit = settings.filters.length >= MAX_EXCLUSION_FILTERS;

  function handleAddFilter() {
    const filters = addExclusionFilter(settings.filters);
    if (filters !== settings.filters) pendingFilterFocus.current = settings.filters.length;
    onChange({ ...settings, filters });
  }

  return (
    <SpaceBetween size="l">
      <Container header={<Header variant="h2">Image tags</Header>}>
        <SpaceBetween size="l">
          <FormField label="Tag mutability">
            <RadioGroup
              value={settings.mutability}
              items={MUTABILITY_ITEMS.map((item) => ({ ...item, disabled }))}
              onChange={({ detail }) => onChange(withMutability(settings, detail.value as ImageTagMutability))}
            />
          </FormField>
          {hasExclusions(settings.mutability) && (
            <FormField label="Exclusion filters" constraintText={FILTER_RULE}>
              <AttributeEditor
                items={settings.filters}
                empty="No exclusion filters"
                addButtonText="Add exclusion filter"
                removeButtonText="Remove"
                disableAddButton={disabled || atFilterLimit}
                additionalInfo={atFilterLimit ? 'You can add up to five exclusion filters.' : undefined}
                isItemRemovable={() => !disabled}
                onAddButtonClick={handleAddFilter}
                onRemoveButtonClick={({ detail }) =>
                  onChange({ ...settings, filters: settings.filters.filter((_, index) => index !== detail.itemIndex) })
                }
                definition={[
                  {
                    label: 'Exclusion filter',
                    errorText: (_, index) => filterErrors?.[index],
                    control: (filter, index) => (
                      <Input
                        ref={(input) => {
                          if (input === null) {
                            filterInputs.current.delete(index);
                            return;
                          }
                          filterInputs.current.set(index, input);
                          if (pendingFilterFocus.current === index) {
                            pendingFilterFocus.current = null;
                            input.focus();
                          }
                        }}
                        value={filter}
                        disabled={disabled}
                        invalid={filterErrors?.[index] !== undefined}
                        onChange={({ detail }) =>
                          onChange({
                            ...settings,
                            filters: settings.filters.map((value, row) => (row === index ? detail.value : value)),
                          })
                        }
                      />
                    ),
                  },
                ]}
              />
            </FormField>
          )}
        </SpaceBetween>
      </Container>
      <Container header={<Header variant="h2">Scanning</Header>}>
        <Toggle
          checked={settings.scanOnPush}
          disabled={disabled}
          description="The emulator stores this setting and reports it with the repository."
          onChange={({ detail }) => onChange({ ...settings, scanOnPush: detail.checked })}
        >
          Scan on push
        </Toggle>
      </Container>
      {beforeResourceTags}
      <TagsField
        ref={tagsRef}
        header="Resource tags"
        addButtonText="Add resource tag"
        rows={settings.tags}
        onChange={(tags) => onChange({ ...settings, tags })}
        errors={tagCheck?.errors}
        valueErrors={tagCheck?.valueErrors}
        disabled={disabled}
        maxRows={MAX_RESOURCE_TAGS}
        maxRowsReason="You can add up to 50 resource tags."
      />
    </SpaceBetween>
  );
}
