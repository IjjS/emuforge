import { useIsFetching, useQueryClient } from '@tanstack/react-query';
import { useCallback, useMemo } from 'react';

import { noEndpoint, useTokenListing, type TokenListing } from '../../components/use-token-listing';
import {
  ADDRESS_OPERATIONS,
  allocateAddress,
  associateAddress,
  disassociateAddress,
  listAddresses,
  releaseAddress,
  type AllocatedAddress,
  type AssociationTarget,
  type ElasticAddress,
  type NewAddress,
} from './address-api';
import { INSTANCE_SOURCES_KEY } from './instance-source-queries';
import { EC2_KEY, EC2_KEYS } from './queries';

/** The start of every key of the address list. */
export const ADDRESSES_KEY = [...EC2_KEY, 'addresses'] as const;

/** Every address, as one page. */
export function useAddressListing(endpoint: string | undefined): TokenListing<ElasticAddress> {
  return useTokenListing({
    key: ADDRESSES_KEY,
    endpoint,
    operation: ADDRESS_OPERATIONS.describeAddresses,
    read: async (at, _token, signal) => ({ items: await listAddresses(at, signal) }),
  });
}

export function useAllocateAddress(
  endpoint: string | undefined,
): (address: NewAddress, signal: AbortSignal) => Promise<AllocatedAddress> {
  const client = useQueryClient();
  return useCallback(
    async (address, signal) => {
      const allocated = await allocateAddress(endpoint ?? noEndpoint(), address, signal);
      void client.invalidateQueries({ queryKey: ADDRESSES_KEY });
      return allocated;
    },
    [client, endpoint],
  );
}

/** Whether the addresses are being read, so that a list still shown may be behind. */
export function useAddressesReading(): boolean {
  return useIsFetching({ queryKey: ADDRESSES_KEY }) > 0;
}

/** Reads the addresses shown again in place: they stay on screen, and `useAddressesReading` tells until the answer. */
export function useReadAddressesAgain(): () => void {
  const client = useQueryClient();
  return useCallback(() => {
    void client.invalidateQueries({ queryKey: ADDRESSES_KEY });
  }, [client]);
}

export interface AddressChanges {
  associate: (target: AssociationTarget, signal: AbortSignal) => Promise<void>;
  /** `instanceId` is the instance the association reaches, when there is one. */
  disassociate: (associationId: string, instanceId: string | undefined, signal: AbortSignal) => Promise<void>;
  release: (allocationId: string, signal: AbortSignal) => Promise<void>;
}

/**
 * The changes of an allocated address. Once one is answered, accepted or refused, the addresses are read again, and
 * so is what shows the instance's address: a refusal usually means that the list on screen was behind.
 */
export function useAddressChanges(endpoint: string | undefined): AddressChanges {
  const client = useQueryClient();
  return useMemo(() => {
    const readAgain = (instanceId?: string) => {
      void client.invalidateQueries({ queryKey: ADDRESSES_KEY });
      if (instanceId === undefined) return;
      void client.invalidateQueries({ queryKey: EC2_KEYS.instances() });
      void client.invalidateQueries({ queryKey: EC2_KEYS.instance(instanceId) });
      void client.invalidateQueries({ queryKey: INSTANCE_SOURCES_KEY });
    };
    return {
      associate: async (target, signal) => {
        try {
          await associateAddress(endpoint ?? noEndpoint(), target, signal);
        } finally {
          readAgain(target.instanceId);
        }
      },
      disassociate: async (associationId, instanceId, signal) => {
        try {
          await disassociateAddress(endpoint ?? noEndpoint(), associationId, signal);
        } finally {
          readAgain(instanceId);
        }
      },
      release: async (allocationId, signal) => {
        try {
          await releaseAddress(endpoint ?? noEndpoint(), allocationId, signal);
        } finally {
          readAgain();
        }
      },
    };
  }, [client, endpoint]);
}
