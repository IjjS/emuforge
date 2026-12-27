import { DescribeKeyCommand, KMSClient, ListAliasesCommand, ListKeysCommand } from '@aws-sdk/client-kms';

import { createAwsClient } from '../../../../lib/aws/client-factory';
import { sendRequest } from '../../../../lib/aws/request';
import { text, withValues } from '../lib/ec2-client';
import type { ChoiceSource } from './use-paged-choices';

export interface KmsKeyChoice {
  id: string;
  arn: string;
  aliases: readonly string[];
  usage?: string;
  spec?: string;
  description?: string;
  /** `KeyState`, given by a source with `references`. */
  state?: string;
  /** The alias ARN this choice stands for instead of its key's ARN, given by `references: 'key-or-alias'`. */
  aliasArn?: string;
}

/** What the keys are narrowed to: a field that takes only keys of one spec names it, and the source's key holds it. */
export interface KmsKeyNarrowing {
  spec?: 'SYMMETRIC_DEFAULT' | undefined;
  /**
   * How a field may name a key: by its ARN alone (`key`), or by that or by the ARN of one of its aliases
   * (`key-or-alias`). With either, keys of every state are offered with their state; without, only Enabled keys are.
   */
  references?: 'key' | 'key-or-alias' | undefined;
}

interface KmsAlias {
  name: string;
  arn: string | undefined;
}

const clients = new Map<string, KMSClient>();

function kmsClient(endpoint: string): KMSClient {
  let client = clients.get(endpoint);
  if (client === undefined) {
    client = createAwsClient(KMSClient, { endpoint });
    clients.set(endpoint, client);
  }
  return client;
}

async function listAliases(client: KMSClient, signal: AbortSignal): Promise<Map<string, KmsAlias[]>> {
  const aliases = new Map<string, KmsAlias[]>();
  let marker: string | undefined;
  do {
    const input = marker === undefined ? {} : { Marker: marker };
    const page = await sendRequest(
      'ListAliases',
      (abortSignal) => client.send(new ListAliasesCommand(input), { abortSignal }),
      signal,
    );
    for (const alias of page.Aliases ?? []) {
      const id = text(alias.TargetKeyId);
      const name = text(alias.AliasName);
      if (id === undefined || name === undefined) continue;
      const held = { name, arn: text(alias.AliasArn) };
      const others = aliases.get(id);
      if (others === undefined) {
        aliases.set(id, [held]);
      } else {
        others.push(held);
      }
    }
    marker = text(page.NextMarker);
  } while (marker !== undefined);
  return aliases;
}

/** The choices one key gives: none when it is narrowed out, else the key and, by `key-or-alias`, each of its aliases. */
async function describeKey(
  client: KMSClient,
  keyId: string,
  aliases: readonly KmsAlias[],
  { spec, references }: KmsKeyNarrowing,
  signal: AbortSignal,
): Promise<KmsKeyChoice[]> {
  const result = await sendRequest(
    'DescribeKey',
    (abortSignal) => client.send(new DescribeKeyCommand({ KeyId: keyId }), { abortSignal }),
    signal,
  );
  const metadata = result.KeyMetadata;
  const arn = text(metadata?.Arn);
  if (metadata === undefined || arn === undefined) return [];
  if (references === undefined && metadata.KeyState !== 'Enabled') return [];
  if (spec !== undefined && metadata.KeySpec !== spec) return [];

  const key = withValues<KmsKeyChoice>(
    { id: keyId, arn, aliases: aliases.map(({ name }) => name) },
    {
      usage: text(metadata.KeyUsage),
      spec: text(metadata.KeySpec),
      description: text(metadata.Description),
      state: references === undefined ? undefined : text(metadata.KeyState),
    },
  );
  if (references !== 'key-or-alias') return [key];
  return [
    key,
    ...aliases.flatMap((alias) =>
      alias.arn === undefined ? [] : [{ ...key, aliases: [alias.name], aliasArn: alias.arn }],
    ),
  ];
}

/** What a form sends for the choice: the alias ARN it stands for, else its key's ARN. */
export function kmsKeyReference({ arn, aliasArn }: KmsKeyChoice): string {
  return aliasArn ?? arn;
}

type KeyPage = Awaited<ReturnType<ChoiceSource<KmsKeyChoice>['read']>>;

async function listKeys(
  client: KMSClient,
  aliases: Map<string, KmsAlias[]>,
  marker: string | undefined,
  narrowing: KmsKeyNarrowing,
  signal: AbortSignal,
): Promise<KeyPage> {
  const items: KmsKeyChoice[] = [];
  do {
    const input = marker === undefined ? {} : { Marker: marker };
    const page = await sendRequest(
      'ListKeys',
      (abortSignal) => client.send(new ListKeysCommand(input), { abortSignal }),
      signal,
    );
    for (const key of page.Keys ?? []) {
      const id = text(key.KeyId);
      if (id === undefined) continue;
      items.push(...(await describeKey(client, id, aliases.get(id) ?? [], narrowing, signal)));
    }
    marker = text(page.NextMarker);
  } while (items.length === 0 && marker !== undefined);

  const next = marker;
  return next === undefined
    ? { items }
    : {
        items,
        next,
        readNext: (nextSignal) => listKeys(client, aliases, next, narrowing, nextSignal),
      };
}

/**
 * Enabled KMS keys with their aliases, read again from the emulator on each opening. With a `spec` only the keys of
 * that key spec are offered, and the source's key says so, apart from the unnarrowed list's. With `references` the
 * choices carry the key's state, and by `key-or-alias` each alias is a choice of its own whose value is its ARN.
 */
export function kmsKeyChoices(
  endpoint: string | undefined,
  narrowing: KmsKeyNarrowing = {},
): ChoiceSource<KmsKeyChoice> {
  const { spec, references } = narrowing;
  return {
    key: ['aws', 'area', 'kms-key-choices', ...[spec, references].filter((part) => part !== undefined)],
    endpoint,
    operation: 'ListKeys',
    filtering: 'local',
    readAgainOnOpen: true,
    read: async (at, _text, token, signal) => {
      const client = kmsClient(at);
      return listKeys(client, await listAliases(client, signal), token, narrowing, signal);
    },
    optionOf: (key) => {
      const description = [
        ...(key.aliasArn === undefined ? key.aliases : [key.aliasArn]),
        key.state,
        key.usage,
        key.spec,
        key.description,
      ]
        .filter(Boolean)
        .join(' · ');
      return {
        value: kmsKeyReference(key),
        // Where aliases are choices of their own, the key is named by its id, so no two choices share a name.
        label: (key.aliasArn === undefined && references === 'key-or-alias' ? undefined : key.aliases[0]) ?? key.id,
        ...(description === '' ? {} : { description }),
        tags: [key.id],
      };
    },
  };
}
