import SpaceBetween from '@cloudscape-design/components/space-between';

import { partOf, type GroupProps } from '../common/contract';
import { BooleanField } from '../common/controls';
import { CONVERSION_GUIDANCE, converts, type ConversionDraft } from './conversion';
import { InputFormatFields, OutputFormatFields } from './format-fields';
import { SchemaFields } from './schema-fields';

export function ConversionFields({ path, start, draft, onChange }: GroupProps<ConversionDraft>) {
  return (
    <SpaceBetween size="m">
      <BooleanField
        path={`${path}.Enabled`}
        label="Format conversion"
        constraint={CONVERSION_GUIDANCE}
        on="Asks for JSON records to be written in the output format chosen here."
        off={
          start.stored
            ? 'Asks for no conversion. The schema and formats the stream holds are kept.'
            : 'Asks for no conversion.'
        }
        start={start.Enabled}
        value={draft.Enabled}
        onChange={(Enabled) => onChange((latest) => ({ ...latest, Enabled }))}
      />
      {converts(draft) && (
        <>
          <SchemaFields
            path={`${path}.SchemaConfiguration`}
            start={start.SchemaConfiguration}
            draft={draft.SchemaConfiguration}
            onChange={partOf(onChange, 'SchemaConfiguration')}
          />
          <InputFormatFields
            path={`${path}.InputFormatConfiguration`}
            start={start.InputFormatConfiguration}
            draft={draft.InputFormatConfiguration}
            onChange={partOf(onChange, 'InputFormatConfiguration')}
          />
          <OutputFormatFields
            path={`${path}.OutputFormatConfiguration`}
            start={start.OutputFormatConfiguration}
            draft={draft.OutputFormatConfiguration}
            onChange={partOf(onChange, 'OutputFormatConfiguration')}
          />
        </>
      )}
    </SpaceBetween>
  );
}
