import type { EntryGroup, ResourceEntry } from '../../entries';
import { IDENTITIES_PATH, SES_PATH } from './paths';

export const INTRODUCTION = 'Manage sending identities and test an email from an address or domain.';

function entry(label: string, segment: string, listedBy: string, parent?: string): ResourceEntry {
  return {
    label,
    path: `${SES_PATH}/${segment}`,
    listedBy,
    ...(parent === undefined ? {} : { listedInside: `${SES_PATH}/${parent}` }),
  };
}

export const ENTRIES: readonly EntryGroup[] = [
  {
    name: 'SES',
    entries: [
      entry('Configuration sets', 'configuration-sets', 'ListConfigurationSets'),
      entry(
        'Custom verification email templates',
        'custom-verification-email-templates',
        'ListCustomVerificationEmailTemplates',
      ),
      {
        ...entry('Identities', 'identities', 'ListIdentities'),
        shownIn: { entry: IDENTITIES_PATH, place: 'the Email identities list' },
      },
      entry('Identity policies', 'identity-policies', 'ListIdentityPolicies', 'identities'),
      entry('Receipt filters', 'receipt-filters', 'ListReceiptFilters'),
      entry('Receipt rule sets', 'receipt-rule-sets', 'ListReceiptRuleSets'),
      entry('Templates', 'templates', 'ListTemplates'),
      entry('Verified email addresses', 'verified-email-addresses', 'ListVerifiedEmailAddresses'),
    ],
  },
  {
    name: 'SES v2',
    subService: { name: 'SES v2', path: `${SES_PATH}/ses-v2` },
    entries: [
      entry('Email identities', 'email-identities', 'ListEmailIdentities'),
      entry('Contact lists', 'contact-lists', 'ListContactLists'),
      entry('Contacts', 'contacts', 'ListContacts', 'contact-lists'),
      entry('Dedicated IP pools', 'dedicated-ip-pools', 'ListDedicatedIpPools'),
      entry('Email templates', 'email-templates', 'ListEmailTemplates'),
      entry('Export jobs', 'export-jobs', 'ListExportJobs'),
      entry('Import jobs', 'import-jobs', 'ListImportJobs'),
      entry('Multi-region endpoints', 'multi-region-endpoints', 'ListMultiRegionEndpoints'),
      entry('SES v2 configuration sets', 'ses-v2-configuration-sets', 'ListConfigurationSets'),
      entry(
        'SES v2 custom verification email templates',
        'ses-v2-custom-verification-email-templates',
        'ListCustomVerificationEmailTemplates',
      ),
      entry('Suppressed destinations', 'suppressed-destinations', 'ListSuppressedDestinations'),
      entry('Tenant resources', 'tenant-resources', 'ListTenantResources', 'tenants'),
      entry('Tenants', 'tenants', 'ListTenants'),
    ],
  },
];
