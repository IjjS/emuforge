export function settings<T extends string>(values: readonly T[], setting: string) {
  return values.map((value) => ({ value, label: value, description: `Sends ${value} ${setting}.` }));
}
