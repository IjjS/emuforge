import type { SecurityGroupChoice } from '../../components/security-group-choices';
import type { AvailabilityZone } from '../../lib/ec2-availability-zones';
import { withValues } from '../../lib/ec2-client';
import type { SubnetChoice } from '../../lib/ec2-network-choices';
import type { TagRow } from '../../lib/tag-rows';
import type { ImageChoice, InstanceTypeChoice } from './choices-api';
import type { InstanceProfileChoice } from './instance-profile-choices';
import type { KeyPair } from './key-pair-api';
import type { NewLaunchTemplate, TemplateInterface, TemplateVpc } from './template-create-api';

export const TEMPLATE_NAME_RULE =
  '3 to 128 characters. Use letters, numbers, hyphens, parentheses, periods, slashes or underscores.';
export const VERSION_DESCRIPTION_RULE = 'Up to 255 characters.';
export const WHOLE_NUMBER = 'Enter a whole number.';
export const CPU_PAIR = 'Enter both core count and threads per core.';

/** The settings with a fixed set of values. An absent one is left out of the request. */
export interface FixedSettings {
  tenancy: NewLaunchTemplate['tenancy'];
  terminationProtection: boolean | undefined;
  stopProtection: boolean | undefined;
  shutdownBehavior: NewLaunchTemplate['shutdownBehavior'];
  monitoring: boolean | undefined;
  ebsOptimized: boolean | undefined;
  cpuCredits: NewLaunchTemplate['cpuCredits'];
  metadataTokens: NewLaunchTemplate['metadataTokens'];
  metadataTags: NewLaunchTemplate['metadataTags'];
  marketType: NewLaunchTemplate['marketType'];
  enclave: NewLaunchTemplate['enclave'];
  autoRecovery: NewLaunchTemplate['autoRecovery'];
  hostnameType: NewLaunchTemplate['hostnameType'];
  capacityReservationPreference: NewLaunchTemplate['capacityReservationPreference'];
}

export type NetworkMode = 'default' | 'subnet';

export interface TemplateForm extends FixedSettings {
  name: string;
  versionDescription: string;
  templateTags: TagRow[];
  image: ImageChoice | undefined;
  type: InstanceTypeChoice | undefined;
  keyPair: KeyPair | undefined;
  profile: InstanceProfileChoice | undefined;
  /** Each mode keeps its own draft; only the chosen mode's is sent. */
  network: NetworkMode;
  zone: AvailabilityZone | undefined;
  defaultGroups: SecurityGroupChoice[];
  /** The default VPC `defaultGroups` were chosen in; absent with no group chosen. */
  defaultGroupsVpc: string | undefined;
  vpc: TemplateVpc | undefined;
  subnet: SubnetChoice | undefined;
  subnetGroups: SecurityGroupChoice[];
  publicIp: false | undefined;
  userData: string;
  instanceTags: TagRow[];
  volumeTags: TagRow[];
  coreCount: string;
  threadsPerCore: string;
  hopLimit: string;
}

export const EMPTY_TEMPLATE: TemplateForm = {
  name: '',
  versionDescription: '',
  templateTags: [],
  image: undefined,
  type: undefined,
  keyPair: undefined,
  profile: undefined,
  network: 'default',
  zone: undefined,
  defaultGroups: [],
  defaultGroupsVpc: undefined,
  vpc: undefined,
  subnet: undefined,
  subnetGroups: [],
  publicIp: undefined,
  tenancy: undefined,
  terminationProtection: undefined,
  stopProtection: undefined,
  shutdownBehavior: undefined,
  userData: '',
  instanceTags: [],
  volumeTags: [],
  monitoring: undefined,
  ebsOptimized: undefined,
  cpuCredits: undefined,
  coreCount: '',
  threadsPerCore: '',
  metadataTokens: undefined,
  hopLimit: '',
  metadataTags: undefined,
  marketType: undefined,
  enclave: undefined,
  autoRecovery: undefined,
  hostnameType: undefined,
  capacityReservationPreference: undefined,
};

/** Whether anything entered or chosen differs from the empty form. */
export function templateFormChanged(form: TemplateForm): boolean {
  return (Object.keys(EMPTY_TEMPLATE) as (keyof TemplateForm)[]).some((name) => {
    const value = form[name];
    return Array.isArray(value) ? value.length > 0 : value !== EMPTY_TEMPLATE[name];
  });
}

/** The zone the instance type must be offered in: the subnet's, or the one chosen for the default network. */
export function templateZone(form: TemplateForm): string | undefined {
  return form.network === 'subnet' ? form.subnet?.zone : form.zone?.name;
}

/**
 * Why a template with the type `type` can't be sent while the types offered in `zone` can't be read, and what gets out.
 * A zone chosen for the default network can be left out like the type; a subnet's comes with the subnet.
 */
export function uncheckedTypeWarning(
  { network }: Pick<TemplateForm, 'network'>,
  type: string,
  zone: string,
  retryable: boolean,
): string {
  const [place, ways] =
    network === 'subnet'
      ? [`${zone}, the subnet’s Availability Zone`, 'choose “Chosen by the emulator” for the instance type']
      : [zone, 'choose “Chosen by the emulator” for the instance type or the Availability Zone'];
  const next = retryable ? `Retry, or ${ways}` : `${ways.charAt(0).toUpperCase()}${ways.slice(1)}`;
  return `${type} can’t be checked against ${place}. ${next} to create the template.`;
}

/** The fields a check can refuse, in the form's order. */
export const CHECKED_FIELDS = [
  'name',
  'versionDescription',
  'image',
  'vpc',
  'subnet',
  'coreCount',
  'threadsPerCore',
  'hopLimit',
] as const;

export type CheckedField = (typeof CHECKED_FIELDS)[number];
export type TemplateErrors = Partial<Record<CheckedField, string>>;

function wholeNumber(value: string): number | undefined {
  const number = Number(value);
  return /^\d+$/.test(value) && Number.isSafeInteger(number) ? number : undefined;
}

function nameError(name: string): string | undefined {
  if (name === '') return 'Enter a name.';
  if (!/^[A-Za-z0-9().\-/_]*$/.test(name)) {
    return 'Use only letters, numbers, hyphens, parentheses, periods, slashes or underscores.';
  }
  return name.length < 3 || name.length > 128 ? 'A name has 3 to 128 characters.' : undefined;
}

function cpuError(value: string, other: string): string | undefined {
  if (value === '') return other === '' ? undefined : CPU_PAIR;
  return wholeNumber(value) === undefined ? WHOLE_NUMBER : undefined;
}

/** What is wrong with the form, field by field; tags are checked with their rows. */
export function templateErrors(form: TemplateForm): TemplateErrors {
  const subnetMode = form.network === 'subnet';
  return withValues<TemplateErrors>(
    {},
    {
      name: nameError(form.name),
      versionDescription:
        [...form.versionDescription].length > 255 ? 'A version description can have up to 255 characters.' : undefined,
      image: form.image === undefined ? 'Choose an image.' : undefined,
      vpc: subnetMode && form.vpc === undefined ? 'Choose a VPC.' : undefined,
      subnet: subnetMode && form.vpc !== undefined && form.subnet === undefined ? 'Choose a subnet.' : undefined,
      coreCount: cpuError(form.coreCount, form.threadsPerCore),
      threadsPerCore: cpuError(form.threadsPerCore, form.coreCount),
      hopLimit: form.hopLimit !== '' && wholeNumber(form.hopLimit) === undefined ? WHOLE_NUMBER : undefined,
    },
  );
}

/** The checked tags of each target. */
export interface TemplateTags {
  template: TagRow[];
  instance: TagRow[];
  volume: TagRow[];
}

function someOf<T>(values: T[]): T[] | undefined {
  return values.length === 0 ? undefined : values;
}

function groupIds(groups: readonly SecurityGroupChoice[]): string[] | undefined {
  return someOf(groups.map(({ id }) => id));
}

/** The request of a form that passed its checks: what was entered or chosen, and the chosen network alone. */
export function newTemplateOf(form: TemplateForm, image: ImageChoice, tags: TemplateTags): NewLaunchTemplate {
  const subnet = form.network === 'subnet' ? form.subnet : undefined;
  const coreCount = wholeNumber(form.coreCount);
  const threadsPerCore = wholeNumber(form.threadsPerCore);
  return withValues<NewLaunchTemplate>(
    { name: form.name, imageId: image.id },
    {
      versionDescription: form.versionDescription === '' ? undefined : form.versionDescription,
      templateTags: someOf(tags.template),
      instanceType: form.type?.type,
      keyName: form.keyPair?.name,
      instanceProfileName: form.profile?.name,
      ...(form.network === 'default' ? { securityGroupIds: groupIds(form.defaultGroups), zone: form.zone?.name } : {}),
      networkInterface:
        subnet &&
        withValues<TemplateInterface>(
          { subnetId: subnet.id },
          { securityGroupIds: groupIds(form.subnetGroups), associatePublicIp: form.publicIp },
        ),
      tenancy: form.tenancy,
      terminationProtection: form.terminationProtection,
      stopProtection: form.stopProtection,
      shutdownBehavior: form.shutdownBehavior,
      userData: form.userData === '' ? undefined : form.userData,
      instanceTags: someOf(tags.instance),
      volumeTags: someOf(tags.volume),
      monitoring: form.monitoring,
      ebsOptimized: form.ebsOptimized,
      cpuCredits: form.cpuCredits,
      cpuOptions: coreCount === undefined || threadsPerCore === undefined ? undefined : { coreCount, threadsPerCore },
      metadataTokens: form.metadataTokens,
      metadataHopLimit: wholeNumber(form.hopLimit),
      metadataTags: form.metadataTags,
      marketType: form.marketType,
      enclave: form.enclave,
      autoRecovery: form.autoRecovery,
      hostnameType: form.hostnameType,
      capacityReservationPreference: form.capacityReservationPreference,
    },
  );
}
