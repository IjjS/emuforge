import {
  CreateImageCommand,
  DeregisterImageCommand,
  DescribeImagesCommand,
  RegisterImageCommand,
  type ArchitectureValues,
  type BlockDeviceMapping,
  type BootModeValues,
  type CreateImageCommandInput,
  type DescribeImagesCommandInput,
  type EbsBlockDevice,
  type Image as SdkImage,
  type RegisterImageCommandInput,
  type ResourceType,
  type TagSpecification,
  type VirtualizationType,
} from '@aws-sdk/client-ec2';

import type { TokenPage } from '../../components/use-token-listing';
import { sendEc2, tagsOf, text, withValues, type Tag } from '../../lib/ec2-client';
import type { TagRow } from '../../lib/tag-rows';
import type { VolumeType } from './volume-form';

export const IMAGE_OPERATIONS = {
  describeImages: 'DescribeImages',
  registerImage: 'RegisterImage',
  createImage: 'CreateImage',
  deregisterImage: 'DeregisterImage',
} as const;

export const IMAGES_PAGE_SIZE = 25;

export interface CatalogueImage {
  id: string;
  name?: string;
  state?: string;
  ownerId?: string;
  ownerAlias?: string;
  architecture?: string;
  isPublic?: boolean;
  rootDeviceType?: string;
  rootDeviceName?: string;
  description?: string;
  sourceInstanceId?: string;
  /** The snapshots behind the image's block devices, in the answer's order. */
  snapshotIds: string[];
  tags: Tag[];
}

/** What a list asks for: every image without `owner`, and every name without `name`, a pattern with `*`. */
export interface ImageScope {
  owner?: 'self';
  name?: string;
}

/** The EBS root volume of an image being registered. Without `snapshotId` it needs `size`. */
export interface ImageRootVolume {
  snapshotId?: string;
  size?: number;
  type?: VolumeType;
  deleteOnTermination?: boolean;
}

export interface ImageRegistration {
  name: string;
  rootDeviceName: string;
  /** Left out for an instance store root. */
  rootVolume?: ImageRootVolume;
  description?: string;
  architecture?: ArchitectureValues;
  virtualization?: VirtualizationType;
  enaSupport?: true;
  sriovNetSupport?: 'simple';
  bootMode?: BootModeValues;
  imdsSupport?: 'v2.0';
  tpmSupport?: 'v2.0';
  tags?: readonly TagRow[];
}

/** What changes for one attached device: it is left out of the image, or its deletion behavior is set. */
export type ImageDeviceChange = { device: string; exclude: true } | { device: string; deleteOnTermination: boolean };

export interface NewImage {
  instanceId: string;
  name: string;
  description?: string;
  skipReboot?: true;
  devices?: readonly ImageDeviceChange[];
  imageTags?: readonly TagRow[];
  snapshotTags?: readonly TagRow[];
}

function imageOf(raw: SdkImage): CatalogueImage[] {
  const id = text(raw.ImageId);
  if (id === undefined) return [];
  const snapshotIds = (raw.BlockDeviceMappings ?? []).flatMap(({ Ebs }) => text(Ebs?.SnapshotId) ?? []);
  return [
    withValues<CatalogueImage>(
      { id, snapshotIds, tags: tagsOf(raw.Tags) },
      {
        name: text(raw.Name),
        state: text(raw.State),
        ownerId: text(raw.OwnerId),
        ownerAlias: text(raw.ImageOwnerAlias),
        architecture: text(raw.Architecture),
        isPublic: raw.Public,
        rootDeviceType: text(raw.RootDeviceType),
        rootDeviceName: text(raw.RootDeviceName),
        description: text(raw.Description),
        sourceInstanceId: text(raw.SourceInstanceId),
      },
    ),
  ];
}

function tagSpecification(type: ResourceType, tags: readonly TagRow[] | undefined): TagSpecification[] {
  return tags?.length ? [{ ResourceType: type, Tags: tags.map(({ key, value }) => ({ Key: key, Value: value })) }] : [];
}

/** `items`, or nothing when there are none, so an empty list is left out of a request. */
function some<T>(items: T[]): T[] | undefined {
  return items.length === 0 ? undefined : items;
}

/** One page of the images of `scope`. */
export async function listImageCatalogue(
  endpoint: string,
  { owner, name }: ImageScope,
  token: string | undefined,
  signal: AbortSignal,
): Promise<TokenPage<CatalogueImage>> {
  const input = withValues<DescribeImagesCommandInput>(
    { MaxResults: IMAGES_PAGE_SIZE },
    {
      Owners: owner === undefined ? undefined : [owner],
      Filters: name === undefined ? undefined : [{ Name: 'name', Values: [name] }],
      NextToken: token,
    },
  );
  const output = await sendEc2(
    endpoint,
    IMAGE_OPERATIONS.describeImages,
    (client, abortSignal) => client.send(new DescribeImagesCommand(input), { abortSignal }),
    signal,
  );
  return withValues<TokenPage<CatalogueImage>>(
    { items: (output.Images ?? []).flatMap(imageOf) },
    { next: text(output.NextToken) },
  );
}

/** Registers an image and gives its ID. An EBS root is one mapping, always for the root device's own name. */
export async function registerImage(endpoint: string, image: ImageRegistration, signal: AbortSignal): Promise<string> {
  const { rootDeviceName, rootVolume } = image;
  const input = withValues<RegisterImageCommandInput>(
    { Name: image.name, RootDeviceName: rootDeviceName },
    {
      BlockDeviceMappings: rootVolume && [
        {
          DeviceName: rootDeviceName,
          Ebs: withValues<EbsBlockDevice>(
            {},
            {
              SnapshotId: rootVolume.snapshotId,
              VolumeSize: rootVolume.size,
              VolumeType: rootVolume.type,
              DeleteOnTermination: rootVolume.deleteOnTermination,
            },
          ),
        },
      ],
      Description: image.description,
      Architecture: image.architecture,
      VirtualizationType: image.virtualization,
      EnaSupport: image.enaSupport,
      SriovNetSupport: image.sriovNetSupport,
      BootMode: image.bootMode,
      ImdsSupport: image.imdsSupport,
      TpmSupport: image.tpmSupport,
      TagSpecifications: some(tagSpecification('image', image.tags)),
    },
  );
  const output = await sendEc2(
    endpoint,
    IMAGE_OPERATIONS.registerImage,
    (client, abortSignal) => client.send(new RegisterImageCommand(input), { abortSignal }),
    signal,
  );
  const id = text(output.ImageId);
  if (id === undefined) throw new Error('RegisterImage returned no image ID.');
  return id;
}

/** Creates an image of an instance, with a snapshot of each device it includes, and gives its ID. */
export async function createImage(endpoint: string, image: NewImage, signal: AbortSignal): Promise<string> {
  const mappings = (image.devices ?? []).map((change): BlockDeviceMapping =>
    'exclude' in change
      ? { DeviceName: change.device, NoDevice: '' }
      : { DeviceName: change.device, Ebs: { DeleteOnTermination: change.deleteOnTermination } },
  );
  const input = withValues<CreateImageCommandInput>(
    { InstanceId: image.instanceId, Name: image.name },
    {
      Description: image.description,
      NoReboot: image.skipReboot,
      BlockDeviceMappings: some(mappings),
      TagSpecifications: some([
        ...tagSpecification('image', image.imageTags),
        ...tagSpecification('snapshot', image.snapshotTags),
      ]),
    },
  );
  const output = await sendEc2(
    endpoint,
    IMAGE_OPERATIONS.createImage,
    (client, abortSignal) => client.send(new CreateImageCommand(input), { abortSignal }),
    signal,
  );
  const id = text(output.ImageId);
  if (id === undefined) throw new Error('CreateImage returned no image ID.');
  return id;
}

/** Deregisters an image. Its snapshots stay. */
export async function deregisterImage(endpoint: string, id: string, signal: AbortSignal): Promise<void> {
  await sendEc2(
    endpoint,
    IMAGE_OPERATIONS.deregisterImage,
    (client, abortSignal) => client.send(new DeregisterImageCommand({ ImageId: id }), { abortSignal }),
    signal,
  );
}
