import type { AttributeValue } from '@aws-sdk/client-dynamodb';

import { nameIdentity } from '../../components/name-identity';
import type { Item, Keys } from './api';
import { bytesToBase64, compactText } from './item-json';

/** Internal row and selection identity, in the table's key order. */
export function itemKeyId(item: Item, keys: Keys): string {
  const names = [keys.partition.name, ...(keys.sort === undefined ? [] : [keys.sort.name])];
  const parts = names.flatMap((name) => {
    const value = item[name];
    return value === undefined ? [] : [`${JSON.stringify(name)}:${compactText(value)}`];
  });
  return `{${parts.join(',')}}`;
}

/** Quote as JSON, then make spaces that would be collapsed or hidden inside the quotes explicit. */
function quoted(text: string): string {
  return JSON.stringify(text).replace(/(?<=^") +| +(?="$)| {2,}|[\u2028\u2029]/gu, nameIdentity);
}

function keyValue(value: AttributeValue): string {
  if (value.S !== undefined) return quoted(value.S);
  if (value.N !== undefined) return value.N;
  if (value.B !== undefined) return `binary ${bytesToBase64(value.B)}`;
  return compactText(value);
}

/** The displayed table key, in schema order even for a row read through an index. */
export function itemIdentity(item: Item, keys: Keys): string {
  const parts: string[] = [];
  const add = (role: string, name: string) => {
    const value = item[name];
    if (value === undefined) return;
    const label = /^[\p{L}\p{N}_-]+$/u.test(name) ? name : quoted(name);
    parts.push(`${role} key ${label} = ${keyValue(value)}`);
  };
  add('partition', keys.partition.name);
  if (keys.sort !== undefined) add('sort', keys.sort.name);
  return parts.join(', ');
}
