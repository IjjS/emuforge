import { createContext, useContext } from 'react';

import type { AreaConnection } from '../../../../components/emulator-line';
import type { FieldErrors } from './contract';

export interface Focusable {
  focus: () => void;
}

export interface FieldsState {
  connection: AreaConnection;
  errors: FieldErrors;
  /** A save is in flight: every field can be read and none changed. */
  pending: boolean;
  /** Registers a control under its path, so an error of that path can take the focus. */
  bind: (path: string) => (control: Focusable | null) => void;
  focus: (path: string) => void;
}

export const FieldsContext = createContext<FieldsState | undefined>(undefined);

export function useFields(): FieldsState {
  const fields = useContext(FieldsContext);
  if (fields === undefined) throw new Error('A field of a Firehose form stands inside FormFields.');
  return fields;
}
