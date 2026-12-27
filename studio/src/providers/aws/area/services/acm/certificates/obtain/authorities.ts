import {
  ACMPCAClient,
  ListCertificateAuthoritiesCommand,
  type CertificateAuthority,
  type ListCertificateAuthoritiesCommandInput,
} from '@aws-sdk/client-acm-pca';

import { createAwsClient } from '../../../../../../../lib/aws/client-factory';
import { sendRequest } from '../../../../../../../lib/aws/request';
import type { ChoiceSource } from '../../../../components/use-paged-choices';
import { ACM_KEY } from '../../shared/queries';

export const LIST_AUTHORITIES = 'ListCertificateAuthorities';

const PAGE_SIZE = 10;

/** A held private certificate authority, described as the emulator returned it. */
export interface Authority {
  arn: string;
  commonName: string | undefined;
  type: string | undefined;
  status: string | undefined;
  keyAlgorithm: string | undefined;
}

const clients = new Map<string, ACMPCAClient>();

function pcaClient(endpoint: string): ACMPCAClient {
  let client = clients.get(endpoint);
  if (client === undefined) {
    client = createAwsClient(ACMPCAClient, { endpoint }, { maxAttempts: 1 });
    clients.set(endpoint, client);
  }
  return client;
}

export function listCertificateAuthorities(
  endpoint: string,
  input: ListCertificateAuthoritiesCommandInput,
  signal: AbortSignal,
) {
  const command = new ListCertificateAuthoritiesCommand(input);
  return sendRequest(LIST_AUTHORITIES, (abortSignal) => pcaClient(endpoint).send(command, { abortSignal }), signal);
}

export function authorityOf({
  Arn,
  Type,
  Status,
  CertificateAuthorityConfiguration: configuration,
}: CertificateAuthority): Authority[] {
  if (!Arn) return [];
  return [
    {
      arn: Arn,
      commonName: configuration?.Subject?.CommonName,
      type: Type,
      status: Status,
      keyAlgorithm: configuration?.KeyAlgorithm,
    },
  ];
}

/** The returned values that tell an authority apart, without the name and ARN. */
export function authorityFacts({ type, status, keyAlgorithm }: Authority): string {
  return [type, status, keyAlgorithm].filter(Boolean).join(' · ');
}

export function authorityChoices(endpoint: string | undefined): ChoiceSource<Authority> {
  return {
    key: [...ACM_KEY, LIST_AUTHORITIES],
    endpoint,
    operation: LIST_AUTHORITIES,
    readAgainOnOpen: true,
    read: async (at, _text, token, signal) => {
      const answer = await listCertificateAuthorities(
        at,
        { MaxResults: PAGE_SIZE, ...(token === undefined ? {} : { NextToken: token }) },
        signal,
      );
      return {
        items: (answer.CertificateAuthorities ?? []).flatMap(authorityOf),
        ...(answer.NextToken ? { next: answer.NextToken } : {}),
      };
    },
    optionOf: (authority) => ({
      value: authority.arn,
      label: authority.commonName || authority.arn,
      description: [authority.commonName && authority.arn, authorityFacts(authority)].filter(Boolean).join(' · '),
    }),
  };
}
