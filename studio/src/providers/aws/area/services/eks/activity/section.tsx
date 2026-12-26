import SpaceBetween from '@cloudscape-design/components/space-between';

import type { ActivitySectionProps } from '../contracts';
import { Insights } from './insights';
import { Updates } from './updates';

/**
 * What happens to a managed cluster: its updates, version changes and insights. A registered cluster has none of
 * these reads, so its page leaves the section out. Another cluster or target starts with nothing selected.
 */
export function ActivitySection(props: ActivitySectionProps) {
  return (
    <SpaceBetween key={JSON.stringify([props.connection.engineOrigin, props.cluster.name])} size="l">
      <Updates {...props} />
      <Insights {...props} />
    </SpaceBetween>
  );
}
