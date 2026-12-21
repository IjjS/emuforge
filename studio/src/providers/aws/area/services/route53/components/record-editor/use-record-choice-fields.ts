import type { Dispatch, SetStateAction } from 'react';

import type { AreaConnection } from '../../../../components/emulator-line';
import { cidrLocationSource, sameHostedZoneId, sameRecordName, subdivisionSource } from '../../record-choices';
import type { RecordDraft, RecordDraftErrors } from '../../record-form';
import { heldTargetRecords } from './choice-membership';
import { useDependentChoice } from './dependent-choice';

interface RecordChoiceInputs {
  connection: AreaConnection;
  draft: RecordDraft;
  original: RecordDraft | undefined;
  errors: RecordDraftErrors | undefined;
  onChange: Dispatch<SetStateAction<RecordDraft>>;
}

export function useRecordChoiceFields({ connection, draft, original, errors, onChange }: RecordChoiceInputs) {
  const endpoint = connection.engineOrigin;
  const alias = draft.target.kind === 'alias' ? draft.target : undefined;
  const startingAlias = original?.target.kind === 'alias' ? original.target : undefined;
  const geo = draft.routing.kind === 'geolocation' ? draft.routing.location : undefined;
  const country = geo?.kind === 'country' ? geo : undefined;
  const startingGeo = original?.routing.kind === 'geolocation' ? original.routing.location : undefined;
  const cidr = draft.routing.kind === 'cidr' ? draft.routing : undefined;
  const startingCidr = original?.routing.kind === 'cidr' ? original.routing : undefined;

  const zone = alias?.hostedZoneId ?? '';
  const targetRecords = zone === '' ? undefined : heldTargetRecords(endpoint, zone, draft.type);
  const startsInTargetRecords =
    startingAlias !== undefined && original?.type === draft.type && sameHostedZoneId(zone, startingAlias.hostedZoneId);
  const target = useDependentChoice({
    scope: targetRecords === undefined ? undefined : JSON.stringify([endpoint, targetRecords.key]),
    source: targetRecords,
    value: alias?.dnsName ?? '',
    original: startsInTargetRecords ? startingAlias.dnsName : undefined,
    onChange: (dnsName) =>
      onChange((current) => {
        if (
          current.target.kind !== 'alias' ||
          current.type !== draft.type ||
          !sameHostedZoneId(current.target.hostedZoneId, zone) ||
          current.target.dnsName !== alias?.dnsName
        )
          return current;
        if (sameRecordName(current.target.dnsName, dnsName)) return current;
        return { ...current, target: { ...current.target, dnsName } };
      }),
    sameValue: sameRecordName,
  });

  const countryCode = country?.country ?? '';
  const subdivisions = countryCode === '' || countryCode === '*' ? undefined : subdivisionSource(endpoint, countryCode);
  const subdivision = useDependentChoice({
    scope: countryCode === '' ? undefined : JSON.stringify([endpoint, countryCode]),
    source: subdivisions,
    value: country?.subdivision ?? '',
    original:
      startingGeo?.kind === 'country' && countryCode === startingGeo.country ? startingGeo.subdivision : undefined,
    onChange: (code) =>
      onChange((current) => {
        const routing = current.routing;
        if (
          routing.kind !== 'geolocation' ||
          routing.location.kind !== 'country' ||
          routing.location.country !== countryCode ||
          routing.location.subdivision !== country?.subdivision
        )
          return current;
        return { ...current, routing: { ...routing, location: { ...routing.location, subdivision: code } } };
      }),
  });

  const collectionId = cidr?.collectionId ?? '';
  const locations = collectionId === '' ? undefined : cidrLocationSource(endpoint, collectionId);
  const location = useDependentChoice({
    scope: collectionId === '' ? undefined : JSON.stringify([endpoint, collectionId]),
    source: locations,
    value: cidr?.locationName ?? '',
    original: startingCidr?.collectionId === collectionId ? startingCidr.locationName : undefined,
    onChange: (name) =>
      onChange((current) => {
        const routing = current.routing;
        if (
          routing.kind !== 'cidr' ||
          routing.collectionId !== collectionId ||
          routing.locationName !== cidr?.locationName
        )
          return current;
        return { ...current, routing: { ...routing, locationName: name } };
      }),
    fixedInEveryScope: '*',
  });

  return {
    connection,
    draft,
    original,
    errors,
    onChange,
    aliasChoices: { targetRecords, target },
    routingChoices: { subdivisions, subdivision, locations, location },
    pending: target.pending || subdivision.pending || location.pending,
  };
}

export type RecordChoiceFields = ReturnType<typeof useRecordChoiceFields>;
