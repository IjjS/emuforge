import type { ChoiceSource } from '../../../components/use-paged-choices';
import { noEndpoint } from '../../../components/use-token-listing';
import { hostedZoneId } from '../paths';

export function sameHostedZoneId(left: string, right: string): boolean {
  return hostedZoneId(left) === hostedZoneId(right);
}

export function recordNameKey(name: string): string {
  return name.toLowerCase().replace(/\.$/, '');
}

export function sameRecordName(left: string, right: string): boolean {
  return recordNameKey(left) === recordNameKey(right);
}

export type ChoiceMembership<T> = { kind: 'present'; item: T } | { kind: 'absent' };

/** A failure rejects. Only reaching the end of a successful traversal establishes absence. */
export async function readChoiceMembership<T>(
  source: ChoiceSource<T>,
  value: string,
  signal: AbortSignal,
  sameValue: (left: string, right: string) => boolean = (left, right) => left === right,
): Promise<ChoiceMembership<T>> {
  const { endpoint } = source;
  if (endpoint === undefined) noEndpoint();
  let page = await source.read(endpoint, '', undefined, signal);
  for (;;) {
    const item = page.items.find((choice) => sameValue(source.optionOf(choice).value, value));
    if (item !== undefined) return { kind: 'present', item };
    if (page.next === undefined) return { kind: 'absent' };
    page = await (page.readNext?.(signal) ?? source.read(endpoint, '', page.next, signal));
  }
}
