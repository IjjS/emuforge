import type { ResourceRecordSet } from '@aws-sdk/client-route-53';
import { expect, it } from 'vitest';

import {
  initialRecordDraft,
  initialRecordForm,
  recordDraftChanged,
  recordDraftErrors,
  recordDraftSet,
  recordFormErrors,
  recordSet,
  type RecordDraft,
  type RecordForm,
  type RecordRouting,
} from './record-form';
import type { RecordRow } from './records-api';

const zoneName = 'example.test.';
const form: RecordForm = { name: 'www', type: 'A', ttl: '60', value: '192.0.2.1\n\n  192.0.2.2  ' };

it.each(['', 'www', 'a.b', '*', '*.wild', '_dmarc', 'WWW', 'a'.repeat(63)])('allows the relative name %j', (name) => {
  expect(recordFormErrors({ ...form, name }, false).name).toBeUndefined();
});

it.each(['a'.repeat(64), 'a..b', '.a', 'a.'])('rejects the relative name %j', (name) => {
  expect(recordFormErrors({ ...form, name }, false).name).toBe('A label is empty or longer than 63 characters.');
});

it('counts supplementary Unicode characters as one code point each in a label', () => {
  expect(recordFormErrors({ ...form, name: '𐐀'.repeat(63) }, false).name).toBeUndefined();
  expect(recordFormErrors({ ...form, name: '𐐀'.repeat(64) }, false).name).toBe(
    'A label is empty or longer than 63 characters.',
  );
});

it.each(['0', '300', '2147483647'])('allows the TTL %j', (ttl) => {
  expect(recordFormErrors({ ...form, ttl }, false).ttl).toBeUndefined();
});

it.each(['', '-1', '2147483648', '1.5', '1e3', 'abc'])('rejects the TTL %j', (ttl) => {
  expect(recordFormErrors({ ...form, ttl }, false).ttl).toBe('Enter a whole number from 0 to 2147483647.');
});

it.each(['192.0.2.1', form.value])('accepts the record values %j', (value) => {
  expect(recordFormErrors({ ...form, value }, false).value).toBeUndefined();
});

it.each(['', ' \n\t '])('requires a nonblank value line in %j', (value) => {
  expect(recordFormErrors({ ...form, value }, false).value).toBe('Enter at least one value.');
});

it('qualifies the name and trims and orders the nonblank lines in the create set', () => {
  expect(recordSet(form, zoneName)).toStrictEqual({
    Name: 'www.example.test.',
    Type: 'A',
    TTL: 60,
    ResourceRecords: [{ Value: '192.0.2.1' }, { Value: '192.0.2.2' }],
  });
  expect(recordSet({ ...form, name: '' }, zoneName).Name).toBe(zoneName);
  expect(recordSet({ ...form, value: '  "a b"  "c"  ' }, zoneName).ResourceRecords).toEqual([{ Value: '"a b"  "c"' }]);
});

const row: RecordRow = {
  name: 'www.example.test.',
  type: 'A',
  ttl: 80,
  values: ['192.0.2.2', '192.0.2.3'],
  alias: undefined,
  routing: { kind: 'Simple' },
  healthCheckId: 'check-1',
  set: {
    Name: 'www.example.test.',
    Type: 'A',
    TTL: 80,
    ResourceRecords: [{ Value: '192.0.2.2' }, { Value: '192.0.2.3' }],
    HealthCheckId: 'check-1',
    MultiValueAnswer: false,
  },
};

it('initializes an edit from the row, with TTL and lines as text', () => {
  expect(initialRecordForm(row)).toEqual({ name: row.name, type: 'A', ttl: '80', value: '192.0.2.2\n192.0.2.3' });
});

it.each(['check-1', undefined])('keeps fixed identity and health check %s in an edit', (healthCheckId) => {
  const set = recordSet({ ...form, name: 'ignored', type: 'TXT', value: '192.0.2.4' }, zoneName, {
    ...row,
    set: { ...row.set, HealthCheckId: healthCheckId },
  });
  expect(set).toStrictEqual({
    Name: row.set.Name,
    Type: row.set.Type,
    TTL: 60,
    ResourceRecords: [{ Value: '192.0.2.4' }],
    ...(healthCheckId === undefined ? {} : { HealthCheckId: healthCheckId }),
  });
});

function outsideRecord(fields: Partial<ResourceRecordSet>): RecordRow {
  const set = { ...row.set, HealthCheckId: undefined, ...fields };
  return {
    ...row,
    name: set.Name ?? row.name,
    type: set.Type ?? row.type,
    ttl: set.TTL,
    values: set.ResourceRecords?.map(({ Value }) => Value ?? '') ?? [],
    set,
  };
}

const simpleDraft = { ...initialRecordDraft(), ...form };
const alias: RecordDraft['target'] = {
  kind: 'alias',
  hostedZoneId: '/hostedzone/ZUNLISTED',
  dnsName: 'Target.outside.test.',
  evaluateTargetHealth: false,
};
const valuesSet: ResourceRecordSet = {
  Name: 'www.example.test.',
  Type: 'A',
  TTL: 60,
  ResourceRecords: [{ Value: '192.0.2.1' }, { Value: '192.0.2.2' }],
};
const aliasSet = {
  HostedZoneId: alias.hostedZoneId,
  DNSName: alias.dnsName,
  EvaluateTargetHealth: false,
};
const recordId = '  exact routed ID  ';

it('keeps the simple create defaults and builds an apex without routing or health check members', () => {
  expect(initialRecordForm()).toStrictEqual({ name: '', type: 'A', ttl: '300', value: '' });
  expect(initialRecordDraft()).toStrictEqual({
    ...initialRecordForm(),
    target: { kind: 'values' },
    routing: { kind: 'simple' },
    recordId: '',
    healthCheckId: '',
  });
  expect(
    recordDraftSet({ ...simpleDraft, name: '', type: 'AAAA', recordId, value: ' 2001:db8::1 ' }, zoneName),
  ).toStrictEqual({ Name: zoneName, Type: 'AAAA', TTL: 60, ResourceRecords: [{ Value: '2001:db8::1' }] });
});

it('initializes an outside alias and keeps its wire target and inactive false policy separate from health checks', () => {
  const existing = outsideRecord({
    Name: 'MIXED.example.test.',
    AliasTarget: aliasSet,
    TTL: undefined,
    ResourceRecords: undefined,
    SetIdentifier: recordId,
    Weight: 0,
    HealthCheckId: '',
  });
  const draft = initialRecordDraft(existing);
  expect(draft).toStrictEqual({
    name: 'MIXED.example.test.',
    type: 'A',
    ttl: '',
    value: '',
    target: alias,
    routing: { kind: 'weighted', weight: '0' },
    recordId,
    healthCheckId: '',
  });
  expect(recordDraftChanged(draft, existing)).toBe(false);
  expect(recordDraftSet({ ...draft, routing: { kind: 'weighted', weight: '12' } }, zoneName, existing)).toStrictEqual({
    Name: 'MIXED.example.test.',
    Type: 'A',
    SetIdentifier: recordId,
    Weight: 12,
    AliasTarget: aliasSet,
  });
});

it('compares active changes and sends a complete edit with exact identity, untouched values and other members', () => {
  const existing = outsideRecord({
    Name: 'MiXeD.example.test.',
    Type: 'TXT',
    TTL: 0,
    ResourceRecords: [{ Value: ' "Keep  interior  spaces" ' }, { Value: '"second"' }],
    HealthCheckId: 'unlisted check',
    TrafficPolicyInstanceId: 'external-instance',
    SetIdentifier: recordId,
    Weight: 0,
  });
  const draft = initialRecordDraft(existing);
  const revised = { ...draft, ttl: '45' };
  expect(draft).toMatchObject({
    ttl: '0',
    value: ' "Keep  interior  spaces" \n"second"',
    healthCheckId: 'unlisted check',
    recordId,
  });
  expect(recordDraftChanged(draft, existing)).toBe(false);
  expect(recordDraftChanged({ ...revised, ttl: '00', value: '"Keep  interior  spaces"\n  "second"\n' }, existing)).toBe(
    false,
  );
  expect(recordDraftChanged(revised, existing)).toBe(true);
  const { MultiValueAnswer: inactive, ...remaining } = existing.set;
  expect(inactive).toBe(false);
  expect(recordDraftSet({ ...revised, name: 'other', type: 'A', recordId: 'other' }, zoneName, existing)).toStrictEqual(
    {
      ...remaining,
      TTL: 45,
    },
  );
});

it('switches between values and alias and ignores inactive edits and a reverted switch', () => {
  const existing = outsideRecord(valuesSet);
  const start = initialRecordDraft(existing);
  const switched = { ...start, target: alias };
  expect(recordDraftChanged(switched, existing)).toBe(true);
  const { TTL: ttl, ResourceRecords: values, ...identity } = valuesSet;
  const expectedAlias = { ...identity, AliasTarget: aliasSet };
  expect(recordDraftSet(switched, zoneName, existing)).toStrictEqual(expectedAlias);
  const outsideAlias = outsideRecord({ ...expectedAlias, TTL: undefined, ResourceRecords: undefined });
  const startingAlias = initialRecordDraft(outsideAlias);
  expect(recordDraftChanged({ ...startingAlias, ttl: '80', value: 'unused' }, outsideAlias)).toBe(false);
  expect(
    recordDraftSet({ ...switched, target: { ...alias, evaluateTargetHealth: true } }, zoneName, existing),
  ).toStrictEqual({ ...identity, AliasTarget: { ...aliasSet, EvaluateTargetHealth: true } });
  const switchedBack: RecordDraft = {
    ...startingAlias,
    target: { kind: 'values' },
    ttl: String(ttl),
    value: start.value,
  };
  expect(recordDraftSet(switchedBack, zoneName, outsideAlias)).toStrictEqual({
    ...identity,
    TTL: ttl,
    ResourceRecords: values,
  });
  expect(recordDraftChanged({ ...switched, target: start.target }, existing)).toBe(false);
});

const policies: { routing: RecordRouting; member: Partial<ResourceRecordSet> }[] = [
  { routing: { kind: 'weighted', weight: '0' }, member: { Weight: 0 } },
  { routing: { kind: 'latency', region: 'us-west-2' }, member: { Region: 'us-west-2' } },
  { routing: { kind: 'failover', role: 'SECONDARY' }, member: { Failover: 'SECONDARY' } },
  {
    routing: { kind: 'geolocation', location: { kind: 'country', country: 'US', subdivision: 'CA' } },
    member: { GeoLocation: { CountryCode: 'US', SubdivisionCode: 'CA' } },
  },
  { routing: { kind: 'multivalue' }, member: { MultiValueAnswer: true } },
  {
    routing: { kind: 'geoproximity', location: { kind: 'coordinates', latitude: '0', longitude: '-10.5' }, bias: '0' },
    member: { GeoProximityLocation: { Coordinates: { Latitude: '0', Longitude: '-10.5' }, Bias: 0 } },
  },
  {
    routing: { kind: 'cidr', collectionId: 'unlisted collection', locationName: '*' },
    member: { CidrRoutingConfig: { CollectionId: 'unlisted collection', LocationName: '*' } },
  },
];

it.each(policies)(
  'initializes, creates and edits $routing.kind using only its wire member and verbatim identity',
  ({ routing, member }) => {
    const original = { ...valuesSet, ...member, SetIdentifier: recordId };
    const existing = outsideRecord(original);
    const draft = initialRecordDraft(existing);
    expect(draft.routing).toStrictEqual(routing);
    expect(recordDraftChanged(draft, existing)).toBe(false);
    expect(recordDraftSet({ ...simpleDraft, recordId, routing }, zoneName)).toStrictEqual(original);
    expect(recordDraftSet({ ...draft, ttl: '75' }, zoneName, existing)).toStrictEqual({ ...original, TTL: 75 });
    const next: RecordRouting =
      routing.kind === 'weighted' ? { kind: 'latency', region: 'us-east-1' } : { kind: 'weighted', weight: '1' };
    const nextMember = next.kind === 'weighted' ? { Weight: 1 } : { Region: 'us-east-1' };
    expect(recordDraftSet({ ...draft, routing: next }, zoneName, existing)).toStrictEqual({
      ...valuesSet,
      ...nextMember,
      SetIdentifier: recordId,
    });
  },
);

it.each([
  ['', false],
  ['a', true],
  ['a'.repeat(128), true],
  ['a'.repeat(129), false],
  [' a b ', true],
] as const)('validates routed record ID %j', (id, valid) => {
  const error = recordDraftErrors({
    ...simpleDraft,
    routing: { kind: 'weighted', weight: '0' },
    recordId: id,
  }).recordId;
  expect(error).toBe(valid ? undefined : 'Enter a record ID with 1 to 128 characters.');
});

it.each([
  ['', false],
  ['1.5', false],
  ['-1', false],
  ['0', true],
  ['255', true],
  ['256', false],
  ['abc', false],
  ['1e2', false],
] as const)('validates weight %j', (weight, valid) => {
  const error = recordDraftErrors({ ...simpleDraft, recordId, routing: { kind: 'weighted', weight } }).weight;
  expect(error).toBe(valid ? undefined : 'Enter a whole number from 0 to 255.');
});

it.each([
  ['', true],
  ['1.5', false],
  ['-100', false],
  ['-99', true],
  ['0', true],
  ['99', true],
  ['100', false],
  ['NaN', false],
  ['1e1', false],
] as const)('validates optional bias %j and omits it when blank', (bias, valid) => {
  const draft: RecordDraft = {
    ...simpleDraft,
    recordId,
    routing: { kind: 'geoproximity', location: { kind: 'region', region: 'us-west-2' }, bias },
  };
  expect(recordDraftErrors(draft).bias).toBe(valid ? undefined : 'Enter a whole number from -99 to 99.');
  if (valid) {
    expect(recordDraftSet(draft, zoneName).GeoProximityLocation).toStrictEqual({
      AWSRegion: 'us-west-2',
      ...(bias !== '' && { Bias: Number(bias) }),
    });
  }
});

it('reports missing alias choices and rejects multivalue with alias without checking inactive value inputs', () => {
  const errors = recordDraftErrors({
    ...simpleDraft,
    ttl: '',
    value: '',
    target: { ...alias, hostedZoneId: '', dnsName: '' },
    routing: { kind: 'multivalue' },
    recordId,
  });
  expect(errors).toMatchObject({
    targetHostedZone: 'Choose a target hosted zone.',
    targetRecord: 'Choose a target record.',
    routing: 'Multivalue answer requires values instead of an alias.',
  });
  expect(errors.ttl).toBeUndefined();
  expect(errors.value).toBeUndefined();
});

it('holds the existing simple or routed identity on edit', () => {
  const weighted: RecordRouting = { kind: 'weighted', weight: '5' };
  const routed = outsideRecord({ SetIdentifier: recordId, Weight: 3 });
  const draft = initialRecordDraft(routed);
  expect(recordDraftErrors({ ...draft, routing: { kind: 'simple' } }, routed).routing).toBe(
    'Choose a routed policy for this record.',
  );
  expect(recordDraftErrors({ ...simpleDraft, recordId, routing: weighted }, row).routing).toBe(
    'Keep the Simple policy for this record.',
  );
});

it('reports missing active routing fields', () => {
  const errors = (routing: RecordRouting) => recordDraftErrors({ ...simpleDraft, recordId, routing });
  expect(errors({ kind: 'latency', region: '' }).region).toBe('Choose a Region.');
  expect(errors({ kind: 'failover', role: '' }).failoverRole).toBe('Choose a failover role.');
  expect(errors({ kind: 'geolocation', location: { kind: 'continent', continent: '' } }).continent).toBe(
    'Choose a continent.',
  );
  expect(errors({ kind: 'geolocation', location: { kind: 'country', country: '', subdivision: '' } }).country).toBe(
    'Choose a country.',
  );
  expect(errors({ kind: 'geoproximity', location: { kind: 'region', region: '' }, bias: '' }).region).toBe(
    'Choose a Region.',
  );
  expect(errors({ kind: 'geoproximity', location: { kind: 'group', group: '' }, bias: '' }).localZoneGroup).toBe(
    'Choose a local zone group.',
  );
  expect(
    errors({ kind: 'geoproximity', location: { kind: 'coordinates', latitude: '10', longitude: '' }, bias: '' })
      .longitude,
  ).toBe('Enter a longitude.');
  expect(
    errors({ kind: 'geoproximity', location: { kind: 'coordinates', latitude: '', longitude: '-10.5' }, bias: '' })
      .latitude,
  ).toBe('Enter a latitude.');
  expect(
    errors({ kind: 'geoproximity', location: { kind: 'coordinates', latitude: '0', longitude: '-10.5' }, bias: '' }),
  ).toMatchObject({
    bias: undefined,
    latitude: undefined,
    longitude: undefined,
  });
  expect(errors({ kind: 'cidr', collectionId: '', locationName: '' })).toMatchObject({
    collectionId: 'Choose a CIDR collection.',
    locationName: 'Choose a location.',
  });
  expect(errors({ kind: 'cidr', collectionId: 'collection', locationName: '*' })).toMatchObject({
    collectionId: undefined,
    locationName: undefined,
  });
});

it('accepts primary with either health input and secondary without either input', () => {
  const primary: RecordDraft = { ...simpleDraft, recordId, routing: { kind: 'failover', role: 'PRIMARY' } };
  expect(recordDraftErrors(primary).failoverRole).toBe(
    "For a primary record, choose a health check or evaluate the alias target's health.",
  );
  expect(recordDraftErrors({ ...primary, target: alias }).failoverRole).toBeDefined();
  expect(
    recordDraftErrors({ ...primary, target: { ...alias, evaluateTargetHealth: true } }).failoverRole,
  ).toBeUndefined();
  expect(recordDraftErrors({ ...primary, healthCheckId: 'check' }).failoverRole).toBeUndefined();
  expect(
    recordDraftErrors({ ...primary, routing: { kind: 'failover', role: 'SECONDARY' } }).failoverRole,
  ).toBeUndefined();
});

it('replaces the active geographic and proximity shapes without carrying their prior location', () => {
  const existing = outsideRecord({ SetIdentifier: recordId, Weight: 10 });
  const draft = initialRecordDraft(existing);
  const geographic = (location: Extract<RecordRouting, { kind: 'geolocation' }>['location']) =>
    recordDraftSet({ ...draft, routing: { kind: 'geolocation', location } }, zoneName, existing).GeoLocation;
  expect(geographic({ kind: 'continent', continent: 'NA' })).toStrictEqual({ ContinentCode: 'NA' });
  expect(geographic({ kind: 'country', country: 'US', subdivision: '' })).toStrictEqual({ CountryCode: 'US' });
  expect(geographic({ kind: 'country', country: '*', subdivision: 'CA' })).toStrictEqual({ CountryCode: '*' });
  expect(geographic({ kind: 'country', country: 'US', subdivision: 'CA' })).toStrictEqual({
    CountryCode: 'US',
    SubdivisionCode: 'CA',
  });

  const proximity = (location: Extract<RecordRouting, { kind: 'geoproximity' }>['location']) =>
    recordDraftSet({ ...draft, routing: { kind: 'geoproximity', location, bias: '' } }, zoneName, existing)
      .GeoProximityLocation;
  expect(proximity({ kind: 'region', region: 'us-west-2' })).toStrictEqual({ AWSRegion: 'us-west-2' });
  expect(proximity({ kind: 'group', group: 'unlisted local group' })).toStrictEqual({
    LocalZoneGroup: 'unlisted local group',
  });
  expect(proximity({ kind: 'coordinates', latitude: '0', longitude: '-10.5' })).toStrictEqual({
    Coordinates: { Latitude: '0', Longitude: '-10.5' },
  });
});

it('chooses, replaces and clears the health reference without changing an alias', () => {
  const existing = outsideRecord({
    AliasTarget: aliasSet,
    TTL: undefined,
    ResourceRecords: undefined,
    HealthCheckId: 'old-id',
  });
  const draft = initialRecordDraft(existing);
  expect(draft.healthCheckId).toBe('old-id');
  expect(recordDraftSet({ ...simpleDraft, healthCheckId: 'new-id' }, zoneName)).toStrictEqual({
    ...valuesSet,
    HealthCheckId: 'new-id',
  });
  expect(recordDraftSet({ ...draft, healthCheckId: 'new-id' }, zoneName, existing)).toStrictEqual({
    Name: existing.name,
    Type: existing.type,
    AliasTarget: aliasSet,
    HealthCheckId: 'new-id',
  });
  const cleared = { ...draft, healthCheckId: '' };
  expect(recordDraftChanged(cleared, existing)).toBe(true);
  expect(recordDraftSet(cleared, zoneName, existing)).toStrictEqual({
    Name: existing.name,
    Type: existing.type,
    AliasTarget: aliasSet,
  });
});
