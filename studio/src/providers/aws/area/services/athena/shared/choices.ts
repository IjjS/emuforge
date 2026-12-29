import type { ChoiceOption, ChoiceSource } from '../../../components/use-paged-choices';
import { LIST_DATA_CATALOGS, LIST_DATABASES, listDataCatalogs, listDatabases } from './catalogs';
import type { ListedDatabase, ListedDataCatalog } from './catalogs';
import { LIST_WORK_GROUPS, listWorkGroups, type ListedWorkGroup } from './work-groups';

// Choices for `ChoiceSelect`: read again on every opening, a page at a time, a typed text narrowing what was read.

const choiceKey = (...parts: readonly unknown[]) => ['aws', 'athena', 'choices', ...parts];

/** A name with what the emulator said of it. What it left out or left blank is left out here. */
function described(name: string, description: string | undefined, tags: readonly (string | undefined)[]): ChoiceOption {
  const given = tags.filter((tag) => tag !== undefined);
  return {
    value: name,
    label: name,
    ...(description?.trim() && { description }),
    ...(given.length > 0 && { tags: given }),
  };
}

const named = (label: string, value: string | undefined) => (value ? `${label} ${value}` : undefined);

/** Every group, disabled ones included: they can still be read, and a write reports its own refusal. */
export function workGroupChoices(endpoint: string | undefined): ChoiceSource<ListedWorkGroup> {
  return {
    key: choiceKey('work-groups'),
    endpoint,
    operation: LIST_WORK_GROUPS,
    filtering: 'local',
    readAgainOnOpen: true,
    read: (at, _text, token, signal) => listWorkGroups(at, { token }, signal),
    optionOf: ({ Name, State, Description, EngineVersion }) =>
      described(Name, Description, [
        State,
        named('Engine', EngineVersion?.SelectedEngineVersion),
        named('Effective', EngineVersion?.EffectiveEngineVersion),
      ]),
  };
}

export function dataCatalogChoices(endpoint: string | undefined): ChoiceSource<ListedDataCatalog> {
  return {
    key: choiceKey('data-catalogs'),
    endpoint,
    operation: LIST_DATA_CATALOGS,
    filtering: 'local',
    readAgainOnOpen: true,
    read: (at, _text, token, signal) => listDataCatalogs(at, { token }, signal),
    optionOf: ({ CatalogName, Type, Status }) => described(CatalogName, undefined, [Type, Status]),
  };
}

/** The databases of `catalog`. Nothing is read without one, and the field says so through its `lockedBy`. */
export function databaseChoices(
  endpoint: string | undefined,
  catalog: string | undefined,
): ChoiceSource<ListedDatabase> {
  return {
    key: choiceKey('databases', catalog),
    endpoint,
    operation: LIST_DATABASES,
    filtering: 'local',
    ready: catalog !== undefined,
    readAgainOnOpen: true,
    read: async (at, _text, token, signal) =>
      catalog === undefined ? { items: [] } : listDatabases(at, catalog, { token }, signal),
    optionOf: ({ Name, Description }) => described(Name, Description, []),
  };
}
