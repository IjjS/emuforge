import { DescribeAvailabilityZonesCommand, DescribeRegionsCommand, EC2Client } from '@aws-sdk/client-ec2';
import {
  ListCidrCollectionsCommand,
  ListCidrLocationsCommand,
  ListGeoLocationsCommand,
  ListHealthChecksCommand,
  ListHostedZonesCommand,
  ListResourceRecordSetsCommand,
  Route53Client,
  type RRType,
} from '@aws-sdk/client-route-53';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { RequestError } from '../../../../../../../lib/aws/request';
import type { AreaConnection } from '../../../../components/emulator-line';
import { initialRecordDraft, recordDraftSet, type RecordDraft, type RecordRouting } from '../../record-form';
import { AliasChoiceFields, HealthCheckChoiceField, RoutingChoiceFields } from './choices';
import { useRecordChoiceFields } from './use-record-choice-fields';

const connection: AreaConnection = { result: undefined, engineOrigin: 'http://127.0.0.1:8311' };

type RouteCommand =
  | ListHostedZonesCommand
  | ListResourceRecordSetsCommand
  | ListCidrLocationsCommand
  | ListCidrCollectionsCommand
  | ListGeoLocationsCommand
  | ListHealthChecksCommand;

const sendRoute = () =>
  vi.spyOn(
    Route53Client.prototype as {
      send: (command: RouteCommand, options: { abortSignal: AbortSignal }) => Promise<object>;
    },
    'send',
  );
const sendEc2 = () =>
  vi.spyOn(
    EC2Client.prototype as {
      send: (command: DescribeRegionsCommand | DescribeAvailabilityZonesCommand) => Promise<object>;
    },
    'send',
  );
let route: ReturnType<typeof sendRoute>;
let ec2: ReturnType<typeof sendEc2>;
beforeEach(() => {
  route = sendRoute().mockResolvedValue({});
  ec2 = sendEc2().mockResolvedValue({});
});
afterEach(() => vi.restoreAllMocks());

function mount(initial: Partial<RecordDraft> = {}, edit = false) {
  const start = { ...initialRecordDraft(), ...initial };
  function Editor() {
    const [draft, setDraft] = useState(start);
    const [answer, setAnswer] = useState({});
    const fields = useRecordChoiceFields({
      connection,
      draft,
      original: edit ? start : undefined,
      errors: undefined,
      onChange: setDraft,
    });
    return (
      <>
        <label>
          Record type
          <select value={draft.type} onChange={(event) => setDraft({ ...draft, type: event.target.value as RRType })}>
            <option>A</option>
            <option>AAAA</option>
            <option>CNAME</option>
          </select>
        </label>
        <AliasChoiceFields {...fields} />
        <RoutingChoiceFields {...fields} />
        <HealthCheckChoiceField {...fields} />
        <button disabled={fields.pending} onClick={() => setAnswer(recordDraftSet(draft, 'example.test.'))}>
          Save
        </button>
        <output aria-label="Draft">{JSON.stringify(draft)}</output>
        <output aria-label="Saved">{JSON.stringify(answer)}</output>
      </>
    );
  }

  const client = new QueryClient();
  render(
    <QueryClientProvider client={client}>
      <Editor />
    </QueryClientProvider>,
  );
}

function trigger(label: string) {
  return screen.getByRole('button', { name: new RegExp(`^${label}(?: |$)`) });
}
function dropdown() {
  return within(screen.getByRole('dialog'));
}
async function choose(field: string, label: string) {
  if (trigger(field).getAttribute('aria-expanded') !== 'true') fireEvent.mouseDown(trigger(field));
  fireEvent.mouseUp(await dropdown().findByText(label, { exact: true }));
}
function draft(): RecordDraft {
  return JSON.parse(screen.getByLabelText('Draft').textContent ?? '');
}
function saved() {
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  return JSON.parse(screen.getByLabelText('Saved').textContent ?? '');
}
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}
function zones(...ids: string[]) {
  return {
    HostedZones: ids.map((id, index) => ({
      Id: `/hostedzone/${id}`,
      Name: `${id.toLowerCase()}.test.`,
      Config: { PrivateZone: index > 0 },
    })),
  };
}
function records(...pairs: [string, RRType][]) {
  return { ResourceRecordSets: pairs.map(([Name, Type]) => ({ Name, Type })) };
}
function alias(hostedZoneId = '', dnsName = '') {
  return { kind: 'alias', hostedZoneId, dnsName, evaluateTargetHealth: false } as const;
}

it('refreshes held alias choices with descriptions and shows the no-matching-type state', async () => {
  const zoneIds = ['Z1'];
  let listed = records(['external.test.', 'AAAA']);
  route.mockImplementation(async (command) => {
    if (command instanceof ListHostedZonesCommand) return zones(...zoneIds);
    if (command instanceof ListResourceRecordSetsCommand) return listed;
    return {};
  });
  mount({ target: alias() });
  expect(trigger('Target record')).toBeDisabled();
  expect(trigger('Target record')).toHaveTextContent('Choose target hosted zone first.');
  expect(route).not.toHaveBeenCalled();

  fireEvent.mouseDown(trigger('Target hosted zone'));
  expect(await dropdown().findByText('Z1 · Public hosted zone')).toBeVisible();
  fireEvent.mouseDown(trigger('Target hosted zone'));
  zoneIds.push('Z2');
  fireEvent.mouseDown(trigger('Target hosted zone'));
  expect(await dropdown().findByText('Z2 · Private hosted zone')).toBeVisible();
  await choose('Target hosted zone', 'z2.test.');
  expect(route.mock.calls.every(([command]) => !(command instanceof ListResourceRecordSetsCommand))).toBe(true);

  fireEvent.mouseDown(trigger('Target record'));
  expect(await dropdown().findByText('No records of this type found.')).toBeVisible();
  fireEvent.mouseDown(trigger('Target record'));
  listed = records(['external.test.', 'AAAA'], ['target.test.', 'A']);
  fireEvent.mouseDown(trigger('Target record'));
  expect(await dropdown().findByText('A')).toBeVisible();
  expect(dropdown().queryByText('external.test.')).not.toBeInTheDocument();
  await choose('Target record', 'target.test.');
  expect(draft().target).toEqual(alias('Z2', 'target.test.'));
  expect(route.mock.calls.filter(([command]) => command instanceof ListResourceRecordSetsCommand)).toEqual([
    expect.arrayContaining([expect.objectContaining({ input: expect.objectContaining({ HostedZoneId: 'Z2' }) })]),
    expect.arrayContaining([expect.objectContaining({ input: expect.objectContaining({ HostedZoneId: 'Z2' }) })]),
  ]);
});

it('separates loading, retry, empty, denied and unsupported while keeping None available', async () => {
  const read = deferred<object>();
  route
    .mockReturnValueOnce(read.promise)
    .mockResolvedValueOnce({})
    .mockRejectedValueOnce(
      new RequestError({ kind: 'access-denied', operation: 'ListHealthChecks', message: 'Check inventory denied' }),
    )
    .mockRejectedValueOnce(new RequestError({ kind: 'not-implemented', operation: 'ListHealthChecks' }))
    .mockResolvedValueOnce({
      HealthChecks: [
        {
          Id: 'check-outside',
          HealthCheckConfig: { Type: 'HTTPS', FullyQualifiedDomainName: 'health.test', Port: 443 },
        },
      ],
    })
    .mockRejectedValueOnce(new RequestError({ kind: 'not-implemented', operation: 'ListHealthChecks' }));
  mount();
  fireEvent.mouseDown(trigger('Health check'));
  expect(await dropdown().findByText('Loading health checks')).toBeVisible();
  await act(async () =>
    read.reject(
      new RequestError({ kind: 'other', operation: 'ListHealthChecks', code: 'ReadFailed', message: 'Try again' }),
    ),
  );
  expect(await dropdown().findByText(/Could not load health checks.*ListHealthChecks.*Try again/)).toBeVisible();
  fireEvent.click(dropdown().getByText('Retry', { exact: true }));
  expect(await dropdown().findByText('No health checks found.')).toBeVisible();

  fireEvent.mouseDown(trigger('Health check'));
  fireEvent.mouseDown(trigger('Health check'));
  expect(await dropdown().findByText(/Access denied.*ListHealthChecks.*Check inventory denied/)).toBeVisible();
  fireEvent.mouseDown(trigger('Health check'));
  fireEvent.mouseDown(trigger('Health check'));
  expect(await dropdown().findByText(/Not implemented by the emulator.*ListHealthChecks/)).toBeVisible();
  expect(dropdown().queryByText('Retry', { exact: true })).not.toBeInTheDocument();
  fireEvent.mouseDown(trigger('Health check'));
  fireEvent.mouseDown(trigger('Health check'));
  expect(await dropdown().findByText('HTTPS · health.test · Port 443')).toBeVisible();
  await choose('Health check', 'check-outside');
  expect(draft().healthCheckId).toBe('check-outside');
  fireEvent.mouseDown(trigger('Health check'));
  expect(await dropdown().findByText(/Not implemented by the emulator.*ListHealthChecks/)).toBeVisible();
  await choose('Health check', 'None');
  expect(saved()).not.toHaveProperty('HealthCheckId');
});

it('verifies zone and type changes, preserves matching spellings and ignores a retired read', async () => {
  const late = deferred<object>();
  let lateSignal: AbortSignal | undefined;
  route.mockImplementation(async (command, { abortSignal }) => {
    if (command instanceof ListHostedZonesCommand) return zones('Z1', 'Z2', 'Z3');
    if (command instanceof ListResourceRecordSetsCommand) {
      switch (command.input.HostedZoneId) {
        case 'Z1':
          return records(['shared.test.', 'A'], ['type.test.', 'AAAA']);
        case 'Z2':
          return records(['shared.test.', 'A'], ['shared.test.', 'AAAA']);
        case 'Z3':
          lateSignal = abortSignal;
          return late.promise;
      }
    }
    return {};
  });
  mount({ target: alias('/hostedzone/Z1', 'SHARED.TEST') }, true);
  await waitFor(() => expect(trigger('Target record')).toHaveTextContent('shared.test.'));
  await choose('Target hosted zone', 'z3.test.');
  await waitFor(() => expect(lateSignal).toBeDefined());
  expect(await screen.findByText('Checking target records…', { exact: true })).toBeVisible();
  expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  await choose('Target hosted zone', 'z2.test.');
  await waitFor(() => expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled());
  expect(draft().target).toEqual(alias('Z2', 'SHARED.TEST'));
  expect(lateSignal?.aborted).toBe(true);
  await act(async () => late.resolve(records()));
  expect(draft().target).toEqual(alias('Z2', 'SHARED.TEST'));

  fireEvent.change(screen.getByLabelText('Record type'), { target: { value: 'AAAA' } });
  await waitFor(() => expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled());
  expect(draft().target).toEqual(alias('Z2', 'SHARED.TEST'));
  fireEvent.change(screen.getByLabelText('Record type'), { target: { value: 'CNAME' } });
  expect(await screen.findByText('Choose target record for Z2.')).toBeVisible();
  expect(draft().target).toEqual(alias('Z2'));
  await choose('Target hosted zone', 'z1.test.');
  expect(draft().target).toEqual(alias('Z1'));
  fireEvent.change(screen.getByLabelText('Record type'), { target: { value: 'A' } });
  await waitFor(() => expect(draft().target).toEqual(alias('Z1', 'SHARED.TEST')));
});

it('reconciles subdivision membership across country changes and hides it at Default', async () => {
  let mexico = false;
  route.mockImplementation(async (command) =>
    command instanceof ListGeoLocationsCommand
      ? {
          GeoLocationDetailsList: [
            { CountryCode: '*', CountryName: 'Outside default' },
            { CountryCode: 'US', CountryName: 'United States' },
            { CountryCode: 'CA', CountryName: 'Canada' },
            { CountryCode: 'MX', CountryName: 'Mexico' },
            { CountryCode: 'US', SubdivisionCode: 'X', SubdivisionName: 'Starting subdivision' },
            { CountryCode: 'CA', SubdivisionCode: 'X', SubdivisionName: 'Shared subdivision' },
            ...(mexico ? [{ CountryCode: 'MX', SubdivisionCode: 'Y', SubdivisionName: 'Outside replacement' }] : []),
          ],
        }
      : {},
  );
  mount({ routing: { kind: 'geolocation', location: { kind: 'country', country: 'US', subdivision: 'X' } } }, true);
  await waitFor(() => expect(trigger('Subdivision')).toHaveTextContent('Starting subdivision'));
  fireEvent.mouseDown(trigger('Country'));
  expect(await dropdown().findByText('United States')).toBeVisible();
  expect(dropdown().getAllByText('Default', { exact: true })).toHaveLength(1);
  await choose('Country', 'CA');
  await waitFor(() => expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled());
  expect(saved()).toMatchObject({ GeoLocation: { CountryCode: 'CA', SubdivisionCode: 'X' } });
  await choose('Country', 'MX');
  expect(await screen.findByText('Choose subdivision for MX.')).toBeVisible();
  fireEvent.mouseDown(trigger('Subdivision'));
  expect(await dropdown().findByText('No subdivisions found.')).toBeVisible();
  expect(dropdown().queryByText('X', { exact: true })).not.toBeInTheDocument();
  fireEvent.mouseDown(trigger('Subdivision'));
  mexico = true;
  fireEvent.mouseDown(trigger('Subdivision'));
  expect(await dropdown().findByText('Outside replacement')).toBeVisible();
  fireEvent.mouseDown(trigger('Subdivision'));
  await choose('Country', 'US');
  await waitFor(() => expect(draft().routing).toMatchObject({ location: { country: 'US', subdivision: 'X' } }));
  expect(saved()).toMatchObject({ GeoLocation: { CountryCode: 'US', SubdivisionCode: 'X' } });
  await choose('Country', 'Default');
  expect(screen.queryByRole('button', { name: /^Subdivision/ })).not.toBeInTheDocument();
  await waitFor(() => expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled());
  expect(saved().GeoLocation).toStrictEqual({ CountryCode: '*' });
  await choose('Country', 'US');
  await waitFor(() => expect(draft().routing).toMatchObject({ location: { country: 'US', subdivision: 'X' } }));
});

it('locks subdivision before choosing a country', async () => {
  mount({ routing: { kind: 'geolocation', location: { kind: 'country', country: '', subdivision: '' } } });
  expect(trigger('Subdivision')).toBeDisabled();
  expect(trigger('Subdivision')).toHaveTextContent('Choose country first.');
  expect(route).not.toHaveBeenCalled();
});

it('keeps a selected CIDR location across a matching collection, clears it for an empty one and offers Default', async () => {
  let refreshed = false;
  route.mockImplementation(async (command) => {
    if (command instanceof ListCidrCollectionsCommand) {
      return {
        CidrCollections: [
          { Id: 'c1', Name: 'First', Version: 2 },
          { Id: 'c2', Name: 'Second' },
          { Id: 'empty' },
          ...(refreshed ? [{ Id: 'outside', Name: 'Outside collection' }] : []),
        ],
      };
    }
    if (command instanceof ListCidrLocationsCommand && command.input.CollectionId !== 'empty') {
      return { CidrLocations: [{ LocationName: 'shared' }] };
    }
    return {};
  });
  mount({ routing: { kind: 'cidr', collectionId: '', locationName: '' } });
  expect(trigger('CIDR collection')).toHaveTextContent('Choose CIDR collection');
  expect(trigger('Location')).toBeDisabled();
  expect(trigger('Location')).toHaveTextContent('Choose CIDR collection first.');
  expect(route).not.toHaveBeenCalled();
  fireEvent.mouseDown(trigger('CIDR collection'));
  expect(await dropdown().findByText('First · Version 2')).toBeVisible();
  await choose('CIDR collection', 'c1');
  await choose('Location', 'shared');
  refreshed = true;
  fireEvent.mouseDown(trigger('CIDR collection'));
  expect(await dropdown().findByText('Outside collection')).toBeVisible();
  await choose('CIDR collection', 'c2');
  await waitFor(() => expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled());
  expect(draft().routing).toEqual({ kind: 'cidr', collectionId: 'c2', locationName: 'shared' });
  await choose('CIDR collection', 'empty');
  expect(await screen.findByText('Choose location for empty.')).toBeVisible();
  fireEvent.mouseDown(trigger('Location'));
  expect(await dropdown().findByText('No locations found.')).toBeVisible();
  expect(dropdown().queryByText('shared', { exact: true })).not.toBeInTheDocument();
  expect(dropdown().getByText('Send * as the location.')).toBeVisible();
  await choose('Location', 'Default');
  expect(saved()).toMatchObject({ CidrRoutingConfig: { CollectionId: 'empty', LocationName: '*' } });
  await choose('CIDR collection', 'c1');
  expect(draft().routing).toMatchObject({ collectionId: 'c1', locationName: '*' });
});

it('keeps a foreign alias and deleted health check sendable without listing the foreign zone', async () => {
  route.mockImplementation(async (command) => (command instanceof ListHostedZonesCommand ? zones('Z1') : {}));
  const target = alias('/hostedzone/FOREIGN', 'Outside.Target.');
  mount({ target, healthCheckId: 'deleted-check' }, true);
  for (const name of ['Target hosted zone', 'Target record', 'Health check']) {
    await waitFor(() => expect(trigger(name)).toHaveTextContent("Not in the emulator's list"));
  }
  expect(await screen.findByText('Hosted zone not found: /hostedzone/FOREIGN.')).toBeVisible();
  fireEvent.mouseDown(trigger('Target record'));
  expect(await dropdown().findByText(/ListHostedZones.*HostedZoneNotListed/)).toBeVisible();
  expect(route.mock.calls.every(([command]) => !(command instanceof ListResourceRecordSetsCommand))).toBe(true);
  expect(saved()).toMatchObject({
    AliasTarget: { HostedZoneId: target.hostedZoneId, DNSName: target.dnsName, EvaluateTargetHealth: false },
    HealthCheckId: 'deleted-check',
  });
});

it('retains the original targets when a held zone loses a record and a CIDR collection disappears', async () => {
  route.mockImplementation(async (command) => {
    if (command instanceof ListHostedZonesCommand) return zones('Z1');
    if (command instanceof ListCidrLocationsCommand) {
      throw new RequestError({ kind: 'other', operation: 'ListCidrLocations', code: 'NoSuchCidrCollectionException' });
    }
    return {};
  });
  mount(
    {
      target: alias('Z1', 'gone.test.'),
      recordId: 'from-outside',
      routing: { kind: 'cidr', collectionId: 'gone-cidr', locationName: 'gone-location' },
    },
    true,
  );
  for (const name of ['Target record', 'CIDR collection', 'Location']) {
    await waitFor(() => expect(trigger(name)).toHaveTextContent("Not in the emulator's list"));
  }
  expect(trigger('Target hosted zone')).not.toHaveTextContent("Not in the emulator's list");
  expect(await screen.findByText('This CIDR collection is no longer in the emulator.')).toBeVisible();
  expect(saved()).toMatchObject({
    AliasTarget: { HostedZoneId: 'Z1', DNSName: 'gone.test.' },
    CidrRoutingConfig: { CollectionId: 'gone-cidr', LocationName: 'gone-location' },
  });
});

const regionalChoices: { routing: RecordRouting; label: string; description: string }[] = [
  { routing: { kind: 'latency', region: 'outside-region' }, label: 'Region', description: 'opt-in-not-required' },
  {
    routing: { kind: 'geoproximity', location: { kind: 'region', region: 'outside-region' }, bias: '' },
    label: 'Region',
    description: 'opt-in-not-required',
  },
  {
    routing: { kind: 'geoproximity', location: { kind: 'group', group: 'outside-group' }, bias: '' },
    label: 'Local zone group',
    description: 'zone-1a, zone-1b',
  },
];
it.each(regionalChoices)(
  'uses fresh described options and keeps an unlisted $label',
  async ({ routing, label, description }) => {
    let revision = 1;
    ec2.mockImplementation(async (command) =>
      command instanceof DescribeRegionsCommand
        ? { Regions: [{ RegionName: `region-${revision}`, OptInStatus: 'opt-in-not-required' }] }
        : {
            AvailabilityZones: ['zone-1a', 'zone-1b'].map((ZoneName) => ({
              ZoneName,
              GroupName: `group-${revision}`,
              ZoneType: 'local-zone',
            })),
          },
    );
    mount({ routing, recordId: 'id' }, true);
    await waitFor(() => expect(trigger(label)).toHaveTextContent("Not in the emulator's list"));
    expect(saved()).toMatchObject(
      routing.kind === 'latency'
        ? { Region: 'outside-region' }
        : {
            GeoProximityLocation:
              label === 'Region' ? { AWSRegion: 'outside-region' } : { LocalZoneGroup: 'outside-group' },
          },
    );
    fireEvent.mouseDown(trigger(label));
    expect(await dropdown().findByText(description)).toBeVisible();
    fireEvent.mouseDown(trigger(label));
    revision++;
    fireEvent.mouseDown(trigger(label));
    expect(await dropdown().findByText(label === 'Region' ? 'region-2' : 'group-2')).toBeVisible();
    for (const [command] of ec2.mock.calls) {
      expect(command.input).toStrictEqual(label === 'Region' ? { AllRegions: true } : { AllAvailabilityZones: true });
    }
  },
);

it('refreshes continents and only offers choices in the active geographic mode', async () => {
  let revision = 1;
  route.mockImplementation(async (command) =>
    command instanceof ListGeoLocationsCommand
      ? {
          GeoLocationDetailsList: [
            { ContinentCode: `C${revision}`, ContinentName: `Continent ${revision}` },
            { ContinentCode: 'NA', CountryCode: 'US', CountryName: 'United States' },
          ],
        }
      : {},
  );
  mount({ routing: { kind: 'geolocation', location: { kind: 'continent', continent: '' } } });
  fireEvent.mouseDown(trigger('Continent'));
  expect(await dropdown().findByText('Continent 1')).toBeVisible();
  expect(dropdown().queryByText('US', { exact: true })).not.toBeInTheDocument();
  fireEvent.mouseDown(trigger('Continent'));
  revision++;
  fireEvent.mouseDown(trigger('Continent'));
  expect(await dropdown().findByText('Continent 2')).toBeVisible();
  expect(dropdown().queryByText('C1', { exact: true })).not.toBeInTheDocument();
  await choose('Continent', 'C2');
  expect(saved()).toMatchObject({ GeoLocation: { ContinentCode: 'C2' } });
});

it('retains a CIDR child after a failed membership read, clears on successful absence and restores the starting pair', async () => {
  let refuse = true;
  route.mockImplementation(async (command) => {
    if (command instanceof ListCidrCollectionsCommand) {
      return { CidrCollections: [{ Id: 'start' }, { Id: 'other' }] };
    }
    if (command instanceof ListCidrLocationsCommand) {
      if (command.input.CollectionId === 'start') return { CidrLocations: [{ LocationName: 'kept' }] };
      if (refuse) {
        throw new RequestError({
          kind: 'other',
          operation: 'ListCidrLocations',
          code: 'ReadFailed',
          message: 'Failed membership',
        });
      }
    }
    return {};
  });
  mount({ routing: { kind: 'cidr', collectionId: 'start', locationName: 'kept' } }, true);
  await choose('CIDR collection', 'other');
  expect(await screen.findByText('Failed membership', { exact: false })).toBeVisible();
  expect(draft().routing).toMatchObject({ collectionId: 'other', locationName: 'kept' });
  expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  refuse = false;
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(await screen.findByText('Choose location for other.')).toBeVisible();
  expect(draft().routing).toMatchObject({ collectionId: 'other', locationName: '' });
  await choose('CIDR collection', 'start');
  await waitFor(() => expect(draft().routing).toMatchObject({ collectionId: 'start', locationName: 'kept' }));
  expect(saved()).toMatchObject({ CidrRoutingConfig: { CollectionId: 'start', LocationName: 'kept' } });
});
