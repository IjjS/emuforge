import {
  OrcCompression,
  OrcFormatVersion,
  ParquetCompression,
  ParquetWriterVersion,
  type Deserializer,
  type HiveJsonSerDe,
  type OpenXJsonSerDe,
  type OrcSerDe,
  type ParquetSerDe,
  type Serializer,
} from '@aws-sdk/client-firehose';

import {
  errorsOf,
  groupInput,
  numberError,
  numberInput,
  numberText,
  under,
  type FieldErrors,
  type NumberLimits,
} from '../common/contract';
import { fixedOptions, type FixedOption } from '../common/options';
import { heldRow, rowErrors, rowsInput, type Row } from './rows';

// The formats of record conversion: how the JSON records are read and what the objects are written as. A new
// configuration takes one of each. The emulator also stores two side by side, and keeps both until one is chosen.

export type InputFormat = keyof Deserializer;
export type OutputFormat = keyof Serializer;

/** `both` only for a stream that holds both formats. */
export type FormatChoice<Format extends string> = Format | 'both' | undefined;

export const INPUT_FORMATS: readonly FixedOption<InputFormat>[] = [
  { value: 'OpenXJsonSerDe', label: 'OpenX JSON', description: 'Sends the OpenX JSON deserializer.' },
  { value: 'HiveJsonSerDe', label: 'Hive JSON', description: 'Sends the Hive JSON deserializer.' },
];

export const OUTPUT_FORMATS: readonly FixedOption<OutputFormat>[] = [
  { value: 'ParquetSerDe', label: 'Apache Parquet', description: 'Sends the Parquet serializer.' },
  { value: 'OrcSerDe', label: 'Apache ORC', description: 'Sends the ORC serializer.' },
];

export function includes<Format extends string>(choice: FormatChoice<Format>, format: Format): boolean {
  return choice === format || choice === 'both';
}

function choiceOf<Format extends string>(
  held: Partial<Record<Format, unknown>> | undefined,
  one: Format,
  other: Format,
): FormatChoice<Format> {
  if (held?.[one] !== undefined) return held[other] === undefined ? one : 'both';
  return held?.[other] === undefined ? undefined : other;
}

// Reading JSON.

export interface OpenXDraft {
  ConvertDotsInJsonKeysToUnderscores: boolean | undefined;
  CaseInsensitive: boolean | undefined;
  ColumnToJsonKeyMappings: readonly Row<'column' | 'key'>[];
}

export interface HiveDraft {
  TimestampFormats: readonly Row<'format'>[];
}

export interface InputFormatDraft {
  format: FormatChoice<InputFormat>;
  OpenXJsonSerDe: OpenXDraft;
  HiveJsonSerDe: HiveDraft;
}

export function inputFormatDraft(held: Deserializer | undefined): InputFormatDraft {
  const { OpenXJsonSerDe: openX, HiveJsonSerDe: hive } = held ?? {};
  return {
    format: choiceOf(held, 'OpenXJsonSerDe', 'HiveJsonSerDe'),
    OpenXJsonSerDe: {
      ConvertDotsInJsonKeysToUnderscores: openX?.ConvertDotsInJsonKeysToUnderscores,
      CaseInsensitive: openX?.CaseInsensitive,
      ColumnToJsonKeyMappings: Object.entries(openX?.ColumnToJsonKeyMappings ?? {}).map(([column, key], index) =>
        heldRow(index, { column, key }),
      ),
    },
    HiveJsonSerDe: {
      TimestampFormats: (hive?.TimestampFormats ?? []).map((format, index) => heldRow(index, { format })),
    },
  };
}

export function inputFormatErrors({ format, OpenXJsonSerDe, HiveJsonSerDe }: InputFormatDraft): FieldErrors {
  return {
    ...(includes(format, 'OpenXJsonSerDe') &&
      under(
        'OpenXJsonSerDe.ColumnToJsonKeyMappings',
        rowErrors(
          OpenXJsonSerDe.ColumnToJsonKeyMappings,
          {
            column: { missing: 'Enter a column name.', spaces: false },
            key: { missing: 'Enter a JSON key.', spaces: true },
          },
          { member: 'column', message: 'Map each column once.' },
        ),
      )),
    ...(includes(format, 'HiveJsonSerDe') &&
      under(
        'HiveJsonSerDe.TimestampFormats',
        rowErrors(HiveJsonSerDe.TimestampFormats, {
          format: { missing: 'Enter a timestamp format.', spaces: true },
        }),
      )),
  };
}

function openXInput(draft: OpenXDraft, held: OpenXJsonSerDe | undefined): OpenXJsonSerDe {
  return (
    groupInput(held, {
      ConvertDotsInJsonKeysToUnderscores: draft.ConvertDotsInJsonKeysToUnderscores,
      CaseInsensitive: draft.CaseInsensitive,
      ColumnToJsonKeyMappings: rowsInput(draft.ColumnToJsonKeyMappings, held?.ColumnToJsonKeyMappings, (rows) =>
        Object.fromEntries(rows.map(({ column, key }) => [column, key])),
      ),
    }) ?? {}
  );
}

function hiveInput(draft: HiveDraft, held: HiveJsonSerDe | undefined): HiveJsonSerDe {
  return (
    groupInput(held, {
      TimestampFormats: rowsInput(draft.TimestampFormats, held?.TimestampFormats, (rows) =>
        rows.map(({ format }) => format),
      ),
    }) ?? {}
  );
}

/** The chosen format, or both while the stream's two are kept. A format without settings is an empty group. */
export function inputFormatInput(draft: InputFormatDraft, held: Deserializer | undefined): Deserializer | undefined {
  if (draft.format === undefined) return held;
  return {
    ...(includes(draft.format, 'OpenXJsonSerDe') && {
      OpenXJsonSerDe: openXInput(draft.OpenXJsonSerDe, held?.OpenXJsonSerDe),
    }),
    ...(includes(draft.format, 'HiveJsonSerDe') && {
      HiveJsonSerDe: hiveInput(draft.HiveJsonSerDe, held?.HiveJsonSerDe),
    }),
  };
}

// Writing Parquet or ORC.

export const PARQUET_COMPRESSIONS = fixedOptions<ParquetCompression>({
  [ParquetCompression.UNCOMPRESSED]: 'Asks for Parquet data without compression.',
  [ParquetCompression.SNAPPY]: 'Asks for Parquet data compressed with Snappy.',
  [ParquetCompression.GZIP]: 'Asks for Parquet data compressed with GZIP.',
});

export const PARQUET_VERSIONS = fixedOptions<ParquetWriterVersion>({
  [ParquetWriterVersion.V1]: 'Asks for version 1 of the row format.',
  [ParquetWriterVersion.V2]: 'Asks for version 2 of the row format.',
});

export const ORC_COMPRESSIONS = fixedOptions<OrcCompression>({
  [OrcCompression.NONE]: 'Asks for ORC data without compression.',
  [OrcCompression.SNAPPY]: 'Asks for ORC data compressed with Snappy.',
  [OrcCompression.ZLIB]: 'Asks for ORC data compressed with zlib.',
});

export const ORC_VERSIONS = fixedOptions<OrcFormatVersion>({
  [OrcFormatVersion.V0_11]: 'Asks for ORC files of version 0.11.',
  [OrcFormatVersion.V0_12]: 'Asks for ORC files of version 0.12.',
});

/** The largest number of the API's integer type; the model names only the least one. */
const MAX_INTEGER = 2_147_483_647;
const atLeast = (min: number, unit = 'bytes'): NumberLimits => ({ min, max: MAX_INTEGER, unit });

export const PARQUET_LIMITS = {
  BlockSizeBytes: atLeast(67_108_864),
  PageSizeBytes: atLeast(65_536),
  MaxPaddingBytes: atLeast(0),
} as const;

export const ORC_LIMITS = {
  StripeSizeBytes: atLeast(8_388_608),
  BlockSizeBytes: atLeast(67_108_864),
  RowIndexStride: atLeast(1000, 'rows'),
} as const;

export type Proportion = 'PaddingTolerance' | 'BloomFilterFalsePositiveProbability' | 'DictionaryKeyThreshold';

export const PROPORTION_GUIDANCE = 'A number from 0 to 1, as in 0.05.';

function proportionError(text: string, start: string): string | undefined {
  const value = numberInput(text);
  if (value === undefined ? start === '' : value === numberInput(start)) return undefined;
  const decimal = /^(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(text.trim());
  return decimal && value !== undefined && value <= 1 ? undefined : 'Enter a number from 0 to 1.';
}

export interface ParquetDraft extends Record<keyof typeof PARQUET_LIMITS, string> {
  Compression: ParquetCompression | undefined;
  EnableDictionaryCompression: boolean | undefined;
  WriterVersion: ParquetWriterVersion | undefined;
}

export interface OrcDraft extends Record<keyof typeof ORC_LIMITS | Proportion, string> {
  EnablePadding: boolean | undefined;
  Compression: OrcCompression | undefined;
  BloomFilterColumns: readonly Row<'column'>[];
  FormatVersion: OrcFormatVersion | undefined;
}

export interface OutputFormatDraft {
  format: FormatChoice<OutputFormat>;
  ParquetSerDe: ParquetDraft;
  OrcSerDe: OrcDraft;
}

function parquetDraft(held: ParquetSerDe | undefined): ParquetDraft {
  return {
    BlockSizeBytes: numberText(held?.BlockSizeBytes),
    PageSizeBytes: numberText(held?.PageSizeBytes),
    Compression: held?.Compression,
    EnableDictionaryCompression: held?.EnableDictionaryCompression,
    MaxPaddingBytes: numberText(held?.MaxPaddingBytes),
    WriterVersion: held?.WriterVersion,
  };
}

function orcDraft(held: OrcSerDe | undefined): OrcDraft {
  return {
    StripeSizeBytes: numberText(held?.StripeSizeBytes),
    BlockSizeBytes: numberText(held?.BlockSizeBytes),
    RowIndexStride: numberText(held?.RowIndexStride),
    EnablePadding: held?.EnablePadding,
    PaddingTolerance: numberText(held?.PaddingTolerance),
    Compression: held?.Compression,
    BloomFilterColumns: (held?.BloomFilterColumns ?? []).map((column, index) => heldRow(index, { column })),
    BloomFilterFalsePositiveProbability: numberText(held?.BloomFilterFalsePositiveProbability),
    DictionaryKeyThreshold: numberText(held?.DictionaryKeyThreshold),
    FormatVersion: held?.FormatVersion,
  };
}

export function outputFormatDraft(held: Serializer | undefined): OutputFormatDraft {
  return {
    format: choiceOf(held, 'ParquetSerDe', 'OrcSerDe'),
    ParquetSerDe: parquetDraft(held?.ParquetSerDe),
    OrcSerDe: orcDraft(held?.OrcSerDe),
  };
}

function parquetErrors(draft: ParquetDraft, start: ParquetDraft): FieldErrors {
  const number = (key: keyof typeof PARQUET_LIMITS) => numberError(draft[key], start[key], PARQUET_LIMITS[key]);
  return errorsOf({
    BlockSizeBytes: number('BlockSizeBytes'),
    PageSizeBytes: number('PageSizeBytes'),
    MaxPaddingBytes: number('MaxPaddingBytes'),
  });
}

function orcErrors(draft: OrcDraft, start: OrcDraft): FieldErrors {
  const number = (key: keyof typeof ORC_LIMITS) => numberError(draft[key], start[key], ORC_LIMITS[key]);
  const proportion = (key: Proportion) => proportionError(draft[key], start[key]);
  return {
    ...errorsOf({
      StripeSizeBytes: number('StripeSizeBytes'),
      BlockSizeBytes: number('BlockSizeBytes'),
      RowIndexStride: number('RowIndexStride'),
      PaddingTolerance: proportion('PaddingTolerance'),
    }),
    ...under(
      'BloomFilterColumns',
      rowErrors(draft.BloomFilterColumns, { column: { missing: 'Enter a column name.', spaces: false } }),
    ),
    ...errorsOf({
      BloomFilterFalsePositiveProbability: proportion('BloomFilterFalsePositiveProbability'),
      DictionaryKeyThreshold: proportion('DictionaryKeyThreshold'),
    }),
  };
}

export function outputFormatErrors(draft: OutputFormatDraft, start: OutputFormatDraft): FieldErrors {
  return {
    ...(includes(draft.format, 'ParquetSerDe') &&
      under('ParquetSerDe', parquetErrors(draft.ParquetSerDe, start.ParquetSerDe))),
    ...(includes(draft.format, 'OrcSerDe') && under('OrcSerDe', orcErrors(draft.OrcSerDe, start.OrcSerDe))),
  };
}

function parquetInput(draft: ParquetDraft, held: ParquetSerDe | undefined): ParquetSerDe {
  return (
    groupInput(held, {
      ...draft,
      BlockSizeBytes: numberInput(draft.BlockSizeBytes),
      PageSizeBytes: numberInput(draft.PageSizeBytes),
      MaxPaddingBytes: numberInput(draft.MaxPaddingBytes),
    }) ?? {}
  );
}

function orcInput(draft: OrcDraft, held: OrcSerDe | undefined): OrcSerDe {
  return (
    groupInput(held, {
      ...draft,
      StripeSizeBytes: numberInput(draft.StripeSizeBytes),
      BlockSizeBytes: numberInput(draft.BlockSizeBytes),
      RowIndexStride: numberInput(draft.RowIndexStride),
      PaddingTolerance: numberInput(draft.PaddingTolerance),
      BloomFilterColumns: rowsInput(draft.BloomFilterColumns, held?.BloomFilterColumns, (rows) =>
        rows.map(({ column }) => column),
      ),
      BloomFilterFalsePositiveProbability: numberInput(draft.BloomFilterFalsePositiveProbability),
      DictionaryKeyThreshold: numberInput(draft.DictionaryKeyThreshold),
    }) ?? {}
  );
}

/** As `inputFormatInput`, for what the objects are written as. */
export function outputFormatInput(draft: OutputFormatDraft, held: Serializer | undefined): Serializer | undefined {
  if (draft.format === undefined) return held;
  return {
    ...(includes(draft.format, 'ParquetSerDe') && {
      ParquetSerDe: parquetInput(draft.ParquetSerDe, held?.ParquetSerDe),
    }),
    ...(includes(draft.format, 'OrcSerDe') && { OrcSerDe: orcInput(draft.OrcSerDe, held?.OrcSerDe) }),
  };
}
