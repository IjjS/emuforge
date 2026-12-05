import { expect, it } from 'vitest';

import { entryFaults } from '../../entries';
import { collectScreens } from '../../screens';
import { ENTRIES, INTRODUCTION } from './entries';
import { SCREENS } from './screens';

it('declares the four models in their order, with the sub-service addresses', () => {
  expect(ENTRIES.map(({ name, subService }) => [name, subService])).toEqual([
    ['Route 53', undefined],
    ['Route 53 Domains', { name: 'Route 53 Domains', path: '/aws/route53/route-53-domains' }],
    ['Route 53 Resolver', { name: 'Route 53 Resolver', path: '/aws/route53/route-53-resolver' }],
    ['Route 53 Profiles', { name: 'Route 53 Profiles', path: '/aws/route53/route-53-profiles' }],
  ]);
});

it('declares the supported resource kinds in their order, with each parent when present', () => {
  const rows = `
    Hosted zones|hosted-zones|ListHostedZones
    CIDR blocks|cidr-blocks|ListCidrBlocks|cidr-collections
    CIDR collections|cidr-collections|ListCidrCollections
    Health checks|health-checks|ListHealthChecks
    Query logging configs|query-logging-configs|ListQueryLoggingConfigs
    Resource record sets|resource-record-sets|ListResourceRecordSets|hosted-zones
    Reusable delegation sets|reusable-delegation-sets|ListReusableDelegationSets
    Traffic policies|traffic-policies|ListTrafficPolicies
    Traffic policy instances|traffic-policy-instances|ListTrafficPolicyInstances
    Traffic policy versions|traffic-policy-versions|ListTrafficPolicyVersions|traffic-policies
    VPC association authorizations|vpc-association-authorizations|ListVPCAssociationAuthorizations|hosted-zones
    Domains|domains|ListDomains
    Firewall domain lists|firewall-domain-lists|ListFirewallDomainLists
    Firewall domains|firewall-domains|ListFirewallDomains|firewall-domain-lists
    Firewall rule group associations|firewall-rule-group-associations|ListFirewallRuleGroupAssociations
    Firewall rule groups|firewall-rule-groups|ListFirewallRuleGroups
    Firewall rules|firewall-rules|ListFirewallRules|firewall-rule-groups
    Outpost resolvers|outpost-resolvers|ListOutpostResolvers
    Resolver endpoint IP addresses|resolver-endpoint-ip-addresses|ListResolverEndpointIpAddresses|resolver-endpoints
    Resolver endpoints|resolver-endpoints|ListResolverEndpoints
    Resolver query log config associations|resolver-query-log-config-associations|ListResolverQueryLogConfigAssociations
    Resolver query log configs|resolver-query-log-configs|ListResolverQueryLogConfigs
    Resolver rule associations|resolver-rule-associations|ListResolverRuleAssociations
    Resolver rules|resolver-rules|ListResolverRules
    Profile associations|profile-associations|ListProfileAssociations
    Profile resource associations|profile-resource-associations|ListProfileResourceAssociations|profiles
    Profiles|profiles|ListProfiles
  `
    .trim()
    .split('\n')
    .map((line) => {
      const [label, segment, listedBy, parent] = line.trim().split('|');
      return {
        label,
        path: `/aws/route53/${segment}`,
        listedBy,
        ...(parent === undefined ? {} : { listedInside: `/aws/route53/${parent}` }),
        ...(segment === 'resource-record-sets'
          ? { shownIn: { entry: '/aws/route53/hosted-zones', place: "a hosted zone's page, under Records" } }
          : {}),
      };
    });
  expect(ENTRIES.map(({ entries }) => entries)).toStrictEqual([
    rows.slice(0, 11),
    rows.slice(11, 12),
    rows.slice(12, 24),
    rows.slice(24),
  ]);
});

it('introduces what the service shows', () => {
  expect(INTRODUCTION).toBe('Hosted zones and the DNS records they hold.');
});

it('passes the area entry rules', () => {
  const folder = 'route53';
  expect(
    entryFaults(
      [{ folder, groups: ENTRIES, introduction: INTRODUCTION }],
      collectScreens([{ folder, screens: SCREENS }]),
    ),
  ).toEqual([]);
});
