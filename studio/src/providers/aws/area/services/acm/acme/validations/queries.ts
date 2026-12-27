import { useTokenListing } from '../../../../components/use-token-listing';
import { ACM_KEY, useResourceRead } from '../../shared/queries';
import { describeAcmeDomainValidation, listAcmeDomainValidations, VALIDATION_OPERATIONS } from './api';

export function useValidationListing(endpoint: string | undefined, endpointArn: string) {
  return useTokenListing({
    key: [...ACM_KEY, VALIDATION_OPERATIONS.list, endpointArn],
    endpoint,
    operation: VALIDATION_OPERATIONS.list,
    read: (at, token, signal) => listAcmeDomainValidations(at, endpointArn, token, signal),
  });
}

export function useValidation(endpoint: string | undefined, arn: string) {
  return useResourceRead(endpoint, arn, VALIDATION_OPERATIONS.describe, describeAcmeDomainValidation);
}
