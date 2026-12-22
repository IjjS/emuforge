import type { EntryGroup } from '../../entries';
import { CLUSTERS_PATH, ELASTICACHE_PATH } from './paths';

export const INTRODUCTION = 'Inspect cache clusters, configure their nodes and manage their tags.';

export const ENTRIES: readonly EntryGroup[] = [
  {
    entries: [
      { label: 'Cache clusters', path: CLUSTERS_PATH, listedBy: 'DescribeCacheClusters' },
      {
        label: 'Cache parameter groups',
        path: `${ELASTICACHE_PATH}/cache-parameter-groups`,
        listedBy: 'DescribeCacheParameterGroups',
      },
      {
        label: 'Cache subnet groups',
        path: `${ELASTICACHE_PATH}/cache-subnet-groups`,
        listedBy: 'DescribeCacheSubnetGroups',
      },
      {
        label: 'Global replication groups',
        path: `${ELASTICACHE_PATH}/global-replication-groups`,
        listedBy: 'DescribeGlobalReplicationGroups',
      },
      {
        label: 'Replication groups',
        path: `${ELASTICACHE_PATH}/replication-groups`,
        listedBy: 'DescribeReplicationGroups',
      },
      {
        label: 'Reserved cache nodes',
        path: `${ELASTICACHE_PATH}/reserved-cache-nodes`,
        listedBy: 'DescribeReservedCacheNodes',
      },
      {
        label: 'Serverless cache snapshots',
        path: `${ELASTICACHE_PATH}/serverless-cache-snapshots`,
        listedBy: 'DescribeServerlessCacheSnapshots',
      },
      {
        label: 'Serverless caches',
        path: `${ELASTICACHE_PATH}/serverless-caches`,
        listedBy: 'DescribeServerlessCaches',
      },
      { label: 'Snapshots', path: `${ELASTICACHE_PATH}/snapshots`, listedBy: 'DescribeSnapshots' },
      { label: 'User groups', path: `${ELASTICACHE_PATH}/user-groups`, listedBy: 'DescribeUserGroups' },
      { label: 'Users', path: `${ELASTICACHE_PATH}/users`, listedBy: 'DescribeUsers' },
    ],
  },
];
