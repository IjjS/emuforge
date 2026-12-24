import type { EntryGroup } from '../../entries';
import { CLOUDFRONT_PATH, DISTRIBUTIONS_PATH, DISTRIBUTIONS_TITLE } from './paths';

const TENANTS_PATH = `${CLOUDFRONT_PATH}/distribution-tenants`;

export const INTRODUCTION = 'Use CloudFront to configure distributions and submit invalidations for cached paths.';

export const ENTRIES: readonly EntryGroup[] = [
  {
    entries: [
      { label: DISTRIBUTIONS_TITLE, path: DISTRIBUTIONS_PATH, listedBy: 'ListDistributions' },
      { label: 'Anycast IP lists', path: `${CLOUDFRONT_PATH}/anycast-ip-lists`, listedBy: 'ListAnycastIpLists' },
      { label: 'Cache policies', path: `${CLOUDFRONT_PATH}/cache-policies`, listedBy: 'ListCachePolicies' },
      {
        label: 'CloudFront origin access identities',
        path: `${CLOUDFRONT_PATH}/cloudfront-origin-access-identities`,
        listedBy: 'ListCloudFrontOriginAccessIdentities',
      },
      {
        label: 'Connection functions',
        path: `${CLOUDFRONT_PATH}/connection-functions`,
        listedBy: 'ListConnectionFunctions',
      },
      { label: 'Connection groups', path: `${CLOUDFRONT_PATH}/connection-groups`, listedBy: 'ListConnectionGroups' },
      {
        label: 'Continuous deployment policies',
        path: `${CLOUDFRONT_PATH}/continuous-deployment-policies`,
        listedBy: 'ListContinuousDeploymentPolicies',
      },
      { label: 'Distribution tenants', path: TENANTS_PATH, listedBy: 'ListDistributionTenants' },
      {
        label: 'Field level encryption configs',
        path: `${CLOUDFRONT_PATH}/field-level-encryption-configs`,
        listedBy: 'ListFieldLevelEncryptionConfigs',
      },
      {
        label: 'Field level encryption profiles',
        path: `${CLOUDFRONT_PATH}/field-level-encryption-profiles`,
        listedBy: 'ListFieldLevelEncryptionProfiles',
      },
      { label: 'Functions', path: `${CLOUDFRONT_PATH}/functions`, listedBy: 'ListFunctions' },
      {
        label: 'Invalidations',
        path: `${CLOUDFRONT_PATH}/invalidations`,
        listedBy: 'ListInvalidations',
        listedInside: DISTRIBUTIONS_PATH,
        shownIn: { entry: DISTRIBUTIONS_PATH, place: 'a distribution’s Invalidations page' },
      },
      {
        label: 'Invalidations for distribution tenant',
        path: `${CLOUDFRONT_PATH}/invalidations-for-distribution-tenant`,
        listedBy: 'ListInvalidationsForDistributionTenant',
        listedInside: TENANTS_PATH,
      },
      { label: 'Key groups', path: `${CLOUDFRONT_PATH}/key-groups`, listedBy: 'ListKeyGroups' },
      { label: 'Key value stores', path: `${CLOUDFRONT_PATH}/key-value-stores`, listedBy: 'ListKeyValueStores' },
      {
        label: 'Origin access controls',
        path: `${CLOUDFRONT_PATH}/origin-access-controls`,
        listedBy: 'ListOriginAccessControls',
      },
      {
        label: 'Origin request policies',
        path: `${CLOUDFRONT_PATH}/origin-request-policies`,
        listedBy: 'ListOriginRequestPolicies',
      },
      { label: 'Public keys', path: `${CLOUDFRONT_PATH}/public-keys`, listedBy: 'ListPublicKeys' },
      {
        label: 'Realtime log configs',
        path: `${CLOUDFRONT_PATH}/realtime-log-configs`,
        listedBy: 'ListRealtimeLogConfigs',
      },
      {
        label: 'Response headers policies',
        path: `${CLOUDFRONT_PATH}/response-headers-policies`,
        listedBy: 'ListResponseHeadersPolicies',
      },
      {
        label: 'Streaming distributions',
        path: `${CLOUDFRONT_PATH}/streaming-distributions`,
        listedBy: 'ListStreamingDistributions',
      },
      { label: 'Trust stores', path: `${CLOUDFRONT_PATH}/trust-stores`, listedBy: 'ListTrustStores' },
      { label: 'VPC origins', path: `${CLOUDFRONT_PATH}/vpc-origins`, listedBy: 'ListVpcOrigins' },
    ],
  },
];
