import { DescribeLaunchTemplateVersionsCommand, RunInstancesCommand } from '@aws-sdk/client-ec2';

import { sendEc2, text, withValues } from '../../lib/ec2-client';
import { LAUNCH_OPERATION } from './launch-api';

export const TEMPLATE_VERSION_OPERATION = 'DescribeLaunchTemplateVersions';

/** What the launch form shows of a template's default version. A value the version lacks is absent. */
export interface DefaultTemplateVersion {
  number?: number;
  description?: string;
  imageId?: string;
  instanceType?: string;
}

/** The version of the template `id` that is its default now. */
export async function getDefaultTemplateVersion(
  endpoint: string,
  id: string,
  signal: AbortSignal,
): Promise<DefaultTemplateVersion> {
  const output = await sendEc2(
    endpoint,
    TEMPLATE_VERSION_OPERATION,
    (client, abortSignal) =>
      client.send(new DescribeLaunchTemplateVersionsCommand({ LaunchTemplateId: id, Versions: ['$Default'] }), {
        abortSignal,
      }),
    signal,
  );
  const version = output.LaunchTemplateVersions?.[0];
  if (version === undefined) throw new Error(`${TEMPLATE_VERSION_OPERATION} returned no default version.`);
  return withValues<DefaultTemplateVersion>(
    {},
    {
      number: version.VersionNumber,
      description: text(version.VersionDescription),
      imageId: text(version.LaunchTemplateData?.ImageId),
      instanceType: text(version.LaunchTemplateData?.InstanceType),
    },
  );
}

/**
 * Launches one instance from the template `id` and answers its ID. No version and no setting is sent, so the emulator
 * uses the default version at that moment and nothing replaces the template's own data.
 */
export async function launchFromTemplate(endpoint: string, id: string, signal: AbortSignal): Promise<string> {
  const output = await sendEc2(
    endpoint,
    LAUNCH_OPERATION,
    (client, abortSignal) =>
      client.send(new RunInstancesCommand({ LaunchTemplate: { LaunchTemplateId: id }, MinCount: 1, MaxCount: 1 }), {
        abortSignal,
      }),
    signal,
  );
  const instanceId = text(output.Instances?.[0]?.InstanceId);
  if (instanceId === undefined) throw new Error(`${LAUNCH_OPERATION} returned no instance ID.`);
  return instanceId;
}
