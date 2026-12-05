import Flashbar, { type FlashbarProps } from '@cloudscape-design/components/flashbar';
import { useContext, useLayoutEffect, useRef } from 'react';

import { AreaRootContext, holdsModal } from '../area-root';
import type { FlashType } from './page-flash';
import type { HeldResult } from './use-area-flash';

/** The name of an item's dismiss control (issue 386, R5.4). */
const DISMISS_NAME = 'Dismiss';

/**
 * Every AppLayout variant applies this test-utils class to its mobile bar. The suffix varies by Cloudscape build,
 * and the narrow cases in flash-into-view.test.tsx guard the selector.
 */
export const MOBILE_BAR_SELECTOR = '[class*="awsui_mobile-bar_"]';

/** The flash's own text for Cloudscape: the list's name and each type's icon. */
const FLASHBAR_STRINGS: FlashbarProps.I18nStrings = {
  ariaLabel: 'Notifications',
  successIconAriaLabel: 'Success',
  errorIconAriaLabel: 'Error',
  infoIconAriaLabel: 'Info',
  warningIconAriaLabel: 'Warning',
};

const TYPE_NAMES: Record<FlashType, string> = {
  success: 'Success',
  error: 'Error',
  info: 'Info',
  warning: 'Warning',
};

interface AreaFlashProps {
  result: HeldResult;
  /** The area's frame header, present when the flash is rendered by the area layout. */
  headerSelector?: string;
  onDismiss: (key: string) => void;
  /** Called once per result with what the status announcer says of its items that are not errors. */
  onAnnounce: (id: number, text: string) => void;
}

/**
 * The area's flash region (R5.1, R5.4): a Cloudscape `Flashbar` of the result's items in the order given, each with
 * its control "Dismiss" that removes it alone. An `error` item is an alert (Cloudscape's `ariaRole`) unless the
 * open dialog announces it. Every other
 * item is announced once by the area's status announcer (`FlashAnnouncer`), not by Cloudscape's own live region,
 * which Cloudscape appends to the document's `body`, outside the area's root. Header and content are rendered as the
 * page gave them, so text is text.
 */
export function AreaFlash({ result, headerSelector, onDismiss, onAnnounce }: AreaFlashProps) {
  const region = useRef<HTMLDivElement>(null);
  const areaRoot = useContext(AreaRootContext);
  const positionedResult = useRef<number | undefined>(undefined);
  const { id } = result;
  // Once, when the result is first shown: each item that is not an error, as it was rendered (R5.4).
  useLayoutEffect(() => {
    const said = result.items
      .filter(({ item }) => item.type !== 'error')
      .map(({ key, item }) => {
        const element = region.current?.querySelector(`[data-itemid="${key}"]`);
        const parts = [...(element?.querySelectorAll('[data-flash-text]') ?? [])].map((part) =>
          part.textContent.trim(),
        );
        return [TYPE_NAMES[item.type], ...parts].filter((text) => text !== '').join(' ');
      });
    onAnnounce(id, said.join(' '));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- announced once per result, not again on a dismissal
  }, [id]);

  useLayoutEffect(() => {
    const area = areaRoot.current;
    const flash = region.current;
    if (area === null || flash === null || headerSelector === undefined || positionedResult.current === id) {
      return;
    }

    let frame: number | undefined;
    const schedule = () => {
      if (frame !== undefined || holdsModal(area)) {
        return;
      }
      // Read layout after the commit's focus effects, including Cloudscape's return to the dialog opener.
      frame = requestAnimationFrame(() => {
        frame = undefined;
        if (holdsModal(area)) {
          return;
        }
        observer.disconnect();
        positionedResult.current = id;
        const header = document.querySelector(headerSelector);
        const toolbar = area.querySelector(MOBILE_BAR_SELECTOR);
        const visibleTop = Math.max(
          0,
          header?.getBoundingClientRect().bottom ?? 0,
          toolbar?.getBoundingClientRect().bottom ?? 0,
        );
        const flashTop = flash.getBoundingClientRect().top;
        if (flashTop < visibleTop || flashTop >= window.innerHeight) {
          // Complete the move before the user continues from the restored focus.
          window.scrollBy({ top: flashTop - visibleTop, behavior: 'instant' });
        }
      });
    };
    // Modals are portaled directly under the area. A pending result can be shown while one is still open.
    const observer = new MutationObserver(schedule);
    observer.observe(area, { childList: true });
    schedule();
    return () => {
      observer.disconnect();
      if (frame !== undefined) {
        cancelAnimationFrame(frame);
      }
    };
  }, [areaRoot, headerSelector, id]);

  const items = result.items.map(({ key, item }): FlashbarProps.MessageDefinition => ({
    id: key,
    type: item.type,
    statusIconAriaLabel: TYPE_NAMES[item.type],
    ...(item.header !== undefined && { header: <span data-flash-text="">{item.header}</span> }),
    content: <span data-flash-text="">{item.content}</span>,
    ...(item.type === 'error' && !item.announcedInDialog && { ariaRole: 'alert' as const }),
    dismissible: true,
    dismissLabel: DISMISS_NAME,
    onDismiss: () => {
      onDismiss(key);
    },
  }));
  return (
    <div ref={region}>
      <Flashbar items={items} i18nStrings={FLASHBAR_STRINGS} />
    </div>
  );
}

/**
 * The area's status announcer for the flash: a polite, atomic live region of the area's own, there on every page so
 * that what is put into it is heard (a live region added with its text is not reliably read). It is visually hidden,
 * holds no control and no landmark, and says each result's items that are not errors once, when the result appears;
 * it is empty while no result is shown.
 */
export function FlashAnnouncer({ announcement }: { announcement: { id: number; text: string } }) {
  return (
    <div className="aws-area-flash-announcer" role="status" aria-atomic="true">
      {announcement.text !== '' && <span key={announcement.id}>{announcement.text}</span>}
    </div>
  );
}
