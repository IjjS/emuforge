import { useTokenListing } from '../../../../components/use-token-listing';
import { ACM_KEY, useResourceRead } from '../../shared/queries';
import { BINDING_OPERATIONS, describeAcmeExternalAccountBinding, listAcmeExternalAccountBindings } from './api';

export function useBindingListing(endpoint: string | undefined, endpointArn: string) {
  return useTokenListing({
    key: [...ACM_KEY, BINDING_OPERATIONS.list, endpointArn],
    endpoint,
    operation: BINDING_OPERATIONS.list,
    read: (at, token, signal) => listAcmeExternalAccountBindings(at, endpointArn, token, signal),
  });
}

export function useBinding(endpoint: string | undefined, arn: string) {
  return useResourceRead(endpoint, arn, BINDING_OPERATIONS.describe, describeAcmeExternalAccountBinding);
}
