import { useQuery } from '@tanstack/react-query';

import { noEndpoint, useTokenListing } from '../../components/use-token-listing';
import { readImage } from './image-api';
import { readReplicationStatus, readSigningStatus } from './image-status-api';
import { readManifest } from './manifest-api';
import { isImageDigest, isRepositoryName } from './paths';
import { LIST_IMAGE_REFERRERS, REFERRERS_PAGE_SIZE, listReferrers } from './referrers-api';
import { isScanRunning, readScan } from './scan-api';
import { isActivating } from './storage-class-api';

const READ_OPTIONS = { refetchOnMount: 'always', gcTime: 0, retry: false } as const;
const STATUS_INTERVAL = 1000;

export const imageKey = (name: string | undefined, digest: string | undefined) =>
  ['ecr', 'image', name, digest] as const;

function hasImageAddress(name: string | undefined, digest: string | undefined): boolean {
  return isRepositoryName(name ?? '') && isImageDigest(digest ?? '');
}

export function useImage(endpoint: string | undefined, name: string | undefined, digest: string | undefined) {
  return useQuery({
    ...READ_OPTIONS,
    queryKey: imageKey(name, digest),
    queryFn: ({ signal }) => readImage(endpoint ?? noEndpoint(), name ?? '', digest ?? '', signal),
    enabled: endpoint !== undefined && hasImageAddress(name, digest),
    refetchInterval: ({ state }) =>
      state.status === 'success' && state.data?.kind === 'found' && isActivating(state.data.image.imageStatus)
        ? STATUS_INTERVAL
        : false,
    refetchIntervalInBackground: false,
  });
}

export function useManifest(endpoint: string | undefined, name: string | undefined, digest: string | undefined) {
  return useQuery({
    ...READ_OPTIONS,
    queryKey: [...imageKey(name, digest), 'manifest'],
    queryFn: ({ signal }) => readManifest(endpoint ?? noEndpoint(), name ?? '', digest ?? '', signal),
    enabled: endpoint !== undefined && hasImageAddress(name, digest),
  });
}

export function useScan(
  endpoint: string | undefined,
  name: string | undefined,
  digest: string | undefined,
  token: string | undefined,
) {
  return useQuery({
    ...READ_OPTIONS,
    queryKey: [...imageKey(name, digest), 'scan', token ?? null],
    queryFn: ({ signal }) => readScan(endpoint ?? noEndpoint(), name ?? '', digest ?? '', token, signal),
    enabled: endpoint !== undefined && hasImageAddress(name, digest),
    refetchInterval: ({ state }) =>
      token === undefined &&
      state.status === 'success' &&
      state.data?.kind === 'scan' &&
      isScanRunning(state.data.status)
        ? STATUS_INTERVAL
        : false,
    refetchIntervalInBackground: false,
  });
}

export function useReferrers(endpoint: string | undefined, name: string | undefined, digest: string | undefined) {
  return useTokenListing({
    key: [...imageKey(name, digest), 'referrers', REFERRERS_PAGE_SIZE],
    endpoint,
    enabled: hasImageAddress(name, digest),
    operation: LIST_IMAGE_REFERRERS,
    read: (origin, token, signal) => listReferrers(origin, name ?? '', digest ?? '', token, signal),
  });
}

export function useSigningStatus(endpoint: string | undefined, name: string | undefined, digest: string | undefined) {
  return useQuery({
    ...READ_OPTIONS,
    queryKey: [...imageKey(name, digest), 'signing'],
    queryFn: ({ signal }) => readSigningStatus(endpoint ?? noEndpoint(), name ?? '', digest ?? '', signal),
    enabled: endpoint !== undefined && hasImageAddress(name, digest),
  });
}

export function useReplicationStatus(
  endpoint: string | undefined,
  name: string | undefined,
  digest: string | undefined,
) {
  return useQuery({
    ...READ_OPTIONS,
    queryKey: [...imageKey(name, digest), 'replication'],
    queryFn: ({ signal }) => readReplicationStatus(endpoint ?? noEndpoint(), name ?? '', digest ?? '', signal),
    enabled: endpoint !== undefined && hasImageAddress(name, digest),
  });
}
