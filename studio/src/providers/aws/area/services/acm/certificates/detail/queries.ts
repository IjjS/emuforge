import { useState } from 'react';

import { useTokenListing } from '../../../../components/use-token-listing';
import { resourceKey, useResourceRead } from '../../shared/queries';
import {
  describeCertificate,
  DETAIL_OPERATIONS,
  getCertificate,
  listCertificateDomainValidations,
  listTagsForCertificate,
} from './api';

export function useCertificate(endpoint: string | undefined, arn: string) {
  return useResourceRead(endpoint, arn, DETAIL_OPERATIONS.describe, describeCertificate);
}

export function useCertificateTags(endpoint: string | undefined, arn: string) {
  return useResourceRead(endpoint, arn, DETAIL_OPERATIONS.tags, listTagsForCertificate);
}

/** The PEM body and chain, read only while they are `wanted`. */
export function useCertificateBody(endpoint: string | undefined, arn: string, wanted: boolean) {
  return useResourceRead(endpoint, arn, DETAIL_OPERATIONS.body, getCertificate, wanted);
}

export function useDomainValidations(endpoint: string | undefined, arn: string) {
  const [visit, setVisit] = useState(0);
  const listing = useTokenListing({
    key: [...resourceKey(DETAIL_OPERATIONS.validations, arn), visit],
    endpoint,
    operation: DETAIL_OPERATIONS.validations,
    read: (at, token, signal) => listCertificateDomainValidations(at, arn, token, signal),
  });
  return { ...listing, refreshFromStart: () => setVisit((current) => current + 1) };
}
