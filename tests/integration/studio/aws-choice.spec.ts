import createWrapper from '@cloudscape-design/components/test-utils/selectors';
import type { Page, Route } from '@playwright/test';
import { test, expect } from './support';
import { listing, resources, type Resources, type Resource } from './support/choice-resources';
import { bars, clickAt, exposed, loadingRoles, low } from './support/choice-view';
import { hasFocus, lineAnswered, settled } from './support/focus';
import { formField, triggerOf, OPTION_BOUND_MS } from './support/form-choices';
import { heading } from './support/frame';

const select = createWrapper().findSelect();
const dropdown = select.findDropdown();
const phone = { width: 390, height: 844 };
const short = [
  { width: 640, height: 400 },
  { width: 320, height: 256 },
];
const desktop = { width: 1280, height: 800 };
const dead = 'Dead-letter queue';
const role = 'Subscription role';
const bound = { timeout: OPTION_BOUND_MS };

async function screen(page: Page, data: Resources, label: string, size = phone) {
  await page.setViewportSize(size);
  await page.goto(data.path);
  await expect(heading(page, 'Create subscription')).toBeVisible();
  await lineAnswered(page, data.path, data.port);
  const main = page.getByRole('main');
  const roles = label === role;
  if (roles) await main.getByRole('radio', { name: /Amazon Data Firehose/ }).check();
  const field = formField(main, label);
  const trigger = triggerOf(field);
  await expect(trigger).toBeEnabled();
  const part = (selector: { toSelector(): string }) => field.locator(selector.toSelector().replace(/^body /, ''));
  const open = part(dropdown.findOpenDropdown());
  const list = part(dropdown.findOptionsContainer());
  const focus = roles ? list : part(select.findFilteringInput().findNativeInput());
  const option = (value: string) => part(dropdown.findOptionByValue(value));
  const highlight = part(dropdown.findHighlightedOption());
  const more = open.getByRole('button', { name: 'Load more' });
  const retry = open.getByRole('button', { name: 'Retry' });
  const status = part(select.findStatusIndicator());

  async function inView() {
    expect(await hasFocus(focus), label + ' focus').toBe(true);
    await exposed(focus);
  }

  async function identities(items: Resource[]) {
    const values = await part(dropdown.findOptions()).evaluateAll((nodes) =>
      nodes.map((n) => n.getAttribute('data-value')),
    );
    expect(values).toEqual([...(label === dead ? [''] : []), ...items.map((item) => item.arn)]);
  }

  async function opening(pointer = false, position = true) {
    if (position) await low(trigger);
    await settled(page);
    const held = await hold(page, roles);
    if (pointer) await clickAt(trigger);
    else await page.keyboard.press('Enter');
    await held.started;
    await expect(open).toBeVisible();
    // Observe the open state after Cloudscape's entrance motion, with the read
    // still held. The loading spinner runs indefinitely and is not a boundary.
    // Placement may cancel and replace a transition. Observe the current
    // animations instead of retaining a finished promise from a discarded one.
    await expect
      .poll(() =>
        open.evaluate((el) =>
          el
            .getAnimations({ subtree: true })
            .some(
              (animation) =>
                animation.playState === 'running' && Number.isFinite(animation.effect?.getComputedTiming().endTime),
            ),
        ),
      )
      .toBe(false);
    await settled(page);
    if (roles) await loadingRoles(list, status);
    else await inView();
    const first = page.waitForResponse((r) => listing(r.request(), roles), bound);
    held.release(false);
    const result = await data.read(await first, roles);
    await held.remove();
    await expect(more).toBeVisible(bound);
    await settled(page);
    await inView();
    await identities(result.items);
    return result;
  }

  async function chosen(name: string) {
    await expect(open).toBeHidden();
    await expect(trigger).toContainText(name);
  }

  async function current(items: Resource[]) {
    if (!(await highlight.count())) return -1;
    const index = await highlight.evaluate(
      (el, selectors) => selectors.findIndex((selector) => el.querySelector(selector) !== null),
      items.map((item) => dropdown.findOptionByValue(item.arn).toSelector()),
    );
    expect(index).toBeGreaterThanOrEqual(0);
    await exposed(option(items[index].arn), items[index].name);
    return index;
  }
  return {
    disabled: part(dropdown.findDisabledOptions()),
    trigger,
    open,
    list,
    focus,
    option,
    status,
    more,
    retry,
    opening,
    chosen,
    current,
    inView,
    identities,
  };
}

// Intercept only this listing. Keep a failed continuation unavailable to automatic
// transport retries until the UI reports failure. A user's Retry goes to the emulator.
async function hold(page: Page, roles: boolean, token?: string) {
  let signal!: () => void;
  const started = new Promise<void>((resolve) => {
    signal = resolve;
  });
  let release!: (fail: boolean) => void;
  const outcome = new Promise<boolean>((resolve) => {
    release = resolve;
  });
  const handler = async (route: Route) => {
    if (!listing(route.request(), roles, token)) return route.fallback();
    signal();
    if (await outcome) await route.abort('failed');
    else await route.continue();
  };
  await page.route('**/*', handler);
  const remove = () => page.unroute('**/*', handler);
  // Keep interception installed until the response or failure has been observed.
  return { started, remove, release };
}

test('studio.aws-choice-opens-with-first-resource-visible', async ({ ctx, page }) => {
  const data = await resources(ctx, true);
  for (const size of [phone, ...short]) {
    for (const pointer of [false, true]) {
      const view = await screen(page, data, dead, size);
      const { items } = await view.opening(pointer);
      const first = items[0];
      await exposed(view.option(''), 'None');
      const queue = view.option(first.arn);
      await exposed(queue, first.name);
      if (pointer) await clickAt(queue, first.name);
      else {
        await page.keyboard.press('ArrowDown');
        if ((await view.current([{ arn: '', name: 'None' }, ...items])) === 0) await page.keyboard.press('ArrowDown');
        expect(await view.current(items)).toBe(0);
        await page.keyboard.press('Enter');
      }
      await view.chosen(first.name);
    }
  }
  const view = await screen(page, data, role);
  const {
    items: [first],
  } = await view.opening();
  await clickAt(view.option(first.arn), first.name);
  await view.chosen(first.name);
  await data.verify();
});

test('studio.aws-choice-shows-none-and-no-match-together', async ({ ctx, page }) => {
  const data = await resources(ctx);
  const prefix = 'zzq';
  expect(await data.urls(prefix)).toEqual([]);
  for (const size of short) {
    const view = await screen(page, data, dead, size);
    const {
      items: [prior],
    } = await view.opening();
    await clickAt(view.option(prior.arn), prior.name);
    await view.chosen(prior.name);
    await view.opening();
    await page.keyboard.insertText(prefix);
    const message = `No queues have a name that starts with "${prefix}"`;
    await expect(view.status).toHaveText(message);
    await settled(page);
    await view.inView();
    expect(await view.focus.inputValue()).toBe(prefix);
    expect(await view.focus.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    const none = view.option('');
    await exposed(none, 'None');
    await exposed(none, 'Nothing is sent. The subscription records no dead-letter queue.');
    await exposed(view.status, message);
    await clickAt(none, 'None');
    await view.chosen('None');
    expect(await view.trigger.textContent()).not.toContain(prior.name);
  }
  await data.verify();
});

test('studio.aws-choice-keeps-selection-through-reflow', async ({ ctx, page }) => {
  const data = await resources(ctx);
  for (const label of ['Queue', dead]) {
    const view = await screen(page, data, label, desktop);
    const {
      items: [first],
    } = await view.opening();
    await clickAt(view.option(first.arn), first.name);
    await view.chosen(first.name);
    let { items } = await view.opening();
    if (label === dead) {
      const point = await exposed(view.option(first.arn), first.name);
      await page.mouse.move(point.x, point.y);
      const before = await view.list.evaluate((el) => el.scrollTop);
      await page.mouse.wheel(0, 200);
      await expect.poll(() => view.list.evaluate((el) => el.scrollTop)).toBeGreaterThan(before);
    }
    await page.setViewportSize(label === dead ? { width: 1280, height: 540 } : { width: 853, height: 533 });
    await settled(page);
    if (!(await view.open.isVisible())) {
      expect(await hasFocus(view.trigger)).toBe(true);
      ({ items } = await view.opening(false, false));
      if (label === dead) await exposed(view.option(''), 'None');
      await exposed(view.option(items[0].arn), items[0].name);
    }
    await view.inView();
    expect(
      await view.open.evaluate((el) => {
        const box = el.getBoundingClientRect();
        return box.left >= 0 && box.right <= innerWidth;
      }),
    ).toBe(true);
    const initial = await view.current(label === dead ? [{ name: 'None', arn: '' }, ...items] : items);
    if (label === 'Queue') {
      expect(items[0]).toEqual(first);
      expect(items.length).toBeGreaterThanOrEqual(4);
      for (let i = 1; i <= 3; i++) {
        await page.keyboard.press('ArrowDown');
        await settled(page);
        expect(await view.current(items)).toBe(initial + i);
        await view.inView();
      }
    }
    await exposed(view.more, 'Load more');
    await page.keyboard.press('Escape');
    await view.chosen(first.name);
  }
  await data.verify();
});

test('studio.aws-choice-respects-page-position-on-continuation', async ({ ctx, page }) => {
  const data = await resources(ctx, true);
  for (const label of ['Queue', role]) {
    const roles = label === role;
    for (const scroll of roles ? [false] : [false, true]) {
      for (const fail of [false, true]) {
        const view = await screen(page, data, label);
        const { items, token } = await view.opening();
        if (!token) throw new Error('Missing continuation');
        const held = await hold(page, roles, token);
        await clickAt(view.more, 'Load more');
        await held.started;
        await settled(page);
        expect(await hasFocus(view.focus)).toBe(true);
        const position = () => page.evaluate(() => scrollY);
        const before = await position();
        if (scroll) {
          const originalTop = await view.focus.evaluate((el) => el.getBoundingClientRect().top);
          const gutter = await view.open.evaluate((el) => el.getBoundingClientRect().left / 2);
          expect(gutter).toBeGreaterThan(0);
          await page.mouse.move(gutter, phone.height / 2);
          await page.mouse.wheel(0, phone.height);
          await expect.poll(position).toBeGreaterThan(before);
          await settled(page);
          expect(await position()).toBeGreaterThan(before);
          // The page ends when the trigger reaches the bars, with the filter
          // immediately below. Require the entire filter to leave its old position.
          const end = await page.evaluate(() => document.documentElement.scrollHeight - innerHeight);
          expect(await position()).toBe(end);
          const movedBottom = await view.focus.evaluate((el) => el.getBoundingClientRect().bottom);
          expect(movedBottom).toBeLessThan(originalTop);
          expect(await view.trigger.evaluate((el) => el.getBoundingClientRect().bottom)).toBeLessThanOrEqual(
            (await bars(page)) + 1,
          );
          ctx.log(
            `Wheel before release: scroll ${before} to ${end}, filter top before ${originalTop}, bottom after ${movedBottom}`,
          );
          expect(await hasFocus(view.focus)).toBe(true);
        }

        async function additional() {
          const response = await page.waitForResponse((r) => listing(r.request(), roles, token), bound);
          const next = await data.read(response, roles);
          const added = next.items.find((item) => !items.some((old) => old.arn === item.arn));
          if (!added) throw new Error('Missing new choice');
          await expect(view.option(added.arn)).toBeVisible(bound);
          return next.items;
        }

        const loaded = fail ? undefined : additional();
        const atRelease = await position();
        held.release(fail);
        const added = await loaded;
        if (fail) await expect(view.retry).toBeVisible(bound);
        await settled(page);
        if (scroll) {
          expect(await position()).toBe(atRelease);
        } else {
          await view.inView();
          await exposed(view.option(items[0].arn), items[0].name);
          expect(await view.disabled.count()).toBe(0);
          await view.identities([...items, ...(added ?? [])]);
        }
        await held.remove();
        if (fail) {
          if (!scroll) {
            await exposed(view.retry, 'Retry');
            if (!roles) {
              const recovered = additional();
              await clickAt(view.retry, 'Retry');
              const next = await recovered;
              await settled(page);
              await view.inView();
              await view.identities([...items, ...next]);
            }
          }
        }
      }
    }
  }
  await data.verify();
});
