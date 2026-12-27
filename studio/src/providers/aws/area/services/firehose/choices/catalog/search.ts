import {
  DescribeElasticsearchDomainCommand,
  ElasticsearchServiceClient,
  ListDomainNamesCommand as ListElasticsearchDomainNamesCommand,
} from '@aws-sdk/client-elasticsearch-service';
import { DescribeDomainCommand, ListDomainNamesCommand, OpenSearchClient } from '@aws-sdk/client-opensearch';
import {
  BatchGetCollectionCommand,
  ListCollectionsCommand,
  OpenSearchServerlessClient,
} from '@aws-sdk/client-opensearchserverless';

import type { ChoiceSource } from '../../../../components/use-paged-choices';
import type { TokenPage } from '../../../../components/use-token-listing';
import { text, withValues } from '../../../../lib/ec2-client';
import { createAwsClient } from '../../../../../../../lib/aws/client-factory';
import { RequestError } from '../../../../../../../lib/aws/request';
import { CHOICE_PAGE_SIZE, choiceKey, described, entryRefusal, HELD, pageOf, senderOf, unavailable } from './shared';

// The search destinations: the domains of the two engines and the serverless collections. Their addresses are shown
// and sent to Firehose; Studio never connects to one.

export const LIST_DOMAIN_NAMES = 'ListDomainNames';
export const DESCRIBE_ELASTICSEARCH_DOMAIN = 'DescribeElasticsearchDomain';
export const DESCRIBE_DOMAIN = 'DescribeDomain';
export const LIST_COLLECTIONS = 'ListCollections';
export const BATCH_GET_COLLECTION = 'BatchGetCollection';

const sendElasticsearch = senderOf((endpoint) => createAwsClient(ElasticsearchServiceClient, { endpoint }));
const sendOpenSearch = senderOf((endpoint) => createAwsClient(OpenSearchClient, { endpoint }));
const sendServerless = senderOf((endpoint) => createAwsClient(OpenSearchServerlessClient, { endpoint }));

export type SearchEngine = 'Elasticsearch' | 'OpenSearch';

/** A domain with the ARN and the address of its one description, so a form that sends both sends one domain's. */
export interface DomainChoice {
  name: string;
  arn?: string;
  /** With `https://`, as a stream takes it. */
  endpoint?: string;
  /** Why the domain could not be described, in the service's words. */
  refusal?: string;
}

/** A returned address as an HTTPS URL. The emulator returns a domain's without a scheme. */
export function httpsEndpoint(address: string | undefined): string | undefined {
  const given = text(address);
  if (given === undefined || /^https:\/\//i.test(given)) return given;
  return given.includes('://') ? undefined : `https://${given}`;
}

type DomainNames = readonly { DomainName?: string | undefined; EngineType?: string | undefined }[] | undefined;

function namesOf(domains: DomainNames, engine: SearchEngine): string[] {
  return (domains ?? []).flatMap(({ DomainName, EngineType }) => {
    const name = text(DomainName);
    return name === undefined || EngineType !== engine ? [] : [name];
  });
}

/** The names of the Elasticsearch domains. The API lists both engines' and has no pages. */
export async function listElasticsearchDomainNames(endpoint: string, signal: AbortSignal): Promise<string[]> {
  const output = await sendElasticsearch(
    endpoint,
    LIST_DOMAIN_NAMES,
    (client, abortSignal) => client.send(new ListElasticsearchDomainNamesCommand({}), { abortSignal }),
    signal,
  );
  return namesOf(output.DomainNames, 'Elasticsearch');
}

/** The names of the OpenSearch domains. The API has no pages. */
export async function listOpenSearchDomainNames(endpoint: string, signal: AbortSignal): Promise<string[]> {
  const output = await sendOpenSearch(
    endpoint,
    LIST_DOMAIN_NAMES,
    (client, abortSignal) => client.send(new ListDomainNamesCommand({ EngineType: 'OpenSearch' }), { abortSignal }),
    signal,
  );
  return namesOf(output.DomainNames, 'OpenSearch');
}

function domainOf(
  name: string,
  status: { ARN?: string | undefined; Endpoint?: string | undefined } | undefined,
): DomainChoice {
  return withValues<DomainChoice>({ name }, { arn: text(status?.ARN), endpoint: httpsEndpoint(status?.Endpoint) });
}

export async function describeElasticsearchDomain(
  endpoint: string,
  name: string,
  signal: AbortSignal,
): Promise<DomainChoice> {
  const output = await sendElasticsearch(
    endpoint,
    DESCRIBE_ELASTICSEARCH_DOMAIN,
    (client, abortSignal) => client.send(new DescribeElasticsearchDomainCommand({ DomainName: name }), { abortSignal }),
    signal,
  );
  return domainOf(name, output.DomainStatus);
}

export async function describeDomain(endpoint: string, name: string, signal: AbortSignal): Promise<DomainChoice> {
  const output = await sendOpenSearch(
    endpoint,
    DESCRIBE_DOMAIN,
    (client, abortSignal) => client.send(new DescribeDomainCommand({ DomainName: name }), { abortSignal }),
    signal,
  );
  return domainOf(name, output.DomainStatus);
}

const ENGINES = {
  Elasticsearch: { list: listElasticsearchDomainNames, describe: describeElasticsearchDomain },
  OpenSearch: { list: listOpenSearchDomainNames, describe: describeDomain },
} as const;

/**
 * The domains of `engine`, each described. One the service refuses to describe, as one deleted since the list was
 * read, stays with its reason; a failure that is not about one domain fails the read.
 */
export async function readDomains(
  endpoint: string,
  engine: SearchEngine,
  signal: AbortSignal,
): Promise<DomainChoice[]> {
  const { list, describe } = ENGINES[engine];
  const names = await list(endpoint, signal);
  return Promise.all(
    names.map(async (name) => {
      try {
        return await describe(endpoint, name, signal);
      } catch (error) {
        const refusal = error instanceof RequestError ? entryRefusal(error.failure) : undefined;
        if (refusal === undefined) throw error;
        return { name, refusal };
      }
    }),
  );
}

/**
 * The domains of `engine` by what the field sends, the domain's ARN or its HTTPS endpoint. Both fields of a form choose
 * the same rows, so the one chosen in either also holds the other's value.
 */
export function domainChoices(
  endpoint: string | undefined,
  engine: SearchEngine,
  sends: 'arn' | 'endpoint',
): ChoiceSource<DomainChoice> {
  return {
    ...HELD,
    key: choiceKey('domains', engine, sends),
    endpoint,
    operation: LIST_DOMAIN_NAMES,
    read: async (at, _text, _token, signal) => ({ items: await readDomains(at, engine, signal) }),
    optionOf: (domain) => {
      const { name, arn, endpoint: address, refusal } = domain;
      const value = domain[sends];
      return {
        value: value ?? name,
        label: name,
        ...(sends === 'arn' ? described(arn, address) : described(address, arn)),
        ...(value === undefined
          ? unavailable(
              refusal ?? `The emulator has not returned an ${sends === 'arn' ? 'ARN' : 'endpoint'} for this domain.`,
            )
          : {}),
      };
    },
  };
}

/** A collection as the list gives it, without its address. */
export interface CollectionSummary {
  id: string;
  name: string;
  status?: string;
}

export interface CollectionChoice extends CollectionSummary {
  endpoint?: string;
  /** Why the collection could not be read, in the service's words. */
  refusal?: string;
}

/** What `BatchGetCollection` answered by ID: the addresses it gave, and the reason for each one it refused. */
export interface CollectionEndpoints {
  endpoints: Map<string, string>;
  refusals: Map<string, string>;
}

export async function listCollections(
  endpoint: string,
  token: string | undefined,
  signal: AbortSignal,
  pageSize = CHOICE_PAGE_SIZE,
): Promise<TokenPage<CollectionSummary>> {
  const output = await sendServerless(
    endpoint,
    LIST_COLLECTIONS,
    (client, abortSignal) =>
      client.send(
        new ListCollectionsCommand({ maxResults: pageSize, ...(token === undefined ? {} : { nextToken: token }) }),
        { abortSignal },
      ),
    signal,
  );
  return pageOf(
    (output.collectionSummaries ?? []).flatMap((summary) => {
      const id = text(summary.id);
      return id === undefined
        ? []
        : [withValues<CollectionSummary>({ id, name: text(summary.name) ?? id }, { status: text(summary.status) })];
    }),
    output.nextToken,
  );
}

export async function batchGetCollection(
  endpoint: string,
  ids: readonly string[],
  signal: AbortSignal,
): Promise<CollectionEndpoints> {
  const output = await sendServerless(
    endpoint,
    BATCH_GET_COLLECTION,
    (client, abortSignal) => client.send(new BatchGetCollectionCommand({ ids: [...ids] }), { abortSignal }),
    signal,
  );
  const endpoints = new Map<string, string>();
  for (const { id, collectionEndpoint } of output.collectionDetails ?? []) {
    const address = httpsEndpoint(collectionEndpoint);
    if (id !== undefined && address !== undefined) endpoints.set(id, address);
  }
  const refusals = new Map<string, string>();
  for (const { id, errorCode, errorMessage } of output.collectionErrorDetails ?? []) {
    if (id === undefined) continue;
    const reason = [errorCode, errorMessage].filter((part) => text(part) !== undefined).join(': ');
    refusals.set(id, reason === '' ? `${BATCH_GET_COLLECTION} refused this collection.` : reason);
  }
  return { endpoints, refusals };
}

/** The serverless collections, by endpoint. One whose endpoint was not returned stays with the reason. */
export function collectionChoices(endpoint: string | undefined): ChoiceSource<CollectionChoice> {
  return {
    ...HELD,
    key: choiceKey('collections'),
    endpoint,
    operation: LIST_COLLECTIONS,
    read: async (at, _text, token, signal) => {
      const page = await listCollections(at, token, signal);
      if (page.items.length === 0) return page;
      const { endpoints, refusals } = await batchGetCollection(
        at,
        page.items.map(({ id }) => id),
        signal,
      );
      return {
        ...page,
        items: page.items.map((summary) =>
          withValues<CollectionChoice>(
            { ...summary },
            { endpoint: endpoints.get(summary.id), refusal: refusals.get(summary.id) },
          ),
        ),
      };
    },
    optionOf: ({ id, name, status, endpoint: address, refusal }) => ({
      value: address ?? id,
      label: name,
      ...described(address, id, status),
      ...(address === undefined
        ? unavailable(refusal ?? 'The emulator has not returned an endpoint for this collection.')
        : {}),
    }),
  };
}
