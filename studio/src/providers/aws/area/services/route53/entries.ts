import type { EntryGroup, ResourceEntry } from '../../entries';
import { ROUTE53_PATH, ZONES_PATH } from './paths';

export const INTRODUCTION = 'Hosted zones and the DNS records they hold.';

function entry(label: string, segment: string, listedBy: string, parent?: string): ResourceEntry {
  return {
    label,
    path: `${ROUTE53_PATH}/${segment}`,
    listedBy,
    ...(parent === undefined ? {} : { listedInside: `${ROUTE53_PATH}/${parent}` }),
  };
}

export const ENTRIES: readonly EntryGroup[] = [
  {
    name: 'Route 53',
    entries: [
      entry('Hosted zones', 'hosted-zones', 'ListHostedZones'),
      entry('CIDR blocks', 'cidr-blocks', 'ListCidrBlocks', 'cidr-collections'),
      entry('CIDR collections', 'cidr-collections', 'ListCidrCollections'),
      entry('Health checks', 'health-checks', 'ListHealthChecks'),
      entry('Query logging configs', 'query-logging-configs', 'ListQueryLoggingConfigs'),
      {
        ...entry('Resource record sets', 'resource-record-sets', 'ListResourceRecordSets', 'hosted-zones'),
        shownIn: { entry: ZONES_PATH, place: "a hosted zone's page, under Records" },
      },
      entry('Reusable delegation sets', 'reusable-delegation-sets', 'ListReusableDelegationSets'),
      entry('Traffic policies', 'traffic-policies', 'ListTrafficPolicies'),
      entry('Traffic policy instances', 'traffic-policy-instances', 'ListTrafficPolicyInstances'),
      entry('Traffic policy versions', 'traffic-policy-versions', 'ListTrafficPolicyVersions', 'traffic-policies'),
      entry(
        'VPC association authorizations',
        'vpc-association-authorizations',
        'ListVPCAssociationAuthorizations',
        'hosted-zones',
      ),
    ],
  },
  {
    name: 'Route 53 Domains',
    subService: { name: 'Route 53 Domains', path: `${ROUTE53_PATH}/route-53-domains` },
    entries: [entry('Domains', 'domains', 'ListDomains')],
  },
  {
    name: 'Route 53 Resolver',
    subService: { name: 'Route 53 Resolver', path: `${ROUTE53_PATH}/route-53-resolver` },
    entries: [
      entry('Firewall domain lists', 'firewall-domain-lists', 'ListFirewallDomainLists'),
      entry('Firewall domains', 'firewall-domains', 'ListFirewallDomains', 'firewall-domain-lists'),
      entry(
        'Firewall rule group associations',
        'firewall-rule-group-associations',
        'ListFirewallRuleGroupAssociations',
      ),
      entry('Firewall rule groups', 'firewall-rule-groups', 'ListFirewallRuleGroups'),
      entry('Firewall rules', 'firewall-rules', 'ListFirewallRules', 'firewall-rule-groups'),
      entry('Outpost resolvers', 'outpost-resolvers', 'ListOutpostResolvers'),
      entry(
        'Resolver endpoint IP addresses',
        'resolver-endpoint-ip-addresses',
        'ListResolverEndpointIpAddresses',
        'resolver-endpoints',
      ),
      entry('Resolver endpoints', 'resolver-endpoints', 'ListResolverEndpoints'),
      entry(
        'Resolver query log config associations',
        'resolver-query-log-config-associations',
        'ListResolverQueryLogConfigAssociations',
      ),
      entry('Resolver query log configs', 'resolver-query-log-configs', 'ListResolverQueryLogConfigs'),
      entry('Resolver rule associations', 'resolver-rule-associations', 'ListResolverRuleAssociations'),
      entry('Resolver rules', 'resolver-rules', 'ListResolverRules'),
    ],
  },
  {
    name: 'Route 53 Profiles',
    subService: { name: 'Route 53 Profiles', path: `${ROUTE53_PATH}/route-53-profiles` },
    entries: [
      entry('Profile associations', 'profile-associations', 'ListProfileAssociations'),
      entry(
        'Profile resource associations',
        'profile-resource-associations',
        'ListProfileResourceAssociations',
        'profiles',
      ),
      entry('Profiles', 'profiles', 'ListProfiles'),
    ],
  },
];
