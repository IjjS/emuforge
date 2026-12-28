import {
  CreateKeyCommand,
  DescribeKeyCommand,
  KMSClient,
  ListAliasesCommand,
  ListKeysCommand,
  type KeyMetadata,
  type KeySpec,
  type KeyUsageType,
  type OriginType,
} from '@aws-sdk/client-kms';

import { createAwsClient } from '../../../../../lib/aws/client-factory';
import { RequestError, sendRequest, UNREADABLE_ANSWER } from '../../../../../lib/aws/request';
import type { TokenPage } from '../../components/use-token-listing';

export const KMS_OPERATIONS = {
  listKeys: 'ListKeys',
  describeKey: 'DescribeKey',
  listAliases: 'ListAliases',
} as const;

export const CREATE_KEY = 'CreateKey';

export const KEY_PAGE_SIZE = 20;

export interface CustomerKey {
  id: string;
  aliases: string[];
  state: string | undefined;
  description: string | undefined;
}

// A read keeps the factory's defaults: the SDK retries it and a refused session is renewed. Every other operation is
// sent at most once, so an operation this module does not know yet is never replayed.
const READ_OPERATION = /^(?:Describe|Get|List)/;

const readClients = new Map<string, KMSClient>();
const writeClients = new Map<string, KMSClient>();

function kmsClient(endpoint: string, operation: string, region: string | undefined): KMSClient {
  const singleAttempt = !READ_OPERATION.test(operation);
  const clients = singleAttempt ? writeClients : readClients;
  const scope = JSON.stringify([endpoint, region]);
  let client = clients.get(scope);
  if (client === undefined) {
    client = createAwsClient(KMSClient, { endpoint, signingRegion: region, singleAttempt });
    clients.set(scope, client);
  }
  return client;
}

/** One request of `operation`, signed for `region`: the emulator's default Region when none is given. */
export function sendKms<T>(
  endpoint: string,
  operation: string,
  send: (client: KMSClient, abortSignal: AbortSignal) => Promise<T>,
  signal: AbortSignal,
  region?: string,
): Promise<T> {
  return sendRequest(operation, (abortSignal) => send(kmsClient(endpoint, operation, region), abortSignal), signal);
}

/** Return null when KMS reports that the key no longer exists. */
export async function describeKey(
  endpoint: string,
  keyId: string,
  signal: AbortSignal,
  region?: string,
): Promise<KeyMetadata | null> {
  const operation = KMS_OPERATIONS.describeKey;
  const answer = await sendKms(
    endpoint,
    operation,
    (client, abortSignal) => client.send(new DescribeKeyCommand({ KeyId: keyId }), { abortSignal }),
    signal,
    region,
  ).catch((error: unknown) => {
    if (error instanceof RequestError && error.failure.kind === 'other' && error.failure.code === 'NotFoundException') {
      return null;
    }
    throw error;
  });

  if (answer === null) return null;
  if (!answer.KeyMetadata?.KeyId) {
    throw new RequestError({ kind: 'other', operation, code: UNREADABLE_ANSWER });
  }
  return answer.KeyMetadata;
}

export async function listKeyAliases(
  endpoint: string,
  keyId: string,
  marker: string | undefined,
  signal: AbortSignal,
  region?: string,
): Promise<TokenPage<string>> {
  const answer = await sendKms(
    endpoint,
    KMS_OPERATIONS.listAliases,
    (client, abortSignal) => client.send(new ListAliasesCommand({ KeyId: keyId, Marker: marker }), { abortSignal }),
    signal,
    region,
  );
  const items = (answer.Aliases ?? []).flatMap(({ AliasName, TargetKeyId }) =>
    TargetKeyId === keyId && AliasName ? [AliasName] : [],
  );
  return answer.Truncated && answer.NextMarker ? { items, next: answer.NextMarker } : { items };
}

export async function listCustomerKeys(
  endpoint: string,
  marker: string | undefined,
  signal: AbortSignal,
  region?: string,
): Promise<TokenPage<CustomerKey>> {
  const answer = await sendKms(
    endpoint,
    KMS_OPERATIONS.listKeys,
    (client, abortSignal) =>
      client.send(new ListKeysCommand({ Limit: KEY_PAGE_SIZE, Marker: marker }), { abortSignal }),
    signal,
    region,
  );
  const listed = await Promise.all(
    (answer.Keys ?? []).map(async ({ KeyId }) => {
      if (!KeyId) return undefined;

      const key = await describeKey(endpoint, KeyId, signal, region);
      if (key?.KeyManager !== 'CUSTOMER') return undefined;

      const aliases = await listKeyAliases(endpoint, KeyId, undefined, signal, region);
      return { id: KeyId, aliases: aliases.items, state: key.KeyState, description: key.Description };
    }),
  );

  const items = listed.filter((key) => key !== undefined);
  return answer.Truncated && answer.NextMarker ? { items, next: answer.NextMarker } : { items };
}

/** The policy a new key or replica starts with in place of the one KMS supplies. */
export interface InitialPolicy {
  /** The JSON document, sent as it was entered. */
  document: string;
  /** Send `BypassPolicyLockoutSafetyCheck`, so a policy that locks everyone out of its own changes is taken. */
  bypassLockoutCheck: boolean;
}

/** What a new key or replica starts with besides its kind. */
export interface InitialSettings {
  description: string;
  tags: readonly { key: string; value: string }[];
  /** None for the default policy. */
  policy?: InitialPolicy | undefined;
}

/** The request members of the initial settings, the same for a key and for a replica; what is not supplied is left out. */
export function initialSettingsInput({ description, tags, policy }: InitialSettings) {
  return {
    ...(description === '' ? {} : { Description: description }),
    ...(tags.length === 0 ? {} : { Tags: tags.map(({ key, value }) => ({ TagKey: key, TagValue: value })) }),
    ...(policy === undefined ? {} : { Policy: policy.document }),
    ...(policy?.bypassLockoutCheck ? { BypassPolicyLockoutSafetyCheck: true } : {}),
  };
}

/** What the create form sends: the kind of key, whether it is multi-Region, and what it starts with. */
export interface NewKey extends InitialSettings {
  spec: KeySpec;
  usage: KeyUsageType;
  /** Where the key material comes from; KMS generates it when none is given. */
  origin?: Extract<OriginType, 'AWS_KMS' | 'EXTERNAL'> | undefined;
  multiRegion: boolean;
}

/** Creates a key of the chosen kind and returns its ID. */
export async function createKeyOfKind(
  endpoint: string,
  key: NewKey,
  signal: AbortSignal,
  region?: string,
): Promise<string> {
  const answer = await sendKms(
    endpoint,
    CREATE_KEY,
    (client, abortSignal) =>
      client.send(
        new CreateKeyCommand({
          KeySpec: key.spec,
          KeyUsage: key.usage,
          Origin: key.origin ?? 'AWS_KMS',
          ...(key.multiRegion ? { MultiRegion: true } : {}),
          ...initialSettingsInput(key),
        }),
        { abortSignal },
      ),
    signal,
    region,
  );
  const keyId = answer.KeyMetadata?.KeyId;
  if (!keyId) throw new RequestError({ kind: 'other', operation: CREATE_KEY, code: UNREADABLE_ANSWER });
  return keyId;
}

/** Whether a key in `state` takes a new description and a scheduled deletion. */
export function takesDescriptionAndDeletion(state: string | undefined): boolean {
  return state === 'Enabled' || state === 'Disabled' || state === 'PendingImport';
}

/** Whether KMS is still making the key or changing its primary Region. */
export function isSettling(state: string | undefined): boolean {
  return state === 'Creating' || state === 'Updating';
}

/** The algorithm lists DescribeKey returned for the key's usage, each as it came. */
export function returnedAlgorithms(metadata: KeyMetadata): { label: string; algorithms: readonly string[] }[] {
  return [
    { label: 'Encryption algorithms', algorithms: metadata.EncryptionAlgorithms ?? [] },
    { label: 'Signing algorithms', algorithms: metadata.SigningAlgorithms ?? [] },
    { label: 'MAC algorithms', algorithms: metadata.MacAlgorithms ?? [] },
    { label: 'Key agreement algorithms', algorithms: metadata.KeyAgreementAlgorithms ?? [] },
    { label: 'Encapsulation algorithms', algorithms: metadata.EncapsulationAlgorithms ?? [] },
  ].filter(({ algorithms }) => algorithms.length > 0);
}
