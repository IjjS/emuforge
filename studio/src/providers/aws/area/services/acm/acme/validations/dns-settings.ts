import type { DnsPrevalidationDetails, DnsPrevalidationOptions, DomainScopeOption } from '@aws-sdk/client-acm';

import type { HostedZoneRow } from '../../../../components/hosted-zone-list';

export const SCOPE_MEMBERS = ['ExactDomain', 'Subdomains', 'Wildcards'] as const;
export type ScopeMember = (typeof SCOPE_MEMBERS)[number];

/** A hosted zone as chosen. Of one a validation holds, only the ID is known until the list is read. */
export type ZoneChoice = Pick<HostedZoneRow, 'id'> & Partial<HostedZoneRow>;

/** The DNS settings as a form holds them. A scope member or a zone left `undefined` is not sent. */
export interface DnsDraft {
  scope: Readonly<Partial<Record<ScopeMember, DomainScopeOption | undefined>>>;
  zone: ZoneChoice | undefined;
}

export const EMPTY_DNS: DnsDraft = { scope: {}, zone: undefined };

/** The settings an edit starts from. The returned DNS record is not one of them. */
export function heldDns(held: DnsPrevalidationDetails | undefined): DnsDraft {
  return {
    scope: held?.DomainScope ?? {},
    zone: held?.HostedZoneId ? { id: held.HostedZoneId } : undefined,
  };
}

function sameScope(one: DnsDraft, other: DnsDraft): boolean {
  return SCOPE_MEMBERS.every((member) => one.scope[member] === other.scope[member]);
}

/** Whether the settings differ from the held ones in what they would send. */
export function dnsChanged(held: DnsPrevalidationDetails | undefined, draft: DnsDraft): boolean {
  const start = heldDns(held);
  return !sameScope(start, draft) || start.zone?.id !== draft.zone?.id;
}

/**
 * The complete DNS settings to send. A scope without any choice is left out, unless it is the empty scope the
 * validation already holds.
 */
export function dnsInput(draft: DnsDraft, held?: DnsPrevalidationDetails): DnsPrevalidationOptions {
  const scope = Object.fromEntries(
    SCOPE_MEMBERS.flatMap((member) => (draft.scope[member] === undefined ? [] : [[member, draft.scope[member]]])),
  );
  const keepsEmptyScope = held?.DomainScope !== undefined && sameScope(heldDns(held), draft);
  return {
    ...((Object.keys(scope).length > 0 || keepsEmptyScope) && { DomainScope: scope }),
    ...(draft.zone && { HostedZoneId: draft.zone.id }),
  };
}
