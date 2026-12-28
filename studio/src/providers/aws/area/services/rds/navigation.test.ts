import { describe, expect, it } from 'vitest';

import {
  CLUSTER_PARAMETER_GROUPS_NAVIGATION,
  CLUSTERS_NAVIGATION,
  DB_SNAPSHOTS_NAVIGATION,
  INSTANCES_NAVIGATION,
  PARAMETER_GROUPS_NAVIGATION,
  SUBNET_GROUPS_NAVIGATION,
} from './navigation';

describe("RDS's navigation", () => {
  it('keeps the "RDS" header and each section\'s active entry', () => {
    for (const [navigation, active] of [
      [INSTANCES_NAVIGATION, '/aws/rds/instances'],
      [CLUSTERS_NAVIGATION, '/aws/rds/clusters'],
      [DB_SNAPSHOTS_NAVIGATION, '/aws/rds/db-snapshots'],
      [SUBNET_GROUPS_NAVIGATION, '/aws/rds/db-subnet-groups'],
      [PARAMETER_GROUPS_NAVIGATION, '/aws/rds/db-parameter-groups'],
      [CLUSTER_PARAMETER_GROUPS_NAVIGATION, '/aws/rds/db-cluster-parameter-groups'],
    ] as const) {
      expect(navigation.header).toEqual({ text: 'RDS', href: '/aws/rds' });
      expect(navigation.items).toBeUndefined();
      expect(navigation.activeHref).toBe(active);
    }
  });
});
