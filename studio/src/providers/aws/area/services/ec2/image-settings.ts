import type { ArchitectureValues, BootModeValues, VirtualizationType } from '@aws-sdk/client-ec2';

import { withValues } from '../../lib/ec2-client';
import { checkTagRows, type TagRow, type TagRowsCheck } from '../../lib/tag-rows';
import type { ImageDeviceChange, ImageRegistration, ImageRootVolume } from './image-api';
import type { InstanceSource } from './instance-source-api';
import type { VolumeSnapshot } from './volume-api';
import type { VolumeType } from './volume-form';

// The fixed choices of the two image forms, what each of them sends, and the checks made before a request.

/** A fixed choice; `''` leaves its setting out of the request. */
export interface ImageOption<T extends string = string> {
  value: T;
  label: string;
  description: string;
}

/** The first choice of an optional setting: nothing is sent for it. */
function unset(setting: string, more = ''): ImageOption<''> {
  return { value: '', label: 'Not set', description: `Leave ${setting} out of the request.${more}` };
}

function setTo<T extends string>(setting: string, values: readonly T[]): ImageOption<T>[] {
  return values.map((value) => ({ value, label: value, description: `Set ${setting} to ${value}.` }));
}

export const ARCHITECTURE_OPTIONS: readonly ImageOption<ArchitectureValues | ''>[] = [
  unset('the architecture', ' The emulator’s default may not match your instance type.'),
  ...setTo<ArchitectureValues>('the architecture', ['i386', 'x86_64', 'arm64', 'x86_64_mac', 'arm64_mac']),
];

export const VIRTUALIZATION_OPTIONS: readonly ImageOption<VirtualizationType | ''>[] = [
  unset('the virtualization type'),
  ...setTo<VirtualizationType>('the virtualization type', ['hvm', 'paravirtual']),
];

export const BOOT_MODE_OPTIONS: readonly ImageOption<BootModeValues | ''>[] = [
  unset('the boot mode'),
  ...setTo<BootModeValues>('the boot mode', ['legacy-bios', 'uefi', 'uefi-preferred']),
];

export const ROOT_VOLUME_TYPE_OPTIONS: readonly ImageOption<VolumeType | ''>[] = [
  unset('the volume type'),
  ...setTo<VolumeType>('the volume type', ['standard', 'io1', 'io2', 'gp2', 'sc1', 'st1', 'gp3']),
];

export type Deletion = '' | 'delete' | 'keep';

/** What happens to a volume when an instance launched from the image is terminated. */
export const DELETION_OPTIONS: readonly ImageOption<Deletion>[] = [
  unset('the deletion behavior'),
  { value: 'delete', label: 'Delete the volume', description: 'Send true for delete on termination.' },
  { value: 'keep', label: 'Keep the volume', description: 'Send false for delete on termination.' },
];

function deletes(deletion: Deletion): boolean | undefined {
  return deletion === '' ? undefined : deletion === 'delete';
}

export type RootType = 'instance-store' | 'ebs';

export interface RegistrationSettings {
  name: string;
  description: string;
  architecture: ArchitectureValues | '';
  rootDeviceName: string;
  rootType: RootType;
  snapshot: VolumeSnapshot | undefined;
  size: string;
  volumeType: VolumeType | '';
  deletion: Deletion;
  virtualization: VirtualizationType | '';
  bootMode: BootModeValues | '';
  ena: boolean;
  sriov: boolean;
  imds: boolean;
  tpm: boolean;
  tags: TagRow[];
}

export const NEW_REGISTRATION: RegistrationSettings = {
  name: '',
  description: '',
  architecture: '',
  rootDeviceName: '',
  rootType: 'instance-store',
  snapshot: undefined,
  size: '',
  volumeType: '',
  deletion: '',
  virtualization: '',
  bootMode: '',
  ena: false,
  sriov: false,
  imds: false,
  tpm: false,
  tags: [],
};

export const IMAGE_NAME_RULE =
  '3 to 128 characters. Use letters, numbers, parentheses, periods, hyphens, slashes or underscores.';
export const IMAGE_DESCRIPTION_RULE = 'Up to 255 characters.';

const NAME_CHARACTERS = /^[A-Za-z0-9().\-/_]*$/;
const DESCRIPTION_LENGTH = 255;

export type RegistrationField = 'name' | 'description' | 'rootDeviceName' | 'size';

export interface RegistrationCheck {
  errors: Partial<Record<RegistrationField, string>>;
  tags: TagRowsCheck;
  /** What is sent; meant only when nothing failed. */
  image: ImageRegistration;
}

/** Whether anything the form shows differs from an empty form. The EBS fields are shown only for an EBS root. */
export function registrationChanged(settings: RegistrationSettings): boolean {
  const { tags, rootType, name, description, architecture, rootDeviceName } = settings;
  const { virtualization, bootMode, ena, sriov, imds, tpm } = settings;
  return (
    rootType !== NEW_REGISTRATION.rootType ||
    tags.length > 0 ||
    [name, description, architecture, rootDeviceName, virtualization, bootMode].some((value) => value !== '') ||
    [ena, sriov, imds, tpm].some(Boolean)
  );
}

function sizeError(size: string, snapshot: VolumeSnapshot | undefined): string | undefined {
  if (size === '') return snapshot === undefined ? 'Choose a snapshot or enter a size.' : undefined;
  return /^\d+$/.test(size) && Number.isSafeInteger(Number(size)) ? undefined : 'Enter a whole number.';
}

export function checkRegistration(settings: RegistrationSettings): RegistrationCheck {
  const { name, description, rootDeviceName, snapshot } = settings;
  const ebs = settings.rootType === 'ebs';
  const size = settings.size.trim();
  const tags = checkTagRows(settings.tags);
  const errors: RegistrationCheck['errors'] = {};

  if (name === '') {
    errors.name = 'Enter a name.';
  } else if (!NAME_CHARACTERS.test(name)) {
    errors.name = 'Use only letters, numbers, parentheses, periods, hyphens, slashes or underscores.';
  } else if (name.length < 3 || name.length > 128) {
    errors.name = 'Enter 3 to 128 characters.';
  }
  if ([...description].length > DESCRIPTION_LENGTH) errors.description = 'Enter up to 255 characters.';
  if (rootDeviceName.trim() === '') errors.rootDeviceName = 'Enter a root device name.';
  const sizeFault = ebs ? sizeError(size, snapshot) : undefined;
  if (sizeFault !== undefined) errors.size = sizeFault;

  const image = withValues<ImageRegistration>(
    { name, rootDeviceName },
    {
      rootVolume: ebs
        ? withValues<ImageRootVolume>(
            {},
            {
              snapshotId: snapshot?.id,
              size: size === '' ? undefined : Number(size),
              type: settings.volumeType || undefined,
              deleteOnTermination: deletes(settings.deletion),
            },
          )
        : undefined,
      description: description || undefined,
      architecture: settings.architecture || undefined,
      virtualization: settings.virtualization || undefined,
      enaSupport: settings.ena || undefined,
      sriovNetSupport: settings.sriov ? 'simple' : undefined,
      bootMode: settings.bootMode || undefined,
      imdsSupport: settings.imds ? 'v2.0' : undefined,
      tpmSupport: settings.tpm ? 'v2.0' : undefined,
      tags: tags.tags.length > 0 ? tags.tags : undefined,
    },
  );
  return { errors, tags, image };
}

/** A device of the source as the form shows it. */
export interface SourceDevice {
  /** What its edit is held by: its path, and the volume there. */
  key: string;
  device?: string;
  volumeId?: string;
  root: boolean;
  /** The root stays in the image; with no root device named, any of them may be it. */
  canExclude: boolean;
}

export function sourceDevices({ devices, rootDeviceName }: InstanceSource): SourceDevice[] {
  return devices.map(({ device, volumeId }, index) => {
    const root = device !== undefined && device === rootDeviceName;
    return withValues<SourceDevice>(
      {
        key: JSON.stringify([device ?? index, volumeId]),
        root,
        canExclude: device !== undefined && rootDeviceName !== undefined && !root,
      },
      { device, volumeId },
    );
  });
}

export interface DeviceEdit {
  exclude: boolean;
  deletion: Deletion;
}

export const NO_DEVICE_EDIT: DeviceEdit = { exclude: false, deletion: '' };

/** What the edits of the source's present devices send, in the devices' order; an untouched device sends nothing. */
export function deviceChanges(
  devices: readonly SourceDevice[],
  edits: Readonly<Record<string, DeviceEdit>>,
): ImageDeviceChange[] {
  return devices.flatMap(({ key, device, canExclude }): ImageDeviceChange[] => {
    const { exclude, deletion } = edits[key] ?? NO_DEVICE_EDIT;
    if (device === undefined) return [];
    if (exclude && canExclude) return [{ device, exclude: true }];
    const deleteOnTermination = deletes(deletion);
    return deleteOnTermination === undefined ? [] : [{ device, deleteOnTermination }];
  });
}
