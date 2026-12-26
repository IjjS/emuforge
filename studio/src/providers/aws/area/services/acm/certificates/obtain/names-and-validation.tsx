import AttributeEditor from '@cloudscape-design/components/attribute-editor';
import Container from '@cloudscape-design/components/container';
import FormField from '@cloudscape-design/components/form-field';
import Header from '@cloudscape-design/components/header';
import Input from '@cloudscape-design/components/input';
import Select from '@cloudscape-design/components/select';
import SpaceBetween from '@cloudscape-design/components/space-between';

import { ValueText } from '../../../../components/value-text';
import { FixedChoice } from './fixed-choice';
import {
  requestedNames,
  validationState,
  type RequestDraft,
  type ValidationRowDraft,
  type ValidationState,
} from './request-draft';

export interface RequestSectionProps {
  draft: RequestDraft;
  /** The form was submitted once, so missing values are shown. */
  tried: boolean;
  onChange: (changes: Partial<RequestDraft>) => void;
}

export function DomainNames({
  draft,
  error,
  onChange,
}: Omit<RequestSectionProps, 'tried'> & { error: string | undefined }) {
  const { alternatives } = draft;
  return (
    <Container header={<Header variant="h2">Domain names</Header>}>
      <SpaceBetween size="l">
        <FormField
          label="Domain name"
          description="Start with *. for a wildcard name, such as *.example.com."
          constraintText={error === undefined ? 'Enter the primary domain name.' : undefined}
          errorText={error}
        >
          <Input
            value={draft.primary}
            autoComplete={false}
            spellcheck={false}
            ariaRequired
            onChange={({ detail }) => onChange({ primary: detail.value })}
          />
        </FormField>
        <FormField label="Additional names - optional" description="Blank rows are left out of the request." stretch>
          <AttributeEditor
            items={alternatives}
            addButtonText="Add name"
            removeButtonText="Remove"
            removeButtonAriaLabel={(row) => `Remove additional name ${String(alternatives.indexOf(row) + 1)}`}
            onAddButtonClick={() =>
              onChange({ alternatives: [...alternatives, { id: crypto.randomUUID(), text: '' }] })
            }
            onRemoveButtonClick={({ detail }) =>
              onChange({ alternatives: alternatives.filter((_, index) => index !== detail.itemIndex) })
            }
            definition={[
              {
                label: 'Additional name',
                control: (row, index) => (
                  <Input
                    ariaLabel={`Additional name ${String(index + 1)}`}
                    value={row.text}
                    autoComplete={false}
                    spellcheck={false}
                    onChange={({ detail }) =>
                      onChange({
                        alternatives: alternatives.map((each) =>
                          each.id === row.id ? { ...each, text: detail.value } : each,
                        ),
                      })
                    }
                  />
                ),
              },
            ]}
          />
        </FormField>
      </SpaceBetween>
    </Container>
  );
}

function NameSelect({
  draft,
  state,
  number,
  onSelect,
}: {
  draft: RequestDraft;
  state: ValidationState;
  number: number;
  onSelect: (nameId: string) => void;
}) {
  const names = requestedNames(draft);
  const options = names.map(({ name, primary }) => ({
    value: name,
    label: name,
    description: primary ? 'The primary domain name' : 'An additional name',
  }));
  return (
    <Select
      ariaLabel={`Domain name to validate ${String(number)}`}
      placeholder="Choose a domain name"
      empty="Enter a domain name first."
      options={options}
      selectedOption={options.find(({ value }) => value === state.name) ?? null}
      onChange={({ detail }) => {
        const chosen = names.find(({ name }) => name === detail.selectedOption.value);
        if (chosen !== undefined) onSelect(chosen.id);
      }}
    />
  );
}

function DestinationSelect({
  state: { name, destinations, destination },
  number,
  onSelect,
}: {
  state: ValidationState;
  number: number;
  onSelect: (destination: string) => void;
}) {
  const options = destinations.map((each, index) => ({
    value: each,
    label: each,
    description: index > 0 ? `A parent domain of ${name}` : each === name ? 'The name itself' : `${name} without *.`,
  }));
  return (
    <Select
      ariaLabel={`Validation domain ${String(number)}`}
      placeholder={name === '' ? 'Choose a domain name first' : 'Choose a validation domain'}
      empty="No validation domains to choose from."
      disabled={name === ''}
      options={options}
      selectedOption={options.find(({ value }) => value === destination) ?? null}
      onChange={({ detail }) => {
        if (detail.selectedOption.value !== undefined) onSelect(detail.selectedOption.value);
      }}
    />
  );
}

export function Validation({ draft, tried, onChange }: RequestSectionProps) {
  const { validations } = draft;
  const states = validations.map((row) => validationState(draft, row, tried));
  const changeRow = (at: number, changes: Partial<ValidationRowDraft>) =>
    onChange({ validations: validations.map((row, index) => (index === at ? { ...row, ...changes } : row)) });

  return (
    <Container header={<Header variant="h2">Validation</Header>}>
      <SpaceBetween size="l">
        <FixedChoice
          label="Validation method"
          member="the validation method"
          values={['EMAIL', 'DNS', 'HTTP']}
          value={draft.validationMethod}
          onChange={(validationMethod) => onChange({ validationMethod })}
        />
        <FormField
          label="Validation domains - optional"
          description="Send a validation domain for a requested name: the name without its wildcard, or one of its parent domains."
          stretch
        >
          <AttributeEditor
            items={validations}
            addButtonText="Add validation domain"
            removeButtonText="Remove"
            removeButtonAriaLabel={(row) => `Remove validation domain ${String(validations.indexOf(row) + 1)}`}
            onAddButtonClick={() => onChange({ validations: [...validations, { nameId: undefined, destination: '' }] })}
            onRemoveButtonClick={({ detail }) =>
              onChange({ validations: validations.filter((_, index) => index !== detail.itemIndex) })
            }
            definition={[
              {
                label: 'Domain name',
                errorText: (_, index) => states[index]?.nameError,
                control: (_, index) => {
                  const state = states[index];
                  return (
                    state && (
                      <NameSelect
                        draft={draft}
                        state={state}
                        number={index + 1}
                        onSelect={(nameId) => changeRow(index, { nameId })}
                      />
                    )
                  );
                },
              },
              {
                label: 'Validation domain',
                errorText: (_, index) => states[index]?.destinationError,
                constraintText: (_, index) => {
                  const state = states[index];
                  // The closed selects cut long names, so both stand here in full.
                  return state?.destination ? (
                    <>
                      Send <ValueText kind="name" value={state.destination} /> as the validation domain for{' '}
                      <ValueText kind="name" value={state.name} />.
                    </>
                  ) : undefined;
                },
                control: (_, index) => {
                  const state = states[index];
                  return (
                    state && (
                      <DestinationSelect
                        state={state}
                        number={index + 1}
                        onSelect={(destination) => changeRow(index, { destination })}
                      />
                    )
                  );
                },
              },
            ]}
          />
        </FormField>
      </SpaceBetween>
    </Container>
  );
}
