import SpaceBetween from '@cloudscape-design/components/space-between';
import { useState } from 'react';

import {
  cidrCollectionSource,
  continentSource,
  countrySource,
  healthCheckSource,
  localZoneGroupSource,
  routingRegionSource,
  sameHostedZoneId,
  sameRecordName,
  targetZoneSource,
} from '../../record-choices';
import { PRIMARY_CHECK_RULE, type RecordRouting } from '../../record-form';
import { FixedRecordChoice, LockedChoiceField, RecordChoiceField } from './record-choice-field';
import type { RecordChoiceFields } from './use-record-choice-fields';

const TARGET_DESCRIPTION = 'Choose a record of the same type in the target zone.';
const CHECK_NONE = { value: '', label: 'None', description: 'Save without a health check.' };
const SUBDIVISION_NONE = { value: '', label: 'None', description: 'Send the country without a subdivision.' };
const CIDR_DEFAULT = { value: '*', label: 'Default', description: 'Send * as the location.' };

const FAILOVER_ROLES = [
  { value: 'PRIMARY', label: 'Primary', description: 'Send PRIMARY as the failover role.' },
  { value: 'SECONDARY', label: 'Secondary', description: 'Send SECONDARY as the failover role.' },
] as const;
const GEO_MODES = [
  { value: 'continent', label: 'Continent', description: 'Send a continent code.' },
  { value: 'country', label: 'Country', description: 'Send a country code and an optional subdivision.' },
] as const;
const PROXIMITY_MODES = [
  { value: 'region', label: 'Region', description: 'Send an AWS Region.' },
  { value: 'group', label: 'Local zone group', description: 'Send a local zone group name.' },
  { value: 'coordinates', label: 'Coordinates', description: 'Send latitude and longitude together.' },
] as const;

export function AliasChoiceFields(fields: RecordChoiceFields) {
  const { draft, original, connection, errors, onChange, aliasChoices } = fields;
  const alias = draft.target.kind === 'alias' ? draft.target : undefined;
  if (alias === undefined) return null;
  const start = original?.target.kind === 'alias' ? original.target : undefined;
  const { targetRecords } = aliasChoices;
  return (
    <SpaceBetween size="m">
      <RecordChoiceField
        source={targetZoneSource(connection.engineOrigin)}
        connection={connection}
        label="Target hosted zone"
        things="hosted zones"
        value={alias.hostedZoneId}
        original={start?.hostedZoneId}
        error={errors?.targetHostedZone}
        sameValue={sameHostedZoneId}
        onChange={(hostedZoneId) =>
          onChange((current) =>
            current.target.kind === 'alias' && !sameHostedZoneId(current.target.hostedZoneId, hostedZoneId)
              ? { ...current, target: { ...current.target, hostedZoneId } }
              : current,
          )
        }
      />
      {targetRecords === undefined ? (
        <LockedChoiceField label="Target record" parent="target hosted zone" description={TARGET_DESCRIPTION} />
      ) : (
        <AliasRecordChoice key={JSON.stringify([connection.engineOrigin, targetRecords.key])} {...fields} />
      )}
    </SpaceBetween>
  );
}

function AliasRecordChoice({ draft, original, connection, errors, aliasChoices }: RecordChoiceFields) {
  const [zoneHeld, setZoneHeld] = useState<boolean>();
  const { targetRecords, target } = aliasChoices;
  const alias = draft.target;
  if (alias.kind !== 'alias' || targetRecords === undefined) return null;
  const start = original?.target.kind === 'alias' ? original.target : undefined;
  const startingParents =
    start !== undefined && original?.type === draft.type && sameHostedZoneId(alias.hostedZoneId, start.hostedZoneId);
  return (
    <RecordChoiceField
      source={targetRecords.withZoneAvailability(setZoneHeld)}
      connection={connection}
      label="Target record"
      things="target records"
      description={TARGET_DESCRIPTION}
      empty={zoneHeld === false ? 'Choose a held target hosted zone.' : 'No records of this type found.'}
      value={alias.dnsName}
      original={startingParents ? start.dnsName : undefined}
      error={errors?.targetRecord}
      sameValue={sameRecordName}
      scopeLabel={alias.hostedZoneId}
      missingScope={zoneHeld === false ? 'hosted-zone' : undefined}
      reconciliation={target}
      onChange={target.select}
    />
  );
}

export function HealthCheckChoiceField({ connection, draft, original, onChange }: RecordChoiceFields) {
  return (
    <RecordChoiceField
      source={healthCheckSource(connection.engineOrigin)}
      connection={connection}
      label="Health check"
      things="health checks"
      value={draft.healthCheckId}
      original={original?.healthCheckId}
      fixed={CHECK_NONE}
      onChange={(healthCheckId) => onChange((current) => ({ ...current, healthCheckId }))}
    />
  );
}

export function RoutingChoiceFields(fields: RecordChoiceFields) {
  const { draft, original, connection, errors, onChange } = fields;
  const { routing } = draft;
  const changeRouting = (next: RecordRouting) => onChange((current) => ({ ...current, routing: next }));

  switch (routing.kind) {
    case 'latency':
      return (
        <RecordChoiceField
          key="latency"
          source={routingRegionSource(connection.engineOrigin)}
          connection={connection}
          label="Region"
          things="regions"
          value={routing.region}
          original={original?.routing.kind === 'latency' ? original.routing.region : undefined}
          error={errors?.region}
          onChange={(region) => changeRouting({ ...routing, region })}
        />
      );
    case 'failover':
      return (
        <FixedRecordChoice
          label="Failover role"
          options={FAILOVER_ROLES}
          value={routing.role}
          constraint={PRIMARY_CHECK_RULE}
          error={errors?.failoverRole}
          onChange={(role) => changeRouting({ ...routing, role })}
        />
      );
    case 'geolocation':
      return <GeographicChoices {...fields} />;
    case 'geoproximity':
      return <ProximityChoices {...fields} />;
    case 'cidr':
      return <CidrChoices {...fields} />;
    default:
      return null;
  }
}

function GeographicChoices({ draft, original, connection, errors, onChange, routingChoices }: RecordChoiceFields) {
  if (draft.routing.kind !== 'geolocation') return null;
  const { location } = draft.routing;
  const start = original?.routing.kind === 'geolocation' ? original.routing.location : undefined;
  const { subdivisions, subdivision } = routingChoices;
  const changeLocation = (next: typeof location) =>
    onChange((current) => ({ ...current, routing: { kind: 'geolocation', location: next } }));

  return (
    <SpaceBetween size="m">
      <FixedRecordChoice
        label="Geographic location"
        options={GEO_MODES}
        value={location.kind}
        onChange={(kind) => {
          if (kind === location.kind) return;
          changeLocation(kind === 'continent' ? { kind, continent: '' } : { kind, country: '', subdivision: '' });
        }}
      />
      {location.kind === 'continent' ? (
        <RecordChoiceField
          key="continent"
          source={continentSource(connection.engineOrigin)}
          connection={connection}
          label="Continent"
          things="continents"
          value={location.continent}
          original={start?.kind === 'continent' ? start.continent : undefined}
          error={errors?.continent}
          onChange={(continent) => changeLocation({ ...location, continent })}
        />
      ) : (
        <RecordChoiceField
          key="country"
          source={countrySource(connection.engineOrigin)}
          connection={connection}
          label="Country"
          things="countries"
          value={location.country}
          original={start?.kind === 'country' ? start.country : undefined}
          error={errors?.country}
          onChange={(country) => changeLocation({ ...location, country })}
        />
      )}
      {location.kind === 'country' &&
        (location.country === '' ? (
          <LockedChoiceField label="Subdivision" parent="country" />
        ) : (
          subdivisions !== undefined && (
            <RecordChoiceField
              key={location.country}
              source={subdivisions}
              connection={connection}
              label="Subdivision"
              things="subdivisions"
              value={location.subdivision}
              original={start?.kind === 'country' && start.country === location.country ? start.subdivision : undefined}
              fixed={SUBDIVISION_NONE}
              scopeLabel={location.country}
              reconciliation={subdivision}
              onChange={subdivision.select}
            />
          )
        ))}
    </SpaceBetween>
  );
}

function ProximityChoices({ draft, original, connection, errors, onChange }: RecordChoiceFields) {
  const { routing } = draft;
  if (routing.kind !== 'geoproximity') return null;
  const { location } = routing;
  const start = original?.routing.kind === 'geoproximity' ? original.routing.location : undefined;
  const changeLocation = (next: typeof location) =>
    onChange((current) =>
      current.routing.kind === 'geoproximity'
        ? { ...current, routing: { ...current.routing, location: next } }
        : current,
    );

  return (
    <SpaceBetween size="m">
      <FixedRecordChoice
        label="Geoproximity location"
        options={PROXIMITY_MODES}
        value={location.kind}
        onChange={(kind) => {
          if (kind === location.kind) return;
          switch (kind) {
            case 'region':
              changeLocation({ kind, region: '' });
              break;
            case 'group':
              changeLocation({ kind, group: '' });
              break;
            case 'coordinates':
              changeLocation({ kind, latitude: '', longitude: '' });
              break;
          }
        }}
      />
      {location.kind === 'region' && (
        <RecordChoiceField
          source={routingRegionSource(connection.engineOrigin)}
          connection={connection}
          label="Region"
          things="regions"
          value={location.region}
          original={start?.kind === 'region' ? start.region : undefined}
          error={errors?.region}
          onChange={(region) => changeLocation({ ...location, region })}
        />
      )}
      {location.kind === 'group' && (
        <RecordChoiceField
          source={localZoneGroupSource(connection.engineOrigin)}
          connection={connection}
          label="Local zone group"
          things="local zone groups"
          value={location.group}
          original={start?.kind === 'group' ? start.group : undefined}
          error={errors?.localZoneGroup}
          onChange={(group) => changeLocation({ ...location, group })}
        />
      )}
    </SpaceBetween>
  );
}

function CidrChoices({ draft, original, connection, errors, onChange, routingChoices }: RecordChoiceFields) {
  if (draft.routing.kind !== 'cidr') return null;
  const { routing } = draft;
  const start = original?.routing.kind === 'cidr' ? original.routing : undefined;
  const { locations, location } = routingChoices;
  return (
    <SpaceBetween size="m">
      <RecordChoiceField
        source={cidrCollectionSource(connection.engineOrigin)}
        connection={connection}
        label="CIDR collection"
        things="CIDR collections"
        placeholder="Choose CIDR collection"
        value={routing.collectionId}
        original={start?.collectionId}
        error={errors?.collectionId}
        onChange={(collectionId) =>
          onChange((current) =>
            current.routing.kind === 'cidr' ? { ...current, routing: { ...current.routing, collectionId } } : current,
          )
        }
      />
      {locations === undefined ? (
        <LockedChoiceField label="Location" parent="CIDR collection" />
      ) : (
        <RecordChoiceField
          key={routing.collectionId}
          source={locations}
          connection={connection}
          label="Location"
          things="locations"
          value={routing.locationName}
          original={start?.collectionId === routing.collectionId ? start.locationName : undefined}
          fixed={CIDR_DEFAULT}
          error={errors?.locationName}
          scopeLabel={routing.collectionId}
          reconciliation={location}
          onChange={location.select}
        />
      )}
    </SpaceBetween>
  );
}
