import type { ScanType } from '@aws-sdk/client-ecr';
import Button from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import FormField from '@cloudscape-design/components/form-field';
import Header from '@cloudscape-design/components/header';
import Input from '@cloudscape-design/components/input';
import Select from '@cloudscape-design/components/select';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useRef } from 'react';

import { scanFrequencies } from '../registry-scanning-api';
import { changeScanType, type RuleField, type ScanningDraft } from '../registry-scanning-form';

const SCAN_TYPES: readonly ScanType[] = ['BASIC', 'ENHANCED'];
const TYPE_OPTIONS = SCAN_TYPES.map((type) => ({
  value: type,
  label: type,
  description: `Send ${type} as the registry scan type.`,
}));

export function RegistryScanningFields({
  draft,
  startingType,
  pending,
  onChange,
}: {
  draft: ScanningDraft;
  startingType: ScanType | undefined;
  pending: boolean;
  onChange: (draft: ScanningDraft) => void;
}) {
  const addedId = useRef(0);
  return (
    <SpaceBetween size="l">
      <FormField label="Scan type">
        <Select
          disabled={pending}
          placeholder="Choose a scan type"
          options={TYPE_OPTIONS}
          selectedOption={TYPE_OPTIONS.find(({ value }) => value === draft.scanType) ?? null}
          onChange={({ detail }) => {
            const type = TYPE_OPTIONS.find(({ value }) => value === detail.selectedOption.value)?.value;
            if (type !== undefined) onChange(changeScanType(draft, type, startingType));
          }}
        />
      </FormField>
      {draft.rules.map((rule, index) => (
        <RuleFields
          key={rule.id}
          rule={rule}
          number={index + 1}
          type={draft.scanType}
          pending={pending}
          onChange={(changed) =>
            onChange({ ...draft, rules: draft.rules.map((item) => (item.id === rule.id ? changed : item)) })
          }
          onAddFilter={() => {
            const filters = [...rule.filters, { id: ++addedId.current, value: '' }];
            onChange({
              ...draft,
              rules: draft.rules.map((item) => (item.id === rule.id ? { ...item, filters } : item)),
            });
          }}
          onRemove={() => onChange({ ...draft, rules: draft.rules.filter(({ id }) => id !== rule.id) })}
        />
      ))}
      <div>
        <Button
          disabled={pending || draft.scanType === undefined || draft.rules.length >= 2}
          disabledReason={draft.rules.length >= 2 ? 'You can add up to two scanning rules.' : undefined}
          onClick={() => {
            onChange({
              ...draft,
              rules: [...draft.rules, { id: ++addedId.current, frequency: undefined, filters: [] }],
            });
          }}
        >
          Add rule
        </Button>
      </div>
    </SpaceBetween>
  );
}

function RuleFields({
  rule,
  number,
  type,
  pending,
  onChange,
  onAddFilter,
  onRemove,
}: {
  rule: RuleField;
  number: number;
  type: ScanType | undefined;
  pending: boolean;
  onChange: (rule: RuleField) => void;
  onAddFilter: () => void;
  onRemove: () => void;
}) {
  const frequencies = type === undefined ? [] : scanFrequencies(type);
  const options = frequencies.map((frequency) => ({
    value: frequency,
    label: frequency,
    description: `Send ${frequency} for this rule.`,
  }));
  const prompt = type === undefined ? 'Choose a scan type first' : `Choose a scan frequency for ${type}`;
  return (
    <Container
      header={
        <Header
          variant="h3"
          actions={
            <Button disabled={pending} ariaLabel={`Remove rule ${number}`} onClick={onRemove}>
              Remove rule
            </Button>
          }
        >
          Rule {number}
        </Header>
      }
    >
      <SpaceBetween size="m">
        <FormField label="Scan frequency">
          <Select
            ariaLabel={`Scan frequency for rule ${number}`}
            disabled={pending || type === undefined}
            placeholder={prompt}
            options={options}
            selectedOption={options.find(({ value }) => value === rule.frequency) ?? null}
            onChange={({ detail }) => {
              onChange({ ...rule, frequency: frequencies.find((value) => value === detail.selectedOption.value) });
            }}
          />
        </FormField>
        {rule.filters.map((filter, index) => (
          <FormField
            key={filter.id}
            label="Repository filter"
            secondaryControl={
              <Button
                disabled={pending}
                ariaLabel={`Remove filter ${index + 1} from rule ${number}`}
                onClick={() => onChange({ ...rule, filters: rule.filters.filter(({ id }) => id !== filter.id) })}
              >
                Remove filter
              </Button>
            }
          >
            <Input
              ariaLabel={`Repository filter ${index + 1} for rule ${number}`}
              value={filter.value}
              disabled={pending}
              spellcheck={false}
              onChange={({ detail }) =>
                onChange({
                  ...rule,
                  filters: rule.filters.map((item) =>
                    item.id === filter.id ? { ...item, value: detail.value } : item,
                  ),
                })
              }
            />
          </FormField>
        ))}
        <div>
          <Button disabled={pending} ariaLabel={`Add filter to rule ${number}`} onClick={onAddFilter}>
            Add filter
          </Button>
        </div>
      </SpaceBetween>
    </Container>
  );
}
