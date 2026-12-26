import type { ClusterVersionInformation } from '@aws-sdk/client-eks';

import type { ChoiceOption } from '../../../components/use-paged-choices';
import { provisionedTiers } from '../requests/versions';

/** The first choice of an optional setting. Its value is empty and is never sent. */
export const EMULATOR_DEFAULT = {
  value: '',
  label: 'Use emulator default',
  description: 'Leave this setting out of the request.',
} as const satisfies ChoiceOption;

/** One value of a fixed set, described by what choosing it sends. */
export function literalOption(literal: string, setting: string, label = literal): ChoiceOption {
  return { value: literal, label, description: `Sends ${literal} for ${setting}.` };
}

export function switchOptions(setting: string): ChoiceOption[] {
  return [literalOption('true', setting, 'On'), literalOption('false', setting, 'Off')];
}

export const STANDARD_TIER = 'standard';

/** The standard tier, which no version lists, then the provisioned tiers `info` lists with their limits. */
export function tierOptions(info: ClusterVersionInformation | undefined): ChoiceOption[] {
  return [
    { value: STANDARD_TIER, label: STANDARD_TIER, description: 'Uses the standard control plane tier.' },
    ...provisionedTiers(info).map((tier) => {
      const limits = [
        tier.apiRequestConcurrency !== undefined && `API request concurrency ${String(tier.apiRequestConcurrency)}`,
        tier.podSchedulingRatePerSecond !== undefined &&
          `${String(tier.podSchedulingRatePerSecond)} pods scheduled per second`,
        tier.clusterDatabaseSizeGb !== undefined && `${String(tier.clusterDatabaseSizeGb)} GB cluster database`,
      ].filter((limit) => limit !== false);
      return {
        value: tier.tierName,
        label: tier.tierName,
        ...(limits.length > 0 && { description: limits.join(' · ') }),
      };
    }),
  ];
}
