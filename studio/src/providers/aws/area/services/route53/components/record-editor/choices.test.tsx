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
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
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

function findField(label: string) {
  return createWrapper(document.body)
    .findAllFormFields()
    .find((field) => field.findLabel()?.getElement().textContent === label);
}
function field(label: string) {
  const found = findField(label);
  if (found === undefined) throw new Error(`Missing ${label} field`);
  return found;
}
function select(label: string) {
  const found = createWrapper(field(label).getElement()).findSelect();
  if (found === null) throw new Error(`Missing ${label} select`);
  return found;
}
function trigger(label: string) {
  return select(label).findTrigger().getElement();
}
function dropdown(label: string) {
  return select(label).findDropdown();
}
function openChoices(label: string) {
  act(() => select(label).openDropdown());
}
function closeChoices(label: string) {
  act(() => select(label).closeDropdown());
}
function expectVisibleText(element: Element | undefined, content: string | RegExp) {
  expect(element).toBeVisible();
  if (typeof content === 'string') {
    expect(element?.textContent?.trim()).toBe(content);
  } else {
    expect(element).toHaveTextContent(content);
  }
}
function expectOptionText(label: string, value: string, part: 'label' | 'description', text: string) {
  return waitFor(() => {
    const option = dropdown(label).findOptionByValue(value);
    const element = part === 'label' ? option?.findLabel() : option?.findDescription();
    expectVisibleText(element?.getElement(), text);
  });
}
function expectStatus(label: string, text: string | RegExp) {
  return waitFor(() => expectVisibleText(select(label).findStatusIndicator()?.getElement(), text));
}
function expectEmpty(label: string, text: string) {
  return waitFor(() => expectVisibleText(dropdown(label).findFooterRegion()?.getElement(), text));
}
function expectFieldStatus(label: string, text: string | RegExp) {
  return waitFor(() => expectVisibleText(field(label).find('[role="status"]')?.getElement(), text));
}
function expectConstraint(label: string, text: string) {
  // Cloudscape changes a temporary scope attribute on each findConstraint call.
  return waitFor(() => expectVisibleText(field(label).findConstraint()?.getElement(), text), {
    mutationObserverOptions: { childList: true, characterData: true, subtree: true },
  });
}
async function choose(label: string, value: string) {
  const control = select(label);
  if (control.findDropdown().findOpenDropdown() === null) act(() => control.openDropdown());
  await waitFor(() => expect(control.findDropdown().findOptionByValue(value)?.getElement()).toBeVisible());
  act(() => control.selectOptionByValue(value));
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
  expectVisibleText(select('Target record').findPlaceholder()?.getElement(), 'Choose target hosted zone first.');
  expect(route).not.toHaveBeenCalled();

  openChoices('Target hosted zone');
  await expectOptionText('Target hosted zone', 'Z1', 'description', 'Z1 · Public hosted zone');
  closeChoices('Target hosted zone');
  zoneIds.push('Z2');
  openChoices('Target hosted zone');
  await expectOptionText('Target hosted zone', 'Z2', 'description', 'Z2 · Private hosted zone');
  await choose('Target hosted zone', 'Z2');
  expect(route.mock.calls.every(([command]) => !(command instanceof ListResourceRecordSetsCommand))).toBe(true);

  openChoices('Target record');
  await expectEmpty('Target record', 'No records of this type found.');
  closeChoices('Target record');
  listed = records(['external.test.', 'AAAA'], ['target.test.', 'A']);
  openChoices('Target record');
  await expectOptionText('Target record', 'target.test.', 'description', 'A');
  expect(dropdown('Target record').findOptionByValue('external.test.')?.getElement() ?? null).not.toBeInTheDocument();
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
  openChoices('Health check');
  await expectStatus('Health check', 'Loading health checks');
  await act(async () =>
    read.reject(
      new RequestError({ kind: 'other', operation: 'ListHealthChecks', code: 'ReadFailed', message: 'Try again' }),
    ),
  );
  await expectStatus('Health check', /Could not load health checks.*ListHealthChecks.*Try again/);
  const retry = select('Health check').findErrorRecoveryButton();
  expectVisibleText(retry?.getElement(), 'Retry');
  act(() => retry?.click());
  await expectEmpty('Health check', 'No health checks found.');

  closeChoices('Health check');
  openChoices('Health check');
  await expectStatus('Health check', /Access denied.*ListHealthChecks.*Check inventory denied/);
  closeChoices('Health check');
  openChoices('Health check');
  await expectStatus('Health check', /Not implemented by the emulator.*ListHealthChecks/);
  expect(select('Health check').findErrorRecoveryButton()?.getElement() ?? null).not.toBeInTheDocument();
  closeChoices('Health check');
  openChoices('Health check');
  await expectOptionText('Health check', 'check-outside', 'description', 'HTTPS · health.test · Port 443');
  await choose('Health check', 'check-outside');
  expect(draft().healthCheckId).toBe('check-outside');
  openChoices('Health check');
  await expectStatus('Health check', /Not implemented by the emulator.*ListHealthChecks/);
  await expectOptionText('Health check', '', 'label', 'None');
  await choose('Health check', '');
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
  await choose('Target hosted zone', 'Z3');
  await waitFor(() => expect(lateSignal).toBeDefined());
  await expectFieldStatus('Target record', 'Checking target records…');
  expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  await choose('Target hosted zone', 'Z2');
  await waitFor(() => expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled());
  expect(draft().target).toEqual(alias('Z2', 'SHARED.TEST'));
  expect(lateSignal?.aborted).toBe(true);
  await act(async () => late.resolve(records()));
  expect(draft().target).toEqual(alias('Z2', 'SHARED.TEST'));

  fireEvent.change(screen.getByLabelText('Record type'), { target: { value: 'AAAA' } });
  await waitFor(() => expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled());
  expect(draft().target).toEqual(alias('Z2', 'SHARED.TEST'));
  fireEvent.change(screen.getByLabelText('Record type'), { target: { value: 'CNAME' } });
  await expectConstraint('Target record', 'Choose target record for Z2.');
  expect(draft().target).toEqual(alias('Z2'));
  await choose('Target hosted zone', 'Z1');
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
  openChoices('Country');
  await expectOptionText('Country', 'US', 'description', 'United States');
  await expectOptionText('Country', '*', 'label', 'Default');
  expect(
    dropdown('Country')
      .findOptions()
      .filter((option) => option.findLabel().getElement().textContent === 'Default').length,
  ).toBe(1);
  await choose('Country', 'CA');
  await waitFor(() => expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled());
  expect(saved()).toMatchObject({ GeoLocation: { CountryCode: 'CA', SubdivisionCode: 'X' } });
  await choose('Country', 'MX');
  await expectConstraint('Subdivision', 'Choose subdivision for MX.');
  openChoices('Subdivision');
  await expectEmpty('Subdivision', 'No subdivisions found.');
  expect(dropdown('Subdivision').findOptionByValue('X')?.getElement() ?? null).not.toBeInTheDocument();
  closeChoices('Subdivision');
  mexico = true;
  openChoices('Subdivision');
  await expectOptionText('Subdivision', 'Y', 'description', 'Outside replacement');
  closeChoices('Subdivision');
  await choose('Country', 'US');
  await waitFor(() => expect(draft().routing).toMatchObject({ location: { country: 'US', subdivision: 'X' } }));
  expect(saved()).toMatchObject({ GeoLocation: { CountryCode: 'US', SubdivisionCode: 'X' } });
  await choose('Country', '*');
  expect(findField('Subdivision')?.getElement() ?? null).not.toBeInTheDocument();
  await waitFor(() => expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled());
  expect(saved().GeoLocation).toStrictEqual({ CountryCode: '*' });
  await choose('Country', 'US');
  await waitFor(() => expect(draft().routing).toMatchObject({ location: { country: 'US', subdivision: 'X' } }));
});

it('locks subdivision before choosing a country', async () => {
  mount({ routing: { kind: 'geolocation', location: { kind: 'country', country: '', subdivision: '' } } });
  expect(trigger('Subdivision')).toBeDisabled();
  expectVisibleText(select('Subdivision').findPlaceholder()?.getElement(), 'Choose country first.');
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
  expectVisibleText(select('CIDR collection').findPlaceholder()?.getElement(), 'Choose CIDR collection');
  expect(trigger('Location')).toBeDisabled();
  expectVisibleText(select('Location').findPlaceholder()?.getElement(), 'Choose CIDR collection first.');
  expect(route).not.toHaveBeenCalled();
  openChoices('CIDR collection');
  await expectOptionText('CIDR collection', 'c1', 'description', 'First · Version 2');
  await choose('CIDR collection', 'c1');
  await choose('Location', 'shared');
  refreshed = true;
  openChoices('CIDR collection');
  await expectOptionText('CIDR collection', 'outside', 'description', 'Outside collection');
  await choose('CIDR collection', 'c2');
  await waitFor(() => expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled());
  expect(draft().routing).toEqual({ kind: 'cidr', collectionId: 'c2', locationName: 'shared' });
  await choose('CIDR collection', 'empty');
  await expectConstraint('Location', 'Choose location for empty.');
  openChoices('Location');
  await expectEmpty('Location', 'No locations found.');
  expect(dropdown('Location').findOptionByValue('shared')?.getElement() ?? null).not.toBeInTheDocument();
  await expectOptionText('Location', '*', 'description', 'Send * as the location.');
  await choose('Location', '*');
  expect(saved()).toMatchObject({ CidrRoutingConfig: { CollectionId: 'empty', LocationName: '*' } });
  await choose('CIDR collection', 'c1');
  expect(draft().routing).toMatchObject({ collectionId: 'c1', locationName: '*' });
});

it('keeps a foreign alias and deleted health check sendable without listing the foreign zone', async () => {
  route.mockImplementation(async (command) => {
    if (command instanceof ListHostedZonesCommand) return zones('Z1');
    if (command instanceof ListResourceRecordSetsCommand) return records(['held.test.', 'A']);
    return {};
  });
  const target = alias('/hostedzone/FOREIGN', 'Outside.Target.');
  mount({ target, healthCheckId: 'deleted-check' }, true);
  for (const name of ['Target hosted zone', 'Target record', 'Health check']) {
    await waitFor(() => expect(trigger(name)).toHaveTextContent("Not in the emulator's list"));
  }
  await expectFieldStatus('Target record', 'Hosted zone not found: /hostedzone/FOREIGN.');
  openChoices('Target record');
  await expectEmpty('Target record', 'Choose a held target hosted zone.');
  expect(dropdown('Target record').findOptions()).toHaveLength(0);
  expect(select('Target record').findErrorRecoveryButton()?.getElement() ?? null).not.toBeInTheDocument();
  expect(route.mock.calls.every(([command]) => !(command instanceof ListResourceRecordSetsCommand))).toBe(true);
  expect(saved()).toMatchObject({
    AliasTarget: { HostedZoneId: target.hostedZoneId, DNSName: target.dnsName, EvaluateTargetHealth: false },
    HealthCheckId: 'deleted-check',
  });

  closeChoices('Target record');
  await choose('Target hosted zone', 'Z1');
  await expectConstraint('Target record', 'Choose target record for Z1.');
  await choose('Target record', 'held.test.');
  expect(saved()).toMatchObject({ AliasTarget: { HostedZoneId: 'Z1', DNSName: 'held.test.' } });
  const recordReads = route.mock.calls.flatMap(([command]) =>
    command instanceof ListResourceRecordSetsCommand ? [command.input.HostedZoneId] : [],
  );
  expect(recordReads).toEqual(['Z1', 'Z1']);
});

it('shows Retry for a genuine failure verifying the target zone', async () => {
  let refused = true;
  route.mockImplementation(async (command) => {
    if (command instanceof ListHostedZonesCommand) {
      if (refused) {
        throw new RequestError({ kind: 'access-denied', operation: 'ListHostedZones', message: 'Zone list denied' });
      }
      return zones('Z1');
    }
    if (command instanceof ListResourceRecordSetsCommand) return records(['held.test.', 'A']);
    return {};
  });
  mount({ target: alias('Z1') });
  openChoices('Target record');
  await expectStatus(
    'Target record',
    /Could not load target records.*Access denied.*ListHostedZones.*Zone list denied/,
  );
  expect(route.mock.calls.every(([command]) => !(command instanceof ListResourceRecordSetsCommand))).toBe(true);
  refused = false;
  const retry = select('Target record').findErrorRecoveryButton();
  expectVisibleText(retry?.getElement(), 'Retry');
  act(() => retry?.click());
  await expectOptionText('Target record', 'held.test.', 'label', 'held.test.');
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
  await expectFieldStatus('Location', 'This CIDR collection is no longer in the emulator.');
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
    const prefix = label === 'Region' ? 'region' : 'group';
    openChoices(label);
    await expectOptionText(label, `${prefix}-1`, 'description', description);
    closeChoices(label);
    revision++;
    openChoices(label);
    await expectOptionText(label, `${prefix}-2`, 'label', `${prefix}-2`);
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
  openChoices('Continent');
  await expectOptionText('Continent', 'C1', 'description', 'Continent 1');
  expect(dropdown('Continent').findOptionByValue('US')?.getElement() ?? null).not.toBeInTheDocument();
  closeChoices('Continent');
  revision++;
  openChoices('Continent');
  await expectOptionText('Continent', 'C2', 'description', 'Continent 2');
  expect(dropdown('Continent').findOptionByValue('C1')?.getElement() ?? null).not.toBeInTheDocument();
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
  await expectFieldStatus('Location', /Failed membership/);
  expect(draft().routing).toMatchObject({ collectionId: 'other', locationName: 'kept' });
  expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  refuse = false;
  const retry = createWrapper(field('Location').getElement()).findButton();
  expectVisibleText(retry?.getElement(), 'Retry');
  act(() => retry?.click());
  await expectConstraint('Location', 'Choose location for other.');
  expect(draft().routing).toMatchObject({ collectionId: 'other', locationName: '' });
  await choose('CIDR collection', 'start');
  await waitFor(() => expect(draft().routing).toMatchObject({ collectionId: 'start', locationName: 'kept' }));
  expect(saved()).toMatchObject({ CidrRoutingConfig: { CollectionId: 'start', LocationName: 'kept' } });
});
