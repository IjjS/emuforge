import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, waitFor } from '@testing-library/react';
import { StrictMode, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { createMemoryRouter, RouterProvider, useLocation } from 'react-router';
import { vi } from 'vitest';

import { FakeEngine, present } from '../../../../../../test/home-test-kit';
import { AreaRootContext } from '../../../area-root';
import { AreaFlash } from '../../../components/area-flash';
import type { AreaConnection } from '../../../components/emulator-line';
import { PageFlashContext } from '../../../components/page-flash';
import { useAreaFlash } from '../../../components/use-area-flash';

// Shared by the tests of Athena, and no test itself. It renders pages that no registry holds yet in what the area gives
// a page: its flash, the root of its dialogs, one mount per path and target, and the connection. The engine and every AWS API are
// played behind `fetch`.

export type Input = Record<string, unknown>;
export type Answer = (input: Input, signal: AbortSignal) => Response | Promise<Response>;

export const refused = (code: string, message: string, status = 400) =>
  Response.json({ __type: code, message }, { status });

let port = 11_960;

/**
 * The played emulator. IAM and STS are asked by form, and S3's `ListBuckets` by address. Give each operation its
 * answer in `handlers`, and read what was asked in `sent`.
 */
export class FakeAthena {
  readonly port = ++port;
  readonly endpoint = `http://127.0.0.1:${String(this.port)}`;
  readonly engine = new FakeEngine();
  readonly sent: { operation: string; input: Input }[] = [];
  readonly handlers: Record<string, Answer> = {};

  /** Call it in `beforeEach`, with `vi.unstubAllGlobals()` in `afterEach`. */
  install(): this {
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      if (!(input instanceof Request)) return this.engine.fetch(input, init);
      const body = await input.text();
      const target = input.headers.get('x-amz-target')?.split('.').at(-1);
      const form = new URLSearchParams(body);
      const operation = target ?? form.get('Action') ?? 'ListBuckets';
      const call = {
        operation,
        input: target === undefined ? (Object.fromEntries(form) as Input) : (JSON.parse(body) as Input),
      };
      this.sent.push(call);
      return present(this.handlers[operation], `an answer for ${operation}`)(call.input, input.signal);
    });
    return this;
  }

  asks(operation: string): Input[] {
    return this.sent.filter((call) => call.operation === operation).map(({ input }) => input);
  }

  /** Holds the answers of `operation`. The function returned gives one, to the request at that place, from 0. */
  hold(operation: string): (at: number, response: Response) => Promise<void> {
    const waiting: ((response: Response) => void)[] = [];
    this.handlers[operation] = () => new Promise((resolve) => waiting.push(resolve));
    return async (at, response) => {
      const resolve = await waitFor(() => present(waiting[at], `${operation} request ${String(at)}`));
      await act(async () => resolve(response));
    };
  }
}

/** A list answered in pages: the first without a token, then each by the token before it. */
export function paged(member: string, pages: readonly (readonly Input[])[]): Answer {
  return ({ NextToken: token }) => {
    const at = token === undefined ? 0 : Number(String(token).slice(1));
    return Response.json({ [member]: pages[at], ...(at + 1 < pages.length && { NextToken: `t${String(at + 1)}` }) });
  };
}

interface Outside {
  connection: AreaConnection;
  generation: number;
}

/** The page at an address, by its path. */
export type Pages = (at: { pathname: string; connection: AreaConnection }) => ReactNode;

export function renderAthena(athena: FakeAthena, path: string, pages: Pages, { strict = false, reached = true } = {}) {
  const connectionTo = (target: string): AreaConnection => ({
    engineOrigin: athena.endpoint,
    result: { kind: 'connected', checkedAt: 0, emulator: { endpoint: 'https://127.0.0.1:9297', port: 9297 }, target },
  });
  const unreached: AreaConnection = { engineOrigin: undefined, result: undefined };
  let outside: Outside = { connection: reached ? connectionTo('local') : unreached, generation: 0 };
  const listeners = new Set<() => void>();
  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  };

  function Frame() {
    const { connection, generation } = useSyncExternalStore(subscribe, () => outside);
    const { pathname } = useLocation();
    const root = useRef<HTMLDivElement>(null);
    const [seen, setSeen] = useState({ pathname, changes: 0 });
    const now = seen.pathname === pathname ? seen : { pathname, changes: seen.changes + 1 };
    if (now !== seen) setSeen(now);
    const flash = useAreaFlash(pathname, now.changes, true, generation);
    return (
      <div ref={root}>
        <AreaRootContext value={root}>
          <div key={pathname}>
            {flash.shown && <AreaFlash result={flash.shown} onDismiss={flash.dismiss} onAnnounce={flash.announce} />}
            <PageFlashContext value={flash.pageFlash}>
              <div key={generation}>{pages({ pathname, connection })}</div>
            </PageFlashContext>
          </div>
        </AreaRootContext>
      </div>
    );
  }

  const router = createMemoryRouter([{ path: '*', element: <Frame /> }], { initialEntries: [path] });
  const client = new QueryClient();
  const app = (
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  );
  const view = render(strict ? <StrictMode>{app}</StrictMode> : app);
  const set = (next: Outside) =>
    act(async () => {
      outside = next;
      listeners.forEach((listener) => listener());
    });
  return {
    ...view,
    router,
    client,
    /** The address shown, its query included. */
    address: () => `${router.state.location.pathname}${router.state.location.search}`,
    go: (to: string | number) => act(async () => router.navigate(to as string)),
    /** Studio sees another target: the area mounts the page again. */
    switchTarget: (target: string) => set({ connection: connectionTo(target), generation: outside.generation + 1 }),
    /** The connection names a target, with no change of target seen. After `reached: false`, the first one known. */
    name: (target: string) => set({ ...outside, connection: connectionTo(target) }),
  };
}

/** What the area's flash says now, `''` while it shows nothing. */
export function flashText(): string {
  return (createWrapper().findFlashbar()?.findItems() ?? []).map((item) => item.getElement().textContent).join('|');
}

/** The choice field of a form field, by the form field's label. */
export function choiceField(label: string) {
  const field = present(
    createWrapper()
      .findAllFormFields()
      .find((each) => each.findLabel()?.getElement().textContent === label),
    `field ${label}`,
  );
  const select = present(field.findControl()?.findSelect() ?? null, `choices of ${label}`);
  const options = () => select.findDropdown().findOptions();
  return {
    field,
    select,
    shown: () => select.findTrigger().getElement().textContent,
    error: () => field.findError()?.getElement().textContent,
    isLocked: () => select.isDisabled(),
    open: () => act(async () => select.openDropdown()),
    close: () => act(async () => select.closeDropdown()),
    /** Every option's whole text, in order. */
    options: () => options().map((option) => option.getElement().textContent),
    list: () => select.findDropdown().getElement().textContent,
    loadMore: () =>
      act(async () => {
        const buttons = [...select.findDropdown().getElement().querySelectorAll('button')];
        fireEvent.click(
          present(
            buttons.find(({ textContent }) => textContent === 'Load more'),
            'Load more',
          ),
        );
      }),
    retry: () => act(async () => present(select.findErrorRecoveryButton(), 'Retry').click()),
    choose: async (value: string) => {
      await act(async () => select.openDropdown());
      await waitFor(() => present(select.findDropdown().findOptionByValue(value), `option ${value}`));
      await act(async () => select.selectOptionByValue(value));
    },
  };
}
