import { expect, it } from 'vitest';

import { checkZoneForm, createZoneRequest, INITIAL_ZONE_FORM, zoneFormChanged, zoneFormInput } from './zone-form';

const label = 'a'.repeat(63);
const maxName = [label, label, label, 'b'.repeat(62)].join('.');

it.each(['example.test', 'example.test.', 'a', 'EXAMPLE.Test', '_x.test', 'local', maxName, `${maxName}.`])(
  'accepts the name %s',
  (name) => {
    expect(checkZoneForm({ ...INITIAL_ZONE_FORM, name }).errors.name).toBeUndefined();
  },
);

const labelError = 'A label is empty or longer than 63 characters.';
it.each([
  ['', 'Enter a name.'],
  [`${maxName}b`, 'The name is longer than 254 characters.'],
  ['a'.repeat(64), labelError],
  ['a..test', labelError],
  ['.test', labelError],
  ['test..', labelError],
  ['.', labelError],
])('shows the name error for %s', (name, error) => {
  expect(checkZoneForm({ ...INITIAL_ZONE_FORM, name }).errors.name).toBe(error);
});

it.each(['', 'c'.repeat(256), '✓'.repeat(256), '🦉'.repeat(256)])('accepts the comment %s', (comment) => {
  expect(checkZoneForm({ ...INITIAL_ZONE_FORM, comment }).errors.comment).toBeUndefined();
});

it('checks comment length in code points and requires a VPC only for Private', () => {
  const comment = 'c'.repeat(257);
  expect(checkZoneForm({ ...INITIAL_ZONE_FORM, comment }).errors.comment).toBe(
    'The comment is longer than 256 characters.',
  );
  expect(checkZoneForm({ ...INITIAL_ZONE_FORM, type: 'private' }).errors.vpcId).toBe('Choose a VPC.');
  expect(checkZoneForm({ ...INITIAL_ZONE_FORM, vpcId: 'vpc-1' }).errors.vpcId).toBeUndefined();
});

const publicForm = { ...INITIAL_ZONE_FORM, name: 'Example.test' };
const privateForm = { ...publicForm, comment: 'c', type: 'private', vpcId: 'vpc-1' } as const;
const callerReference = expect.any(String) as string;

it('builds a public request with the name as typed and omits stale VPC data', () => {
  expect(createZoneRequest(zoneFormInput({ ...publicForm, vpcId: 'vpc-old' }), 'us-west-2')).toStrictEqual({
    Name: 'Example.test',
    CallerReference: callerReference,
  });
});

it('sends the public comment without a PrivateZone flag', () => {
  expect(createZoneRequest(zoneFormInput({ ...publicForm, comment: 'c' }), 'us-west-2')).toStrictEqual({
    Name: 'Example.test',
    CallerReference: callerReference,
    HostedZoneConfig: { Comment: 'c' },
  });
});

it('sends PrivateZone, the optional comment, and the selected VPC and Region for a private zone', () => {
  expect(createZoneRequest(zoneFormInput(privateForm), 'us-west-2')).toStrictEqual({
    Name: 'Example.test',
    CallerReference: callerReference,
    HostedZoneConfig: { Comment: 'c', PrivateZone: true },
    VPC: { VPCId: 'vpc-1', VPCRegion: 'us-west-2' },
  });
  expect(createZoneRequest(zoneFormInput({ ...privateForm, comment: '' }), 'us-west-2').HostedZoneConfig).toStrictEqual(
    {
      PrivateZone: true,
    },
  );
});

it('generates a different caller reference of 1 to 128 characters for each request', () => {
  const input = zoneFormInput(publicForm);
  const first = createZoneRequest(input, 'us-west-2').CallerReference;
  const second = createZoneRequest(input, 'us-west-2').CallerReference;
  expect(first).toMatch(/^.{1,128}$/);
  expect(second).toMatch(/^.{1,128}$/);
  expect(first).not.toBe(second);
});

it('recognizes changes to each field and a return to the initial value', () => {
  expect(zoneFormChanged(INITIAL_ZONE_FORM)).toBe(false);
  expect(zoneFormChanged(publicForm)).toBe(true);
  expect(zoneFormChanged({ ...INITIAL_ZONE_FORM, comment: 'c' })).toBe(true);
  expect(zoneFormChanged({ ...INITIAL_ZONE_FORM, type: 'private' })).toBe(true);
  expect(zoneFormChanged({ ...INITIAL_ZONE_FORM, vpcId: 'vpc-1' })).toBe(true);
  expect(zoneFormChanged({ ...publicForm, name: '' })).toBe(false);
});
