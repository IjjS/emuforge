import type { KeyMetadata } from '@aws-sdk/client-kms';

import type { MaterialExpiry } from '../../import-api';

const LONGEST_MS = 365 * 24 * 60 * 60 * 1000;

export const EXPIRY_RULE = 'Choose a future time within 365 days, in UTC.';

/** The expiration as it is entered: a date and a time in UTC, which count only for material that expires. */
export interface ExpiryDraft {
  expires: boolean;
  /** `YYYY-MM-DD` */
  date: string;
  /** `hh:mm:ss` */
  time: string;
}

export const NO_EXPIRY: ExpiryDraft = { expires: false, date: '', time: '' };

/** The expiration KMS returned, as it would be entered. */
export function expiryDraftOf({ ExpirationModel, ValidTo }: Pick<KeyMetadata, 'ExpirationModel' | 'ValidTo'>) {
  if (ExpirationModel !== 'KEY_MATERIAL_EXPIRES') return NO_EXPIRY;
  if (ValidTo === undefined || Number.isNaN(ValidTo.getTime())) return { ...NO_EXPIRY, expires: true };
  const [date = '', time = ''] = ValidTo.toISOString().split('T');
  return { expires: true, date, time: time.slice(0, 8) };
}

export interface ExpiryErrors {
  date?: string;
  time?: string;
}

/** The instant of a date and a time in UTC, `undefined` when there is no such time. */
function instantOf(date: string, time: string): Date | undefined {
  const written = `${date}T${time}.000Z`;
  const instant = new Date(written);
  // A day the month does not have can roll over to the next one.
  return !Number.isNaN(instant.getTime()) && instant.toISOString() === written ? instant : undefined;
}

/** What `draft` sends at the moment `now`, or what is wrong with it. */
export function checkExpiry(
  { expires, date, time }: ExpiryDraft,
  now: number,
): { expiry: MaterialExpiry; errors?: undefined } | { expiry?: undefined; errors: ExpiryErrors } {
  if (!expires) return { expiry: { model: 'KEY_MATERIAL_DOES_NOT_EXPIRE' } };
  const errors: ExpiryErrors = {
    ...(instantOf(date, '00:00:00') === undefined ? { date: 'Enter a valid date as YYYY-MM-DD.' } : {}),
    ...(instantOf('2000-01-01', time) === undefined ? { time: 'Enter a valid time as HH:MM:SS.' } : {}),
  };
  const validTo = instantOf(date, time);
  if (validTo === undefined) return { errors };
  const ahead = validTo.getTime() - now;
  if (ahead <= 0 || ahead > LONGEST_MS) return { errors: { date: EXPIRY_RULE } };
  return { expiry: { model: 'KEY_MATERIAL_EXPIRES', validTo } };
}
