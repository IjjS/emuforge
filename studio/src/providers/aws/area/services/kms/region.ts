import type { ChoiceSource } from '../../components/use-paged-choices';
import { DESCRIBE_REGIONS, listRoutingRegions, type RoutingRegion } from '../../lib/ec2-regions';
import { regionText } from '../../lib/region-names';

/** The Region the KMS requests are signed for when an address names none. */
export const DEFAULT_REGION = 'us-east-1';

/** Every Region the emulator returns, whatever its opt-in status, read again on each opening. */
export function regionSource(endpoint: string | undefined): ChoiceSource<RoutingRegion> {
  return {
    key: ['kms', 'region-choices'],
    endpoint,
    operation: DESCRIBE_REGIONS,
    filtering: 'local',
    readAgainOnOpen: true,
    read: async (at, _text, _token, signal) => ({ items: await listRoutingRegions(at, signal) }),
    optionOf: ({ name, optInStatus }) => {
      const named = regionText(name);
      const place = named === name ? undefined : named.slice(0, -name.length - 1);
      const description = [place, optInStatus].filter((part) => part !== undefined).join(' · ');
      return { value: name, label: name, ...(description === '' ? {} : { description }) };
    },
  };
}
