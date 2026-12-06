import { expect, it } from 'vitest';

import { initialRecordForm, recordFormErrors, recordSet, type RecordForm } from './record-form';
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
