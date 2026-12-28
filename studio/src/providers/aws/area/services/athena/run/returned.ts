export const NO_VALUE = 'No value returned';

/** A returned flag in words. One that was not returned is not taken for false. */
export const flagText = (value: boolean | undefined, on = 'Yes', off = 'No') =>
  value === undefined ? NO_VALUE : value ? on : off;
