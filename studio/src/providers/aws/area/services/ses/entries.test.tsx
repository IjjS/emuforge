import { SESv2Client } from '@aws-sdk/client-sesv2';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { preloadArea } from '../../../../../test/area-preload';
import { connected, FakeEngine, renderApp } from '../../../../../test/home-test-kit';
import { SERVICES } from '../../../services';
import { ENTRIES } from './entries';

const title = 'Amazon Simple Email Service';
const route = '/aws/ses';

const [{ entryFaults }, { collectScreens, registryFaults }, { SCREENS }] = await preloadArea(() =>
  Promise.all([import('../../entries'), import('../../screens'), import('./screens'), import('../../index')]),
);

const send = vi.spyOn(SESv2Client.prototype, 'send');
beforeEach(() => {
  vi.stubGlobal('matchMedia', (media: string) => ({
    media,
    matches: false,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  const engine = new FakeEngine();
  engine.healthAnswers = [connected()];
  vi.stubGlobal('fetch', engine.fetch);
  send.mockReset().mockRejectedValue(new Error('Discovery must not send SES commands.'));
});
afterEach(() => vi.unstubAllGlobals());

async function open(path: string, heading: string) {
  const view = renderApp(path);
  await screen.findByRole('heading', { level: 1, name: heading });
  return createWrapper(view.container);
}

function crumbs(wrapper: ReturnType<typeof createWrapper>) {
  return wrapper
    .findBreadcrumbGroup()
    ?.findBreadcrumbLinks()
    .map((link) => link.getElement().textContent);
}

function expectLineOnly() {
  expect(screen.getByText('Local emulator, not AWS')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'About the local emulator' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Open help panel' })).not.toBeInTheDocument();
  expect(send).not.toHaveBeenCalled();
}

it('lists the SES registration once in Home and AWS data', async () => {
  renderApp('/');
  const links = await screen.findAllByRole('link', { name: title });
  expect(links).toHaveLength(1);
  expect(links[0]).toHaveAttribute('href', route);
  expect(SERVICES.filter(({ label }) => label === title)).toEqual([{ label: title, crumb: 'SES', route: '/ses' }]);
});

it('links to the registered SES landing once in the AWS index content', async () => {
  await open('/aws', 'Amazon Web Services');
  const index = screen.getByRole('region', { name: 'Amazon Web Services' });
  const links = within(index).getAllByRole('link', { name: title });
  expect(links).toHaveLength(1);
  expect(links[0]).toHaveAttribute('href', route);
  expect(send).not.toHaveBeenCalled();
});

it('declares the two R2 groups with the listed operation and relationships for every kind', () => {
  const rows = `
    Configuration sets|configuration-sets|ListConfigurationSets
    Custom verification email templates|custom-verification-email-templates|ListCustomVerificationEmailTemplates
    Identities|identities|ListIdentities
    Identity policies|identity-policies|ListIdentityPolicies|identities
    Receipt filters|receipt-filters|ListReceiptFilters
    Receipt rule sets|receipt-rule-sets|ListReceiptRuleSets
    Templates|templates|ListTemplates
    Verified email addresses|verified-email-addresses|ListVerifiedEmailAddresses
    Email identities|email-identities|ListEmailIdentities
    Contact lists|contact-lists|ListContactLists
    Contacts|contacts|ListContacts|contact-lists
    Dedicated IP pools|dedicated-ip-pools|ListDedicatedIpPools
    Email templates|email-templates|ListEmailTemplates
    Export jobs|export-jobs|ListExportJobs
    Import jobs|import-jobs|ListImportJobs
    Multi-region endpoints|multi-region-endpoints|ListMultiRegionEndpoints
    SES v2 configuration sets|ses-v2-configuration-sets|ListConfigurationSets
    SES v2 custom verification email templates|ses-v2-custom-verification-email-templates|ListCustomVerificationEmailTemplates
    Suppressed destinations|suppressed-destinations|ListSuppressedDestinations
    Tenant resources|tenant-resources|ListTenantResources|tenants
    Tenants|tenants|ListTenants
  `
    .trim()
    .split('\n')
    .map((line) => {
      const [label, segment, listedBy, parent] = line.trim().split('|');
      return {
        label,
        path: `${route}/${segment}`,
        listedBy,
        ...(parent === undefined ? {} : { listedInside: `${route}/${parent}` }),
        ...(segment === 'identities'
          ? { shownIn: { entry: `${route}/email-identities`, place: 'the Email identities list' } }
          : {}),
      };
    });

  expect(ENTRIES).toStrictEqual([
    { name: 'SES', entries: rows.slice(0, 8) },
    { name: 'SES v2', subService: { name: 'SES v2', path: `${route}/ses-v2` }, entries: rows.slice(8) },
  ]);
  const screens = [{ folder: 'ses', screens: SCREENS }];
  expect(entryFaults([{ folder: 'ses', groups: ENTRIES, introduction: 'SES' }], collectScreens(screens))).toEqual([]);
  expect(registryFaults(screens, (folder) => folder === 'ses', ['ses'])).toEqual([]);
});

it('uses the landing introduction, built-first links, current header and shared filter', async () => {
  const wrapper = await open(route, title);
  expect(document.title).toContain(title);
  expect(crumbs(wrapper)).toEqual(['EmuForge', 'AWS', 'SES']);
  const navigation = wrapper.findSideNavigation();
  expect(navigation?.findHeaderLink()?.getElement()).toHaveAttribute('aria-current', 'page');
  expect(navigation?.findItemByIndex(1)?.findSection()?.findExpandButton().getElement()).toHaveAttribute(
    'aria-expanded',
    'true',
  );

  const landing = within(screen.getByRole('region', { name: title }));
  expect(
    landing.getByText('Manage sending identities and test an email from an address or domain.'),
  ).toBeInTheDocument();
  const resources = landing.getAllByRole('link');
  expect(resources.indexOf(landing.getByRole('link', { name: 'Email identities' }))).toBeLessThan(
    resources.indexOf(landing.getByRole('link', { name: 'Contacts' })),
  );
  const filter = landing.getByRole('searchbox', { name: 'Find a resource kind' });
  fireEvent.change(filter, { target: { value: 'xyz-no-such-kind' } });
  expect(landing.getByText('No resource kind matches "xyz-no-such-kind".')).toBeInTheDocument();
  expect(landing.queryByRole('link', { name: 'Email identities' })).not.toBeInTheDocument();
  fireEvent.click(landing.getByText('Clear filter'));
  expect(landing.getByRole('link', { name: 'Email identities' })).toHaveAttribute('href', `${route}/email-identities`);
  expectLineOnly();
});

it.each([
  ['ses-v2', 'SES v2', 2, undefined, 'Go to SES', route],
  ['identities', 'Identities', 1, 'ListIdentities', 'Go to Email identities', `${route}/email-identities`],
  ['verified-email-addresses', 'Verified email addresses', 1, 'ListVerifiedEmailAddresses', 'Go to SES', route],
  ['contacts', 'Contacts', 2, 'ListContacts', 'Go to Contact lists', `${route}/contact-lists`],
] as const)(
  'opens the shared %s entry with its operation and onward links',
  async (segment, heading, group, operation, action, href) => {
    const path = `${route}/${segment}`;
    const wrapper = await open(path, heading);
    expect(document.title).toContain(heading);
    expect(crumbs(wrapper)).toEqual(['EmuForge', 'AWS', 'SES', heading]);
    const navigation = wrapper.findSideNavigation();
    expect(navigation?.findActiveLink()?.getElement()).toHaveAttribute('href', path);
    expect(navigation?.findItemByIndex(group)?.findSection()?.findExpandButton().getElement()).toHaveAttribute(
      'aria-expanded',
      'true',
    );

    const content = within(screen.getByRole('region', { name: heading }));
    expect(content.getByRole('link', { name: action })).toHaveAttribute('href', href);
    if (operation === undefined) {
      expect(content.getByRole('link', { name: 'Email identities' })).toHaveAttribute(
        'href',
        `${route}/email-identities`,
      );
      expect(content.getByRole('link', { name: 'Contacts' })).toHaveAccessibleDescription('No screen yet');
    } else {
      expect(content.getByText(operation)).toBeInTheDocument();
      expect(navigation?.findActiveLink()?.getElement()).toHaveAccessibleDescription('No screen yet');
    }
    expectLineOnly();
  },
);
