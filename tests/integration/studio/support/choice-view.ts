import createWrapper from '@cloudscape-design/components/test-utils/selectors';
import type { Locator, Page } from '@playwright/test';
import { expect } from './check';
import { frame, NAVIGATION_TOGGLE } from './frame';

// AppLayout can render a mobile bar without a universal toolbar, or neither on desktop.
const layout = createWrapper().findAppLayout();
const barContents = [NAVIGATION_TOGGLE, layout.findBreadcrumbs().toSelector(), layout.findToolbar().toSelector()];

export async function bars(page: Page) {
  const banner = await frame(page).banner.boundingBox();
  if (!banner) throw new Error('Missing Studio bar');
  const bottoms = await page.locator(barContents.join(', ')).evaluateAll((nodes) => {
    const edges: number[] = [];
    for (const node of nodes) {
      for (let bar: Element | null = node; bar; bar = bar.parentElement) {
        if (!['sticky', 'fixed'].includes(getComputedStyle(bar).position)) continue;
        const box = bar.getBoundingClientRect();
        if (box.width >= document.documentElement.clientWidth && box.height < innerHeight) edges.push(box.bottom);
      }
    }
    return edges;
  });
  return Math.max(banner.y + banner.height, ...bottoms);
}

// Before any role arrives Cloudscape focuses an empty list of zero height.
// Its loading words are in the adjacent status footer, outside that list.
export async function loadingRoles(list: Locator, status: Locator) {
  expect(await list.evaluate((el) => document.activeElement === el)).toBe(true);
  const top = await bars(list.page());
  const box = await list.evaluate((el) => el.getBoundingClientRect().toJSON());
  expect(box.width).toBeGreaterThan(0);
  expect(box.left).toBeGreaterThanOrEqual(0);
  expect(box.right).toBeLessThanOrEqual(list.page().viewportSize()!.width);
  expect(box.top).toBeGreaterThanOrEqual(top);
  expect(box.bottom).toBeLessThanOrEqual(list.page().viewportSize()!.height);
  if (box.height > 0) await exposed(list);
  await exposed(status, 'Loading roles');
}

// Measure before any Playwright action can reveal the target. Use the rendered text
// fragments, since the option box may include a long secondary description.
export async function exposed(target: Locator, words?: string) {
  const top = await bars(target.page());
  return target.evaluate(
    (element, { top, words }) => {
      function inspect(rect: DOMRect, node: Element) {
        const { left, right, bottom, width, height } = rect;
        const problem = (why: string) => {
          throw new Error(`${words ?? element.tagName} ${why}: ${JSON.stringify(rect)} below bars at ${top}`);
        };
        if (!width || !height || left < 0 || right > innerWidth || rect.top < top || bottom > innerHeight)
          problem('outside available view');
        for (let parent: Element | null = node; parent; parent = parent.parentElement) {
          const css = getComputedStyle(parent);
          if (css.visibility !== 'visible' || Number(css.opacity) === 0) problem('hidden');
          if (!words && parent === element) continue;
          const box = parent.getBoundingClientRect();
          const x = box.left + parent.clientLeft;
          const y = box.top + parent.clientTop;
          if (css.overflowX !== 'visible' && (left < x - 0.5 || right > x + parent.clientWidth + 0.5))
            problem('clipped horizontally');
          if (css.overflowY !== 'visible' && (rect.top < y - 0.5 || bottom > y + parent.clientHeight + 0.5))
            problem('clipped vertically');
        }
        const point = { x: left + width / 2, y: rect.top + height / 2 };
        for (const x of [left + 2, point.x, right - 2]) {
          for (const y of [rect.top + 2, point.y, bottom - 2]) {
            const hit = document.elementFromPoint(x, y);
            if (!hit || (!node.contains(hit) && !hit.contains(node))) problem('covered by ' + hit?.tagName);
          }
        }
        return point;
      }
      if (!words) return inspect(element.getBoundingClientRect(), element);
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const text = walker.currentNode as Text;
        const start = text.data.indexOf(words);
        if (start < 0) continue;
        const range = document.createRange();
        range.setStart(text, start);
        range.setEnd(text, start + words.length);
        const points = Array.from(range.getClientRects(), (rect) => inspect(rect, text.parentElement!));
        if (points.length) return points[0];
      }
      throw new Error('Missing rendered text: ' + words);
    },
    { top, words },
  );
}

export async function clickAt(target: Locator, words?: string) {
  const { x, y } = await exposed(target, words);
  await target.page().mouse.click(x, y);
}

export async function low(trigger: Locator) {
  await trigger.evaluate((el) => {
    (el as HTMLElement).focus({ preventScroll: true });
    el.scrollIntoView({ block: 'end', behavior: 'instant' });
  });
  expect(await trigger.evaluate((el) => el.getBoundingClientRect().bottom)).toBeGreaterThan(
    trigger.page().viewportSize()!.height / 2,
  );
}
