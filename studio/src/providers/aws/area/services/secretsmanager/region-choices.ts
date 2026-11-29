import { DescribeRegionsCommand } from '@aws-sdk/client-ec2';

import { sendEc2, text } from '../../lib/ec2-client';
import { regionText } from '../../lib/region-names';
import type { ChoiceSource } from '../../components/use-paged-choices';

// The Regions a secret can be replicated to (issue 679, M5): EC2's `DescribeRegions`, which the emulator answers in
// one piece, less the Regions the secret is in already. The emulator accepts any text as a Region, so this list is
// what keeps a Region that does not exist out of the form.

/** The operation of the choices, as a failure names it. */
export const DESCRIBE_REGIONS = 'DescribeRegions';

/** A Region as the field offers it: its code. */
export interface RegionChoice {
  code: string;
}

/** The Region a secret's ARN names (`arn:aws:secretsmanager:{region}:…`), or `undefined` for an ARN of another shape. */
export function regionOfArn(arn: string | undefined): string | undefined {
  const region = arn?.split(':')[3];
  return region === undefined || region === '' ? undefined : region;
}

/**
 * The Regions of the emulator except `excluded`, read again each time the field is opened again. The excluded Regions
 * are in the source's key, so a changed set is another list.
 */
export function regionChoices(endpoint: string | undefined, excluded: readonly string[]): ChoiceSource<RegionChoice> {
  return {
    key: ['aws', 'secretsmanager', 'region-choices', ...[...excluded].sort()],
    endpoint,
    operation: DESCRIBE_REGIONS,
    readAgainOnOpen: true,
    read: async (at, _text, _token, signal) => {
      const output = await sendEc2(
        at,
        DESCRIBE_REGIONS,
        (client, abortSignal) => client.send(new DescribeRegionsCommand({}), { abortSignal }),
        signal,
      );
      const items = (output.Regions ?? []).flatMap((region): RegionChoice[] => {
        const code = text(region.RegionName);
        return code === undefined || excluded.includes(code) ? [] : [{ code }];
      });
      return { items };
    },
    optionOf: ({ code }) => {
      const named = regionText(code);
      // The table's name is all the description: a code the table lacks stands alone.
      const name = named === code ? undefined : named.slice(0, named.length - code.length - 1);
      return { value: code, label: code, ...(name === undefined ? {} : { description: name }) };
    },
  };
}
