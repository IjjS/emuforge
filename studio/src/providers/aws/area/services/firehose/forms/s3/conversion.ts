import type { DataFormatConversionConfiguration } from '@aws-sdk/client-firehose';

import { errorsOf, groupInput, under, type FieldErrors } from '../common/contract';
import {
  inputFormatDraft,
  inputFormatErrors,
  inputFormatInput,
  outputFormatDraft,
  outputFormatErrors,
  outputFormatInput,
  type InputFormatDraft,
  type OutputFormatDraft,
} from './formats';
import { schemaDraft, schemaErrors, schemaInput, type SchemaDraft } from './schema';

// Record format conversion of the primary S3 destination. The emulator replaces the group as a whole, so an edit sends
// every format and the schema again with what changed.

export interface ConversionDraft {
  Enabled: boolean | undefined;
  /** The stream returned a configuration. One without `Enabled` is on. */
  stored: boolean;
  SchemaConfiguration: SchemaDraft;
  InputFormatConfiguration: InputFormatDraft;
  OutputFormatConfiguration: OutputFormatDraft;
}

export const CONVERSION_GUIDANCE = 'Choose a schema and uncompressed S3 output for format conversion.';

export function conversionDraft(held: DataFormatConversionConfiguration | undefined): ConversionDraft {
  return {
    Enabled: held?.Enabled,
    stored: held !== undefined,
    SchemaConfiguration: schemaDraft(held?.SchemaConfiguration),
    InputFormatConfiguration: inputFormatDraft(held?.InputFormatConfiguration?.Deserializer),
    OutputFormatConfiguration: outputFormatDraft(held?.OutputFormatConfiguration?.Serializer),
  };
}

/** Whether the records are converted, so the schema and the formats are shown, checked and sent. */
export function converts({ Enabled, stored }: ConversionDraft): boolean {
  return Enabled ?? stored;
}

export function conversionErrors(draft: ConversionDraft, start: ConversionDraft): FieldErrors {
  if (!converts(draft)) return {};
  const inUse = converts(start);
  const [read, write] = [draft.InputFormatConfiguration, draft.OutputFormatConfiguration];
  const lacks = (format: string | undefined, held: string | undefined) =>
    format === undefined && !(inUse && held === undefined);
  return {
    ...under('SchemaConfiguration', schemaErrors(draft.SchemaConfiguration, start.SchemaConfiguration, inUse)),
    ...errorsOf({
      InputFormatConfiguration: lacks(read.format, start.InputFormatConfiguration.format)
        ? 'Choose an input format.'
        : undefined,
    }),
    ...under('InputFormatConfiguration.Deserializer', inputFormatErrors(read)),
    ...errorsOf({
      OutputFormatConfiguration: lacks(write.format, start.OutputFormatConfiguration.format)
        ? 'Choose an output format.'
        : undefined,
    }),
    ...under('OutputFormatConfiguration.Serializer', outputFormatErrors(write, start.OutputFormatConfiguration)),
  };
}

/** Turned off, a stored configuration goes back as it came, without what was typed before the switch. */
export function conversionInput(
  draft: ConversionDraft,
  held: DataFormatConversionConfiguration | undefined,
): DataFormatConversionConfiguration | undefined {
  const { Enabled } = draft;
  if (!converts(draft)) return groupInput(held, { Enabled });
  const { InputFormatConfiguration: read, OutputFormatConfiguration: write } = held ?? {};
  return groupInput(held, {
    Enabled,
    SchemaConfiguration: schemaInput(draft.SchemaConfiguration, held?.SchemaConfiguration),
    InputFormatConfiguration: groupInput(read, {
      Deserializer: inputFormatInput(draft.InputFormatConfiguration, read?.Deserializer),
    }),
    OutputFormatConfiguration: groupInput(write, {
      Serializer: outputFormatInput(draft.OutputFormatConfiguration, write?.Serializer),
    }),
  });
}
