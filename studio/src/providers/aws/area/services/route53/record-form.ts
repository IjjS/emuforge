import type { ResourceRecordSet, RRType } from '@aws-sdk/client-route-53';

import type { RecordRow } from './records-api';

export interface RecordForm {
  name: string;
  type: RRType;
  ttl: string;
  value: string;
}

const MAX_TTL = 2147483647;
export const RECORD_NAME_RULE = 'Each label between dots has 1 to 63 characters.';
export const RECORD_TTL_RULE = `0 to ${MAX_TTL}.`;

export function initialRecordForm(row?: RecordRow): RecordForm {
  if (row === undefined) return { name: '', type: 'A', ttl: '300', value: '' };
  return { name: row.name, type: row.type, ttl: row.ttl?.toString() ?? '', value: row.values.join('\n') };
}

function valueLines(value: string): string[] {
  return value
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
}

export function recordFormErrors(form: RecordForm, editing: boolean) {
  const badName =
    !editing && form.name !== '' && form.name.split('.').some((label) => label === '' || [...label].length > 63);
  return {
    name: badName ? 'A label is empty or longer than 63 characters.' : undefined,
    ttl:
      /^\d+$/.test(form.ttl) && Number(form.ttl) <= MAX_TTL ? undefined : `Enter a whole number from 0 to ${MAX_TTL}.`,
    value: valueLines(form.value).length === 0 ? 'Enter at least one value.' : undefined,
  };
}

export function recordSet(form: RecordForm, zoneName: string, row?: RecordRow): ResourceRecordSet {
  return {
    Name: row === undefined ? (form.name === '' ? zoneName : `${form.name}.${zoneName}`) : row.set.Name,
    Type: row === undefined ? form.type : row.set.Type,
    TTL: Number(form.ttl),
    ResourceRecords: valueLines(form.value).map((Value) => ({ Value })),
    ...(row?.set.HealthCheckId === undefined ? {} : { HealthCheckId: row.set.HealthCheckId }),
  };
}
