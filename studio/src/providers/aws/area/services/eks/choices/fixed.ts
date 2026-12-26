import type { ChoiceOption } from '../../../components/use-paged-choices';

/** The first choice of an optional setting. Its value is empty and is never sent. */
export const EMULATOR_DEFAULT = {
  value: '',
  label: 'Use emulator default',
  description: 'Leave this setting out of the request.',
} as const satisfies ChoiceOption;

/** One value of a fixed set, described by what choosing it sends. */
export function literalOption(literal: string, setting: string, label = literal): ChoiceOption {
  return { value: literal, label, description: `Sends ${literal} for ${setting}.` };
}

export function switchOptions(setting: string): ChoiceOption[] {
  return [literalOption('true', setting, 'On'), literalOption('false', setting, 'Off')];
}
