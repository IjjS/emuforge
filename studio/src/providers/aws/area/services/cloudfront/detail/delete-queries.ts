import { useQueryClient } from '@tanstack/react-query';

import { DISTRIBUTIONS_KEY, distributionConfigKey, distributionKey, useInvalidateDistributionReads } from '../queries';

export function useRetireDeletedDistributionReads() {
  const client = useQueryClient();
  const invalidate = useInvalidateDistributionReads();

  return (id: string) => {
    void client.cancelQueries({ queryKey: DISTRIBUTIONS_KEY });
    void client.cancelQueries({ queryKey: distributionKey(id) });
    void client.cancelQueries({ queryKey: distributionConfigKey(id) });
    void invalidate(id);
  };
}
