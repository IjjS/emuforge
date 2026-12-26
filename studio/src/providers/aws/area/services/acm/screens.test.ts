import { ACMClient } from '@aws-sdk/client-acm';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { preloadArea } from '../../../../../test/area-preload';
import { connectedTo, FakeEngine, present, renderApp } from '../../../../../test/home-test-kit';
import { patternParams } from '../../screen-paths';
import { registryFaults } from '../../screens';
import {
  ACM_PATH,
  ACME_BINDING_PATH,
  ACME_BINDINGS_PATH,
  ACME_ENDPOINT_PATH,
  ACME_ENDPOINTS_PATH,
  ACME_VALIDATION_PATH,
  ACME_VALIDATIONS_PATH,
  acmeBindingPath,
  acmeEndpointPath,
  acmeValidationPath,
  CERTIFICATE_PATH,
  certificatePath,
  CERTIFICATES_PATH,
  CREATE_ACME_BINDING_PATH,
  CREATE_ACME_ENDPOINT_PATH,
  CREATE_ACME_VALIDATION_PATH,
  IMPORT_CERTIFICATE_PATH,
  reimportCertificatePath,
  REQUEST_CERTIFICATE_PATH,
} from './paths';
import { SCREENS } from './screens';
import service from './service.json';

await preloadArea(() => import('../../index'));

const INTRODUCTION = 'Request or import certificates, inspect their validation status and manage ACME endpoints.';
const FIRST = 'arn:aws:acm:us-east-1:000000000000:certificate/one/%2F two';
const SECOND = 'arn:aws:acm:us-east-1:000000000000:certificate/second';

const send = vi.fn<(operation: string, input: unknown) => Promise<unknown>>();

beforeEach(() => {
  vi.stubGlobal('matchMedia', (media: string) => ({
    media,
    matches: false,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  const engine = new FakeEngine();
  engine.healthAnswers = [connectedTo('local')];
  vi.stubGlobal('fetch', engine.fetch);
  send.mockReset().mockRejectedValue(new Error('Unexpected request'));
  vi.spyOn(
    ACMClient.prototype as unknown as { send: (command: { input: unknown }) => Promise<unknown> },
    'send',
  ).mockImplementation((command) => send(command.constructor.name.replace(/Command$/, ''), command.input));
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function crumbs() {
  return present(createWrapper().findBreadcrumbGroup(), 'breadcrumbs')
    .findBreadcrumbLinks()
    .map((crumb) => crumb.getElement().textContent);
}

/** The side navigation's entry of that path, found by its address. */
function navigationLink(path: string) {
  const link = present(createWrapper().findSideNavigation(), 'side navigation').findLinkByHref(path);
  return present(link, `navigation entry ${path}`).getElement();
}

function expectActiveEntry(name: string) {
  const active = present(createWrapper().findSideNavigation()?.findActiveLink(), 'active entry').getElement();
  expect(active).toHaveAccessibleName(name);
  expect(active).toHaveAttribute('aria-current', 'page');
}

const noticeHeading = () => createWrapper().findAlert()?.findHeader()?.getElement();

/** Wait for the page of that heading, found as the header of its Cloudscape layout. */
async function findPageTitle(name: string) {
  const header = () => createWrapper().findContentLayout()?.findHeader()?.findHeader();
  await waitFor(() => expect(header()?.findHeadingText().getElement().textContent).toBe(name));
  expect(header()?.find('h1')?.getElement()).toHaveTextContent(name);
}

it('registers its screens under the service', () => {
  expect(service).toEqual({ label: 'Certificate Manager', crumb: 'ACM' });
  expect(registryFaults([{ folder: 'acm', screens: SCREENS }], () => true)).toEqual([]);
});

it('opens the landing page with its introduction and links, reading nothing', async () => {
  renderApp('/aws');
  const services = await screen.findByRole('list', { name: 'Services' });
  fireEvent.click(within(services).getByRole('link', { name: 'Certificate Manager' }));
  await findPageTitle('Certificate Manager');
  expect(createWrapper().findContentLayout()?.findContent().getElement()).toHaveTextContent(INTRODUCTION);
  expect(crumbs()).toEqual(['EmuForge', 'AWS', 'ACM']);
  const service = present(createWrapper().findSideNavigation()?.findHeaderLink(), 'navigation header').getElement();
  expect(service).toHaveAccessibleName('ACM');
  expect(service).toHaveAttribute('href', ACM_PATH);
  for (const [name, path] of [
    ['Certificates', CERTIFICATES_PATH],
    ['ACME endpoints', ACME_ENDPOINTS_PATH],
    ['ACME domain validations', ACME_VALIDATIONS_PATH],
  ] as const) {
    const entry = navigationLink(path);
    expect(entry).toHaveAccessibleName(name);
    expect(entry).not.toHaveAccessibleDescription('No screen yet');
    const links = screen.getAllByRole('link', { name });
    expect(links.length).toBeGreaterThan(1);
    for (const link of links) expect(link).toHaveAttribute('href', path);
  }
  expect(createWrapper().findAlert()).toBeNull();
  expect(send).not.toHaveBeenCalled();
});

it('follows certificates of the same name by their encoded ARNs to the exact request target', async () => {
  send.mockImplementation((operation) =>
    operation === 'ListCertificates'
      ? Promise.resolve({
          CertificateSummaryList: [FIRST, SECOND].map((CertificateArn) => ({
            CertificateArn,
            DomainName: 'same.example.test',
          })),
        })
      : new Promise(() => undefined),
  );
  const { router } = renderApp(ACM_PATH);
  fireEvent.click(navigationLink(CERTIFICATES_PATH));
  await waitFor(() => expect(noticeHeading()).toHaveTextContent(/^These certificates are in your local emulator$/));
  expect(crumbs()).toEqual(['EmuForge', 'AWS', 'ACM', 'Certificates']);

  for (const [row, arn, id] of [
    [1, FIRST, 'one/%2F two'],
    [2, SECOND, 'second'],
  ] as const) {
    const link = await waitFor(() =>
      present(createWrapper().findTable()?.findBodyCell(row, 2)?.findLink(), `link of ${id}`).getElement(),
    );
    expect(link).toHaveAccessibleName(id);
    fireEvent.click(link);
    await findPageTitle(id);
    const { pathname } = router.state.location;
    expect(pathname).toBe(certificatePath(arn));
    expect(pathname.slice(CERTIFICATES_PATH.length + 1)).not.toContain('/');
    expect(patternParams(CERTIFICATE_PATH, pathname)).toEqual({ arn });
    await waitFor(() => expect(send).toHaveBeenCalledWith('DescribeCertificate', { CertificateArn: arn }));
    expect(crumbs()).toEqual(['EmuForge', 'AWS', 'ACM', 'Certificates', id]);
    expect(document.title).toContain(id);
    expectActiveEntry('Certificates');
    expect(noticeHeading()).toHaveTextContent(/^These certificates are in your local emulator$/);
    await act(() => router.navigate(CERTIFICATES_PATH));
  }
});

it('leads from the list to the request and import pages, each under the Certificates entry', async () => {
  send.mockResolvedValue({ CertificateSummaryList: [] });
  const { router } = renderApp(CERTIFICATES_PATH);
  const headerLink = (path: string) =>
    createWrapper().findTable()?.findHeaderSlot()?.findHeader()?.findActions()?.find(`a[href="${path}"]`);
  for (const [name, path] of [
    ['Request certificate', REQUEST_CERTIFICATE_PATH],
    ['Import certificate', IMPORT_CERTIFICATE_PATH],
  ] as const) {
    const link = await waitFor(() => present(headerLink(path), `header link ${path}`).getElement());
    expect(link).toHaveAccessibleName(name);
    fireEvent.click(link);
    await findPageTitle(name);
    expect(router.state.location.pathname).toBe(path);
    expect(crumbs()).toEqual(['EmuForge', 'AWS', 'ACM', 'Certificates', name]);
    expectActiveEntry('Certificates');
    expect(noticeHeading()).toHaveTextContent('These certificates are in your local emulator');
    await act(() => router.navigate(CERTIFICATES_PATH));
  }
});

it('opens the reimport page of the exact certificate, with a way back to it', async () => {
  send.mockReturnValue(new Promise(() => undefined));
  renderApp(reimportCertificatePath(FIRST));
  await findPageTitle('Reimport certificate');
  await waitFor(() => expect(send).toHaveBeenCalledWith('DescribeCertificate', { CertificateArn: FIRST }));
  expect(crumbs()).toEqual(['EmuForge', 'AWS', 'ACM', 'Certificates', 'one/%2F two', 'Reimport certificate']);
  const back = present(createWrapper().findBreadcrumbGroup(), 'breadcrumbs').findBreadcrumbLink(5);
  expect(back?.getElement()).toHaveAttribute('href', certificatePath(FIRST));
});

it('leads from the ACME endpoints entry to the create page and to each exact endpoint', async () => {
  const [first, second] = ['one/%2F two', 'second'].map(
    (id) => [`arn:aws:acm:us-east-1:000000000000:acme-endpoint/${id}`, id] as const,
  ) as [readonly [string, string], readonly [string, string]];
  send.mockImplementation((operation) =>
    operation === 'ListAcmeEndpoints'
      ? Promise.resolve({ AcmeEndpoints: [first, second].map(([AcmeEndpointArn]) => ({ AcmeEndpointArn })) })
      : new Promise(() => undefined),
  );
  const { router } = renderApp(ACM_PATH);
  const entry = navigationLink(ACME_ENDPOINTS_PATH);
  expect(entry).toHaveAccessibleName('ACME endpoints');
  fireEvent.click(entry);
  await waitFor(() => expect(noticeHeading()).toHaveTextContent(/^These ACME endpoints are in your local emulator$/));
  expect(crumbs()).toEqual(['EmuForge', 'AWS', 'ACM', 'ACME endpoints']);

  const table = () => createWrapper().findTable();
  const createLink = () => table()?.findHeaderSlot()?.findHeader()?.findActions()?.findButton('a');
  const rowLink = (row: number) => () => table()?.findBodyCell(row, 1)?.findLink();
  for (const [find, link, heading, path] of [
    [createLink, 'Create ACME endpoint', 'Create ACME endpoint', CREATE_ACME_ENDPOINT_PATH],
    [rowLink(1), first[0], first[1], acmeEndpointPath(first[0])],
    [rowLink(2), second[0], second[1], acmeEndpointPath(second[0])],
  ] as const) {
    const shown = await waitFor(() => present(find(), `link ${link}`).getElement());
    expect(shown).toHaveAccessibleName(link);
    fireEvent.click(shown);
    await findPageTitle(heading);
    expect(router.state.location.pathname).toBe(path);
    expect(crumbs()).toEqual(['EmuForge', 'AWS', 'ACM', 'ACME endpoints', heading]);
    expectActiveEntry('ACME endpoints');
    expect(navigationLink(CERTIFICATES_PATH)).not.toHaveAttribute('aria-current');
    expect(noticeHeading()).toHaveTextContent(/^These ACME endpoints are in your local emulator$/);
    if (link !== heading) {
      expect(patternParams(ACME_ENDPOINT_PATH, path)).toEqual({ arn: link });
      await waitFor(() => expect(send).toHaveBeenCalledWith('DescribeAcmeEndpoint', { AcmeEndpointArn: link }));
    }
    await act(() => router.navigate(ACME_ENDPOINTS_PATH));
  }
});

it('leads from the ACME domain validations entry to the create page and to each exact validation', async () => {
  const endpoint = 'arn:aws:acm:us-east-1:000000000000:acme-endpoint/one/%2F two';
  const [first, second] = ['one/%2F two', 'second'].map(
    (id) => [`${endpoint}/acme-domain-validation/${id}`, id] as const,
  ) as [readonly [string, string], readonly [string, string]];
  send.mockImplementation((operation) => {
    if (operation === 'ListAcmeEndpoints') {
      return Promise.resolve({ AcmeEndpoints: [{ AcmeEndpointArn: endpoint }] });
    }
    return operation === 'ListAcmeDomainValidations'
      ? Promise.resolve({
          AcmeDomainValidations: [first, second].map(([AcmeDomainValidationArn]) => ({ AcmeDomainValidationArn })),
        })
      : new Promise(() => undefined);
  });
  const { router } = renderApp(ACM_PATH);
  const entry = navigationLink(ACME_VALIDATIONS_PATH);
  expect(entry).toHaveAccessibleName('ACME domain validations');
  fireEvent.click(entry);
  await findPageTitle('ACME domain validations');
  const layout = () => createWrapper().findContentLayout();
  expect(layout()?.findContent().getElement()).toHaveTextContent('Choose an endpoint first.');
  expect(send).not.toHaveBeenCalled();

  const createLink = () => layout()?.findHeader()?.findHeader()?.findActions()?.findButton('a');
  const rowLink = (row: number) => () => createWrapper().findTable()?.findBodyCell(row, 1)?.findLink();
  for (const [find, heading, path] of [
    [createLink, 'Create domain validation', CREATE_ACME_VALIDATION_PATH],
    [rowLink(1), first[1], acmeValidationPath(first[0])],
    [rowLink(2), second[1], acmeValidationPath(second[0])],
  ] as const) {
    await act(() => router.navigate(`${ACME_VALIDATIONS_PATH}?endpoint=${encodeURIComponent(endpoint)}`));
    const link = await waitFor(() => present(find(), `link ${heading}`).getElement());
    expect(link).toHaveAccessibleName(heading);
    fireEvent.click(link);
    await findPageTitle(heading);
    expect(router.state.location.pathname).toBe(path);
    expect(crumbs()).toEqual(['EmuForge', 'AWS', 'ACM', 'ACME domain validations', heading]);
    expectActiveEntry('ACME domain validations');
    if (path === CREATE_ACME_VALIDATION_PATH) continue;
    const { arn } = patternParams(ACME_VALIDATION_PATH, path) ?? {};
    expect([first[0], second[0]]).toContain(arn);
    await waitFor(() =>
      expect(send).toHaveBeenCalledWith('DescribeAcmeDomainValidation', { AcmeDomainValidationArn: arn }),
    );
  }
});

it('leads from the ACME external account bindings entry to the create page and to each exact binding', async () => {
  const endpoint = 'arn:aws:acm:us-east-1:000000000000:acme-endpoint/one/%2F two';
  const [first, second] = ['one/%2F two', 'second'].map(
    (id) => [`${endpoint}/acme-external-account-binding/${id}`, id] as const,
  ) as [readonly [string, string], readonly [string, string]];
  send.mockImplementation((operation) => {
    if (operation === 'ListAcmeEndpoints') {
      return Promise.resolve({ AcmeEndpoints: [{ AcmeEndpointArn: endpoint }] });
    }
    return operation === 'ListAcmeExternalAccountBindings'
      ? Promise.resolve({
          ExternalAccountBindings: [first, second].map(([AcmeExternalAccountBindingArn]) => ({
            AcmeExternalAccountBindingArn,
          })),
        })
      : new Promise(() => undefined);
  });
  const { router } = renderApp(ACM_PATH);
  const entry = navigationLink(ACME_BINDINGS_PATH);
  expect(entry).toHaveAccessibleName('ACME external account bindings');
  fireEvent.click(entry);
  await findPageTitle('ACME external account bindings');
  const layout = () => createWrapper().findContentLayout();
  expect(layout()?.findContent().getElement()).toHaveTextContent('Choose an endpoint first.');
  expect(send).not.toHaveBeenCalled();

  const createLink = () => layout()?.findHeader()?.findHeader()?.findActions()?.findButton('a');
  const rowLink = (row: number) => () => createWrapper().findTable()?.findBodyCell(row, 1)?.findLink();
  for (const [find, heading, path] of [
    [createLink, 'Create external account binding', CREATE_ACME_BINDING_PATH],
    [rowLink(1), first[1], acmeBindingPath(first[0])],
    [rowLink(2), second[1], acmeBindingPath(second[0])],
  ] as const) {
    await act(() => router.navigate(`${ACME_BINDINGS_PATH}?endpoint=${encodeURIComponent(endpoint)}`));
    const link = await waitFor(() => present(find(), `link ${heading}`).getElement());
    expect(link).toHaveAccessibleName(heading);
    fireEvent.click(link);
    await findPageTitle(heading);
    expect(router.state.location.pathname).toBe(path);
    expect(crumbs()).toEqual(['EmuForge', 'AWS', 'ACM', 'ACME external account bindings', heading]);
    expectActiveEntry('ACME external account bindings');
    if (path === CREATE_ACME_BINDING_PATH) continue;
    const { arn } = patternParams(ACME_BINDING_PATH, path) ?? {};
    expect([first[0], second[0]]).toContain(arn);
    await waitFor(() =>
      expect(send).toHaveBeenCalledWith('DescribeAcmeExternalAccountBinding', { AcmeExternalAccountBindingArn: arn }),
    );
  }
});
