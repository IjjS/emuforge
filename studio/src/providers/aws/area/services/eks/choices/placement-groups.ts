import { DescribePlacementGroupsCommand } from '@aws-sdk/client-ec2';

import { sendEc2 } from '../../../lib/ec2-client';

export const DESCRIBE_PLACEMENT_GROUPS = 'DescribePlacementGroups';

/** A placement group. A cluster names it by its group name. */
export interface PlacementGroupChoice {
  name: string;
  id: string | undefined;
  state: string | undefined;
  strategy: string | undefined;
}

/** Every placement group. The operation has no pages. */
export async function describePlacementGroups(endpoint: string, signal: AbortSignal): Promise<PlacementGroupChoice[]> {
  const { PlacementGroups: groups } = await sendEc2(
    endpoint,
    DESCRIBE_PLACEMENT_GROUPS,
    (client, abortSignal) => client.send(new DescribePlacementGroupsCommand({}), { abortSignal }),
    signal,
  );
  return (groups ?? []).flatMap((group) =>
    group.GroupName ? [{ name: group.GroupName, id: group.GroupId, state: group.State, strategy: group.Strategy }] : [],
  );
}
