import type { ChoiceOption } from '../../../components/use-paged-choices';
import { EMULATOR_DEFAULT } from '../choices/fixed';
import type { EditorSubject } from '../contracts';

const KEEP_CURRENT: ChoiceOption = { ...EMULATOR_DEFAULT, label: 'Keep current setting' };

/** The label of a setting a new cluster can go without. An existing cluster shows its value under the plain label. */
export function optionalLabel(subject: EditorSubject, label: string): string {
  return subject.mode === 'create' ? `${label} - optional` : label;
}

/** The choice that sends nothing. An edit offers it only for a setting the cluster was returned without. */
export function unsetOption(subject: EditorSubject, start: unknown): ChoiceOption | undefined {
  if (subject.mode === 'create') return EMULATOR_DEFAULT;
  return start === undefined ? KEEP_CURRENT : undefined;
}
