import {
  DescribeClusterVersionsCommand,
  type ClusterVersionInformation,
  type ControlPlaneScalingTierInfo,
  type SupportType,
} from '@aws-sdk/client-eks';

import type { TokenPage } from '../../../components/use-token-listing';
import { OPERATIONS, sendEks } from './client';

export type ClusterVersion = ClusterVersionInformation & { clusterVersion: string };

/** `supported` pages the catalogue. The other two read one version, whose metadata a form depends on. */
export type VersionSelector = { kind: 'supported' } | { kind: 'default' } | { kind: 'selected'; version: string };

function selectorInput(selector: VersionSelector) {
  switch (selector.kind) {
    case 'supported':
      return {};
    case 'default':
      return { defaultOnly: true };
    case 'selected':
      return { clusterVersions: [selector.version] };
  }
}

export async function describeClusterVersions(
  endpoint: string,
  selector: VersionSelector,
  token: string | undefined,
  signal: AbortSignal,
): Promise<TokenPage<ClusterVersion>> {
  const command = new DescribeClusterVersionsCommand({
    ...selectorInput(selector),
    ...(token === undefined ? {} : { nextToken: token }),
  });
  const { clusterVersions, nextToken } = await sendEks(
    endpoint,
    OPERATIONS.describeClusterVersions,
    (client, abortSignal) => client.send(command, { abortSignal }),
    signal,
  );
  return {
    items: (clusterVersions ?? []).flatMap((info) =>
      info.clusterVersion ? [{ ...info, clusterVersion: info.clusterVersion }] : [],
    ),
    ...(nextToken ? { next: nextToken } : {}),
  };
}

export function isSupportedVersion({ versionStatus }: ClusterVersionInformation): boolean {
  return versionStatus !== 'UNSUPPORTED';
}

function versionParts(version: string | undefined): { major: number; minor: number } | undefined {
  const match = /^(\d+)\.(\d+)$/.exec(version ?? '');
  return match ? { major: Number(match[1]), minor: Number(match[2]) } : undefined;
}

export type VersionDirection = 'upgrade' | 'rollback';

/** The direction of a change to the minor directly above or below; `undefined` when `target` is neither. */
export function versionDirection(current: string | undefined, target: string): VersionDirection | undefined {
  const from = versionParts(current);
  const to = versionParts(target);
  if (from === undefined || to === undefined || from.major !== to.major) return undefined;
  if (to.minor === from.minor + 1) return 'upgrade';
  if (to.minor === from.minor - 1) return 'rollback';
  return undefined;
}

export function isVersionTarget(current: string | undefined, info: ClusterVersion): boolean {
  return isSupportedVersion(info) && versionDirection(current, info.clusterVersion) !== undefined;
}

/** The support policies a cluster on this version can take. Creation refuses standard support past its end. */
export function allowedSupportTypes(
  mode: 'create' | 'edit',
  info: Pick<ClusterVersionInformation, 'versionStatus'> | undefined,
): readonly SupportType[] {
  if (mode === 'create' && info?.versionStatus === 'EXTENDED_SUPPORT') return ['EXTENDED'];
  return ['STANDARD', 'EXTENDED'];
}

export type ScalingTier = ControlPlaneScalingTierInfo & { tierName: string };

/** The provisioned tiers the version lists. The standard tier always exists and is never listed. */
export function provisionedTiers(info: ClusterVersionInformation | undefined): readonly ScalingTier[] {
  return (info?.controlPlaneScalingTiers ?? []).flatMap((tier) =>
    tier.tierName ? [{ ...tier, tierName: tier.tierName }] : [],
  );
}
