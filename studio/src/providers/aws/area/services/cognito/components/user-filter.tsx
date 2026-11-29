import Button from '@cloudscape-design/components/button';
import FormField from '@cloudscape-design/components/form-field';
import Input from '@cloudscape-design/components/input';
import Select, { type SelectProps } from '@cloudscape-design/components/select';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useState, type FormEvent } from 'react';

import { type FilterAttribute, type UserFilter } from '../user-filter';

// S5's filter (issue 134, requirement S5): an attribute chosen from the ten the API searches, and a text, or for status
// and enabled a choice of the values. "Search" gives the attribute and the value, "Clear" gives none.

type AttributeOption = SelectProps.Option & { value: FilterAttribute };

const ATTRIBUTES: readonly AttributeOption[] = [
  { value: 'username', label: 'Username' },
  { value: 'email', label: 'Email' },
  { value: 'phone_number', label: 'Phone number' },
  { value: 'name', label: 'Name' },
  { value: 'given_name', label: 'Given name' },
  { value: 'family_name', label: 'Family name' },
  { value: 'preferred_username', label: 'Preferred username' },
  { value: 'sub', label: 'Sub' },
  { value: 'status', label: 'Status' },
  { value: 'enabled', label: 'Enabled' },
];

/** The values of a status, as the API names them. */
const STATUS_OPTIONS: readonly SelectProps.Option[] = [
  { value: 'UNCONFIRMED', label: 'Unconfirmed' },
  { value: 'CONFIRMED', label: 'Confirmed' },
  { value: 'FORCE_CHANGE_PASSWORD', label: 'Force change password' },
  { value: 'RESET_REQUIRED', label: 'Reset required' },
];

const ENABLED_OPTIONS: readonly SelectProps.Option[] = [
  { value: 'Enabled', label: 'Enabled' },
  { value: 'Disabled', label: 'Disabled' },
];

interface UserFilterProps {
  disabled?: boolean;
  onSearch: (filter: UserFilter) => void;
  onClear: () => void;
}

export function UserFilterBar({ disabled = false, onSearch, onClear }: UserFilterProps) {
  const [attribute, setAttribute] = useState<FilterAttribute>('username');
  const [value, setValue] = useState('');
  const choices = attribute === 'status' ? STATUS_OPTIONS : attribute === 'enabled' ? ENABLED_OPTIONS : undefined;
  const label = ATTRIBUTES.find((option) => option.value === attribute)?.label ?? attribute;

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    onSearch({ attribute, value });
  };

  return (
    <form onSubmit={handleSubmit} noValidate>
      <SpaceBetween size="s" direction="horizontal" alignItems="end">
        <FormField label="Find users by">
          <Select
            selectedOption={ATTRIBUTES.find((option) => option.value === attribute) ?? null}
            options={ATTRIBUTES}
            disabled={disabled}
            onChange={({ detail }) => {
              setAttribute(detail.selectedOption.value as FilterAttribute);
              setValue('');
            }}
          />
        </FormField>
        <FormField
          label={choices === undefined ? 'Text' : 'Value'}
          description={
            choices === undefined
              ? `Finds users whose ${label.toLowerCase()} begins with the text. Upper and lower case are different.`
              : undefined
          }
        >
          {choices === undefined ? (
            <Input
              value={value}
              disabled={disabled}
              autoComplete={false}
              spellcheck={false}
              onChange={({ detail }) => setValue(detail.value)}
            />
          ) : (
            <Select
              selectedOption={choices.find((option) => option.value === value) ?? null}
              options={choices}
              placeholder="Choose a value"
              disabled={disabled}
              onChange={({ detail }) => setValue(detail.selectedOption.value ?? '')}
            />
          )}
        </FormField>
        <SpaceBetween size="xs" direction="horizontal">
          <Button variant="primary" formAction="submit" disabled={disabled}>
            Search
          </Button>
          <Button
            formAction="none"
            disabled={disabled}
            onClick={() => {
              setValue('');
              onClear();
            }}
          >
            Clear
          </Button>
        </SpaceBetween>
      </SpaceBetween>
    </form>
  );
}
