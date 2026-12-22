import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import ColumnLayout from '@cloudscape-design/components/column-layout';
import Container from '@cloudscape-design/components/container';
import FormField from '@cloudscape-design/components/form-field';
import Header from '@cloudscape-design/components/header';
import Input from '@cloudscape-design/components/input';
import SpaceBetween from '@cloudscape-design/components/space-between';

import type { AreaConnection } from '../../../components/emulator-line';
import { isRegistryId, type DestinationRow, type ReplicationRuleRow } from '../registry-replication-form';
import { ReplicationRegion } from './registry-replication-region';

interface DestinationFieldsProps {
  connection: AreaConnection;
  destination: DestinationRow;
  startingRegion: string | undefined;
  name: string;
  disabled: boolean;
  onChange: (destination: DestinationRow) => void;
  onRemove: () => void;
}

function DestinationFields({
  connection,
  destination,
  startingRegion,
  name,
  disabled,
  onChange,
  onRemove,
}: DestinationFieldsProps) {
  return (
    <div role="group" aria-label={name}>
      <SpaceBetween size="xs">
        <Box fontWeight="bold">{name}</Box>
        <ColumnLayout columns={2}>
          <ReplicationRegion
            connection={connection}
            start={startingRegion}
            region={destination.region}
            disabled={disabled}
            onChange={(region) => onChange({ ...destination, region })}
          />
          <FormField
            label="Registry ID"
            constraintText="Enter 12 digits."
            errorText={
              destination.registryId !== '' && !isRegistryId(destination.registryId)
                ? 'Registry ID must contain 12 digits.'
                : undefined
            }
          >
            <Input
              value={destination.registryId}
              disabled={disabled}
              inputMode="numeric"
              onChange={({ detail }) => onChange({ ...destination, registryId: detail.value })}
            />
          </FormField>
        </ColumnLayout>
        <Button ariaLabel={`Remove ${name.toLowerCase()}`} disabled={disabled} onClick={onRemove}>
          Remove destination
        </Button>
      </SpaceBetween>
    </div>
  );
}

interface RuleFieldsProps {
  connection: AreaConnection;
  rule: ReplicationRuleRow;
  start: ReplicationRuleRow | undefined;
  position: number;
  disabled: boolean;
  nextKey: () => string;
  onChange: (rule: ReplicationRuleRow) => void;
  onRemove: () => void;
}

function RuleFields({ connection, rule, start, position, disabled, nextKey, onChange, onRemove }: RuleFieldsProps) {
  return (
    <Container
      header={
        <Header
          variant="h3"
          actions={
            <Button ariaLabel={`Remove rule ${position}`} disabled={disabled} onClick={onRemove}>
              Remove rule
            </Button>
          }
        >
          Rule {position}
        </Header>
      }
    >
      <SpaceBetween size="l">
        <SpaceBetween size="s">
          {rule.destinations.length === 0 && <Box color="text-body-secondary">No destinations</Box>}
          {rule.destinations.map((destination, index) => (
            <DestinationFields
              key={destination.key}
              connection={connection}
              destination={destination}
              startingRegion={start?.destinations.find(({ key }) => key === destination.key)?.region}
              name={`Destination ${index + 1} in rule ${position}`}
              disabled={disabled}
              onChange={(edited) =>
                onChange({
                  ...rule,
                  destinations: rule.destinations.map((row) => (row.key === destination.key ? edited : row)),
                })
              }
              onRemove={() =>
                onChange({ ...rule, destinations: rule.destinations.filter(({ key }) => key !== destination.key) })
              }
            />
          ))}
          <div>
            <Button
              ariaLabel={`Add destination to rule ${position}`}
              disabled={disabled}
              onClick={() =>
                onChange({
                  ...rule,
                  destinations: [...rule.destinations, { key: nextKey(), region: '', registryId: '' }],
                })
              }
            >
              Add destination
            </Button>
          </div>
        </SpaceBetween>
        <SpaceBetween size="s">
          {rule.prefixes.length === 0 && <Box color="text-body-secondary">No repository filters</Box>}
          {rule.prefixes.map((row, index) => (
            <div key={row.key} role="group" aria-label={`Filter ${index + 1} in rule ${position}`}>
              <SpaceBetween size="xs">
                <FormField
                  label="Repository prefix"
                  errorText={row.prefix === '' ? 'Enter a repository prefix.' : undefined}
                >
                  <Input
                    value={row.prefix}
                    disabled={disabled}
                    onChange={({ detail }) =>
                      onChange({
                        ...rule,
                        prefixes: rule.prefixes.map((filter) =>
                          filter.key === row.key ? { ...filter, prefix: detail.value } : filter,
                        ),
                      })
                    }
                  />
                </FormField>
                <Button
                  ariaLabel={`Remove filter ${index + 1} in rule ${position}`}
                  disabled={disabled}
                  onClick={() => onChange({ ...rule, prefixes: rule.prefixes.filter(({ key }) => key !== row.key) })}
                >
                  Remove filter
                </Button>
              </SpaceBetween>
            </div>
          ))}
          <div>
            <Button
              ariaLabel={`Add filter to rule ${position}`}
              disabled={disabled}
              onClick={() => onChange({ ...rule, prefixes: [...rule.prefixes, { key: nextKey(), prefix: '' }] })}
            >
              Add filter
            </Button>
          </div>
        </SpaceBetween>
      </SpaceBetween>
    </Container>
  );
}

interface ReplicationFieldsProps {
  connection: AreaConnection;
  draft: ReplicationRuleRow[];
  start: ReplicationRuleRow[];
  disabled: boolean;
  nextKey: () => string;
  onChange: (rules: ReplicationRuleRow[]) => void;
}

export function ReplicationFields({ connection, draft, start, disabled, nextKey, onChange }: ReplicationFieldsProps) {
  return (
    <SpaceBetween size="m">
      {draft.length === 0 && <Box color="text-body-secondary">No replication rules</Box>}
      {draft.map((rule, index) => (
        <RuleFields
          key={rule.key}
          connection={connection}
          rule={rule}
          start={start.find(({ key }) => key === rule.key)}
          position={index + 1}
          disabled={disabled}
          nextKey={nextKey}
          onChange={(edited) => onChange(draft.map((row) => (row.key === rule.key ? edited : row)))}
          onRemove={() => onChange(draft.filter(({ key }) => key !== rule.key))}
        />
      ))}
      <div>
        <Button
          disabled={disabled}
          onClick={() => onChange([...draft, { key: nextKey(), destinations: [], prefixes: [] }])}
        >
          Add rule
        </Button>
      </div>
    </SpaceBetween>
  );
}
