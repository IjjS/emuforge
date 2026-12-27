import SpaceBetween from '@cloudscape-design/components/space-between';

import { partOf, type GroupProps } from '../common/contract';
import { BooleanField, FixedField, NumberField, TextField } from '../common/controls';
import type { FixedOption } from '../common/options';
import {
  includes,
  INPUT_FORMATS,
  ORC_COMPRESSIONS,
  ORC_LIMITS,
  ORC_VERSIONS,
  OUTPUT_FORMATS,
  PARQUET_COMPRESSIONS,
  PARQUET_LIMITS,
  PARQUET_VERSIONS,
  PROPORTION_GUIDANCE,
  type FormatChoice,
  type HiveDraft,
  type InputFormatDraft,
  type OpenXDraft,
  type OrcDraft,
  type OutputFormatDraft,
  type ParquetDraft,
  type Proportion,
} from './formats';
import { RowFields } from './row-fields';

function FormatField<Format extends string>({
  path,
  label,
  options,
  start,
  value,
  onChange,
}: {
  path: string;
  label: string;
  options: readonly FixedOption<Format>[];
  start: FormatChoice<Format>;
  value: FormatChoice<Format>;
  onChange: (value: FormatChoice<Format>) => void;
}) {
  const both: FixedOption<'both'> = {
    value: 'both',
    label: options.map((option) => option.label).join(' and '),
    description: 'The stream holds both formats. Both are kept until you choose one.',
  };
  const replaced = options.filter((option) => includes(start, option.value) && !includes(value, option.value));
  return (
    <FixedField<Format | 'both'>
      path={path}
      label={label}
      constraint={
        replaced.length === 0
          ? undefined
          : `Saving removes the ${replaced.map((option) => option.label).join(' and ')} settings the stream holds.`
      }
      options={value === 'both' ? [both, ...options] : options}
      start={start}
      value={value}
      required
      onChange={onChange}
    />
  );
}

function OpenXFields({ path, start, draft, onChange }: GroupProps<OpenXDraft>) {
  return (
    <SpaceBetween size="m">
      <BooleanField
        path={`${path}.ConvertDotsInJsonKeysToUnderscores`}
        label="Convert dots in JSON keys"
        on="Asks for dots in JSON keys to be read as underscores."
        off="Asks for dots in JSON keys to be kept."
        start={start.ConvertDotsInJsonKeysToUnderscores}
        value={draft.ConvertDotsInJsonKeysToUnderscores}
        onChange={(ConvertDotsInJsonKeysToUnderscores) =>
          onChange((latest) => ({ ...latest, ConvertDotsInJsonKeysToUnderscores }))
        }
      />
      <BooleanField
        path={`${path}.CaseInsensitive`}
        label="Ignore case of JSON keys"
        on="Asks for JSON keys to be read in lower case."
        off="Asks for JSON keys to be read as written."
        start={start.CaseInsensitive}
        value={draft.CaseInsensitive}
        onChange={(CaseInsensitive) => onChange((latest) => ({ ...latest, CaseInsensitive }))}
      />
      <RowFields
        path={`${path}.ColumnToJsonKeyMappings`}
        label="Column mappings - optional"
        description="Columns whose JSON key has another name."
        noun="mapping"
        members={[
          { member: 'column', label: 'Column' },
          { member: 'key', label: 'JSON key' },
        ]}
        rows={draft.ColumnToJsonKeyMappings}
        onChange={partOf(onChange, 'ColumnToJsonKeyMappings')}
      />
    </SpaceBetween>
  );
}

function HiveFields({ path, draft, onChange }: GroupProps<HiveDraft>) {
  return (
    <RowFields
      path={`${path}.TimestampFormats`}
      label="Timestamp formats - optional"
      description="Patterns as in yyyy-MM-dd, or millis for a time in milliseconds."
      noun="timestamp format"
      members={[{ member: 'format', label: 'Format' }]}
      rows={draft.TimestampFormats}
      onChange={partOf(onChange, 'TimestampFormats')}
    />
  );
}

/** How the JSON records are read. Each format keeps what was entered while the other one is chosen. */
export function InputFormatFields({ path, start, draft, onChange }: GroupProps<InputFormatDraft>) {
  return (
    <SpaceBetween size="m">
      <FormatField
        path={path}
        label="Input format"
        options={INPUT_FORMATS}
        start={start.format}
        value={draft.format}
        onChange={(format) => onChange((latest) => ({ ...latest, format }))}
      />
      {includes(draft.format, 'OpenXJsonSerDe') && (
        <div role="group" aria-label="OpenX JSON settings">
          <OpenXFields
            path={`${path}.Deserializer.OpenXJsonSerDe`}
            start={start.OpenXJsonSerDe}
            draft={draft.OpenXJsonSerDe}
            onChange={partOf(onChange, 'OpenXJsonSerDe')}
          />
        </div>
      )}
      {includes(draft.format, 'HiveJsonSerDe') && (
        <div role="group" aria-label="Hive JSON settings">
          <HiveFields
            path={`${path}.Deserializer.HiveJsonSerDe`}
            start={start.HiveJsonSerDe}
            draft={draft.HiveJsonSerDe}
            onChange={partOf(onChange, 'HiveJsonSerDe')}
          />
        </div>
      )}
    </SpaceBetween>
  );
}

function ParquetFields({ path, start, draft, onChange }: GroupProps<ParquetDraft>) {
  const number = (member: keyof typeof PARQUET_LIMITS, label: string) => (
    <NumberField
      path={`${path}.${member}`}
      label={label}
      limits={PARQUET_LIMITS[member]}
      value={draft[member]}
      onChange={(value) => onChange((latest) => ({ ...latest, [member]: value }))}
    />
  );
  return (
    <SpaceBetween size="m">
      {number('BlockSizeBytes', 'Block size in bytes - optional')}
      {number('PageSizeBytes', 'Page size in bytes - optional')}
      {number('MaxPaddingBytes', 'Maximum padding in bytes - optional')}
      <FixedField
        path={`${path}.Compression`}
        label="Parquet compression"
        options={PARQUET_COMPRESSIONS}
        start={start.Compression}
        value={draft.Compression}
        onChange={(Compression) => onChange((latest) => ({ ...latest, Compression }))}
      />
      <BooleanField
        path={`${path}.EnableDictionaryCompression`}
        label="Dictionary compression"
        on="Asks for dictionary compression."
        off="Asks for no dictionary compression."
        start={start.EnableDictionaryCompression}
        value={draft.EnableDictionaryCompression}
        onChange={(EnableDictionaryCompression) => onChange((latest) => ({ ...latest, EnableDictionaryCompression }))}
      />
      <FixedField
        path={`${path}.WriterVersion`}
        label="Writer version"
        options={PARQUET_VERSIONS}
        start={start.WriterVersion}
        value={draft.WriterVersion}
        onChange={(WriterVersion) => onChange((latest) => ({ ...latest, WriterVersion }))}
      />
    </SpaceBetween>
  );
}

function OrcFields({ path, start, draft, onChange }: GroupProps<OrcDraft>) {
  const number = (member: keyof typeof ORC_LIMITS, label: string) => (
    <NumberField
      path={`${path}.${member}`}
      label={label}
      limits={ORC_LIMITS[member]}
      value={draft[member]}
      onChange={(value) => onChange((latest) => ({ ...latest, [member]: value }))}
    />
  );
  const proportion = (member: Proportion, label: string) => (
    <TextField
      path={`${path}.${member}`}
      label={label}
      constraint={PROPORTION_GUIDANCE}
      value={draft[member]}
      onChange={(value) => onChange((latest) => ({ ...latest, [member]: value }))}
    />
  );
  return (
    <SpaceBetween size="m">
      {number('StripeSizeBytes', 'Stripe size in bytes - optional')}
      {number('BlockSizeBytes', 'Block size in bytes - optional')}
      {number('RowIndexStride', 'Rows between index entries - optional')}
      <BooleanField
        path={`${path}.EnablePadding`}
        label="Stripe padding"
        on="Asks for stripes to be padded to block boundaries."
        off="Asks for stripes without padding."
        start={start.EnablePadding}
        value={draft.EnablePadding}
        onChange={(EnablePadding) => onChange((latest) => ({ ...latest, EnablePadding }))}
      />
      {proportion('PaddingTolerance', 'Padding tolerance - optional')}
      <FixedField
        path={`${path}.Compression`}
        label="ORC compression"
        options={ORC_COMPRESSIONS}
        start={start.Compression}
        value={draft.Compression}
        onChange={(Compression) => onChange((latest) => ({ ...latest, Compression }))}
      />
      <RowFields
        path={`${path}.BloomFilterColumns`}
        label="Bloom filter columns - optional"
        noun="column"
        members={[{ member: 'column', label: 'Column' }]}
        rows={draft.BloomFilterColumns}
        onChange={partOf(onChange, 'BloomFilterColumns')}
      />
      {proportion('BloomFilterFalsePositiveProbability', 'Bloom filter false positive probability - optional')}
      {proportion('DictionaryKeyThreshold', 'Dictionary key threshold - optional')}
      <FixedField
        path={`${path}.FormatVersion`}
        label="ORC file version"
        options={ORC_VERSIONS}
        start={start.FormatVersion}
        value={draft.FormatVersion}
        onChange={(FormatVersion) => onChange((latest) => ({ ...latest, FormatVersion }))}
      />
    </SpaceBetween>
  );
}

/** What the converted objects are written as. */
export function OutputFormatFields({ path, start, draft, onChange }: GroupProps<OutputFormatDraft>) {
  return (
    <SpaceBetween size="m">
      <FormatField
        path={path}
        label="Output format"
        options={OUTPUT_FORMATS}
        start={start.format}
        value={draft.format}
        onChange={(format) => onChange((latest) => ({ ...latest, format }))}
      />
      {includes(draft.format, 'ParquetSerDe') && (
        <div role="group" aria-label="Apache Parquet settings">
          <ParquetFields
            path={`${path}.Serializer.ParquetSerDe`}
            start={start.ParquetSerDe}
            draft={draft.ParquetSerDe}
            onChange={partOf(onChange, 'ParquetSerDe')}
          />
        </div>
      )}
      {includes(draft.format, 'OrcSerDe') && (
        <div role="group" aria-label="Apache ORC settings">
          <OrcFields
            path={`${path}.Serializer.OrcSerDe`}
            start={start.OrcSerDe}
            draft={draft.OrcSerDe}
            onChange={partOf(onChange, 'OrcSerDe')}
          />
        </div>
      )}
    </SpaceBetween>
  );
}
