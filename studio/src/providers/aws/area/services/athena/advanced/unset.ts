import { NOT_SET, type Unset } from '../results/settings';

/** The first choice of a setting that an edit can replace and not clear: none once the group holds a value. */
export const unsetWithout = (saved: unknown): Unset | undefined => (saved === undefined ? NOT_SET : undefined);
