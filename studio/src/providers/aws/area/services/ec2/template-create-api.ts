import {
  CreateLaunchTemplateCommand,
  DescribeVpcsCommand,
  type _InstanceType,
  type RequestLaunchTemplateData,
  type ResourceType,
} from '@aws-sdk/client-ec2';

import { sendEc2, text, withValues } from '../../lib/ec2-client';
import { NETWORK_CHOICE_OPERATIONS, paged, pageOf, type ChoicePage } from '../../lib/ec2-network-choices';
import type { TagRow } from '../../lib/tag-rows';
import type { InstanceTypeChoice } from './choices-api';
import { encodeLaunchUserData } from './launch-api';

export const CREATE_TEMPLATE_OPERATION = 'CreateLaunchTemplate';

/** A VPC as the template form offers it. A value the answer lacks is absent. */
export interface TemplateVpc {
  id: string;
  cidr?: string;
  state?: string;
}

/** One page of every VPC: `DescribeVpcs` with no filter. */
export async function listTemplateVpcs(
  endpoint: string,
  token: string | undefined,
  signal: AbortSignal,
): Promise<ChoicePage<TemplateVpc>> {
  const output = await sendEc2(
    endpoint,
    NETWORK_CHOICE_OPERATIONS.describeVpcs,
    (client, abortSignal) => client.send(new DescribeVpcsCommand(paged([], token)), { abortSignal }),
    signal,
  );
  const choices = (output.Vpcs ?? []).flatMap((vpc) => {
    const id = text(vpc.VpcId);
    return id === undefined
      ? []
      : [withValues<TemplateVpc>({ id }, { cidr: text(vpc.CidrBlock), state: text(vpc.State) })];
  });
  return pageOf(choices, output.NextToken);
}

/** What an instance type must fit: the image's architecture, and the types its zone offers. Absent, it limits nothing. */
export interface TypeLimits {
  architecture?: string | undefined;
  offerings?: ReadonlySet<string> | undefined;
}

/** Whether `choice` runs the image's architecture and is offered in the zone. */
export function typeFitsTemplate(choice: InstanceTypeChoice, { architecture, offerings }: TypeLimits): boolean {
  return (
    (architecture === undefined || choice.architectures.includes(architecture)) &&
    (offerings === undefined || offerings.has(choice.type))
  );
}

/** The one new primary interface of a template that names its subnet. */
export interface TemplateInterface {
  subnetId: string;
  securityGroupIds?: readonly string[];
  /** Absent, the subnet's own setting decides. */
  associatePublicIp?: false;
}

/** What the form saves. An absent setting is left out of the request; an explicit `false` is sent. */
export interface NewLaunchTemplate {
  name: string;
  imageId: string;
  versionDescription?: string;
  templateTags?: readonly TagRow[];
  instanceType?: string;
  keyName?: string;
  instanceProfileName?: string;
  /** Groups and zone of the default network; `networkInterface` takes their place. */
  securityGroupIds?: readonly string[];
  zone?: string;
  networkInterface?: TemplateInterface;
  tenancy?: 'default' | 'dedicated';
  terminationProtection?: boolean;
  stopProtection?: boolean;
  shutdownBehavior?: 'stop' | 'terminate';
  /** As typed; it is encoded for the request. */
  userData?: string;
  instanceTags?: readonly TagRow[];
  volumeTags?: readonly TagRow[];
  monitoring?: boolean;
  ebsOptimized?: boolean;
  metadataTokens?: 'optional' | 'required';
  metadataHopLimit?: number;
  metadataTags?: 'enabled' | 'disabled';
  cpuCredits?: 'standard' | 'unlimited';
  cpuOptions?: { coreCount: number; threadsPerCore: number };
  marketType?: 'spot';
  enclave?: true;
  autoRecovery?: 'default' | 'disabled';
  hostnameType?: 'ip-name' | 'resource-name';
  capacityReservationPreference?: 'none';
}

/** One warning of an answer that still saved the template. */
export interface TemplateWarning {
  code?: string;
  message?: string;
}

export interface CreatedLaunchTemplate {
  id: string;
  warnings: TemplateWarning[];
}

/** `members` without the absent ones; `undefined` when none is left, so no empty structure is sent. */
function given<T extends object>(members: { [K in keyof T]?: T[K] | undefined }): T | undefined {
  const kept = withValues<T>({} as T, members);
  return Object.keys(kept).length === 0 ? undefined : kept;
}

function listed<T>(values: readonly T[] | undefined): T[] | undefined {
  return values === undefined || values.length === 0 ? undefined : [...values];
}

function tagsFor(resource: ResourceType, tags: readonly TagRow[] | undefined) {
  return tags === undefined || tags.length === 0
    ? []
    : [{ ResourceType: resource, Tags: tags.map(({ key, value }) => ({ Key: key, Value: value })) }];
}

function dataOf(template: NewLaunchTemplate): RequestLaunchTemplateData {
  const { networkInterface, cpuOptions } = template;
  return withValues<RequestLaunchTemplateData>(
    { ImageId: template.imageId },
    {
      // A type as the emulator listed it; the SDK's list of names is not the emulator's.
      InstanceType: template.instanceType as _InstanceType | undefined,
      KeyName: template.keyName,
      IamInstanceProfile: given({ Name: template.instanceProfileName }),
      SecurityGroupIds: networkInterface === undefined ? listed(template.securityGroupIds) : undefined,
      NetworkInterfaces: networkInterface && [
        withValues<NonNullable<RequestLaunchTemplateData['NetworkInterfaces']>[number]>(
          { DeviceIndex: 0, SubnetId: networkInterface.subnetId },
          {
            Groups: listed(networkInterface.securityGroupIds),
            AssociatePublicIpAddress: networkInterface.associatePublicIp,
          },
        ),
      ],
      Placement: given({
        AvailabilityZone: networkInterface === undefined ? template.zone : undefined,
        Tenancy: template.tenancy,
      }),
      DisableApiTermination: template.terminationProtection,
      DisableApiStop: template.stopProtection,
      InstanceInitiatedShutdownBehavior: template.shutdownBehavior,
      UserData: encodeLaunchUserData(template.userData ?? ''),
      TagSpecifications: listed([
        ...tagsFor('instance', template.instanceTags),
        ...tagsFor('volume', template.volumeTags),
      ]),
      Monitoring: given({ Enabled: template.monitoring }),
      EbsOptimized: template.ebsOptimized,
      MetadataOptions: given({
        HttpTokens: template.metadataTokens,
        HttpPutResponseHopLimit: template.metadataHopLimit,
        InstanceMetadataTags: template.metadataTags,
      }),
      CreditSpecification: template.cpuCredits && { CpuCredits: template.cpuCredits },
      CpuOptions: cpuOptions && { CoreCount: cpuOptions.coreCount, ThreadsPerCore: cpuOptions.threadsPerCore },
      InstanceMarketOptions: given({ MarketType: template.marketType }),
      EnclaveOptions: given({ Enabled: template.enclave }),
      MaintenanceOptions: given({ AutoRecovery: template.autoRecovery }),
      PrivateDnsNameOptions: given({ HostnameType: template.hostnameType }),
      CapacityReservationSpecification: given({
        CapacityReservationPreference: template.capacityReservationPreference,
      }),
    },
  );
}

/** Saves `template` as a new launch template and answers its ID, with any warning the emulator gave. */
export async function createLaunchTemplate(
  endpoint: string,
  template: NewLaunchTemplate,
  signal: AbortSignal,
): Promise<CreatedLaunchTemplate> {
  const { name, versionDescription, templateTags } = template;
  const tags = tagsFor('launch-template', templateTags);
  const output = await sendEc2(
    endpoint,
    CREATE_TEMPLATE_OPERATION,
    (client, abortSignal) =>
      client.send(
        new CreateLaunchTemplateCommand({
          LaunchTemplateName: name,
          LaunchTemplateData: dataOf(template),
          ...(versionDescription === undefined ? {} : { VersionDescription: versionDescription }),
          ...(tags.length === 0 ? {} : { TagSpecifications: tags }),
        }),
        { abortSignal },
      ),
    signal,
  );
  const id = text(output.LaunchTemplate?.LaunchTemplateId);
  if (id === undefined) throw new Error(`${CREATE_TEMPLATE_OPERATION} returned no launch template ID.`);
  const warnings = (output.Warning?.Errors ?? []).flatMap((each) => {
    const warning = given<TemplateWarning>({ code: text(each.Code), message: text(each.Message) });
    return warning === undefined ? [] : [warning];
  });
  return { id, warnings };
}
