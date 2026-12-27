import type { EntryGroup, ResourceEntry } from '../../entries';
import { CLUSTERS_PATH, CLUSTERS_TITLE, EKS_PATH } from './contracts';

export const INTRODUCTION = 'Create clusters, inspect their settings and follow changes in your local emulator.';

/** A kind that belongs to one cluster, which its list read must name. */
function insideCluster(label: string, segment: string, listedBy: string): ResourceEntry {
  return { label, path: `${EKS_PATH}/${segment}`, listedBy, listedInside: CLUSTERS_PATH };
}

export const ENTRIES: readonly EntryGroup[] = [
  {
    entries: [
      { label: CLUSTERS_TITLE, path: CLUSTERS_PATH, listedBy: 'ListClusters' },
      insideCluster('Access entries', 'access-entries', 'ListAccessEntries'),
      insideCluster('Addons', 'addons', 'ListAddons'),
      insideCluster('Capabilities', 'capabilities', 'ListCapabilities'),
      insideCluster('Certificate authorities', 'certificate-authorities', 'ListCertificateAuthorities'),
      {
        label: 'EKS Anywhere subscriptions',
        path: `${EKS_PATH}/eks-anywhere-subscriptions`,
        listedBy: 'ListEksAnywhereSubscriptions',
      },
      insideCluster('Fargate profiles', 'fargate-profiles', 'ListFargateProfiles'),
      insideCluster('Identity provider configs', 'identity-provider-configs', 'ListIdentityProviderConfigs'),
      insideCluster('Nodegroups', 'nodegroups', 'ListNodegroups'),
      insideCluster('Pod identity associations', 'pod-identity-associations', 'ListPodIdentityAssociations'),
    ],
  },
];
