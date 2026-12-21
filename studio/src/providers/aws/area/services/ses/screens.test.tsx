import { GetEmailIdentityCommand, ListEmailIdentitiesCommand, SESv2Client } from '@aws-sdk/client-sesv2';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { preloadArea } from '../../../../../test/area-preload';
import { connected, FakeEngine, renderApp } from '../../../../../test/home-test-kit';
import { nameIdentity } from '../../components/name-identity';

await preloadArea(() => import('../../index'));

const identities = '/aws/ses/email-identities';
const names = [
  'MiXeD+tag@Example.test',
  'Edge  spaces ',
  ' Leading',
  'München.例.test',
  'literal%2F.test',
  '.',
  '..',
  '*one',
  '**two',
  'line\nfeed',
  'one/two',
];

const get = vi.fn<(command: GetEmailIdentityCommand) => void>();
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
  get.mockReset();
  type ReadCommand = GetEmailIdentityCommand | ListEmailIdentitiesCommand;
  vi.spyOn(SESv2Client.prototype as { send: (command: ReadCommand) => Promise<unknown> }, 'send').mockImplementation(
    (command) => {
      if (command instanceof GetEmailIdentityCommand) {
        get(command);
        return Promise.resolve({ IdentityType: 'DOMAIN' });
      }
      return Promise.resolve({ EmailIdentities: names.map((IdentityName) => ({ IdentityName })) });
    },
  );
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function crumbs(wrapper: ReturnType<typeof createWrapper>) {
  return wrapper
    .findBreadcrumbGroup()
    ?.findBreadcrumbLinks()
    .map((link) => link.getElement().textContent);
}

it('shows the list and linked detail with the area title, crumbs, current list link and reopenable notice', async () => {
  const view = renderApp(identities);
  const wrapper = createWrapper(view.container);
  await screen.findByRole('heading', { level: 1, name: 'Email identities' });
  const navigation = () => wrapper.findSideNavigation()?.findActiveLink()?.getElement();
  expect(document.title).toContain('Email identities');
  expect(crumbs(wrapper)).toEqual(['EmuForge', 'AWS', 'SES', 'Email identities']);
  expect(navigation()).toHaveAttribute('href', identities);
  expect(screen.getByText('Local emulator, not AWS')).toBeInTheDocument();
  const notice = 'These email identities are in your local emulator';
  expect(screen.getByText(notice)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Close the local emulator notice' }));

  const link = await screen.findByRole('link', { name: 'MiXeD+tag@Example.test' });
  fireEvent.click(link);
  await screen.findByRole('heading', { level: 1, name: 'MiXeD+tag@Example.test' });
  expect(document.title).toContain('MiXeD+tag@Example.test');
  expect(crumbs(wrapper)).toEqual(['EmuForge', 'AWS', 'SES', 'Email identities', 'MiXeD+tag@Example.test']);
  expect(navigation()).toHaveAttribute('href', identities);
  expect(screen.getByText('Local emulator, not AWS')).toBeInTheDocument();
  expect(screen.queryByText(notice)).not.toBeInTheDocument();
  const about = screen.getByRole('button', { name: 'About the local emulator' });
  expect(about).toHaveAttribute('aria-expanded', 'false');
  fireEvent.click(about);
  expect(screen.getByText(notice)).toBeInTheDocument();
});

it('routes exact names through distinct single segments to original SDK read names', async () => {
  const { router } = renderApp(identities);
  const prefix = `${identities}/view/`;
  const seen = new Set<string>();

  for (const name of names) {
    const link = await within(await screen.findByRole('table')).findByRole('link', { name: nameIdentity(name) });
    const path = link.getAttribute('href') ?? '';
    expect(path).toMatch(/^\/aws\/ses\/email-identities\/view\/n-[^/]+$/);
    expect(seen.has(path)).toBe(false);
    seen.add(path);
    expect(new URL(path, 'http://127.0.0.1').pathname).toBe(path);
    expect(path.slice(prefix.length)).not.toBe(name);

    fireEvent.click(link);
    await screen.findByRole('heading', { level: 1, name: nameIdentity(name) });
    await waitFor(() => expect(get.mock.lastCall?.[0].input).toEqual({ EmailIdentity: name }));
    await act(() => router.navigate(identities));
  }
  expect(get.mock.calls.map(([command]) => command.input.EmailIdentity)).toEqual(names);
});

it.each(['vname', 'n-v', 'n-name'])(
  'offers a return for invalid identity parameter %s without reading',
  async (param) => {
    renderApp(`${identities}/view/${param}`);
    expect(await screen.findByRole('link', { name: 'Back to email identities' })).toHaveAttribute('href', identities);
    expect(get).not.toHaveBeenCalled();
  },
);
