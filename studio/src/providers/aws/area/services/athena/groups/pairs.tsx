import type { KeyValuePairsProps } from '@cloudscape-design/components/key-value-pairs';

import type { ValueKind } from '../../../components/value-text';
import { TextValue } from './values';

// The label and value of one setting, by what kind of value it is.

export type Pair = KeyValuePairsProps.Item;

export const textPair = (label: string, value: string | undefined, kind: ValueKind = 'fixed'): Pair => ({
  label,
  value: <TextValue kind={kind} value={value} />,
});

/** A value to take to another tool. */
export const copyPair = (label: string, value: string | undefined, kind: ValueKind = 'address'): Pair => ({
  label,
  value: <TextValue kind={kind} value={value} copy={label} />,
});

export const switchPair = (label: string, value: boolean | undefined): Pair =>
  textPair(label, value === undefined ? undefined : value ? 'Yes' : 'No');

export const numberPair = (label: string, value: number | undefined, unit?: string): Pair =>
  textPair(label, value === undefined ? undefined : [value.toLocaleString('en-US'), unit].filter(Boolean).join(' '));
