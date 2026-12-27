import {
  DeleteLaunchTemplateCommand,
  DescribeLaunchTemplatesCommand,
  type LaunchTemplate as SdkLaunchTemplate,
} from '@aws-sdk/client-ec2';

import type { TokenPage } from '../../components/use-token-listing';
import { sendEc2, tagsOf, text, withValues, type Tag } from '../../lib/ec2-client';

export const TEMPLATE_LIST_OPERATIONS = {
  describeLaunchTemplates: 'DescribeLaunchTemplates',
  deleteLaunchTemplate: 'DeleteLaunchTemplate',
} as const;

export const TEMPLATES_PAGE_SIZE = 25;

/** A launch template as the list and the launch form show it. A value the answer lacks is absent. */
export interface LaunchTemplate {
  id: string;
  name?: string;
  /** The version a launch uses; it need not be the latest. */
  defaultVersion?: number;
  latestVersion?: number;
  createdAt?: Date;
  tags: Tag[];
}

function templateOf(raw: SdkLaunchTemplate): LaunchTemplate[] {
  const id = text(raw.LaunchTemplateId);
  if (id === undefined) return [];
  return [
    withValues<LaunchTemplate>(
      { id, tags: tagsOf(raw.Tags) },
      {
        name: text(raw.LaunchTemplateName),
        defaultVersion: raw.DefaultVersionNumber,
        latestVersion: raw.LatestVersionNumber,
        createdAt: raw.CreateTime,
      },
    ),
  ];
}

export async function listLaunchTemplates(
  endpoint: string,
  token: string | undefined,
  signal: AbortSignal,
): Promise<TokenPage<LaunchTemplate>> {
  const output = await sendEc2(
    endpoint,
    TEMPLATE_LIST_OPERATIONS.describeLaunchTemplates,
    (client, abortSignal) =>
      client.send(
        new DescribeLaunchTemplatesCommand({
          MaxResults: TEMPLATES_PAGE_SIZE,
          ...(token === undefined ? {} : { NextToken: token }),
        }),
        { abortSignal },
      ),
    signal,
  );
  return withValues<TokenPage<LaunchTemplate>>(
    { items: (output.LaunchTemplates ?? []).flatMap(templateOf) },
    { next: text(output.NextToken) },
  );
}

/** Deletes the template `id` with every version of it. */
export async function deleteLaunchTemplate(endpoint: string, id: string, signal: AbortSignal): Promise<void> {
  await sendEc2(
    endpoint,
    TEMPLATE_LIST_OPERATIONS.deleteLaunchTemplate,
    (client, abortSignal) => client.send(new DeleteLaunchTemplateCommand({ LaunchTemplateId: id }), { abortSignal }),
    signal,
  );
}
