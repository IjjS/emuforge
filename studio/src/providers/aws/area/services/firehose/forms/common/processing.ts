import {
  ProcessorParameterName,
  ProcessorType,
  type ProcessingConfiguration,
  type Processor,
  type ProcessorParameter,
} from '@aws-sdk/client-firehose';

import { errorsOf, groupInput, type FieldErrors } from './contract';

/** A row's identity on the page, whatever its place in the list. */
export interface ParameterDraft {
  id: string;
  ParameterName: ProcessorParameterName | undefined;
  ParameterValue: string;
  /** The row as the stream returned it; absent for an added one. */
  start?: ProcessorParameter;
}

export interface ProcessorDraft {
  id: string;
  Type: ProcessorType | undefined;
  Parameters: readonly ParameterDraft[];
  start?: Processor;
}

export interface ProcessingDraft {
  Enabled: boolean | undefined;
  Processors: readonly ProcessorDraft[];
}

const { LAMBDA_ARN, ROLE_ARN } = ProcessorParameterName;

/** The parameters whose value is a resource of the emulator. */
export function namesResource(name: ProcessorParameterName | undefined): name is 'LambdaArn' | 'RoleArn' {
  return name === LAMBDA_ARN || name === ROLE_ARN;
}

export function processingDraft(held: ProcessingConfiguration | undefined): ProcessingDraft {
  return {
    Enabled: held?.Enabled,
    Processors: (held?.Processors ?? []).map((processor, index) => ({
      id: `held-${String(index)}`,
      Type: processor.Type,
      Parameters: (processor.Parameters ?? []).map((parameter, at) => ({
        id: `held-${String(index)}-${String(at)}`,
        ParameterName: parameter.ParameterName,
        ParameterValue: parameter.ParameterValue ?? '',
        start: parameter,
      })),
      start: processor,
    })),
  };
}

let added = 0;

export function newParameter(name?: ProcessorParameterName): ParameterDraft {
  return { id: `added-${String((added += 1))}`, ParameterName: name, ParameterValue: '' };
}

export function newProcessor(): ProcessorDraft {
  return { id: `added-${String((added += 1))}`, Type: undefined, Parameters: [] };
}

/** The rows with one of them a place earlier. */
export function movedUp<Row extends { id: string }>(rows: readonly Row[], id: string): readonly Row[] {
  const at = rows.findIndex((row) => row.id === id);
  if (at < 1) return rows;
  const next = [...rows];
  next.splice(at - 1, 0, ...next.splice(at, 1));
  return next;
}

/** The processor under another type, with a row for the function every Lambda processor needs. */
export function withType(processor: ProcessorDraft, type: ProcessorType | undefined): ProcessorDraft {
  if (type === processor.Type) return processor;
  const filled = processor.Parameters.filter(({ ParameterValue }) => ParameterValue !== '');
  const needsFunction = type === ProcessorType.Lambda && !filled.some((row) => row.ParameterName === LAMBDA_ARN);
  return { ...processor, Type: type, Parameters: needsFunction ? [newParameter(LAMBDA_ARN), ...filled] : filled };
}

/** The row under another name. An ARN and a text do not stand in for each other; the row's own start comes back. */
export function withName(row: ParameterDraft, name: ProcessorParameterName | undefined): ParameterDraft {
  if (name === row.ParameterName) return row;
  const keeps = !namesResource(name) && !namesResource(row.ParameterName);
  const restored = row.start !== undefined && row.start.ParameterName === name ? row.start.ParameterValue : undefined;
  return { ...row, ParameterName: name, ParameterValue: keeps ? row.ParameterValue : (restored ?? '') };
}

const MAX_VALUE = 5120;
const VALUE_GUIDANCE = `1–${String(MAX_VALUE)} characters, not spaces alone.`;

/** What the field of a parameter's text says under it. */
export function valueGuidance(name: ProcessorParameterName | undefined): string {
  return name === ProcessorParameterName.Delimiter
    ? `Write a line break as the two characters \\n. ${VALUE_GUIDANCE}`
    : VALUE_GUIDANCE;
}

function valueError({ ParameterName, ParameterValue, start }: ParameterDraft): string | undefined {
  if (ParameterValue === start?.ParameterValue) return undefined;
  if (ParameterValue.trim() === '') {
    if (ParameterName === LAMBDA_ARN) return 'Choose a Lambda function.';
    return ParameterName === ROLE_ARN ? 'Choose a role.' : 'Enter a value.';
  }
  return ParameterValue.length > MAX_VALUE ? `Use up to ${String(MAX_VALUE)} characters.` : undefined;
}

export function processingErrors({ Processors }: ProcessingDraft): FieldErrors {
  return Object.assign(
    {},
    ...Processors.map(({ Type, Parameters }, index) => {
      const path = `Processors.${String(index)}`;
      const lacksFunction =
        Type === ProcessorType.Lambda && !Parameters.some(({ ParameterName }) => ParameterName === LAMBDA_ARN);
      return {
        ...errorsOf({ [`${path}.Type`]: Type === undefined ? 'Choose a processor type.' : undefined }),
        ...Object.assign(
          {},
          ...Parameters.map((row, at) => {
            const rowPath = `${path}.Parameters.${String(at)}`;
            return errorsOf({
              [`${rowPath}.ParameterName`]: row.ParameterName === undefined ? 'Choose a parameter.' : undefined,
              [`${rowPath}.ParameterValue`]: valueError(row),
            });
          }),
        ),
        ...errorsOf({
          [`${path}.Parameters`]: lacksFunction ? 'Add the LambdaArn parameter and choose a function.' : undefined,
        }),
      };
    }),
  ) as FieldErrors;
}

function processorInput({ Type, Parameters, start }: ProcessorDraft): Processor {
  const rows = Parameters.map(({ ParameterName, ParameterValue }) => ({ ParameterName, ParameterValue }));
  return { Type, ...((rows.length > 0 || start?.Parameters !== undefined) && { Parameters: rows }) };
}

/** Every processor in order, the changed ones among the others as they were. */
export function processingInput(
  { Enabled, Processors }: ProcessingDraft,
  held: ProcessingConfiguration | undefined,
): ProcessingConfiguration | undefined {
  const none = Processors.length === 0 && held?.Processors === undefined;
  return groupInput(held, { Enabled, Processors: none ? undefined : Processors.map(processorInput) });
}
