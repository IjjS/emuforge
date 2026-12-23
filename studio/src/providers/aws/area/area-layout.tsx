import AppLayout, { type AppLayoutProps } from '@cloudscape-design/components/app-layout';
import BreadcrumbGroup, { type BreadcrumbGroupProps } from '@cloudscape-design/components/breadcrumb-group';
import { I18nProvider } from '@cloudscape-design/components/i18n';
import englishMessages from '@cloudscape-design/components/i18n/messages/all.en';
import SideNavigation, { type SideNavigationProps } from '@cloudscape-design/components/side-navigation';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { useLocation } from 'react-router';

import { AWS_NAME, AWS_PATH, AWS_SHORT_NAME, servicePath } from '../identity';
import { SERVICES } from '../services';
import { areaPage, areaPageTitle, type AreaPage } from './area-page';
import { AreaRootContext, holdsModal } from './area-root';
import { AREA_ROOT_CLASS } from './styles/root-class';
import { useColourMode } from './colour-mode';
import { AreaFlash, FlashAnnouncer } from './components/area-flash';
import { ContentTarget } from './components/content-target';
import { targetOf } from '../../../lib/engine/engine-client';
import type { AreaConnection } from './components/emulator-line';
import { EmulatorLineAndNotice } from './components/local-notice';
import { nameIdentity } from './components/name-identity';
import { HandOverNoteContext, PageFlashContext } from './components/page-flash';
import { PageHelpContext } from './components/page-help';
import { PageResourcesContext, PageTitleContext, type PageResources } from './components/page-resources';
import { screenCrumbs } from './screen-paths';
import { useAreaFlash } from './components/use-area-flash';
import { useFollow } from './components/use-follow';
import { TargetChangeFlashContext } from './components/target-change-flash';
import { useTargetChange } from './components/use-target-change';
import { EntryPage } from './pages/entry-page';
import { IndexPage } from './pages/index-page';
import { LandingPage } from './pages/landing-page';
import { NoScreenPage } from './pages/no-screen-page';
import { NotFoundPage } from './pages/not-found-page';

/** What Studio hands the area (Studio's `ProviderAreaProps`; the area imports nothing of Studio's own). */
export interface AreaLayoutProps {
  /** A CSS selector of Studio's top bar, above the area. */
  headerSelector: string;
  /** Called with the title of the page shown, its `h1`, whenever it changes. */
  onPageTitle: (title: string) => void;
  /** Called with a function that focuses the content target of the page shown, and with `null` once it is gone. */
  onContentTarget: (focus: (() => void) | null) => void;
  /** Route changes since the document loaded: `0` on a first load, one more on each change of path. */
  routeChanges: number;
  /** The engine's connection status, as Studio's frame last read it; the area never asks for it itself. */
  connection: AreaConnection;
  /**
   * Changes of target the document has seen (issue 486, R3): `0` until the first, one more on each; absent means `0`.
   * On a change the routed page alone is mounted again and the flash says which target it was read from.
   */
  targetGeneration?: number | undefined;
  /**
   * Called with `true` once a dialog of the area opens and with `false` once none is open, so Studio draws an open
   * dialog above its bar; absent, the area tells no one.
   */
  onModal?: ((open: boolean) => void) | undefined;
}

/** The area's own navigation, on every page that is not a screen with its own (requirement R5.1). */
const NAVIGATION_ITEMS: SideNavigationProps.Item[] = [
  {
    type: 'section',
    text: 'Services',
    items: SERVICES.map((service) => ({ type: 'link', text: service.label, href: servicePath(service) })),
  },
];

/**
 * The layout's labels. The help panel's toggle stays while the panel is open and then closes it, so it is named for
 * what it does next (requirement R5.6): "Open help panel" while the panel is closed, "Close help panel" while it is open.
 */
const APP_LAYOUT_LABELS = {
  navigation: 'Navigation',
  navigationClose: 'Close navigation',
  navigationToggle: 'Open navigation',
  tools: 'Help panel',
  toolsClose: 'Close help panel',
  toolsToggle: 'Open help panel',
};

const APP_LAYOUT_LABELS_HELP_OPEN = { ...APP_LAYOUT_LABELS, toolsToggle: 'Close help panel' };

/** Cloudscape's own English text, for the built-in strings of the components the area renders. */
const CLOUDSCAPE_MESSAGES = [englishMessages];

/** The first crumbs of every page (requirement R3): EmuForge's Home, then the area's index. */
const AREA_CRUMBS: BreadcrumbGroupProps.Item[] = [
  { text: 'EmuForge', href: '/' },
  { text: AWS_SHORT_NAME, href: AWS_PATH },
];

/**
 * `EmuForge > AWS > <service's crumb> > …`; the last crumb is the current page, which Cloudscape shows as no link,
 * whatever address a screen gave it (issue 386, R4.6).
 */
function breadcrumbs(
  page: AreaPage,
  pathname: string,
  query: URLSearchParams,
  loadedTitle: string | undefined,
): BreadcrumbGroupProps.Item[] {
  switch (page.kind) {
    case 'index':
      return AREA_CRUMBS;
    case 'screen': {
      // The screen's crumbs in order, each but the last to the address it gives; the last always the current page.
      const crumbs = screenCrumbs(page.screen, page.params, query);
      return [
        ...AREA_CRUMBS,
        { text: page.service.crumb, href: servicePath(page.service) },
        ...crumbs.map(({ text, href }, index) => ({
          text: index === crumbs.length - 1 ? (loadedTitle ?? text) : text,
          href: index === crumbs.length - 1 ? pathname : (href ?? pathname),
        })),
      ];
    }
    case 'entry':
      return [
        ...AREA_CRUMBS,
        { text: page.service.crumb, href: servicePath(page.service) },
        { text: page.label, href: pathname },
      ];
    case 'landing':
      return [...AREA_CRUMBS, { text: page.service.crumb, href: servicePath(page.service) }];
    case 'part': {
      // Issue 57, R4.3: the crumbs of the screen above the path, every one a link (the last to the address the
      // screen is above at), then "No screen yet", the current page.
      const above = page.above;
      const crumbs = above === undefined ? [] : screenCrumbs(above.screen, above.params);
      return [
        ...AREA_CRUMBS,
        { text: page.service.crumb, href: servicePath(page.service) },
        ...crumbs.map(({ text, href }, index) => ({
          text,
          href: index === crumbs.length - 1 ? (above?.address ?? pathname) : (href ?? pathname),
        })),
        { text: areaPageTitle(page), href: pathname },
      ];
    }
    case 'not-found':
      return [...AREA_CRUMBS, { text: areaPageTitle(page), href: pathname }];
  }
}

/**
 * The side navigation: a screen's own (R5.1); below a service that has screens, the one the page chose (issue 57,
 * R4.4), its landing page's included (issue 699, R2.5); else the area's header and services with no current link.
 */
function navigation(page: AreaPage): SideNavigationProps {
  if (page.kind === 'screen' || page.kind === 'part' || page.kind === 'entry' || page.kind === 'landing') {
    return page.navigation;
  }
  return {
    header: { text: AWS_NAME, href: AWS_PATH },
    items: NAVIGATION_ITEMS,
    activeHref: '',
  };
}

function PageContent({ page, pathname, connection }: { page: AreaPage; pathname: string; connection: AreaConnection }) {
  switch (page.kind) {
    case 'index':
      return <IndexPage />;
    case 'screen':
      return <page.screen.Page connection={connection} params={page.params} />;
    case 'entry':
      return <EntryPage page={page} />;
    case 'landing':
      return <LandingPage page={page} />;
    case 'part':
      return (
        <NoScreenPage
          service={page.service}
          part={{
            path: pathname,
            first: page.first === undefined ? undefined : { title: page.first.title, href: page.first.address },
          }}
        />
      );
    case 'not-found':
      return <NotFoundPage />;
  }
}

/**
 * Tells `onModal` whether a dialog of the area is open: whether the area's root holds a container its modal root made
 * (`area-modal.tsx`), read again on each change of the root's children. Told only when it changes; `false` once the
 * area is gone, so Studio's frame is never left as it is under a dialog.
 */
function useModalReport(root: RefObject<HTMLDivElement | null>, onModal: ((open: boolean) => void) | undefined): void {
  useEffect(() => {
    const element = root.current;
    if (onModal === undefined || element === null) {
      return;
    }
    let open = false;
    const read = () => {
      const now = holdsModal(element);
      if (now !== open) {
        open = now;
        onModal(now);
      }
    };
    read();
    const observer = new MutationObserver(read);
    observer.observe(element, { childList: true });
    return () => {
      observer.disconnect();
      if (open) {
        onModal(false);
      }
    };
  }, [root, onModal]);
}

/**
 * The AWS area, at `/aws` and below, as the AWS console: an `AppLayout` with the side navigation of the services
 * and breadcrumbs from EmuForge. A `console` screen (`screens.ts`) brings its own title, crumbs and side navigation,
 * and its help, which the layout's tools region shows as the help panel; a page that gives no help has no panel and
 * no toggle for one (requirement R5 of issue 56). Its root element carries Cloudscape's mode and scopes Cloudscape's
 * base. It names its content target to Studio and moves focus to it after a route change. The content target holds
 * the emulator line, the local-emulator notice when the page names its resources, then the page (requirement R4.8),
 * so what is read first after a move is that this is a local emulator and not AWS. A page names its resources with
 * `useShowsResources` (R5); the area's own pages name none and carry neither the notice nor the (i) control. After
 * the notice and before the page, the area's flash shows the result of an action a screen's page gives it with
 * `usePageFlash`, or hands to the page it leads to; with no result it renders nothing (issue 386, R5).
 *
 * The area is English in every language of Studio (issue #17, R7): its root says so with `lang="en"`, and Cloudscape's
 * locale is `en` for everything it renders, whatever the document's `lang` and the browser's languages, so a date, a
 * number or a component's built-in text comes out in English.
 */
export function AreaLayout({
  headerSelector,
  onPageTitle,
  onContentTarget,
  routeChanges,
  connection,
  targetGeneration = 0,
  onModal,
}: AreaLayoutProps) {
  const { pathname, search } = useLocation();
  // The address's query, which a screen's crumbs and title may read (a folder's `?prefix=` of S3's objects).
  const query = useMemo(() => new URLSearchParams(search), [search]);
  const handleFollow = useFollow();
  const root = useRef<HTMLDivElement>(null);
  useColourMode(root);
  useModalReport(root, onModal);

  const page = useMemo(() => areaPage(pathname), [pathname]);
  // A resource name belongs to this route and connection, including when the user returns to the same path.
  const titleVisit = useMemo(
    () => ({ pathname, search, routeChanges, targetGeneration, endpoint: connection.engineOrigin }),
    [pathname, search, routeChanges, targetGeneration, connection.engineOrigin],
  );
  const [pageTitle, setPageTitle] = useState<{ visit: typeof titleVisit; text: string }>();
  const reportPageTitle = useCallback(
    (text: string | undefined) => {
      setPageTitle((current) => {
        if (text !== undefined) return { visit: titleVisit, text };
        return current?.visit === titleVisit ? undefined : current;
      });
    },
    [titleVisit],
  );
  const loadedTitle = pageTitle?.visit === titleVisit ? pageTitle.text : undefined;
  const title = nameIdentity(loadedTitle ?? areaPageTitle(page, query));
  useEffect(() => {
    onPageTitle(title);
  }, [onPageTitle, title]);

  // The page's content target: named to Studio for "Skip to content", focused after a route change once the page
  // has rendered (on the area's first render too, when a route change opened it), never on a first load.
  const target = useRef<HTMLElement>(null);
  const focusTarget = useCallback(() => {
    target.current?.focus();
  }, []);
  useEffect(() => {
    onContentTarget(focusTarget);
    return () => {
      onContentTarget(null);
    };
  }, [onContentTarget, focusTarget]);
  useEffect(() => {
    if (routeChanges > 0) {
      focusTarget();
    }
  }, [routeChanges, focusTarget]);
  // A change of the query alone (a folder's `?prefix=` of S3's objects) is a move too: the element followed is gone,
  // so focus goes to the content target as on a change of path. A page that placed focus itself keeps it.
  const shownQuery = useRef({ pathname, search });
  useEffect(() => {
    const before = shownQuery.current;
    shownQuery.current = { pathname, search };
    if (before.pathname !== pathname || before.search === search) {
      return;
    }
    const active = document.activeElement;
    if (active === null || active === document.body || !active.isConnected) {
      focusTarget();
    }
  }, [pathname, search, focusTarget]);

  // What the page shows of the emulator, as it names it; the notice's open state outlives the page (R5.3).
  const [resources, setResources] = useState<PageResources | null>(null);

  // The result a screen's page shows of an action, or hands to the page it leads to (issue 386, R5).
  const flash = useAreaFlash(pathname, routeChanges, page.kind === 'screen', targetGeneration);

  // A change of target (issue 486, R3): the page below the line, the notice and the flash is mounted again under the
  // new generation, so it reads its data afresh and keeps nothing of the earlier target; focus that went with it moves
  // to the content target, and the flash says what happened. No route changed, so nothing else moves focus.
  const pageBox = useRef<HTMLDivElement>(null);
  useTargetChange({
    generation: targetGeneration,
    target: connection.result === undefined ? undefined : targetOf(connection.result),
    page: pageBox,
    focusTarget,
    show: flash.pageFlash.show,
  });

  // The help panel of a screen that gives help (issue 56, R5.6): open for the visit it was opened on, so a route
  // change closes it. Opened by the screen ("Info"), it takes focus and gives it back to the opener when closed;
  // opened by its toggle, Cloudscape moves focus to it and back to the toggle.
  const Help = page.kind === 'screen' ? page.screen.help : undefined;
  const hasHelp = Help !== undefined;
  const layout = useRef<AppLayoutProps.Ref>(null);
  const opener = useRef<HTMLElement | null>(null);
  const [help, setHelp] = useState({ visit: routeChanges, open: false, asked: 0 });
  const helpOpen = hasHelp && help.open && help.visit === routeChanges;
  const openHelp = useCallback(
    (from?: HTMLElement | null) => {
      if (!hasHelp) {
        return;
      }
      const active = document.activeElement;
      opener.current = from ?? (active instanceof HTMLElement && active !== document.body ? active : null);
      setHelp((current) => ({ visit: routeChanges, open: true, asked: current.asked + 1 }));
    },
    [hasHelp, routeChanges],
  );
  const handleToolsChange = useCallback(
    ({ detail }: { detail: AppLayoutProps.ChangeDetail }) => {
      const open = detail.open;
      if (open) {
        opener.current = null;
      }
      setHelp((current) => ({ ...current, visit: routeChanges, open }));
    },
    [routeChanges],
  );
  useEffect(() => {
    if (help.asked > 0) {
      layout.current?.focusToolsClose();
    }
  }, [help.asked]);
  useEffect(() => {
    if (!helpOpen && opener.current !== null) {
      if (opener.current.isConnected) {
        opener.current.focus();
      }
      opener.current = null;
    }
  }, [helpOpen]);

  return (
    <div ref={root} className={AREA_ROOT_CLASS} lang="en">
      <I18nProvider locale="en" messages={CLOUDSCAPE_MESSAGES}>
        <AreaRootContext value={root}>
          <AppLayout
            ref={layout}
            headerSelector={headerSelector}
            tools={Help === undefined ? undefined : <Help />}
            toolsHide={Help === undefined}
            toolsOpen={helpOpen}
            onToolsChange={handleToolsChange}
            ariaLabels={helpOpen ? APP_LAYOUT_LABELS_HELP_OPEN : APP_LAYOUT_LABELS}
            breadcrumbs={
              <BreadcrumbGroup
                items={breadcrumbs(page, pathname, query, loadedTitle).map((crumb) => ({
                  ...crumb,
                  text: nameIdentity(crumb.text),
                }))}
                ariaLabel="Breadcrumbs"
                onFollow={handleFollow}
              />
            }
            navigation={<SideNavigation {...navigation(page)} onFollow={handleFollow} />}
            content={
              <>
                {/* The flash's announcer outlives the path, so a result handed over is heard on the page it leads to. */}
                <FlashAnnouncer announcement={flash.announcement} />
                {/* One target per path, so a route change between two paths of the same page focuses a new element. */}
                <ContentTarget key={pathname} targetRef={target}>
                  <SpaceBetween size="m">
                    {/* The flash announces a change of target on a screen's page; elsewhere the line does. */}
                    <TargetChangeFlashContext value={page.kind === 'screen'}>
                      <EmulatorLineAndNotice connection={connection} resources={resources} />
                    </TargetChangeFlashContext>
                    {flash.shown !== null && (
                      <AreaFlash
                        result={flash.shown}
                        headerSelector={headerSelector}
                        onDismiss={flash.dismiss}
                        onAnnounce={flash.announce}
                      />
                    )}
                    <div ref={pageBox}>
                      <PageResourcesContext value={setResources}>
                        <PageFlashContext value={flash.pageFlash}>
                          <HandOverNoteContext value={flash.note}>
                            <PageHelpContext value={openHelp}>
                              {/* One page per target: a change of target mounts it again (issue 486, R3). */}
                              <PageTitleContext value={reportPageTitle}>
                                <PageContent
                                  key={targetGeneration}
                                  page={page}
                                  pathname={pathname}
                                  connection={connection}
                                />
                              </PageTitleContext>
                            </PageHelpContext>
                          </HandOverNoteContext>
                        </PageFlashContext>
                      </PageResourcesContext>
                    </div>
                  </SpaceBetween>
                </ContentTarget>
              </>
            }
          />
        </AreaRootContext>
      </I18nProvider>
    </div>
  );
}
