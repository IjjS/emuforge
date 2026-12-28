import type { WorkGroupState } from '@aws-sdk/client-athena';

import { checkTagRows, type TagRow, type TagRowsCheck } from '../../../lib/tag-rows';
import {
  advancedConfiguration,
  advancedDraft,
  advancedErrors,
  advancedUpdates,
  type AdvancedDraft,
  type AdvancedErrors,
} from '../advanced/advanced';
import { orNothing, same } from '../advanced/collections';
import {
  resultConfiguration,
  resultDraft,
  resultErrors,
  resultUpdates,
  type ResultDraft,
  type ResultErrors,
} from '../results/result';
import type { FixedOption } from '../results/settings';
import type { WorkGroupDetail } from '../shared/work-groups';
import type { NewWorkGroup, WorkGroupChanges } from './requests';
import {
  orRemove,
  settingsConfiguration,
  settingsDraft,
  settingsErrors,
  settingsUpdates,
  type SettingsDraft,
  type SettingsErrors,
} from './settings';

// A new work group and an edit of one.
//
// saved   The group as read, on an edit. Leave it out on a create.
// draft   What the fields hold.
// send    `newWorkGroup(draft)` on a create, `workGroupChanges(draft, saved)` on an edit, which is `undefined` when
//         there is nothing to send. Send only while `hasErrors(groupErrors(draft, saved))` is false.

export interface GroupDraft {
  /** Fixed on an edit. */
  name: string;
  description: string;
  /** On an edit alone: a new group takes none. */
  state: WorkGroupState | undefined;
  /** On a create alone. */
  tags: readonly TagRow[];
  result: ResultDraft;
  settings: SettingsDraft;
  advanced: AdvancedDraft;
}

export function groupDraft(saved?: WorkGroupDetail): GroupDraft {
  const configuration = saved?.Configuration;
  return {
    name: saved?.Name ?? '',
    description: saved?.Description ?? '',
    state: saved?.State,
    tags: [],
    result: resultDraft(configuration?.ResultConfiguration),
    settings: settingsDraft(configuration),
    advanced: advancedDraft(configuration),
  };
}

export const STATES: readonly FixedOption<WorkGroupState>[] = [
  { value: 'ENABLED', description: 'Allow query submissions to this work group.' },
  { value: 'DISABLED', description: 'Refuse query submissions to this work group.' },
];

const MOST_DESCRIPTION = 1024;

export const NAME_RULE = '1 to 128 characters: letters, digits, periods, underscores and hyphens.';
export const DESCRIPTION_RULE = `Up to ${MOST_DESCRIPTION.toLocaleString('en-US')} characters.`;

export interface GroupErrors {
  name?: string;
  description?: string;
  /** By the row's place. */
  tags?: Pick<TagRowsCheck, 'errors' | 'valueErrors'>;
  result: ResultErrors;
  settings: SettingsErrors;
  advanced: AdvancedErrors;
}

function nameError(name: string): string | undefined {
  if (name === '') return 'Enter a name.';
  return /^[a-zA-Z0-9._-]{1,128}$/.test(name)
    ? undefined
    : 'Use 1 to 128 letters, digits, periods, underscores and hyphens.';
}

const checkTags = (tags: readonly TagRow[]) => checkTagRows(tags, undefined, { blankRows: true, lengths: true });

export function groupErrors(draft: GroupDraft, saved?: WorkGroupDetail): GroupErrors {
  const configuration = saved?.Configuration;
  const name = saved === undefined ? nameError(draft.name) : undefined;
  const isDescriptionLong =
    draft.description !== saved?.Description && [...draft.description].length > MOST_DESCRIPTION;
  const { errors, valueErrors } = checkTags(draft.tags);
  const savedResult = configuration?.ResultConfiguration;
  const { owner, ...result } = resultErrors(draft.result, savedResult);
  return {
    ...(name !== undefined && { name }),
    ...(isDescriptionLong && { description: `Use up to ${MOST_DESCRIPTION.toLocaleString('en-US')} characters.` }),
    tags: { errors, valueErrors },
    result: {
      ...result,
      ...(owner !== undefined && {
        owner: orRemove(owner, draft.result.owner, savedResult?.ExpectedBucketOwner, 'expected bucket owner'),
      }),
    },
    settings: settingsErrors(draft.settings, configuration),
    advanced: advancedErrors(draft.advanced, configuration),
  };
}

export function newWorkGroup({ name, description, tags, result, settings, advanced }: GroupDraft): NewWorkGroup {
  const ResultConfiguration = resultConfiguration(result);
  const Configuration = orNothing({
    ...(ResultConfiguration && { ResultConfiguration }),
    ...settingsConfiguration(settings),
    ...advancedConfiguration(advanced),
  });
  const Tags = checkTags(tags).tags.map(({ key, value }) => ({ Key: key, Value: value }));
  return {
    Name: name,
    ...(description !== '' && { Description: description }),
    ...(Configuration && { Configuration }),
    ...(Tags.length > 0 && { Tags }),
  };
}

export function workGroupChanges(draft: GroupDraft, saved: WorkGroupDetail): WorkGroupChanges | undefined {
  const { description, state, result, settings, advanced } = draft;
  const { Configuration: configuration } = saved;
  const ResultConfigurationUpdates = resultUpdates(result, configuration?.ResultConfiguration);
  const ConfigurationUpdates = orNothing({
    ...(ResultConfigurationUpdates && { ResultConfigurationUpdates }),
    ...settingsUpdates(settings, configuration),
    ...advancedUpdates(advanced, configuration),
  });
  const changes = orNothing({
    ...(description !== (saved.Description ?? '') && { Description: description }),
    ...(state !== undefined && state !== saved.State && { State: state }),
    ...(ConfigurationUpdates && { ConfigurationUpdates }),
  });
  return changes && { WorkGroup: saved.Name, ...changes };
}

/** Every error there is, with its place. A list without errors says as much as no list. */
function errorsIn(errors: unknown, place = ''): string[] {
  if (typeof errors !== 'object' || errors === null) return errors === undefined ? [] : [`${place} ${String(errors)}`];
  return Object.entries(errors).flatMap(([part, error]) => errorsIn(error, `${place}/${part}`));
}

/**
 * Whether the draft differs from what the form opened with: in what would be sent, or in an entry that cannot be sent.
 * What a field that is not shown still holds does not count.
 */
export function isChanged(draft: GroupDraft, saved?: WorkGroupDetail): boolean {
  const shown = (each: GroupDraft) => [
    saved === undefined ? newWorkGroup(each) : workGroupChanges(each, saved),
    errorsIn(groupErrors(each, saved)),
  ];
  return !same(shown(draft), shown(groupDraft(saved)));
}
