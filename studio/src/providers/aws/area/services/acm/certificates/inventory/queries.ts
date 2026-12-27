import { useState } from 'react';

import { LIST_CERTIFICATES, listCertificates } from '../../../../components/certificate-list';
import { useTokenListing, type TokenPage } from '../../../../components/use-token-listing';
import { CERTIFICATE_SEARCH_KEY, CERTIFICATES_KEY } from '../../shared/queries';
import {
  inventoryInput,
  inventoryRow,
  SEARCH_CERTIFICATES,
  searchCertificates,
  searchInput,
  searchRow,
  type CertificateRow,
  type CertificateSearch,
} from './api';

function pageOf(items: CertificateRow[], next: string | undefined): TokenPage<CertificateRow> {
  return { items, ...(next ? { next } : {}) };
}

/** The whole inventory, or the matches of the submitted search. Each submission, clear and refresh starts afresh. */
export function useCertificateListing(endpoint: string | undefined) {
  const [{ search, visit }, setSubmitted] = useState<{ search?: CertificateSearch | undefined; visit: number }>({
    visit: 0,
  });
  const listing = useTokenListing<CertificateRow>({
    key:
      search === undefined
        ? [...CERTIFICATES_KEY, visit]
        : [...CERTIFICATE_SEARCH_KEY, search.mode, search.text, visit],
    endpoint,
    operation: search === undefined ? LIST_CERTIFICATES : SEARCH_CERTIFICATES,
    read: async (at, token, signal) => {
      if (search === undefined) {
        const answer = await listCertificates(at, inventoryInput(token), signal);
        return pageOf((answer.CertificateSummaryList ?? []).map(inventoryRow), answer.NextToken);
      }
      const answer = await searchCertificates(at, searchInput(search, token), signal);
      return pageOf((answer.Results ?? []).map(searchRow), answer.NextToken);
    },
  });
  return {
    ...listing,
    search,
    submit: (next: CertificateSearch | undefined) =>
      setSubmitted((current) => ({ search: next, visit: current.visit + 1 })),
    refreshFromStart: () => setSubmitted((current) => ({ ...current, visit: current.visit + 1 })),
  };
}
