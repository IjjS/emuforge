import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { failureOf } from '../../../../components/use-token-listing';
import { monitoringKey, tagsKey } from '../../actions/queries';
import { useRetireDistributionReads } from '../../detail/delete-queries';
import { distributionConfigKey } from '../../queries';
import { CONFIG_OPERATIONS, readConfig } from './api';

let mounts = 0;

export function useDistributionConfig(endpoint: string, id: string) {
  const [mount] = useState(() => (mounts += 1));
  const [visit, setVisit] = useState(0);
  const query = useQuery({
    queryKey: [...distributionConfigKey(id), endpoint, mount, visit],
    queryFn: ({ signal }) => readConfig(endpoint, id, signal),
    gcTime: 0,
    retry: false,
  });
  const settled = query.fetchStatus === 'idle';
  return {
    value: settled && query.isSuccess ? query.data : undefined,
    failure: settled && query.isError ? failureOf(query.error, CONFIG_OPERATIONS.read) : undefined,
    refresh: () => setVisit((current) => current + 1),
  };
}

export function useRetireWrittenDistributionReads() {
  const client = useQueryClient();
  const retireDistribution = useRetireDistributionReads();

  return (id: string, arn: string | undefined) => {
    retireDistribution(id);
    const auxiliaryKeys = [monitoringKey(id), ...(arn ? [tagsKey(arn)] : [])];
    for (const queryKey of auxiliaryKeys) {
      void client.cancelQueries({ queryKey });
      void client.invalidateQueries({ queryKey, refetchType: 'none' });
    }
  };
}
