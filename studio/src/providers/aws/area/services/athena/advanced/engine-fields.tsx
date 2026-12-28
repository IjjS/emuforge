import type { EngineConfiguration } from '@aws-sdk/client-athena';
import FormField from '@cloudscape-design/components/form-field';
import Input from '@cloudscape-design/components/input';
import SpaceBetween from '@cloudscape-design/components/space-between';

import { optional } from '../../../components/choice-select';
import { HeldField } from '../results/held-field';
import { NOT_SET } from '../results/settings';
import { useAthenaPage } from '../shared/visit';
import { sizeChoices } from './choices';
import { Collection, EntryRows, RowGroups } from './collection-fields';
import { ReplacedWhole } from './controls';
import { MAXIMUM_RULE, newClassification, type EngineDraft, type EngineErrors } from './engine';
import { isSize, type EnginePart } from './requests';

interface SizeFieldProps {
  part: EnginePart;
  label: string;
  things: string;
  saved: number | undefined;
  value: number | undefined;
  onChange: (value: number | undefined) => void;
}

const textOf = (size: number | undefined) => (size === undefined ? undefined : String(size));

function SizeField({ part, label, things, saved, value, onChange }: SizeFieldProps) {
  const { visit } = useAthenaPage();
  return (
    <HeldField
      label={label}
      constraint="In data processing units (DPUs)."
      things={things}
      source={sizeChoices(visit.endpoint, part)}
      saved={textOf(saved)}
      value={textOf(value)}
      matches={isSize}
      unset={NOT_SET}
      onChange={(size) => onChange(size === undefined ? undefined : Number(size))}
    />
  );
}

interface EngineFieldsProps {
  /** The group's settings as read, on an edit. */
  saved?: EngineConfiguration | undefined;
  draft: EngineDraft;
  onChange: (draft: EngineDraft) => void;
  /** What to show beside the fields, from `engineErrors`. */
  errors?: EngineErrors;
}

/** The sizes, limit and properties of the engine, which are saved together, whichever engine is selected. */
export function EngineFields({ saved, draft, onChange, errors = {} }: EngineFieldsProps) {
  const change = (part: Partial<EngineDraft>) => onChange({ ...draft, ...part });
  return (
    <SpaceBetween size="l">
      <ReplacedWhole saved={saved} settings="engine settings" />
      <SizeField
        part="coordinator"
        label="Coordinator size"
        things="coordinator sizes"
        saved={saved?.CoordinatorDpuSize}
        value={draft.coordinator}
        onChange={(coordinator) => change({ coordinator })}
      />
      <SizeField
        part="worker"
        label="Default executor size"
        things="executor sizes"
        saved={saved?.DefaultExecutorDpuSize}
        value={draft.executor}
        onChange={(executor) => change({ executor })}
      />
      <FormField
        label="Maximum concurrent DPUs"
        constraintText={MAXIMUM_RULE}
        {...optional({ errorText: errors.maximum })}
      >
        <Input
          value={draft.maximum}
          inputMode="numeric"
          autoComplete={false}
          onChange={({ detail }) => change({ maximum: detail.value })}
        />
      </FormField>
      <Collection
        title="Additional engine settings"
        kind="map"
        value={draft.additional}
        onChange={(additional) => change({ additional })}
      >
        {(rows, onRows) => <EntryRows rows={rows} errors={errors.additional} onChange={onRows} noun="engine setting" />}
      </Collection>
      <Collection title="Spark properties" kind="map" value={draft.spark} onChange={(spark) => change({ spark })}>
        {(rows, onRows) => <EntryRows rows={rows} errors={errors.spark} onChange={onRows} noun="Spark property" />}
      </Collection>
      <Collection
        title="Classifications"
        kind="list"
        value={draft.classifications}
        onChange={(classifications) => change({ classifications })}
      >
        {(rows, onRows) => (
          <RowGroups rows={rows} onChange={onRows} noun="classification" blank={newClassification}>
            {({ name, properties }, onRow, index) => (
              <SpaceBetween size="l">
                <FormField label="Name" {...optional({ errorText: errors.classifications?.[index]?.name })}>
                  <Input
                    value={name ?? ''}
                    autoComplete={false}
                    spellcheck={false}
                    onChange={({ detail }) => onRow({ name: detail.value, properties })}
                  />
                </FormField>
                <Collection
                  title="Properties"
                  kind="map"
                  value={properties}
                  onChange={(next) => onRow({ name, properties: next })}
                >
                  {(entries, onEntries) => (
                    <EntryRows
                      rows={entries}
                      errors={errors.classifications?.[index]?.properties}
                      onChange={onEntries}
                      noun="property"
                    />
                  )}
                </Collection>
              </SpaceBetween>
            )}
          </RowGroups>
        )}
      </Collection>
    </SpaceBetween>
  );
}
