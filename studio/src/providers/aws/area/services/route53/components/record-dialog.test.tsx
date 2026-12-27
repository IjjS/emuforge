import { DescribeRegionsCommand, EC2Client } from '@aws-sdk/client-ec2';
import {
  ChangeResourceRecordSetsCommand,
  ListCidrCollectionsCommand,
  ListCidrLocationsCommand,
  ListGeoLocationsCommand,
  ListHealthChecksCommand,
  ListHostedZonesCommand,
  ListResourceRecordSetsCommand,
  Route53Client,
  type ResourceRecordSet,
} from '@aws-sdk/client-route-53';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useRef, useState } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { AreaRootContext } from '../../../area-root';
import { nameIdentity } from '../../../components/name-identity';
import { route53Client } from '../client';
import { CHANGE_RECORDS } from '../record-changes-api';
import { MULTIVALUE_ALIAS_RULE, PRIMARY_CHECK_RULE } from '../record-form';
import { recordTypeOptions } from '../record-types';
import type { RecordRow } from '../records-api';
import { RecordDialog } from './record-dialog';

const endpoint = 'http://127.0.0.1:8322';
const connection = { engineOrigin: endpoint, result: undefined };
const zoneId = 'Z0123456789ABCD';
const otherZone = 'Z0123456789EFGH';
const zoneName = 'example.test.';
const row: RecordRow = {
  name: 'www.example.test.',
  type: 'TXT',
  ttl: 60,
  values: ['"first"', '"second"'],
  alias: undefined,
  routing: { kind: 'Simple' },
  healthCheckId: 'check-1',
  set: {
    Name: 'www.example.test.',
    Type: 'TXT',
    TTL: 60,
    ResourceRecords: [{ Value: '"first"' }, { Value: '"second"' }],
    HealthCheckId: 'check-1',
  },
};

type Read =
  | ListHostedZonesCommand
  | ListResourceRecordSetsCommand
  | ListHealthChecksCommand
  | ListGeoLocationsCommand
  | ListCidrCollectionsCommand
  | ListCidrLocationsCommand;

const send =
  vi.fn<(command: ChangeResourceRecordSetsCommand, options: { abortSignal: AbortSignal }) => Promise<object>>();
const read = vi.fn<(command: Read) => Promise<object>>();
beforeEach(() => {
  send.mockReset().mockResolvedValue({});
  read.mockReset().mockImplementation(async (command) => {
    if (command instanceof ListHostedZonesCommand) {
      return {
        HostedZones: [
          { Id: `/hostedzone/${zoneId}`, Name: zoneName },
          { Id: `/hostedzone/${otherZone}`, Name: 'other.test.' },
        ],
      };
    }
    if (command instanceof ListResourceRecordSetsCommand) {
      const Name = command.input.HostedZoneId === zoneId ? 'target.example.test.' : 'target.other.test.';
      return { ResourceRecordSets: [{ Name, Type: 'A' }] };
    }
    if (command instanceof ListHealthChecksCommand) {
      return { HealthChecks: [{ Id: 'check-1' }, { Id: 'check-2' }] };
    }
    if (command instanceof ListGeoLocationsCommand) {
      return {
        GeoLocationDetailsList: [
          { ContinentCode: 'EU', ContinentName: 'Europe' },
          { CountryCode: 'US', CountryName: 'United States' },
          { CountryCode: 'US', SubdivisionCode: 'CA', SubdivisionName: 'California' },
        ],
      };
    }
    if (command instanceof ListCidrCollectionsCommand)
      return { CidrCollections: [{ Id: 'collection-1', Name: 'Office' }] };
    return { CidrLocations: [{ LocationName: 'east' }] };
  });
  vi.spyOn(
    Route53Client.prototype as {
      send: (command: ChangeResourceRecordSetsCommand | Read, options: { abortSignal: AbortSignal }) => Promise<object>;
    },
    'send',
  ).mockImplementation(function (this: Route53Client, command, options) {
    return command instanceof ChangeResourceRecordSetsCommand ? send.call(this, command, options) : read(command);
  });
  vi.spyOn(
    EC2Client.prototype as { send: (command: DescribeRegionsCommand) => Promise<object> },
    'send',
  ).mockImplementation(async (command) =>
    command instanceof DescribeRegionsCommand
      ? { Regions: [{ RegionName: 'us-east-1' }, { RegionName: 'us-east-2' }] }
      : { AvailabilityZones: [{ ZoneType: 'local-zone', GroupName: 'us-west-2-lax-1', ZoneName: 'us-west-2-lax-1a' }] },
  );
});
afterEach(() => vi.restoreAllMocks());

function open(record?: RecordRow) {
  const onChanged = vi.fn();
  const onDismiss = vi.fn();
  function Area() {
    const root = useRef<HTMLDivElement>(null);
    const [visible, setVisible] = useState(true);
    return (
      <AreaRootContext.Provider value={root}>
        <div ref={root}>
          <button onClick={() => setVisible(true)}>Open</button>
          {visible && (
            <RecordDialog
              connection={connection}
              zoneId={zoneId}
              zoneName={zoneName}
              {...(record === undefined ? {} : { row: record })}
              onChanged={(name, type) => {
                onChanged(name, type);
                setVisible(false);
              }}
              onDismiss={() => {
                onDismiss();
                setVisible(false);
              }}
            />
          )}
        </div>
      </AreaRootContext.Provider>
    );
  }
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Area />
    </QueryClientProvider>,
  );
  return { onChanged, onDismiss };
}

async function controls(editing = false) {
  const title = editing ? 'Edit record' : 'Create record';
  const element = await screen.findByRole('dialog', { name: title });
  const dialog = within(element);
  return {
    dialog,
    name: dialog.queryByRole('textbox', { name: 'Record name' }),
    ttl: dialog.getByRole('spinbutton', { name: 'TTL (seconds)' }),
    value: dialog.getByRole('textbox', { name: 'Value' }),
    submit: dialog.getByRole('button', { name: editing ? 'Save' : title }),
    cancel: dialog.getByRole('button', { name: 'Cancel' }),
    close: dialog.getByRole('button', { name: 'Close dialog' }),
  };
}

function type(field: HTMLElement, value: string) {
  fireEvent.change(field, { target: { value } });
}

it('opens the create form with its labels, defaults, constraints and all described type choices', async () => {
  open();
  const { dialog, name, ttl, value, cancel, submit } = await controls();
  expect(name).toHaveValue('');
  expect(name).toHaveAccessibleDescription(/Leave empty for the zone's own name./);
  expect(name).toHaveAccessibleDescription(/Each label between dots has 1 to 63 characters./);
  expect(dialog.getByText(zoneName)).toBeVisible();
  expect(ttl).toHaveValue(300);
  expect(ttl).toHaveAccessibleDescription('0 to 2147483647.');
  expect(value).toHaveValue('');
  expect(value).toHaveAccessibleDescription('One value per line.');
  expect(cancel).toBeEnabled();
  expect(submit).toBeEnabled();
  const recordType = select('Type');
  expect(recordType.findTrigger().getElement()).toHaveTextContent(/^A$/);
  act(() => recordType.openDropdown());
  const dropdown = recordType.findDropdown();
  expect(dropdown.findOptions()).toHaveLength(17);
  for (const { value, label, description } of recordTypeOptions) {
    const option = dropdown.findOptionByValue(value);
    expect(option?.findLabel().getElement()).toHaveTextContent(label);
    expect(option?.findDescription()?.getElement()).toHaveTextContent(description);
  }
});

it('shows the empty value error and focuses Value without sending', async () => {
  open();
  const { dialog, submit, value } = await controls();
  fireEvent.click(submit);
  expect(dialog.getByText('Enter at least one value.')).toBeVisible();
  expect(value).toHaveAccessibleDescription(/Enter at least one value./);
  expect(value).toHaveFocus();
  expect(send).not.toHaveBeenCalled();
});

it('shows all invalid fields and focuses the first failing field', async () => {
  open();
  const { name, ttl, value, submit } = await controls();
  if (!name) throw new Error('Missing record name field');
  type(name, 'a..b');
  type(ttl, '1.5');
  fireEvent.click(submit);
  expect(name).toHaveAccessibleDescription(/A label is empty or longer than 63 characters./);
  expect(ttl).toHaveAccessibleDescription(/Enter a whole number from 0 to 2147483647./);
  expect(value).toHaveAccessibleDescription(/Enter at least one value./);
  expect(name).toHaveFocus();

  type(name, '');
  fireEvent.click(submit);
  expect(ttl).toHaveFocus();
  expect(send).not.toHaveBeenCalled();
});

it('sends one CREATE, shows pending, then reports the exact sent identity', async () => {
  let finish: () => void = () => undefined;
  send.mockReturnValueOnce(
    new Promise((resolve) => {
      finish = () => resolve({});
    }),
  );
  const { onChanged } = open();
  const { name, value, submit } = await controls();
  if (!name) throw new Error('Missing record name field');
  type(name, 'WWW');
  type(value, ' 192.0.2.1\n\n 192.0.2.2 ');
  fireEvent.click(submit);
  expect(submit).toHaveAttribute('aria-disabled', 'true');
  fireEvent.click(submit);
  expect(send).toHaveBeenCalledTimes(1);
  const [command, options] = send.mock.calls[0] ?? [];
  expect(send.mock.contexts[0]).toBe(route53Client(endpoint));
  expect(command).toBeInstanceOf(ChangeResourceRecordSetsCommand);
  expect(command?.input).toStrictEqual({
    HostedZoneId: zoneId,
    ChangeBatch: {
      Changes: [
        {
          Action: 'CREATE',
          ResourceRecordSet: {
            Name: 'WWW.example.test.',
            Type: 'A',
            TTL: 300,
            ResourceRecords: [{ Value: '192.0.2.1' }, { Value: '192.0.2.2' }],
          },
        },
      ],
    },
  });
  expect(options).toEqual({ abortSignal: expect.any(AbortSignal) });
  await act(async () => finish());
  expect(onChanged).toHaveBeenCalledExactlyOnceWith('WWW.example.test.', 'A');
});

it('shows the read identity fixed and submits only the edit set', async () => {
  const { onChanged } = open(row);
  const { dialog, name, ttl, value, submit } = await controls(true);
  expect(name).toBeNull();
  expect(dialog.getByText(row.name)).toBeVisible();
  expect(dialog.getByText(row.type)).toBeVisible();
  expect(findFormField('Type')).toBeUndefined();
  expect(ttl).toHaveValue(60);
  expect(value).toHaveValue('"first"\n"second"');
  type(ttl, '90');
  type(value, '"changed"');
  await act(async () => fireEvent.click(submit));
  expect(send).toHaveBeenCalledTimes(1);
  const [command, options] = send.mock.calls[0] ?? [];
  expect(send.mock.contexts[0]).toBe(route53Client(endpoint));
  expect(command).toBeInstanceOf(ChangeResourceRecordSetsCommand);
  expect(command?.input).toStrictEqual({
    HostedZoneId: zoneId,
    ChangeBatch: {
      Changes: [
        {
          Action: 'UPSERT',
          ResourceRecordSet: {
            Name: row.set.Name,
            Type: row.set.Type,
            TTL: 90,
            ResourceRecords: [{ Value: '"changed"' }],
            HealthCheckId: row.set.HealthCheckId,
          },
        },
      ],
    },
  });
  expect(options).toEqual({ abortSignal: expect.any(AbortSignal) });
  expect(onChanged).toHaveBeenCalledExactlyOnceWith(row.name, row.type);
});

it.each([
  {
    refusal: 'duplicate create',
    editing: false,
    valueText: '192.0.2.1',
    message: "[Tried to create resource record set [name='www.example.test.', type='A'] but it already exists]",
  },
  {
    refusal: 'invalid value on create',
    editing: false,
    valueText: '192.0.2.999',
    message: "[Invalid Resource Record: 'FATAL problem: ARRDATAIllegalIPv4Address (<mark>192.0.2.999</mark>)']",
  },
  {
    refusal: 'invalid value on edit',
    editing: true,
    valueText: '"new value',
    message: "[Invalid Resource Record: 'FATAL problem: CharacterStringTooLong']",
  },
])('shows $refusal once above the fields and preserves the draft', async ({ editing, valueText, message }) => {
  send.mockRejectedValueOnce({ Code: 'InvalidChangeBatch', $metadata: { httpStatusCode: 400 }, message });
  const { onChanged } = open(editing ? row : undefined);
  const { dialog, name, value, submit } = await controls(editing);
  if (name !== null) type(name, 'www');
  type(value, valueText);
  act(() => submit.focus());
  fireEvent.click(submit);
  const alert = dialog.getByRole('alert');
  await waitFor(() => expect(alert).toHaveTextContent('ChangeResourceRecordSets failed'));
  expect(alert).toBeVisible();
  expect(alert.textContent?.split(message)).toHaveLength(2);
  expect(alert.compareDocumentPosition(value) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(alert.querySelector('mark')).toBeNull();
  expect(value).toHaveAccessibleDescription('One value per line.');
  expect(value).toBeValid();
  expect(submit).toHaveFocus();
  expect(submit).toBeEnabled();
  expect(value).toHaveValue(valueText);
  if (name !== null) expect(name).toHaveValue('www');
  expect(onChanged).not.toHaveBeenCalled();

  if (name !== null) type(name, 'other');
  type(value, editing ? '"corrected"' : '192.0.2.2');
  await act(async () => fireEvent.click(submit));
  expect(send).toHaveBeenCalledTimes(2);
  expect(onChanged).toHaveBeenCalledOnce();
});

const failures = [
  {
    kind: 'other',
    error: { Code: 'InvalidInput', $metadata: { httpStatusCode: 400 }, message: 'The record was refused' },
    text: 'InvalidInput',
    message: 'The record was refused',
  },
  { kind: 'engine-did-not-answer', error: new TypeError('Failed to fetch'), text: 'did not answer' },
  {
    kind: 'emulator-did-not-answer',
    error: { Code: 'EmulatorTimeout', $metadata: { httpStatusCode: 504 }, message: 'Timed out' },
    text: 'The emulator did not answer',
    message: 'Timed out',
  },
  {
    kind: 'not-implemented',
    error: { Code: 'NotImplemented', $metadata: { httpStatusCode: 501 } },
    text: 'Not implemented by the emulator',
  },
];

it.each(failures)('shows the $kind failure inside the open dialog', async ({ kind, error, text, message }) => {
  send.mockRejectedValueOnce(error);
  const { onChanged } = open();
  const { dialog, value, submit } = await controls();
  type(value, '192.0.2.1');
  fireEvent.click(submit);
  const alert = dialog.getByRole('alert');
  await waitFor(() => expect(alert).toHaveTextContent(text));
  expect(alert).toHaveTextContent(CHANGE_RECORDS);
  if (message !== undefined) expect(alert).toHaveTextContent(message);
  if (kind === 'not-implemented') expect(submit).toBeDisabled();
  expect(value).toHaveValue('192.0.2.1');
  expect(onChanged).not.toHaveBeenCalled();
});

it.each(['cancel', 'escape', 'close'] as const)('dismisses via %s and reopens with a clean draft', async (via) => {
  const { onDismiss } = open();
  const { value, cancel, close } = await controls();
  type(value, '192.0.2.1');
  if (via === 'escape') fireEvent.keyDown(value, { key: 'Escape', code: 'Escape', keyCode: 27 });
  else fireEvent.click(via === 'cancel' ? cancel : close);
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(onDismiss).toHaveBeenCalledTimes(1);
  expect(send).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Open' }));
  expect((await controls()).value).toHaveValue('');
});

function findFormField(label: string) {
  const dialog = screen.getByRole('dialog', { name: /^(Create|Edit) record$/ });
  return createWrapper(dialog)
    .findAllFormFields()
    .find((each) => each.findLabel()?.getElement().textContent === label);
}

function formField(label: string) {
  const field = findFormField(label);
  if (field === undefined) throw new Error(`Missing ${label} field`);
  return field;
}

function select(label: string) {
  const control = createWrapper(formField(label).getElement()).findSelect();
  if (control === null) throw new Error(`Missing ${label} select`);
  return control;
}

function trigger(label: string) {
  return select(label).findTrigger().getElement();
}

async function choose(label: string, value: string) {
  const control = select(label);
  if (control.findDropdown().findOpenDropdown() === null) act(() => control.openDropdown());
  await waitFor(() => expect(control.findDropdown().findOptionByValue(value)?.getElement()).toBeVisible());
  act(() => control.selectOptionByValue(value));
}

function aliasSwitch() {
  return screen.getByRole('switch', { name: 'Alias' });
}

function healthCheckbox() {
  return screen.getByRole('checkbox', { name: 'Evaluate target health' });
}

function input(label: string, value: string, role = 'textbox') {
  type(screen.getByRole(role, { name: label }), value);
}

function expectWrite(action: 'CREATE' | 'UPSERT', set: ResourceRecordSet) {
  expect(send).toHaveBeenCalledTimes(1);
  expect(send.mock.calls[0]?.[0].input).toStrictEqual({
    HostedZoneId: zoneId,
    ChangeBatch: { Changes: [{ Action: action, ResourceRecordSet: set }] },
  });
}

function valueRecord(fields: Partial<ResourceRecordSet> = {}): ResourceRecordSet {
  return {
    Name: zoneName,
    Type: 'A',
    TTL: 300,
    ResourceRecords: [{ Value: '192.0.2.1' }],
    ...fields,
  };
}

function outside(set: ResourceRecordSet): RecordRow {
  return {
    name: set.Name ?? zoneName,
    type: set.Type ?? 'A',
    ttl: set.TTL,
    values: set.ResourceRecords?.map(({ Value }) => Value ?? '') ?? [],
    alias: undefined,
    routing: set.SetIdentifier === undefined ? {} : { identifier: set.SetIdentifier },
    healthCheckId: set.HealthCheckId,
    set,
  };
}

it('opens on Simple and None and prevents either direction of the multivalue and alias combination', async () => {
  open();
  const { dialog } = await controls();
  const alias = aliasSwitch();
  const routing = select('Routing policy');
  const policyTrigger = routing.findTrigger().getElement();
  expect(alias).not.toBeChecked();
  expect(policyTrigger).toHaveTextContent('Simple');
  expect(policyTrigger).toHaveTextContent('Send the record without a routing policy or record ID.');
  expect(trigger('Health check')).toHaveTextContent('None');
  expect(dialog.queryByRole('textbox', { name: 'Record ID' })).toBeNull();

  await choose('Routing policy', 'multivalue');
  expect(alias).toBeDisabled();
  expect(alias).toHaveAccessibleDescription(MULTIVALUE_ALIAS_RULE);
  await choose('Routing policy', 'simple');
  fireEvent.click(alias);
  expect(alias).toBeChecked();
  expect(dialog.queryByRole('spinbutton', { name: 'TTL (seconds)' })).toBeNull();
  expect(dialog.queryByRole('textbox', { name: 'Value' })).toBeNull();
  expect(policyTrigger).not.toHaveAccessibleDescription(MULTIVALUE_ALIAS_RULE);
  act(() => routing.openDropdown());
  const option = routing.findDropdown().findOptionByValue('multivalue');
  expect(option?.isDisabled()).toBe(true);
  const listItem = option?.getElement().closest('[role="option"]');
  expect(listItem).toHaveAttribute('aria-disabled', 'true');
  expect(listItem).toHaveAccessibleDescription(MULTIVALUE_ALIAS_RULE);
  act(() => routing.selectOptionByValue('multivalue'));
  expect(policyTrigger).toHaveTextContent('Simple');
});

const routedCases: {
  policy: string;
  kind: string;
  description: string;
  choices?: [field: string, value: string, selectedText?: string | RegExp][];
  fields?: [string, string, 'textbox' | 'spinbutton'][];
  member: Partial<ResourceRecordSet>;
}[] = [
  {
    policy: 'Weighted',
    kind: 'weighted',
    description: 'Send a weight with this record.',
    fields: [['Weight', '0', 'spinbutton']],
    member: { Weight: 0 },
  },
  {
    policy: 'Latency',
    kind: 'latency',
    description: 'Send a Region for latency routing.',
    choices: [['Region', 'us-east-1']],
    member: { Region: 'us-east-1' },
  },
  {
    policy: 'Failover',
    kind: 'failover',
    description: 'Send this record as primary or secondary.',
    choices: [
      ['Failover role', 'PRIMARY', 'Primary'],
      ['Health check', 'check-1'],
    ],
    member: { Failover: 'PRIMARY', HealthCheckId: 'check-1' },
  },
  {
    policy: 'Failover',
    kind: 'failover',
    description: 'Send this record as primary or secondary.',
    choices: [['Failover role', 'SECONDARY', 'Secondary']],
    member: { Failover: 'SECONDARY' },
  },
  {
    policy: 'Geolocation',
    kind: 'geolocation',
    description: 'Send a continent, country or subdivision for this record.',
    choices: [['Continent', 'EU']],
    member: { GeoLocation: { ContinentCode: 'EU' } },
  },
  {
    policy: 'Geolocation',
    kind: 'geolocation',
    description: 'Send a continent, country or subdivision for this record.',
    choices: [
      ['Geographic location', 'country', 'Country'],
      ['Country', 'US'],
    ],
    member: { GeoLocation: { CountryCode: 'US' } },
  },
  {
    policy: 'Geolocation',
    kind: 'geolocation',
    description: 'Send a continent, country or subdivision for this record.',
    choices: [
      ['Geographic location', 'country', 'Country'],
      ['Country', '*', /Default|\*/],
    ],
    member: { GeoLocation: { CountryCode: '*' } },
  },
  {
    policy: 'Geolocation',
    kind: 'geolocation',
    description: 'Send a continent, country or subdivision for this record.',
    choices: [
      ['Geographic location', 'country', 'Country'],
      ['Country', 'US'],
      ['Subdivision', 'CA'],
    ],
    member: { GeoLocation: { CountryCode: 'US', SubdivisionCode: 'CA' } },
  },
  {
    policy: 'Multivalue answer',
    kind: 'multivalue',
    description: 'Send values with multivalue answering enabled.',
    member: { MultiValueAnswer: true },
  },
  {
    policy: 'Geoproximity',
    kind: 'geoproximity',
    description: 'Send a location and an optional bias.',
    choices: [['Region', 'us-east-2']],
    member: { GeoProximityLocation: { AWSRegion: 'us-east-2' } },
  },
  {
    policy: 'Geoproximity',
    kind: 'geoproximity',
    description: 'Send a location and an optional bias.',
    choices: [
      ['Geoproximity location', 'group', 'Local zone group'],
      ['Local zone group', 'us-west-2-lax-1'],
    ],
    fields: [['Bias', '0', 'spinbutton']],
    member: { GeoProximityLocation: { LocalZoneGroup: 'us-west-2-lax-1', Bias: 0 } },
  },
  {
    policy: 'Geoproximity',
    kind: 'geoproximity',
    description: 'Send a location and an optional bias.',
    choices: [['Geoproximity location', 'coordinates', 'Coordinates']],
    fields: [
      ['Latitude', '37.5', 'textbox'],
      ['Longitude', '-122.5', 'textbox'],
      ['Bias', '-99', 'spinbutton'],
    ],
    member: { GeoProximityLocation: { Coordinates: { Latitude: '37.5', Longitude: '-122.5' }, Bias: -99 } },
  },
  {
    policy: 'CIDR',
    kind: 'cidr',
    description: 'Send a CIDR collection and a location.',
    choices: [
      ['CIDR collection', 'collection-1'],
      ['Location', 'east'],
    ],
    member: { CidrRoutingConfig: { CollectionId: 'collection-1', LocationName: 'east' } },
  },
  {
    policy: 'CIDR',
    kind: 'cidr',
    description: 'Send a CIDR collection and a location.',
    choices: [
      ['CIDR collection', 'collection-1'],
      ['Location', '*', /Default|\*/],
    ],
    member: { CidrRoutingConfig: { CollectionId: 'collection-1', LocationName: '*' } },
  },
];

it.each(routedCases)(
  'creates $policy with exactly $member',
  async ({ policy, kind, description, choices = [], fields = [], member }) => {
    open();
    const { value, submit } = await controls();
    type(value, '192.0.2.1');
    const routing = select('Routing policy');
    act(() => routing.openDropdown());
    const option = routing.findDropdown().findOptionByValue(kind);
    expect(option?.findLabel().getElement()).toHaveTextContent(policy);
    expect(option?.findDescription()?.getElement()).toHaveTextContent(description);
    await choose('Routing policy', kind);
    expect(routing.findTrigger().getElement()).toHaveTextContent(description);
    input('Record ID', ' blue ');
    expect(screen.getByRole('textbox', { name: 'Record ID' })).toHaveAccessibleDescription('1 to 128 characters.');
    for (const [field, choiceValue] of choices) await choose(field, choiceValue);
    for (const [field, text, role] of fields) input(field, text, role);
    await act(async () => fireEvent.click(submit));
    expectWrite('CREATE', valueRecord({ SetIdentifier: ' blue ', ...member }));
  },
);

it.each(routedCases)(
  'starts outside $policy with $member and saves at the returned key',
  async ({ policy, choices = [], fields = [], member }) => {
    const outsideName = 'Exact.Example.Test.';
    const id = ' blue  sibling ';
    open(outside(valueRecord({ Name: outsideName, SetIdentifier: id, ...member })));
    const { dialog, value, submit } = await controls(true);
    expect(dialog.getByText('The name, type and record ID identify this record.')).toBeVisible();
    const identity = within(dialog.getByRole('group', { name: 'Record identity' }));
    expect(identity.getByText(outsideName)).toBeVisible();
    expect(identity.getByText('A', { exact: true })).toBeVisible();
    expect(identity.getByText(`(${nameIdentity(id)})`, { exact: true })).toBeVisible();
    expect(dialog.queryByRole('textbox', { name: 'Record ID' })).toBeNull();
    expect(trigger('Routing policy')).toHaveTextContent(policy);
    for (const [field, choiceValue, selectedText = choiceValue] of choices) {
      expect(trigger(field)).toHaveTextContent(selectedText);
    }
    for (const [field, text, role] of fields) {
      expect(dialog.getByRole(role, { name: field })).toHaveValue(role === 'spinbutton' ? Number(text) : text);
    }
    type(value, '192.0.2.2');
    await act(async () => fireEvent.click(submit));
    expectWrite(
      'UPSERT',
      valueRecord({
        Name: outsideName,
        SetIdentifier: id,
        ResourceRecords: [{ Value: '192.0.2.2' }],
        ...member,
      }),
    );
  },
);

it('keeps the edit policy category and replaces only the routed policy at the same ID', async () => {
  open(outside(valueRecord({ SetIdentifier: 'blue', Weight: 0 })));
  const { submit } = await controls(true);
  const routing = select('Routing policy');
  act(() => routing.openDropdown());
  expect(routing.findDropdown().findOptionByValue('simple')).toBeNull();
  await choose('Routing policy', 'latency');
  await choose('Region', 'us-east-1');
  await act(async () => fireEvent.click(submit));
  expectWrite('UPSERT', valueRecord({ SetIdentifier: 'blue', Region: 'us-east-1' }));
});

it.each(['unchanged', 'reverted', 'cancelled'])('leaves the original record unwritten when %s', async (change) => {
  const { onChanged, onDismiss } = open(row);
  const { dialog, value, submit, cancel } = await controls(true);
  expect(dialog.getByText('The name and type identify this record.')).toBeVisible();
  const policy = select('Routing policy');
  expect(policy.isDisabled()).toBe(true);
  expect(policy.findTrigger().getElement()).toHaveAccessibleDescription(
    'Simple stays fixed because a routed record with the same name and type conflicts with this record.',
  );
  if (change !== 'unchanged') type(value, '"draft"');
  if (change === 'reverted') type(value, row.values.join('\n'));
  fireEvent.click(change === 'cancelled' ? cancel : submit);
  expect(onDismiss).toHaveBeenCalledOnce();
  expect(onChanged).not.toHaveBeenCalled();
  expect(send).not.toHaveBeenCalled();
});

const aliasSet = {
  Name: 'alias.example.test.',
  Type: 'A',
  AliasTarget: { HostedZoneId: `/hostedzone/${otherZone}`, DNSName: 'target.other.test.', EvaluateTargetHealth: false },
} satisfies ResourceRecordSet;

it.each([
  [zoneId, 'target.example.test.', false],
  [otherZone, 'target.other.test.', true],
] as const)('creates an alias in %s with exclusive fields and explicit evaluation', async (id, target, routed) => {
  open();
  const { submit } = await controls();
  input('Value', '192.0.2.1');
  fireEvent.click(aliasSwitch());
  await choose('Target hosted zone', id);
  await choose('Target record', target);
  if (routed) {
    await choose('Routing policy', 'failover');
    await choose('Failover role', 'PRIMARY');
    input('Record ID', 'primary');
    fireEvent.click(healthCheckbox());
  }
  await act(async () => fireEvent.click(submit));
  expectWrite('CREATE', {
    Name: zoneName,
    Type: 'A',
    AliasTarget: { HostedZoneId: id, DNSName: target, EvaluateTargetHealth: routed },
    ...(routed && { SetIdentifier: 'primary', Failover: 'PRIMARY' }),
  });
});

it('changes alias evaluation while retaining its original wire target and fixed routed identity', async () => {
  const set = { ...aliasSet, SetIdentifier: 'blue', Weight: 0, HealthCheckId: 'check-1' };
  open(outside(set));
  const dialog = within(await screen.findByRole('dialog', { name: 'Edit record' }));
  const evaluation = healthCheckbox();
  expect(aliasSwitch()).toBeChecked();
  expect(evaluation).not.toBeChecked();
  expect(trigger('Target record')).toHaveTextContent('target.other.test.');
  expect(trigger('Health check')).toHaveTextContent('check-1');
  expect(dialog.queryByRole('textbox', { name: 'Value' })).toBeNull();
  fireEvent.click(evaluation);
  await act(async () => fireEvent.click(dialog.getByRole('button', { name: 'Save' })));
  expectWrite('UPSERT', {
    ...set,
    AliasTarget: { ...aliasSet.AliasTarget, EvaluateTargetHealth: true },
  });
});

it.each(['values', 'alias'])('converts a selected record to %s at the same key', async (target) => {
  const initial = target === 'values' ? aliasSet : valueRecord({ Name: aliasSet.Name });
  open(outside({ ...initial, SetIdentifier: 'blue', Weight: 0, HealthCheckId: 'check-1' }));
  const dialog = within(await screen.findByRole('dialog', { name: 'Edit record' }));
  fireEvent.click(aliasSwitch());
  if (target === 'values') {
    input('TTL (seconds)', '0', 'spinbutton');
    input('Value', '192.0.2.1');
  } else {
    await choose('Target hosted zone', otherZone);
    await choose('Target record', 'target.other.test.');
  }
  await act(async () => fireEvent.click(dialog.getByRole('button', { name: 'Save' })));
  const set =
    target === 'values'
      ? valueRecord({ Name: aliasSet.Name, TTL: 0 })
      : { ...aliasSet, AliasTarget: { ...aliasSet.AliasTarget, HostedZoneId: otherZone } };
  expectWrite('UPSERT', { ...set, SetIdentifier: 'blue', Weight: 0, HealthCheckId: 'check-1' });
});

it.each([
  ['values', '', 'check-1'],
  ['values', 'check-1', 'check-2'],
  ['values', 'check-1', ''],
  ['values', 'check-1', 'check-1'],
  ['alias', '', 'check-1'],
  ['alias', 'check-1', 'check-2'],
  ['alias', 'check-1', ''],
  ['alias', 'check-1', 'check-1'],
] as const)('saves health check %s from %s to %s', async (target, start, check) => {
  const set = target === 'alias' ? aliasSet : valueRecord();
  open(outside({ ...set, HealthCheckId: start }));
  const dialog = within(await screen.findByRole('dialog', { name: 'Edit record' }));
  expect(trigger('Health check')).toHaveTextContent(start || 'None');
  if (start !== check) await choose('Health check', check);
  const changed =
    target === 'alias' ? { AliasTarget: { ...aliasSet.AliasTarget, EvaluateTargetHealth: true } } : { TTL: 60 };
  if (target === 'alias') fireEvent.click(healthCheckbox());
  else input('TTL (seconds)', '60', 'spinbutton');
  await act(async () => fireEvent.click(dialog.getByRole('button', { name: 'Save' })));
  expectWrite('UPSERT', { ...set, ...changed, ...(check !== '' && { HealthCheckId: check }) });
});

it('shows bounded routing and identity errors and accepts the corrected fields', async () => {
  open();
  const { value, submit } = await controls();
  type(value, '192.0.2.1');
  await choose('Routing policy', 'weighted');
  const id = screen.getByRole('textbox', { name: 'Record ID' });
  const weight = screen.getByRole('spinbutton', { name: 'Weight' });
  expect(weight).toHaveAccessibleDescription('Whole number from 0 to 255.');
  fireEvent.click(submit);
  expect(id).toHaveAccessibleDescription(/Enter a record ID with 1 to 128 characters/);
  expect(weight).toHaveAccessibleDescription(/Enter a whole number from 0 to 255/);
  type(id, 'x'.repeat(129));
  type(weight, '256');
  fireEvent.click(submit);
  expect(id).toBeInvalid();
  expect(weight).toBeInvalid();

  await choose('Routing policy', 'geoproximity');
  await choose('Geoproximity location', 'coordinates');
  const latitude = screen.getByRole('textbox', { name: 'Latitude' });
  const longitude = screen.getByRole('textbox', { name: 'Longitude' });
  const bias = screen.getByRole('spinbutton', { name: 'Bias' });
  type(bias, '99.5');
  fireEvent.click(submit);
  expect(latitude).toHaveAccessibleDescription('Enter a latitude.');
  expect(longitude).toHaveAccessibleDescription('Enter a longitude.');
  expect(bias).toHaveAccessibleDescription(/Enter a whole number from -99 to 99/);
  expect(send).not.toHaveBeenCalled();

  type(id, 'route');
  type(latitude, '0');
  type(longitude, '0');
  type(bias, '99');
  await act(async () => fireEvent.click(submit));
  expectWrite(
    'CREATE',
    valueRecord({
      SetIdentifier: 'route',
      GeoProximityLocation: { Coordinates: { Latitude: '0', Longitude: '0' }, Bias: 99 },
    }),
  );
});

it('shows missing alias and primary safeguard errors and accepts a health check without target evaluation', async () => {
  open();
  const { submit } = await controls();
  fireEvent.click(aliasSwitch());
  await choose('Routing policy', 'failover');
  await choose('Failover role', 'PRIMARY');
  input('Record ID', 'primary');
  fireEvent.click(submit);
  expect(formField('Target hosted zone').findError()?.getElement()).toHaveTextContent('Choose a target hosted zone.');
  expect(formField('Failover role').findError()?.getElement()).toHaveTextContent(PRIMARY_CHECK_RULE);
  expect(trigger('Target hosted zone')).toHaveAccessibleDescription('Choose a target hosted zone.');
  expect(trigger('Failover role')).toHaveAccessibleDescription(new RegExp(PRIMARY_CHECK_RULE.replace('.', '\\.')));
  await choose('Target hosted zone', zoneId);
  fireEvent.click(submit);
  expect(formField('Target record').findError()?.getElement()).toHaveTextContent('Choose a target record.');
  expect(trigger('Target record')).toHaveAccessibleDescription(/Choose a target record./);
  await choose('Target record', 'target.example.test.');
  expect(send).not.toHaveBeenCalled();
  await choose('Health check', 'check-1');
  await act(async () => fireEvent.click(submit));
  expectWrite('CREATE', {
    Name: zoneName,
    Type: 'A',
    AliasTarget: { HostedZoneId: zoneId, DNSName: 'target.example.test.', EvaluateTargetHealth: false },
    SetIdentifier: 'primary',
    Failover: 'PRIMARY',
    HealthCheckId: 'check-1',
  });
});

it.each([
  ['InvalidChangeBatch', 'ChangeResourceRecordSets failed'],
  ['NoSuchHealthCheck', 'This health check is no longer in the emulator.'],
  ['NoSuchHostedZone', 'Hosted zone not found'],
  ['AccessDenied', 'Access denied'],
] as const)('shows %s above an alias draft and keeps it available for retry', async (Code, heading) => {
  const message = 'Refused <mark>the alias draft</mark>';
  send.mockRejectedValueOnce({ Code, message, $metadata: { httpStatusCode: Code === 'AccessDenied' ? 403 : 400 } });
  open(outside(aliasSet));
  const dialog = within(await screen.findByRole('dialog', { name: 'Edit record' }));
  const submit = dialog.getByRole('button', { name: 'Save' });
  fireEvent.click(healthCheckbox());
  fireEvent.click(submit);
  const alert = dialog.getByRole('alert');
  await waitFor(() => expect(alert).toHaveTextContent(heading));
  expect(alert).toHaveTextContent(message);
  if (Code === 'NoSuchHostedZone') expect(alert).toHaveTextContent(zoneId);
  expect(alert.querySelector('mark')).toBeNull();
  expect(dialog.queryByRole('textbox', { name: 'Value' })).toBeNull();
  expect(healthCheckbox()).toBeChecked();
  expect(trigger('Target record')).toHaveTextContent('target.other.test.');
  expect(submit).toBeEnabled();
  await act(async () => fireEvent.click(submit));
  expect(send).toHaveBeenCalledTimes(2);
  expect(send.mock.calls[1]?.[0].input).toStrictEqual(send.mock.calls[0]?.[0].input);
});

it('blocks submission while an alias target is checked after changing type', async () => {
  open();
  const { submit } = await controls();
  fireEvent.click(aliasSwitch());
  await choose('Target hosted zone', zoneId);
  await choose('Target record', 'target.example.test.');
  let finish!: (answer: object) => void;
  const membership = new Promise<object>((resolve) => {
    finish = resolve;
  });
  read.mockImplementation(async (command) => {
    if (command instanceof ListResourceRecordSetsCommand) return membership;
    return { HostedZones: [{ Id: `/hostedzone/${zoneId}`, Name: zoneName }] };
  });
  await choose('Type', 'AAAA');
  expect(submit).toBeDisabled();
  fireEvent.click(submit);
  expect(send).not.toHaveBeenCalled();
  await act(async () => finish({ ResourceRecordSets: [{ Name: 'target.example.test.', Type: 'A' }] }));
  await waitFor(
    () =>
      expect(formField('Target record').findConstraint()?.getElement()).toHaveTextContent(
        `Choose target record for ${zoneId}.`,
      ),
    { mutationObserverOptions: { childList: true, characterData: true, subtree: true } },
  );
  expect(submit).toBeEnabled();
  fireEvent.click(submit);
  expect(trigger('Target record')).toHaveAccessibleDescription(/Choose a target record./);
  expect(send).not.toHaveBeenCalled();
});
