import { APPLY_METHODS, type ApplyMethod, type GroupParameter, type ParameterChange } from './parameter-group-api';

// How one parameter is edited, decided from what the API says of it alone: the control its allowed values call for,
// the apply methods its type takes, and the one change to send. Whether a number or a formula is valid is the
// emulator's to say.

/** One value of a finite set, several of them, or a text. */
export type ParameterControl =
  { kind: 'choice'; values: string[] } | { kind: 'list'; values: string[] } | { kind: 'text'; offersEmpty: boolean };

/** `1-10000`, `-1-2147483647`, `0-1.79769e+308`. */
const NUMBER = String.raw`[-+]?\d+(?:\.\d+)?(?:e[-+]?\d+)?`;
const RANGE = new RegExp(`^${NUMBER}\\s*-\\s*${NUMBER}$`, 'i');

const NUMERIC_TYPES: readonly (string | undefined)[] = ['integer', 'float'];

/** The members of a comma separated text, without the space around each. */
export function membersOf(value: string): string[] {
  return value
    .split(',')
    .map((member) => member.trim())
    .filter((member) => member !== '');
}

export function parameterControl({ dataType, allowedValues, value }: GroupParameter): ParameterControl {
  const values = [...new Set(membersOf(allowedValues ?? ''))];
  if (values.length > 0 && !values.some((member) => RANGE.test(member))) {
    return { kind: dataType === 'list' ? 'list' : 'choice', values };
  }
  // No number is empty, so an empty one is offered only to keep one that is there.
  return { kind: 'text', offersEmpty: value === '' || !NUMERIC_TYPES.includes(dataType) };
}

/** The apply methods the parameter takes: the emulator refuses "immediate" for a static one. */
export function applyMethodsOf({ applyType }: GroupParameter): readonly ApplyMethod[] {
  return applyType === 'dynamic' ? APPLY_METHODS : ['pending-reboot'];
}

/** Whether the parameter may be edited: only one the API marks as not modifiable may not. */
export function isEditable({ modifiable }: GroupParameter): boolean {
  return modifiable !== false;
}

/** What the editor holds. No value is not the empty string, which is only ever chosen. */
export interface ParameterDraft {
  value: string | undefined;
  method: string | undefined;
}

export function parameterStart({ value, applyMethod }: GroupParameter): ParameterDraft {
  return { value, method: applyMethod };
}

/** The text of the chosen `members`: the parameter's own, character for character, while they are its members. */
export function listValue(members: readonly string[], { value }: GroupParameter): string | undefined {
  if (members.length === 0) return undefined;
  const joined = members.join(',');
  return value !== undefined && membersOf(value).join(',') === joined ? value : joined;
}

/** Whether the draft differs from the parameter as it was read. */
export function parameterDiffers(parameter: GroupParameter, { value, method }: ParameterDraft): boolean {
  return value !== parameter.value || method !== parameter.applyMethod;
}

export function parameterErrors(parameter: GroupParameter, { value, method }: ParameterDraft) {
  const control = parameterControl(parameter);
  let missing = 'Choose a value.';
  if (control.kind === 'list') missing = 'Choose at least one value, or Empty string.';
  if (control.kind === 'text')
    missing = control.offersEmpty ? 'Enter a value, or choose Empty string.' : 'Enter a value.';
  return {
    value: value === undefined ? missing : undefined,
    method: applyMethodsOf(parameter).some((each) => each === method)
      ? undefined
      : 'Choose an apply method this parameter takes.',
  };
}

/** The whole tuple to send, or `undefined` while nothing changed or something is missing. */
export function parameterChange(parameter: GroupParameter, draft: ParameterDraft): ParameterChange | undefined {
  const method = applyMethodsOf(parameter).find((each) => each === draft.method);
  if (draft.value === undefined || method === undefined || !parameterDiffers(parameter, draft)) return undefined;
  return { name: parameter.name, value: draft.value, method };
}
