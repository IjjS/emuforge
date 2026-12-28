import { ListAliasesCommand, ListKeysCommand, type KeyMetadata } from '@aws-sdk/client-kms';

import type { ChoiceSource } from '../../components/use-paged-choices';
import { text } from '../../lib/ec2-client';
import { describeKey, KMS_OPERATIONS, sendKms } from './api';

// The keys an alias can be moved to (issue 679, K2). The emulator refuses to move an alias to a key of another usage,
// and to a symmetric key from an asymmetric encryption key or the other way round; a key pending deletion is refused.
// Every other customer managed key is accepted, a disabled one too. The area's key source leaves out the disabled
// keys and the keys' states, so this one is the service's own: it reads the alias's present key from `ListAliases`,
// then the keys a page at a time, each described by its aliases, its spec, its state and its description. The present
// key is read from the alias, not taken from the page, so a list read after a save sees the alias's new key.

/** A key an alias can move to. */
export interface AliasTargetChoice {
  id: string;
  arn: string;
  aliases: readonly string[];
  spec?: string;
  state?: string;
  description?: string;
}

/** What the read of one opening holds: the aliases by key and the kind of the alias's present key. */
interface Reading {
  aliases: Map<string, string[]>;
  present: { id: string; usage: string | undefined; symmetric: boolean } | undefined;
}

type TargetPage = Awaited<ReturnType<ChoiceSource<AliasTargetChoice>['read']>>;

/** Every alias, by the key it names, and the key the alias `name` names now. */
async function readAliases(
  endpoint: string,
  name: string,
  signal: AbortSignal,
  region?: string,
): Promise<{ aliases: Map<string, string[]>; target: string | undefined }> {
  const aliases = new Map<string, string[]>();
  let target: string | undefined;
  let marker: string | undefined;
  do {
    const input = marker === undefined ? {} : { Marker: marker };
    const page = await sendKms(
      endpoint,
      KMS_OPERATIONS.listAliases,
      (client, abortSignal) => client.send(new ListAliasesCommand(input), { abortSignal }),
      signal,
      region,
    );
    for (const alias of page.Aliases ?? []) {
      const id = text(alias.TargetKeyId);
      const aliasName = text(alias.AliasName);
      if (id === undefined || aliasName === undefined) continue;
      if (aliasName === name) target = id;
      aliases.set(id, [...(aliases.get(id) ?? []), aliasName]);
    }
    marker = page.Truncated === true ? text(page.NextMarker) : undefined;
  } while (marker !== undefined);
  return { aliases, target };
}

/** Whether the emulator takes `key` for the alias moved off the key of `reading`. */
function takes(key: KeyMetadata, reading: NonNullable<Reading['present']>): boolean {
  if (key.KeyManager !== 'CUSTOMER' || key.KeyState === 'PendingDeletion' || key.KeyId === reading.id) return false;
  if (key.KeyUsage !== reading.usage) return false;
  return key.KeyUsage !== 'ENCRYPT_DECRYPT' || (key.KeySpec === 'SYMMETRIC_DEFAULT') === reading.symmetric;
}

async function readKeys(
  endpoint: string,
  reading: Reading,
  token: string | undefined,
  signal: AbortSignal,
  region?: string,
): Promise<TargetPage> {
  const items: AliasTargetChoice[] = [];
  let marker = token;
  do {
    const input = marker === undefined ? {} : { Marker: marker };
    const page = await sendKms(
      endpoint,
      KMS_OPERATIONS.listKeys,
      (client, abortSignal) => client.send(new ListKeysCommand(input), { abortSignal }),
      signal,
      region,
    );
    for (const listed of page.Keys ?? []) {
      const id = text(listed.KeyId);
      if (id === undefined || reading.present === undefined || id === reading.present.id) continue;
      const key = await describeKey(endpoint, id, signal, region);
      const arn = text(key?.Arn);
      if (key === null || arn === undefined || !takes(key, reading.present)) continue;
      const spec = text(key.KeySpec);
      const state = text(key.KeyState);
      const description = text(key.Description);
      items.push({
        id,
        arn,
        aliases: reading.aliases.get(id) ?? [],
        ...(spec === undefined ? {} : { spec }),
        ...(state === undefined ? {} : { state }),
        ...(description === undefined ? {} : { description }),
      });
    }
    marker = page.Truncated === true ? text(page.NextMarker) : undefined;
  } while (items.length === 0 && marker !== undefined);
  const next = marker;
  return next === undefined
    ? { items }
    : { items, next, readNext: (nextSignal) => readKeys(endpoint, reading, next, nextSignal, region) };
}

/**
 * The customer managed keys the alias `alias` can move to, as a field's source, read again from the emulator on each
 * opening: the same usage as the alias's present key and, for an encryption key, the same kind; not pending deletion;
 * the present key left out. Every page is read in `region`, the emulator's default Region when none is given.
 */
export function aliasTargetChoices(
  endpoint: string | undefined,
  alias: string,
  region?: string,
): ChoiceSource<AliasTargetChoice> {
  return {
    key: ['kms', 'alias-targets', alias, region ?? null],
    endpoint,
    operation: KMS_OPERATIONS.listKeys,
    filtering: 'local',
    readAgainOnOpen: true,
    read: async (at, _text, _token, signal) => {
      const { aliases, target } = await readAliases(at, alias, signal, region);
      const key = target === undefined ? null : await describeKey(at, target, signal, region);
      const reading: Reading = {
        aliases,
        present:
          key === null
            ? undefined
            : {
                id: key.KeyId ?? target ?? '',
                usage: text(key.KeyUsage),
                symmetric: key.KeySpec === 'SYMMETRIC_DEFAULT',
              },
      };
      return readKeys(at, reading, undefined, signal, region);
    },
    optionOf: (key) => {
      const description = [key.aliases.join(', '), key.spec, key.state, key.description].filter(Boolean).join(' · ');
      return {
        value: key.arn,
        label: key.aliases[0] ?? key.id,
        ...(description === '' ? {} : { description }),
        tags: [key.id],
      };
    },
  };
}
