import Button from '@cloudscape-design/components/button';
import Header from '@cloudscape-design/components/header';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createContext, useContext, useState } from 'react';
import { createMemoryRouter, RouterProvider, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { CheckResult } from '../../../../lib/engine/engine-client';
import AwsArea from '../index';
import type { AreaScreen } from '../screens';
import { MOBILE_BAR_SELECTOR } from './area-flash';
import { AreaModal } from './area-modal';
import type { AreaConnection } from './emulator-line';
import { usePageFlash, type FlashResult } from './page-flash';
import { useShowsResources } from './page-resources';

const registry = vi.hoisted(() => ({ screens: [] as AreaScreen[] }));
vi.mock('../screens', () => ({ SCREENS: registry.screens }));

const SOURCE = '/aws/kinesis/flash-source';
const DESTINATION = '/aws/kinesis/flash-destination';
const RECEIPT = [
  { type: 'success', header: 'Record put', content: 'Shard ID shard-1. Sequence number 2.' },
] satisfies FlashResult;
const DIALOG_ERROR = [{ type: 'error', content: 'Put failed', announcedInDialog: true }] satisfies FlashResult;

function FlashPage({ title }: { title: string }) {
  const flash = usePageFlash();
  useShowsResources('records');
  const [dialogOpen, setDialogOpen] = useState(false);
  const [dialogError, setDialogError] = useState('');
  return (
    <>
      <Header variant="h1">{title}</Header>
      <Button
        onClick={() => {
          setDialogError('');
          setDialogOpen(true);
        }}
      >
        Open put dialog
      </Button>
      <Button onClick={() => flash.show(RECEIPT)}>Put without dialog</Button>
      <Button onClick={() => flash.show([{ type: 'error', content: 'An error' }])}>Show error</Button>
      <Button onClick={() => flash.show([{ type: 'info', content: 'Some information' }])}>Show info</Button>
      <Button onClick={() => flash.show([{ type: 'warning', content: 'A warning' }])}>Show warning</Button>
      <Button
        onClick={() =>
          flash.show([
            { type: 'info', content: 'First item' },
            { type: 'info', content: 'Second item' },
          ])
        }
      >
        Show two items
      </Button>
      <Button onClick={() => flash.handOver(DESTINATION, RECEIPT)}>Put and continue</Button>
      <AreaModal
        visible={dialogOpen}
        header="Put record"
        closeAriaLabel="Close put dialog"
        onDismiss={() => setDialogOpen(false)}
      >
        <div role="alert">{dialogError}</div>
        <Button
          onClick={() => {
            flash.show(RECEIPT);
            setDialogOpen(false);
          }}
        >
          Put
        </Button>
        <Button
          onClick={() => {
            setDialogError(DIALOG_ERROR[0].content);
            flash.show(DIALOG_ERROR);
          }}
        >
          Fail put
        </Button>
        <Button onClick={() => flash.show(RECEIPT)}>Replace result</Button>
      </AreaModal>
    </>
  );
}

function flashScreen(path: string, title: string): AreaScreen {
  return {
    service: '/kinesis',
    paths: [path],
    title,
    crumbs: [{ text: title }],
    navigation: { header: { text: 'Kinesis', href: '/aws/kinesis' }, items: [], activeHref: path },
    Page: () => <FlashPage title={title} />,
  };
}

const ENGINE_ORIGIN = 'http://127.0.0.1:8297';

function connectedTo(target: string, checkedAt = 1): CheckResult {
  return {
    kind: 'connected',
    target,
    checkedAt,
    emulator: { port: 9297, endpoint: 'https://127.0.0.1:9297' },
  };
}

const INITIAL_CONNECTION: AreaConnection = { result: connectedTo('local'), engineOrigin: ENGINE_ORIGIN };
const Connection = createContext({ connection: INITIAL_CONNECTION, generation: 0 });
const noOp = () => undefined;

function StudioFrame() {
  const { pathname } = useLocation();
  const [seen, setSeen] = useState({ pathname, changes: 0 });
  const { connection, generation } = useContext(Connection);
  const routeChanges = seen.changes + Number(seen.pathname !== pathname);
  if (seen.pathname !== pathname) {
    setSeen({ pathname, changes: routeChanges });
  }

  return (
    <>
      <header id="top-bar">Studio</header>
      <AwsArea
        headerSelector="#top-bar"
        routeChanges={routeChanges}
        connection={connection}
        targetGeneration={generation}
        onPageTitle={noOp}
        onContentTarget={noOp}
      />
    </>
  );
}

const BAR_BOTTOM = 48;
const TOOLBAR_BOTTOM = 96;
const ABOVE_VIEW = -250;

function bounds(top: number, bottom = top) {
  return new DOMRect(0, top, 300, bottom - top);
}

function open({ narrow = false } = {}) {
  vi.stubGlobal('innerWidth', narrow ? 390 : 1280);
  vi.stubGlobal('innerHeight', narrow ? 844 : 800);
  vi.stubGlobal('matchMedia', (media: string) => ({
    matches: media === '(prefers-reduced-motion: reduce)' || (narrow && media.startsWith('(max-width:')),
    media,
    addEventListener: noOp,
    removeEventListener: noOp,
  }));

  const router = createMemoryRouter([{ path: '/aws/*', element: <StudioFrame /> }], { initialEntries: [SOURCE] });
  function frame(connection: AreaConnection, generation: number) {
    return (
      <Connection.Provider value={{ connection, generation }}>
        <RouterProvider router={router} />
      </Connection.Provider>
    );
  }
  const view = render(frame(INITIAL_CONNECTION, 0));
  vi.spyOn(screen.getByRole('banner'), 'getBoundingClientRect').mockReturnValue(bounds(0, BAR_BOTTOM));
  const wrapper = createWrapper(view.container);
  if (narrow) {
    const toolbar = wrapper.findAppLayout()?.getElement().querySelector(MOBILE_BAR_SELECTOR);
    expect(toolbar).toContainElement(screen.getByRole('button', { name: 'Open navigation' }));
    vi.spyOn(toolbar as HTMLElement, 'getBoundingClientRect').mockReturnValue(bounds(BAR_BOTTOM, TOOLBAR_BOTTOM));
  }
  return {
    router,
    updateConnection: (result: CheckResult, generation = 0) =>
      view.rerender(frame({ ...INITIAL_CONNECTION, result }, generation)),
    flashbar: () => wrapper.findFlashbar(),
  };
}

type View = ReturnType<typeof open>;

const frames = new Map<number, FrameRequestCallback>();
const scroll = vi.fn(() => document.activeElement);

beforeEach(() => {
  registry.screens.push(flashScreen(SOURCE, 'Source'), flashScreen(DESTINATION, 'Destination'));
  let frameId = 0;
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    frameId += 1;
    frames.set(frameId, callback);
    return frameId;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id));
  vi.stubGlobal('scrollBy', scroll);
  scroll.mockClear();
});

afterEach(() => {
  registry.screens.length = 0;
  frames.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function paint() {
  const scheduled = [...frames.values()];
  frames.clear();
  act(() => {
    for (const callback of scheduled) {
      callback(0);
    }
  });
}

function flashTop(view: View, top: number) {
  const region = view.flashbar()?.getElement().parentElement;
  expect(region).toBeInTheDocument();
  vi.spyOn(region as HTMLElement, 'getBoundingClientRect').mockReturnValue(bounds(top, top + 80));
}

function control(name: string) {
  return screen.getByRole('button', { name });
}

function show(name: string) {
  const button = control(name);
  button.focus();
  fireEvent.click(button);
  return button;
}

async function openDialog(user: ReturnType<typeof userEvent.setup>) {
  const opener = control('Open put dialog');
  await user.click(opener);
  const dialog = await screen.findByRole('dialog', { name: 'Put record' });
  return { dialog, opener };
}

function expectMove(top = ABOVE_VIEW, edge = BAR_BOTTOM) {
  expect(scroll).toHaveBeenCalledTimes(1);
  expect(scroll).toHaveBeenCalledWith(expect.objectContaining({ top: top - edge }));
}

describe("bringing the AWS area's flash into view", () => {
  it('brings a receipt into view after the dialog returns focus on each put', async () => {
    const view = open();
    const user = userEvent.setup();

    for (let put = 0; put < 2; put += 1) {
      const { dialog, opener } = await openDialog(user);
      await user.click(within(dialog).getByRole('button', { name: 'Put' }));
      expect(dialog).not.toBeInTheDocument();
      expect(opener).toHaveFocus();
      expect(view.flashbar()?.findItems()).toHaveLength(1);
      expect(view.flashbar()?.getElement()).toHaveTextContent('Record put');
      expect(view.flashbar()?.getElement()).toHaveTextContent('Shard ID shard-1. Sequence number 2.');

      flashTop(view, ABOVE_VIEW);
      expect(scroll).not.toHaveBeenCalled();
      paint();
      expectMove();
      expect(scroll).toHaveReturnedWith(opener);
      expect(opener).toHaveFocus();
      await user.tab();
      expect(control('Put without dialog')).toHaveFocus();
      scroll.mockClear();
    }
  });

  it('keeps focus on the control that shows a result in place', () => {
    const view = open();
    const action = show('Put without dialog');
    flashTop(view, ABOVE_VIEW);
    paint();

    expectMove();
    expect(scroll).toHaveReturnedWith(action);
    expect(action).toHaveFocus();
  });

  it.each(['error', 'info', 'warning'])('brings an offscreen %s into view', (type) => {
    const view = open();
    show(`Show ${type}`);
    flashTop(view, ABOVE_VIEW);
    paint();

    expectMove();
  });

  it.each([
    { name: 'below the Studio bar', top: BAR_BOTTOM + 12, narrow: false, edge: BAR_BOTTOM, move: false },
    { name: 'under the Studio bar', top: BAR_BOTTOM - 12, narrow: false, edge: BAR_BOTTOM, move: true },
    { name: 'under the mobile toolbar', top: TOOLBAR_BOTTOM - 12, narrow: true, edge: TOOLBAR_BOTTOM, move: true },
    { name: 'below the mobile toolbar', top: TOOLBAR_BOTTOM + 12, narrow: true, edge: TOOLBAR_BOTTOM, move: false },
    { name: 'below the viewport', top: 850, narrow: false, edge: BAR_BOTTOM, move: true },
  ])('moves only if needed when the flash starts $name', ({ top, narrow, edge, move }) => {
    const view = open({ narrow });
    show('Put without dialog');
    flashTop(view, top);
    paint();

    if (move) {
      expectMove(top, edge);
    } else {
      expect(scroll).not.toHaveBeenCalled();
    }
  });

  it('brings the handed-over result into view after the destination takes focus', () => {
    const view = open();
    show('Put and continue');
    const target = screen.getByRole('region', { name: 'Destination' });
    expect(target).toHaveFocus();
    flashTop(view, ABOVE_VIEW);
    paint();

    expectMove();
    expect(scroll).toHaveReturnedWith(target);
  });

  it.each(['Put without dialog', 'About the local emulator'])(
    'brings a target change into view with the proper focus when it started on %s',
    (name) => {
      const view = open();
      const focused = control(name);
      focused.focus();
      view.updateConnection(connectedTo('second'), 1);
      const expectedFocus = name === 'Put without dialog' ? screen.getByRole('region', { name: 'Source' }) : focused;
      expect(expectedFocus).toHaveFocus();
      expect(view.flashbar()?.getElement()).toHaveTextContent('The target is now second');
      flashTop(view, ABOVE_VIEW);
      paint();

      expectMove();
      expect(scroll).toHaveReturnedWith(expectedFocus);
    },
  );

  it.each(['kept', 'replaced', 'dismissed'])(
    'waits for focus to return when the error behind the open dialog is %s',
    async (outcome) => {
      const view = open();
      const user = userEvent.setup();
      const { dialog, opener } = await openDialog(user);
      const fail = within(dialog).getByRole('button', { name: 'Fail put' });
      await user.click(fail);
      flashTop(view, ABOVE_VIEW);
      paint();

      expect(fail).toHaveFocus();
      expect(view.flashbar()?.getElement()).toHaveTextContent('Put failed');
      expect(view.flashbar()?.getElement().querySelector('[role="alert"]')).toBeNull();
      expect(scroll).not.toHaveBeenCalled();

      if (outcome === 'replaced') {
        await user.click(within(dialog).getByRole('button', { name: 'Replace result' }));
        expect(view.flashbar()?.getElement()).toHaveTextContent('Record put');
      } else if (outcome === 'dismissed') {
        const dismiss = view.flashbar()?.findItems()[0]?.findDismissButton()?.getElement();
        expect(dismiss).toBeInTheDocument();
        // The dialog holds keyboard focus. Dispatch dismissal directly to exercise a result removed while it is open.
        fireEvent.click(dismiss as HTMLElement);
        expect(view.flashbar()).toBeNull();
      }
      paint();
      expect(scroll).not.toHaveBeenCalled();

      await user.click(within(dialog).getByRole('button', { name: 'Close put dialog' }));
      expect(dialog).not.toBeInTheDocument();
      expect(opener).toHaveFocus();
      paint();

      if (outcome === 'dismissed') {
        expect(scroll).not.toHaveBeenCalled();
      } else {
        expectMove();
        expect(scroll).toHaveReturnedWith(opener);
      }
    },
  );

  it('does not move for a dismissal when another item stays, a query change, or a connection refresh', async () => {
    const view = open();
    show('Show two items');
    flashTop(view, ABOVE_VIEW);
    paint();
    expectMove();
    scroll.mockClear();

    const dismiss = view.flashbar()?.findItems()[0]?.findDismissButton()?.getElement();
    expect(dismiss).toBeInTheDocument();
    fireEvent.click(dismiss as HTMLElement);
    expect(view.flashbar()?.getElement()).toHaveTextContent('Second item');
    expect(view.flashbar()?.getElement()).not.toHaveTextContent('First item');
    paint();
    expect(scroll).not.toHaveBeenCalled();

    await act(() => view.router.navigate(`${SOURCE}?updated=1`));
    paint();
    expect(scroll).not.toHaveBeenCalled();

    view.updateConnection(connectedTo('local', 2));
    paint();
    expect(scroll).not.toHaveBeenCalled();
  });

  it('announces a brought-into-view success once in the status region', () => {
    const view = open();
    show('Put without dialog');
    flashTop(view, ABOVE_VIEW);
    const status = screen.getByRole('status');
    const spoken = status.firstElementChild;
    paint();

    expectMove();
    expect(status).toHaveTextContent('Success Record put Shard ID shard-1. Sequence number 2.');
    expect(status.firstElementChild).toBe(spoken);
    const speaking = [...document.querySelectorAll('[role="status"], [role="alert"], [aria-live]')].filter((region) =>
      region.textContent.includes('Shard ID shard-1'),
    );
    expect(speaking).toEqual([status]);
  });

  it('keeps an error brought into view as an alert without adding it to the status region', () => {
    const view = open();
    show('Show error');
    flashTop(view, ABOVE_VIEW);
    paint();

    expectMove();
    expect(view.flashbar()?.getElement()).toContainElement(screen.getByRole('alert'));
    expect(screen.getByRole('alert')).toHaveTextContent('An error');
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
  });

  it('keeps the flash dismiss control between the notice and the page controls in tab order', () => {
    const view = open();
    show('Put without dialog');
    flashTop(view, ABOVE_VIEW);
    paint();

    const close = control('Close the local emulator notice');
    const dismiss = control('Dismiss');
    const opener = control('Open put dialog');
    // These controls participate in the browser's natural tab order, which follows their document order.
    for (const stop of [close, dismiss, opener]) {
      expect(stop).toBeVisible();
      expect(stop).toBeEnabled();
      expect(stop.tabIndex).toBe(0);
    }
    expect(close.compareDocumentPosition(dismiss)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(dismiss.compareDocumentPosition(opener)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it('moves without animation with reduced motion enabled', () => {
    const view = open();
    show('Put without dialog');
    flashTop(view, ABOVE_VIEW);
    paint();

    expect(window.matchMedia('(prefers-reduced-motion: reduce)').matches).toBe(true);
    expect(scroll).toHaveBeenCalledExactlyOnceWith({ top: ABOVE_VIEW - BAR_BOTTOM, behavior: 'instant' });
  });
});
