import type { ChoiceSource } from '../../components/use-paged-choices';
import { EC2_KEYS } from './queries';
import { DESCRIBE_MANAGED_PREFIX_LISTS, listManagedPrefixListChoices, type PrefixListChoice } from './rule-choices-api';

/** The managed prefix lists as a field's source, read again from the first page on every opening. */
export function prefixListChoices(endpoint: string | undefined): ChoiceSource<PrefixListChoice> {
  return {
    key: EC2_KEYS.choices('prefix-lists'),
    endpoint,
    operation: DESCRIBE_MANAGED_PREFIX_LISTS,
    filtering: 'local',
    readAgainOnOpen: true,
    read: async (at, _text, token, signal) => {
      const page = await listManagedPrefixListChoices(at, token, signal);
      return page.nextToken === undefined ? { items: page.choices } : { items: page.choices, next: page.nextToken };
    },
    optionOf: ({ id, name, family, owner }) => ({
      value: id,
      label: name ?? id,
      description: [id, family, owner === undefined ? undefined : `Owner ${owner}`].filter(Boolean).join(' · '),
    }),
  };
}
