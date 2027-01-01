import Box from '@cloudscape-design/components/box';
import Button, { type ButtonProps } from '@cloudscape-design/components/button';
import FormField from '@cloudscape-design/components/form-field';
import Input, { type InputProps } from '@cloudscape-design/components/input';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useLayoutEffect, useRef } from 'react';

import { optional } from '../../../components/choice-select';

interface ParameterRowsProps {
  parameters: readonly string[];
  /** By the parameter's place. */
  errors: readonly (string | undefined)[];
  /** What is known of the parameters this query takes. */
  hint: string | undefined;
  onChange: (parameters: string[]) => void;
}

/** The execution parameters, numbered in the order they are sent. */
export function ParameterRows({ parameters, errors, hint, onChange }: ParameterRowsProps) {
  const inputs = useRef(new Map<number, InputProps.Ref>());
  const add = useRef<ButtonProps.Ref>(null);
  /** The row to focus once the rows are drawn. Past the last one, it is the button that adds one. */
  const next = useRef<number>(undefined);

  useLayoutEffect(() => {
    if (next.current === undefined) return;
    (inputs.current.get(next.current) ?? add.current)?.focus();
    next.current = undefined;
  }, [parameters.length]);

  return (
    <SpaceBetween size="s">
      <div>
        <Box variant="h3">Parameters</Box>
        <Box color="text-body-secondary">Enter one SQL expression per parameter, in order.</Box>
        {hint !== undefined && <Box color="text-body-secondary">{hint}</Box>}
      </div>
      {parameters.map((text, index) => {
        const name = `Parameter ${String(index + 1)}`;
        const error = errors[index];
        return (
          <FormField
            // A row is its place: it has no other identity, and its text is held above.
            key={index}
            label={name}
            stretch
            {...optional({ errorText: error })}
            secondaryControl={
              <Button
                formAction="none"
                ariaLabel={`Remove ${name.toLowerCase()}`}
                onClick={() => {
                  next.current = index;
                  onChange(parameters.filter((_, at) => at !== index));
                }}
              >
                Remove
              </Button>
            }
          >
            <Input
              ref={(input) => {
                if (input === null) inputs.current.delete(index);
                else inputs.current.set(index, input);
              }}
              value={text}
              invalid={error !== undefined}
              autoComplete={false}
              spellcheck={false}
              onChange={({ detail }) => onChange(parameters.map((each, at) => (at === index ? detail.value : each)))}
            />
          </FormField>
        );
      })}
      <Button
        ref={add}
        formAction="none"
        onClick={() => {
          next.current = parameters.length;
          onChange([...parameters, '']);
        }}
      >
        Add parameter
      </Button>
    </SpaceBetween>
  );
}
