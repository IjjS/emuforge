import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';

import type { ChoiceSource } from '../../components/use-paged-choices';
import { noEndpoint, useTokenListing, type TokenListing } from '../../components/use-token-listing';
import { EC2_KEY } from './queries';
import {
  deleteLaunchTemplate,
  listLaunchTemplates,
  TEMPLATE_LIST_OPERATIONS,
  type LaunchTemplate,
} from './template-list-api';

/** Every read of launch templates starts with `all`, so one invalidation covers the list, choices and previews. */
export const TEMPLATE_KEYS = {
  all: [...EC2_KEY, 'launch-templates'],
  list: [...EC2_KEY, 'launch-templates', 'list'],
  choices: [...EC2_KEY, 'launch-templates', 'choices'],
  defaultVersion: (id: string | undefined) => [...EC2_KEY, 'launch-templates', 'default-version', id],
};

/** Reads launch templates again after one was created or deleted. */
export async function invalidateTemplates(client: QueryClient): Promise<void> {
  const reads = { queryKey: TEMPLATE_KEYS.all };
  // A first read still in flight has no data, so invalidating alone would keep its answer from before the change.
  await client.cancelQueries(reads);
  void client.invalidateQueries(reads);
}

export function useTemplateListing(endpoint: string | undefined): TokenListing<LaunchTemplate> {
  return useTokenListing({
    key: TEMPLATE_KEYS.list,
    endpoint,
    operation: TEMPLATE_LIST_OPERATIONS.describeLaunchTemplates,
    read: listLaunchTemplates,
  });
}

/** Deletes one template by ID. A refusal reads the templates again too, as the row may be gone already. */
export function useDeleteTemplate(endpoint: string | undefined): (id: string, signal: AbortSignal) => Promise<void> {
  const client = useQueryClient();
  return useCallback(
    async (id, signal) => {
      try {
        await deleteLaunchTemplate(endpoint ?? noEndpoint(), id, signal);
      } finally {
        void invalidateTemplates(client);
      }
    },
    [endpoint, client],
  );
}

export function templateChoices(endpoint: string | undefined): ChoiceSource<LaunchTemplate> {
  return {
    key: TEMPLATE_KEYS.choices,
    endpoint,
    operation: TEMPLATE_LIST_OPERATIONS.describeLaunchTemplates,
    readAgainOnOpen: true,
    read: (at, _text, token, signal) => listLaunchTemplates(at, token, signal),
    optionOf: ({ id, name, defaultVersion }) => ({
      value: id,
      label: name ?? id,
      description: [
        name === undefined ? undefined : id,
        defaultVersion === undefined ? undefined : `Default version ${String(defaultVersion)}`,
      ]
        .filter(Boolean)
        .join(' · '),
    }),
  };
}
