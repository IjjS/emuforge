import type { EngineConfiguration } from '@aws-sdk/client-athena';

import {
  keyErrors,
  mapDraft,
  mapInput,
  orNothing,
  replacement,
  rowsDraft,
  same,
  type Entry,
  type RowErrors,
  type Rows,
} from './collections';

// The sizes, limits and properties of a group's engine.

export interface ClassificationRow {
  /** `undefined` for a saved one without a name. */
  name: string | undefined;
  properties: Rows<Entry>;
}

export interface EngineDraft {
  coordinator: number | undefined;
  executor: number | undefined;
  /** The most concurrent DPUs as typed, `''` for none. */
  maximum: string;
  additional: Rows<Entry>;
  spark: Rows<Entry>;
  /** In the order they are sent. */
  classifications: Rows<ClassificationRow>;
}

export const newClassification = (): ClassificationRow => ({ name: '', properties: mapDraft(undefined) });

export const engineDraft = (saved: EngineConfiguration = {}): EngineDraft => ({
  coordinator: saved.CoordinatorDpuSize,
  executor: saved.DefaultExecutorDpuSize,
  maximum: saved.MaxConcurrentDpus === undefined ? '' : String(saved.MaxConcurrentDpus),
  additional: mapDraft(saved.AdditionalConfigs),
  spark: mapDraft(saved.SparkProperties),
  classifications: rowsDraft(saved.Classifications, (all) =>
    all.map(({ Name: name, Properties: properties }) => ({ name, properties: mapDraft(properties) })),
  ),
});

const LEAST_DPUS = 2;
const MOST_DPUS = 5000;
const MOST_NAME = 128;

export const MAXIMUM_RULE = `A whole number from ${String(LEAST_DPUS)} to ${String(MOST_DPUS)}.`;

const isMaximum = (text: string) => /^\d+$/.test(text) && Number(text) >= LEAST_DPUS && Number(text) <= MOST_DPUS;

export interface EngineErrors {
  maximum?: string;
  additional?: RowErrors;
  spark?: RowErrors;
  /** By the classification's place. */
  classifications?: readonly { name?: string; properties: RowErrors }[];
}

function nameError(name: string | undefined): { name?: string } {
  if (name === '') return { name: 'Enter a name.' };
  return name !== undefined && [...name].length > MOST_NAME
    ? { name: `Use up to ${String(MOST_NAME)} characters.` }
    : {};
}

/** Settings as saved are not judged, so they never block another change. */
export function engineErrors(draft: EngineDraft, saved?: EngineConfiguration): EngineErrors {
  const { maximum, additional, spark, classifications } = draft;
  const start = engineDraft(saved);
  return {
    ...(maximum !== '' &&
      maximum !== start.maximum &&
      !isMaximum(maximum) && {
        maximum: `Enter a whole number from ${String(LEAST_DPUS)} to ${String(MOST_DPUS)}.`,
      }),
    ...(!same(additional, start.additional) && { additional: keyErrors(additional, 'key') }),
    ...(!same(spark, start.spark) && { spark: keyErrors(spark, 'key') }),
    ...(classifications.sent &&
      !same(classifications, start.classifications) && {
        classifications: classifications.rows.map(({ name, properties }) => ({
          ...nameError(name),
          properties: keyErrors(properties, 'key'),
        })),
      }),
  };
}

function settings(draft: EngineDraft): EngineConfiguration {
  const { coordinator, executor, maximum, classifications } = draft;
  const AdditionalConfigs = mapInput(draft.additional);
  const SparkProperties = mapInput(draft.spark);
  return {
    ...(coordinator !== undefined && { CoordinatorDpuSize: coordinator }),
    ...(executor !== undefined && { DefaultExecutorDpuSize: executor }),
    ...(maximum !== '' && { MaxConcurrentDpus: Number(maximum) }),
    ...(AdditionalConfigs && { AdditionalConfigs }),
    ...(SparkProperties && { SparkProperties }),
    ...(classifications.sent && {
      Classifications: classifications.rows.map(({ name, properties }) => {
        const Properties = mapInput(properties);
        return { ...(name !== undefined && { Name: name }), ...(Properties && { Properties }) };
      }),
    }),
  };
}

export const engineConfiguration = (draft: EngineDraft) => orNothing(settings(draft));

export const engineUpdates = (draft: EngineDraft, saved?: EngineConfiguration) =>
  replacement(settings(draft), settings(engineDraft(saved)));
