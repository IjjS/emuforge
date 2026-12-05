export type Classified<T, Given> = { kind: 'known'; value: T } | { kind: 'given'; value: Given };

export function classify<T extends string>(
  values: readonly T[],
  value: string | undefined,
): Classified<T, string | undefined> {
  const known = values.find((candidate) => candidate === value);
  return known === undefined ? { kind: 'given', value } : { kind: 'known', value: known };
}
