import { useTokenListing } from '../../components/use-token-listing';
import { DESCRIBE_IMAGES, IMAGES_PAGE_SIZE, listImages, type ImageChoice } from './images-api';

export const imageListingKey = (name: string | undefined, choice: ImageChoice) => [
  'ecr',
  'images',
  name,
  choice,
  IMAGES_PAGE_SIZE,
] as const;

export function useImagesListing(endpoint: string | undefined, name: string | undefined, choice: ImageChoice) {
  return useTokenListing({
    key: imageListingKey(name, choice),
    endpoint,
    enabled: name !== undefined,
    operation: DESCRIBE_IMAGES,
    read: (origin, token, signal) => {
      if (name === undefined) throw new Error('The repository is not known yet.');
      return listImages(origin, name, choice, token, signal);
    },
  });
}
