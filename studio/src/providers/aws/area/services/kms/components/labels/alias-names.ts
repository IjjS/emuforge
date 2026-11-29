// The names the emulator takes for an alias (issue 679, K2).

/** Whether the emulator takes `name` as an alias name. */
export function aliasNameIsValid(name: string): boolean {
  return /^alias\/(?!aws\/)[A-Za-z0-9/_:-]+$/.test(name);
}
