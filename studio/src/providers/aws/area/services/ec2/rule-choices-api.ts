import { DescribeManagedPrefixListsCommand } from '@aws-sdk/client-ec2';

import { sendEc2, text, withValues } from '../../lib/ec2-client';
import { paged, pageOf, type ChoicePage } from '../../lib/ec2-network-choices';

// The managed prefix lists a security group rule can name (issue 868, requirement R3). `DescribeManagedPrefixLists`
// answers the developer's own lists and AWS's, of both address families; `DescribePrefixLists` holds a part of them.

/** The operation of the choices, as a failure names it. */
export const DESCRIBE_MANAGED_PREFIX_LISTS = 'DescribeManagedPrefixLists';

/** A managed prefix list as a rule's field offers it. A value the answer lacks is absent. */
export interface PrefixListChoice {
  id: string;
  name?: string;
  /** `IPv4` or `IPv6`. */
  family?: string;
  /** An account's ID, or `AWS`. */
  owner?: string;
}

/** One page of `DescribeManagedPrefixLists`: `MaxResults` 50 and the token. */
export async function listManagedPrefixListChoices(
  endpoint: string,
  token: string | undefined,
  signal: AbortSignal,
): Promise<ChoicePage<PrefixListChoice>> {
  const output = await sendEc2(
    endpoint,
    DESCRIBE_MANAGED_PREFIX_LISTS,
    (client, abortSignal) => client.send(new DescribeManagedPrefixListsCommand(paged([], token)), { abortSignal }),
    signal,
  );
  const choices = (output.PrefixLists ?? []).flatMap((list) => {
    const id = text(list.PrefixListId);
    return id === undefined
      ? []
      : [
          withValues<PrefixListChoice>(
            { id },
            { name: text(list.PrefixListName), family: text(list.AddressFamily), owner: text(list.OwnerId) },
          ),
        ];
  });
  return pageOf(choices, output.NextToken);
}
