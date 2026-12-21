import type { ResourceRecordSet, RRType } from '@aws-sdk/client-route-53';

import {
  routingErrors,
  routingFromSet,
  routingMembers,
  type RecordRouting,
  type RoutingErrors,
} from './record-draft/routing';
import type { RecordRow } from './records-api';

export { BIAS_RULE, PRIMARY_CHECK_RULE, WEIGHT_RULE, type RecordRouting } from './record-draft/routing';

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

function qualifiedName(name: string, zoneName: string): string {
  return name === '' ? zoneName : `${name}.${zoneName}`;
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
    Name: row === undefined ? qualifiedName(form.name, zoneName) : row.set.Name,
    Type: row === undefined ? form.type : row.set.Type,
    TTL: Number(form.ttl),
    ResourceRecords: valueLines(form.value).map((Value) => ({ Value })),
    ...(row?.set.HealthCheckId === undefined ? {} : { HealthCheckId: row.set.HealthCheckId }),
  };
}

export type RecordTarget =
  { kind: 'values' } | { kind: 'alias'; hostedZoneId: string; dnsName: string; evaluateTargetHealth: boolean };

export interface RecordDraft extends RecordForm {
  target: RecordTarget;
  routing: RecordRouting;
  recordId: string;
  healthCheckId: string;
}

export const RECORD_ID_RULE = '1 to 128 characters.';
export const MULTIVALUE_ALIAS_RULE = 'Multivalue answer requires values instead of an alias.';

export function initialRecordDraft(row?: RecordRow): RecordDraft {
  const set = row?.set;
  const alias = set?.AliasTarget;
  return {
    ...initialRecordForm(row),
    target:
      alias === undefined
        ? { kind: 'values' }
        : {
            kind: 'alias',
            hostedZoneId: alias.HostedZoneId ?? '',
            dnsName: alias.DNSName ?? '',
            evaluateTargetHealth: alias.EvaluateTargetHealth === true,
          },
    routing: set === undefined ? { kind: 'simple' } : routingFromSet(set),
    recordId: set?.SetIdentifier ?? '',
    healthCheckId: set?.HealthCheckId ?? '',
  };
}

export type RecordDraftErrors = RoutingErrors &
  Partial<
    Record<'name' | 'ttl' | 'value' | 'recordId' | 'routing' | 'targetHostedZone' | 'targetRecord', string | undefined>
  >;

export function recordDraftErrors(draft: RecordDraft, row?: RecordRow): RecordDraftErrors {
  const { target, routing, healthCheckId, recordId } = draft;
  const { name, ttl, value } = recordFormErrors(draft, row !== undefined);
  const isSimple = routing.kind === 'simple';
  const idLength = [...recordId].length;
  const checksHealth = healthCheckId !== '' || (target.kind === 'alias' && target.evaluateTargetHealth);
  let policyError: string | undefined;
  if (routing.kind === 'multivalue' && target.kind === 'alias') {
    policyError = MULTIVALUE_ALIAS_RULE;
  } else if (row !== undefined && isSimple !== (row.set.SetIdentifier === undefined)) {
    policyError = isSimple ? 'Choose a routed policy for this record.' : 'Keep the Simple policy for this record.';
  }
  return {
    name,
    ...(target.kind === 'values'
      ? { ttl, value }
      : {
          targetHostedZone: target.hostedZoneId === '' ? 'Choose a target hosted zone.' : undefined,
          targetRecord: target.dnsName === '' ? 'Choose a target record.' : undefined,
        }),
    recordId:
      row === undefined && !isSimple && (idLength < 1 || idLength > 128)
        ? 'Enter a record ID with 1 to 128 characters.'
        : undefined,
    routing: policyError,
    ...routingErrors(routing, checksHealth),
  };
}

function targetMembers(draft: RecordDraft, original?: ResourceRecordSet): Partial<ResourceRecordSet> {
  const { target } = draft;
  if (target.kind === 'alias') {
    return {
      AliasTarget: {
        HostedZoneId: target.hostedZoneId,
        DNSName: target.dnsName,
        EvaluateTargetHealth: target.evaluateTargetHealth,
      },
    };
  }
  const values = valueLines(draft.value);
  const originalLines = original?.ResourceRecords?.map(({ Value }) => Value ?? '').join('\n');
  // Keep the returned wire values when the effective lines are unchanged, including whitespace.
  const records =
    originalLines !== undefined && valueLines(originalLines).join('\n') === values.join('\n')
      ? original?.ResourceRecords
      : values.map((Value) => ({ Value }));
  return { TTL: Number(draft.ttl), ResourceRecords: records };
}

const editableMembers = [
  'TTL',
  'ResourceRecords',
  'AliasTarget',
  'SetIdentifier',
  'Weight',
  'Region',
  'Failover',
  'GeoLocation',
  'MultiValueAnswer',
  'GeoProximityLocation',
  'CidrRoutingConfig',
  'HealthCheckId',
] as const satisfies readonly (keyof ResourceRecordSet)[];

function editedMembers(draft: RecordDraft, row?: RecordRow): Partial<ResourceRecordSet> {
  const original = row?.set;
  return {
    ...targetMembers(draft, original),
    ...(draft.routing.kind !== 'simple' && {
      SetIdentifier: row === undefined ? draft.recordId : original?.SetIdentifier,
    }),
    ...routingMembers(draft.routing),
    ...(draft.healthCheckId !== '' && { HealthCheckId: draft.healthCheckId }),
  };
}

/** Compare the effective values only, with identity fixed to the returned set. */
export function recordDraftChanged(draft: RecordDraft, row: RecordRow): boolean {
  return JSON.stringify(editedMembers(draft, row)) !== JSON.stringify(editedMembers(initialRecordDraft(row), row));
}

/** Build the full set after validating the draft. UPSERT replaces the set at its original identity. */
export function recordDraftSet(draft: RecordDraft, zoneName: string, row?: RecordRow): ResourceRecordSet {
  const base: ResourceRecordSet =
    row === undefined ? { Name: qualifiedName(draft.name, zoneName), Type: draft.type } : { ...row.set };
  for (const member of editableMembers) delete base[member];
  return { ...base, ...editedMembers(draft, row) };
}
