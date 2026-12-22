import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';

import { failureOf, noEndpoint } from '../../components/use-token-listing';
import { GET_ACCOUNT_SETTING, readAccountSetting, type AccountSettingName } from './registry-account-api';

export function useAccountSetting(endpoint: string | undefined, name: AccountSettingName) {
  const client = useQueryClient();
  const mount = useId();
  const [visit, setVisit] = useState(0);
  const queryKey = ['ecr', GET_ACCOUNT_SETTING, endpoint, name, mount, visit] as const;
  const query = useQuery({
    queryKey,
    queryFn: ({ signal }) => readAccountSetting(endpoint ?? noEndpoint(), name, signal),
    enabled: endpoint !== undefined,
    retry: false,
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });

  function refresh() {
    void client.cancelQueries({ queryKey, exact: true });
    void client.invalidateQueries({ queryKey, exact: true, refetchType: 'none' });
    setVisit((current) => current + 1);
  }

  return {
    setting: query.data,
    failure: query.isError ? failureOf(query.error, GET_ACCOUNT_SETTING) : undefined,
    loading: query.isPending,
    refresh,
  };
}
