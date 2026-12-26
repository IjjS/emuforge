import type { QueryClient } from '@tanstack/react-query';

import { useTokenListing, type TokenListing } from '../../components/use-token-listing';
import { imageChoices } from './choices-queries';
import { invalidateConsoleOutput } from './console-queries';
import { IMAGE_OPERATIONS, listImageCatalogue, type CatalogueImage, type ImageScope } from './image-api';
import { EC2_KEY } from './queries';
import { invalidateSnapshots } from './snapshot-queries';

export const IMAGE_KEYS = {
  list: [...EC2_KEY, 'images'],
};

/** The images, the account's own alone when `own`, whose name contains `name` when a text is given. */
export function useImageListing(
  endpoint: string | undefined,
  own: boolean,
  name: string,
): TokenListing<CatalogueImage> {
  const scope: ImageScope = { ...(own && { owner: 'self' }), ...(name !== '' && { name: `*${name}*` }) };
  return useTokenListing({
    key: [...IMAGE_KEYS.list, scope],
    endpoint,
    operation: IMAGE_OPERATIONS.describeImages,
    read: (at, token, signal) => listImageCatalogue(at, scope, token, signal),
  });
}

/**
 * Reads every image list and the image choices of the forms again. Call it after handing over or showing the result
 * of a write that adds or removes an image.
 */
export function invalidateImages(client: QueryClient): void {
  void client.invalidateQueries({ queryKey: IMAGE_KEYS.list });
  void client.invalidateQueries({ queryKey: imageChoices(undefined).key });
}

/** Reads again what an image created from the instance `instanceId` changes: images, snapshots and its console. */
export function invalidateCreatedImage(client: QueryClient, instanceId: string): void {
  invalidateImages(client);
  invalidateSnapshots(client);
  void invalidateConsoleOutput(client, instanceId);
}
