import { ProcessorParameterName } from '@aws-sdk/client-firehose';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import FormField from '@cloudscape-design/components/form-field';
import Grid from '@cloudscape-design/components/grid';
import Header from '@cloudscape-design/components/header';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useEffect, useRef } from 'react';

import { optional } from '../../../../components/choice-select';
import { processorFunctionChoices } from '../../choices/common/sources';
import { partOf, type Change, type GroupProps } from './contract';
import { BooleanField, FixedField, TextField } from './controls';
import { useFields } from './fields-context';
import { HeldField, RoleField } from './held-field';
import { PARAMETER_NAMES, PROCESSOR_TYPES } from './options';
import {
  movedUp,
  namesResource,
  newParameter,
  newProcessor,
  valueGuidance,
  withName,
  withType,
  type ParameterDraft,
  type ProcessingDraft,
  type ProcessorDraft,
} from './processing';

/** The change of one row, found by its identity: the rows before it may have changed since. */
function rowOf<Row extends { id: string }>(onChange: Change<readonly Row[]>, id: string): Change<Row> {
  return (update) => onChange((rows) => rows.map((row) => (row.id === id ? update(row) : row)));
}

/** Moves the focus to a path once the change that was just made is on the page. */
function useFocusAfterChange(rows: unknown) {
  const { focus } = useFields();
  const target = useRef<string>(undefined);
  useEffect(() => {
    if (target.current !== undefined) focus(target.current);
    target.current = undefined;
  }, [rows, focus]);
  return (path: string) => {
    target.current = path;
  };
}

function ValueField({ path, row, onChange }: { path: string; row: ParameterDraft; onChange: Change<ParameterDraft> }) {
  const { connection } = useFields();
  const { ParameterName, ParameterValue, start } = row;
  const handleChange = (value: string | undefined) =>
    onChange((latest) => ({ ...latest, ParameterValue: value ?? '' }));
  if (!namesResource(ParameterName)) {
    return (
      <TextField
        path={path}
        label="Value"
        constraint={valueGuidance(ParameterName)}
        value={ParameterValue}
        onChange={handleChange}
      />
    );
  }
  const choice = {
    path,
    start: start?.ParameterName === ParameterName ? start.ParameterValue : undefined,
    value: ParameterValue === '' ? undefined : ParameterValue,
    onChange: handleChange,
  };
  return ParameterName === ProcessorParameterName.ROLE_ARN ? (
    <RoleField {...choice} />
  ) : (
    <HeldField
      {...choice}
      label="Lambda function"
      things="functions"
      source={processorFunctionChoices(connection.engineOrigin)}
    />
  );
}

function ProcessorFields({
  path,
  name,
  draft,
  onChange,
}: Omit<GroupProps<ProcessorDraft>, 'start'> & { name: string }) {
  const { errors, pending, bind } = useFields();
  const focusNext = useFocusAfterChange(draft.Parameters);
  const parameters = `${path}.Parameters`;
  const handleRows = partOf(onChange, 'Parameters');
  return (
    <SpaceBetween size="m">
      <FixedField
        path={`${path}.Type`}
        label="Processor type"
        options={PROCESSOR_TYPES}
        start={draft.start?.Type}
        value={draft.Type}
        required
        onChange={(type) => onChange((latest) => withType(latest, type))}
      />
      {draft.Parameters.map((row, index) => {
        const rowPath = `${parameters}.${String(index)}`;
        const rowName = `parameter ${String(index + 1)} of ${name.toLowerCase()}`;
        const change = rowOf(handleRows, row.id);
        return (
          <div key={row.id} role="group" aria-label={`Parameter ${String(index + 1)} of ${name.toLowerCase()}`}>
            <Grid
              gridDefinition={[
                { colspan: { default: 12, s: 5 } },
                { colspan: { default: 12, s: 5 } },
                { colspan: { default: 12, s: 2 } },
              ]}
            >
              <FixedField
                path={`${rowPath}.ParameterName`}
                label="Parameter"
                options={PARAMETER_NAMES}
                start={row.start?.ParameterName}
                value={row.ParameterName}
                required
                onChange={(next) => change((latest) => withName(latest, next))}
              />
              <ValueField path={`${rowPath}.ParameterValue`} row={row} onChange={change} />
              <Button
                formAction="none"
                disabled={pending}
                ariaLabel={`Remove ${rowName}`}
                onClick={() => {
                  focusNext(parameters);
                  handleRows((rows) => rows.filter(({ id }) => id !== row.id));
                }}
              >
                Remove
              </Button>
            </Grid>
          </div>
        );
      })}
      <FormField {...optional({ errorText: errors[parameters] })}>
        <Button
          ref={bind(parameters)}
          formAction="none"
          iconName="add-plus"
          disabled={pending}
          ariaLabel={`Add a parameter to ${name.toLowerCase()}`}
          onClick={() => {
            focusNext(`${parameters}.${String(draft.Parameters.length)}.ParameterName`);
            const row = newParameter();
            handleRows((rows) => [...rows, row]);
          }}
        >
          Add parameter
        </Button>
      </FormField>
    </SpaceBetween>
  );
}

/** The processors in the order the stream applies them. */
export function ProcessingFields({ path, start, draft, onChange }: GroupProps<ProcessingDraft>) {
  const { pending, bind } = useFields();
  const focusNext = useFocusAfterChange(draft.Processors);
  const list = `${path}.Processors`;
  const handleProcessors = partOf(onChange, 'Processors');
  return (
    <SpaceBetween size="m">
      <BooleanField
        path={`${path}.Enabled`}
        label="Record processing - optional"
        on="Sends processing as on, with the processors below in their order."
        off="Sends processing as off, with the processors below."
        start={start.Enabled}
        value={draft.Enabled}
        onChange={(Enabled) => onChange((latest) => ({ ...latest, Enabled }))}
      />
      {draft.Processors.length === 0 && <Box color="text-body-secondary">No processors.</Box>}
      {draft.Processors.map((processor, index) => {
        const name = `Processor ${String(index + 1)}`;
        return (
          <div key={processor.id} role="group" aria-label={name}>
            <Container
              header={
                <Header
                  variant="h3"
                  actions={
                    <SpaceBetween direction="horizontal" size="xs">
                      {index > 0 && (
                        <Button
                          formAction="none"
                          disabled={pending}
                          ariaLabel={`Move ${name.toLowerCase()} up`}
                          onClick={() => {
                            focusNext(`${list}.${String(index - 1)}.Type`);
                            handleProcessors((rows) => movedUp(rows, processor.id));
                          }}
                        >
                          Move up
                        </Button>
                      )}
                      <Button
                        formAction="none"
                        disabled={pending}
                        ariaLabel={`Remove ${name.toLowerCase()}`}
                        onClick={() => {
                          focusNext(list);
                          handleProcessors((rows) => rows.filter(({ id }) => id !== processor.id));
                        }}
                      >
                        Remove
                      </Button>
                    </SpaceBetween>
                  }
                >
                  {name}
                </Header>
              }
            >
              <ProcessorFields
                path={`${list}.${String(index)}`}
                name={name}
                draft={processor}
                onChange={rowOf(handleProcessors, processor.id)}
              />
            </Container>
          </div>
        );
      })}
      <Button
        ref={bind(list)}
        formAction="none"
        iconName="add-plus"
        disabled={pending}
        onClick={() => {
          focusNext(`${list}.${String(draft.Processors.length)}.Type`);
          const processor = newProcessor();
          handleProcessors((rows) => [...rows, processor]);
        }}
      >
        Add processor
      </Button>
    </SpaceBetween>
  );
}
