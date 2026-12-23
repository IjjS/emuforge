import { ACMClient, ListCertificatesCommand } from '@aws-sdk/client-acm';
import { IAMClient, ListServerCertificatesCommand } from '@aws-sdk/client-iam';

import { createAwsClient } from '../../../../../../lib/aws/client-factory';
import { sendRequest } from '../../../../../../lib/aws/request';
import { LIST_BUCKETS, listBuckets } from '../../../components/bucket-list';
import { creationDateText } from '../../../components/format-date';
import { lambdaFunctionChoices as sharedLambdaFunctionChoices } from '../../../components/lambda-function-choices';
import { LIST_VERSIONS, listFunctionVersionPage } from '../../../components/lambda-version-list';
import { heldSource, option, PAGE_SIZE, pageOf } from './source';

const acmClients = new Map<string, ACMClient>();
const iamClients = new Map<string, IAMClient>();

function acmClient(endpoint: string): ACMClient {
  let client = acmClients.get(endpoint);
  if (client === undefined) {
    client = createAwsClient(ACMClient, { endpoint }, { maxAttempts: 1 });
    acmClients.set(endpoint, client);
  }
  return client;
}

function iamClient(endpoint: string): IAMClient {
  let client = iamClients.get(endpoint);
  if (client === undefined) {
    client = createAwsClient(IAMClient, { endpoint }, { maxAttempts: 1 });
    iamClients.set(endpoint, client);
  }
  return client;
}

export function bucketChoices(endpoint: string | undefined, pageSize = PAGE_SIZE) {
  return heldSource(
    endpoint,
    LIST_BUCKETS,
    'buckets',
    async (at, prefix, token, signal) => {
      const page = await listBuckets(
        at,
        { pageSize, ...(prefix ? { prefix } : {}), ...(token ? { token } : {}) },
        signal,
      );
      return pageOf(page.buckets, page.nextToken, ({ name, creationDate }) =>
        option(name, name, creationDate && creationDateText(creationDate)),
      );
    },
    { scope: [pageSize], filtering: 'sent' },
  );
}

export function certificateChoices(endpoint: string | undefined, pageSize = PAGE_SIZE) {
  const operation = 'ListCertificates';
  return heldSource(
    endpoint,
    operation,
    'ACM certificates',
    async (at, _text, token, signal) => {
      const command = new ListCertificatesCommand({ MaxItems: pageSize, NextToken: token });
      const answer = await sendRequest(
        operation,
        (abortSignal) => acmClient(at).send(command, { abortSignal }),
        signal,
      );
      return pageOf(answer.CertificateSummaryList, answer.NextToken, ({ CertificateArn, DomainName }) =>
        option(CertificateArn, CertificateArn, DomainName),
      );
    },
    { scope: [pageSize] },
  );
}

export function serverCertificateChoices(endpoint: string | undefined, pageSize = PAGE_SIZE) {
  const operation = 'ListServerCertificates';
  return heldSource(
    endpoint,
    operation,
    'IAM server certificates',
    async (at, _text, marker, signal) => {
      const command = new ListServerCertificatesCommand({ MaxItems: pageSize, Marker: marker });
      const answer = await sendRequest(
        operation,
        (abortSignal) => iamClient(at).send(command, { abortSignal }),
        signal,
      );
      return pageOf(
        answer.ServerCertificateMetadataList,
        answer.IsTruncated ? answer.Marker : undefined,
        ({ ServerCertificateId, ServerCertificateName }) =>
          option(ServerCertificateId, ServerCertificateId, ServerCertificateName),
      );
    },
    { scope: [pageSize] },
  );
}

export function lambdaFunctionChoices(endpoint: string | undefined) {
  const source = sharedLambdaFunctionChoices(endpoint);
  return heldSource(
    endpoint,
    source.operation,
    'Lambda functions',
    async (at, text, token, signal) => {
      const page = await source.read(at, text, token, signal);
      return pageOf(page.items, page.next, ({ arn, name, runtime, description }) =>
        option(arn, name, arn, runtime, description),
      );
    },
    { scope: ['lambda'] },
  );
}

/** Recover the exact starting parent from a stored numbered association ARN. */
export function lambdaParentArn(storedArn: string): string {
  return storedArn.replace(/:[0-9]+$/, '');
}

export function publishedVersionChoices(
  endpoint: string | undefined,
  parentArn: string | undefined,
  pageSize = PAGE_SIZE,
) {
  return heldSource(
    endpoint,
    LIST_VERSIONS,
    'published versions',
    async (at, _text, marker, signal) => {
      if (!parentArn) return { items: [] };
      const answer = await listFunctionVersionPage(at, parentArn, marker, signal, pageSize);
      return pageOf(answer.Versions, answer.NextMarker, ({ FunctionArn, Version, Description }) =>
        Version && /^[0-9]+$/.test(Version) && FunctionArn === `${parentArn}:${Version}`
          ? option(FunctionArn, Version, FunctionArn, Description)
          : [],
      );
    },
    { scope: [parentArn, pageSize], none: 'No published versions for this function.' },
  );
}
