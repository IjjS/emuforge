import SideNavigation from '@cloudscape-design/components/side-navigation';
import { colorBackgroundLayoutPanelContent, colorTextStatusError } from '@cloudscape-design/design-tokens';
import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { AREA_ROOT_CLASS } from '../styles/root-class';
import { NoScreenMark, NoScreenWords, NO_SCREEN_MARK_VARIANT } from './no-screen-mark';

const STUDIO = path.resolve(import.meta.dirname, '../../../../..');

/** A side navigation inside the area's root, its "Tags" entry without a screen, as `entryNavigation` builds it. */
function renderNavigation(withMark = true) {
  return render(
    <div className={AREA_ROOT_CLASS}>
      <SideNavigation
        header={{ text: 'Example', href: '/aws/example' }}
        activeHref="/aws/example/widgets"
        items={[
          { type: 'link', text: 'Widgets', href: '/aws/example/widgets' },
          {
            type: 'link',
            text: 'Tags',
            href: '/aws/example/tags',
            ...(withMark && { icon: <NoScreenMark />, info: <NoScreenWords /> }),
          },
        ]}
      />
      <h1>Elsewhere</h1>
    </div>,
  );
}

const tags = () => screen.getByRole('link', { name: 'Tags' });
const words = () => screen.getByText('No screen yet');

afterEach(() => {
  vi.restoreAllMocks();
});

describe("the side navigation's mark of an entry without a screen (issue 699, R5)", () => {
  it("in a link's info slot: the link's accessible description is the words, once; the icon is hidden from assistive technology", () => {
    renderNavigation();
    expect(tags()).toHaveAccessibleDescription('No screen yet');
    expect(tags().getAttribute('aria-describedby')?.split(' ')).toHaveLength(1);
    expect(screen.getByRole('link', { name: 'Widgets' })).not.toHaveAccessibleDescription();
    const item = tags().closest('li') as HTMLElement;
    const icon = item.querySelector('svg');
    expect(icon).not.toBeNull();
    expect(icon?.closest('[aria-hidden="true"]')).not.toBeNull();
    expect(screen.queryByRole('img')).toBeNull();
    expect(tags()).toHaveAccessibleName('Tags');
  });

  it("unmounted: the link's aria-describedby is as it was before", () => {
    const { rerender } = renderNavigation();
    expect(tags()).toHaveAttribute('aria-describedby');
    rerender(
      <div className={AREA_ROOT_CLASS}>
        <SideNavigation items={[{ type: 'link', text: 'Tags', href: '/aws/example/tags' }]} />
      </div>,
    );
    expect(tags().getAttribute('aria-describedby') ?? null).toBeNull();
  });

  it('unmounted from a link that had a description of its own: that description is kept', () => {
    function Holder({ mark }: { mark: boolean }) {
      return (
        <ul>
          <li>
            <a href="/aws/example/tags" aria-describedby="own">
              Tags
            </a>
            {mark && <NoScreenWords />}
            <span id="own">Own words</span>
          </li>
        </ul>
      );
    }
    const { rerender } = render(<Holder mark />);
    expect(tags().getAttribute('aria-describedby')?.split(' ')).toEqual(['own', expect.any(String)]);
    rerender(<Holder mark={false} />);
    expect(tags()).toHaveAttribute('aria-describedby', 'own');
  });

  it('at rest: the words are not shown', () => {
    renderNavigation();
    expect(words()).not.toBeVisible();
    expect(tags().closest('li')).toBeVisible();
  });

  it('the pointer enters the entry: shown; onto the words: still shown; it leaves both: not shown', async () => {
    const user = userEvent.setup();
    renderNavigation();
    await user.hover(tags());
    expect(words()).toBeVisible();
    await user.hover(words());
    expect(words()).toBeVisible();
    await user.hover(screen.getByRole('heading', { name: 'Elsewhere' }));
    expect(words()).not.toBeVisible();
  });

  it('the link takes keyboard focus: shown; it loses focus: not shown', async () => {
    const user = userEvent.setup();
    renderNavigation();
    await user.tab();
    await user.tab();
    await user.tab();
    expect(tags()).toHaveFocus();
    expect(words()).toBeVisible();
    await user.tab();
    expect(tags()).not.toHaveFocus();
    expect(words()).not.toBeVisible();
  });

  it('Esc while shown: not shown, focus still on the link', async () => {
    const user = userEvent.setup();
    renderNavigation();
    act(() => {
      tags().focus();
    });
    expect(words()).toBeVisible();
    await user.keyboard('{Escape}');
    expect(words()).not.toBeVisible();
    expect(tags()).toHaveFocus();
    fireEvent.mouseEnter(tags().closest('li') as HTMLElement);
    expect(words()).not.toBeVisible();
  });

  it("the words' element: inside the area's root, and nothing is rendered outside it", async () => {
    const user = userEvent.setup();
    const { container } = renderNavigation();
    const root = container.querySelector(`.${AREA_ROOT_CLASS}`) as HTMLElement;
    await user.hover(tags());
    expect(root).toContainElement(words());
    expect([...document.body.children]).toEqual([container]);
  });

  it('one box of words at a time: focus on one entry, the pointer on another → only the latest shown; back → that one', async () => {
    const user = userEvent.setup();
    render(
      <div className={AREA_ROOT_CLASS}>
        <SideNavigation
          items={[
            { type: 'link', text: 'Tags', href: '/aws/example/tags', icon: <NoScreenMark />, info: <NoScreenWords /> },
            {
              type: 'link',
              text: 'Notes',
              href: '/aws/example/notes',
              icon: <NoScreenMark />,
              info: <NoScreenWords />,
            },
          ]}
        />
      </div>,
    );
    const wordsOf = (name: string) =>
      document.getElementById(screen.getByRole('link', { name }).getAttribute('aria-describedby') ?? '') as HTMLElement;
    const shownCount = () => screen.getAllByText('No screen yet').filter((element) => !element.hidden).length;
    act(() => {
      screen.getByRole('link', { name: 'Tags' }).focus();
    });
    expect(wordsOf('Tags')).toBeVisible();
    await user.hover(screen.getByRole('link', { name: 'Notes' }));
    expect(wordsOf('Notes')).toBeVisible();
    expect(wordsOf('Tags')).not.toBeVisible();
    expect(shownCount()).toBe(1);
    await user.hover(screen.getByRole('link', { name: 'Tags' }));
    expect(wordsOf('Tags')).toBeVisible();
    expect(wordsOf('Notes')).not.toBeVisible();
    expect(shownCount()).toBe(1);
    expect(screen.getByRole('link', { name: 'Tags' })).toHaveFocus();
  });

  it("the shown words: out of the rows' flow (fixed, in the area's root), not over the entry's name nor another entry; showing them moves no entry", async () => {
    const user = userEvent.setup();
    const { container } = renderNavigation();
    const root = container.querySelector(`.${AREA_ROOT_CLASS}`) as HTMLElement;
    const item = tags().closest('li') as HTMLElement;
    const widgets = screen.getByRole('link', { name: 'Widgets' }).closest('li') as HTMLElement;
    // A navigation panel at 1280: rows 280 wide, Tags' name 60 wide, so no room for the words in its row.
    const box = (left: number, top: number, width: number, height: number) =>
      DOMRect.fromRect({ x: left, y: top, width, height });
    const rects = new Map<Element, DOMRect>([
      [item, box(0, 40, 280, 24)],
      [widgets, box(0, 16, 280, 24)],
      [tags(), box(0, 40, 280, 24)],
    ]);
    const original = Element.prototype.getBoundingClientRect;
    const originalRange = document.createRange;
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      if (this.classList.contains('aws-area-no-screen-mark-words')) return box(0, 0, 250, 20);
      return rects.get(this) ?? original.call(this);
    });
    vi.spyOn(document, 'createRange').mockImplementation(() => {
      const range = originalRange.call(document);
      range.getBoundingClientRect = () => box(16, 42, 60, 20);
      return range;
    });
    const before = item.innerHTML;
    await user.hover(tags());
    const shown = words();
    expect(shown).toBeVisible();
    expect(shown.parentElement).toBe(root);
    expect(item).not.toContainElement(shown);
    expect(item.innerHTML).toBe(before);
    const left = parseFloat(shown.style.left);
    const top = parseFloat(shown.style.top);
    // Past the row's end, touching it; at the row's height, so over no other entry.
    expect(left).toBe(280);
    expect(top).toBe(42);
    expect(left).toBeGreaterThanOrEqual(76);
    expect(top).toBeGreaterThanOrEqual(40);
    expect(top + 20).toBeLessThanOrEqual(64);
    // A row with room after the name (the 390 drawer): the words just past the name, inside the row.
    rects.set(item, box(0, 40, 390, 24));
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      if (this.classList.contains('aws-area-no-screen-mark-words')) return box(0, 0, 90, 20);
      return rects.get(this) ?? original.call(this);
    });
    window.dispatchEvent(new Event('resize'));
    expect(parseFloat(shown.style.left)).toBe(84);
    const css = readFileSync(path.join(import.meta.dirname, 'no-screen-mark.css'), 'utf8');
    expect(/\.aws-area-no-screen-mark-words\s*\{[^}]*position:\s*fixed;/.exec(css)).not.toBeNull();
    expect(css).not.toMatch(/pointer-events/);
  });

  it('Esc with the pointer on the words: hidden, and still hidden as the entry comes under the still pointer; shown again once the pointer has left both and come back', async () => {
    const user = userEvent.setup();
    renderNavigation();
    const item = tags().closest('li') as HTMLElement;
    await user.hover(tags());
    await user.hover(words());
    expect(words()).toBeVisible();
    await user.keyboard('{Escape}');
    expect(words()).not.toBeVisible();
    // The words hide under the pointer: it leaves them for the entry, which it enters.
    fireEvent.mouseLeave(words(), { relatedTarget: item });
    fireEvent.mouseEnter(item, { relatedTarget: words() });
    expect(words()).not.toBeVisible();
    // The pointer leaves the entry for the page, then comes back.
    fireEvent.mouseLeave(item, { relatedTarget: screen.getByRole('heading', { name: 'Elsewhere' }) });
    expect(words()).not.toBeVisible();
    fireEvent.mouseEnter(item);
    expect(words()).toBeVisible();
  });

  it("no room in the row at 1280: the words wholly past the navigation panel's edge, a bridge back to the row's end", async () => {
    const user = userEvent.setup();
    const { container } = renderNavigation();
    const item = tags().closest('li') as HTMLElement;
    const nav = container.querySelector('nav') ?? item.closest('ul')?.parentElement;
    const box = (left: number, top: number, width: number, height: number) =>
      DOMRect.fromRect({ x: left, y: top, width, height });
    const panel = document.createElement('nav');
    (nav ?? item).parentElement?.insertBefore(panel, nav ?? item);
    panel.appendChild(nav ?? item);
    const original = Element.prototype.getBoundingClientRect;
    const originalRange = document.createRange;
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      if (this.classList.contains('aws-area-no-screen-mark-words')) return box(0, 0, 97, 20);
      if (this === item || this === tags()) return box(0, 40, 248, 24);
      if (this.tagName === 'NAV' && this.contains(item)) return box(0, 0, 281, 800);
      return original.call(this);
    });
    vi.spyOn(document, 'createRange').mockImplementation(() => {
      const range = originalRange.call(document);
      range.getBoundingClientRect = () => box(16, 42, 200, 20);
      return range;
    });
    await user.hover(tags());
    const shown = words();
    expect(parseFloat(shown.style.left)).toBe(281);
    expect(shown.style.getPropertyValue('--aws-area-no-screen-mark-bridge')).toBe('37px');
    const css = readFileSync(path.join(import.meta.dirname, 'no-screen-mark.css'), 'utf8');
    expect(css).toMatch(
      /\.aws-area-no-screen-mark-words::before\s*\{[^}]*inline-size:\s*var\(--aws-area-no-screen-mark-bridge/,
    );
  });

  it("a press on the shown words: follows the entry's link", async () => {
    const user = userEvent.setup();
    renderNavigation();
    const followed: string[] = [];
    tags().addEventListener('click', (event) => {
      event.preventDefault();
      followed.push((event.currentTarget as HTMLAnchorElement).getAttribute('href') ?? '');
    });
    await user.hover(tags());
    await user.click(words());
    expect(followed).toEqual(['/aws/example/tags']);
  });

  it("the mark's colour token, against the side navigation's background in the same mode: at least 3:1 in light and in dark", () => {
    // `Icon`'s `error` variant is drawn with the status-error text token (its own stylesheet says so).
    const iconCss = readFileSync(
      path.join(STUDIO, 'node_modules/@cloudscape-design/components/icon/styles.scoped.css'),
      'utf8',
    );
    const mark = customProperty(colorTextStatusError);
    expect(NO_SCREEN_MARK_VARIANT).toBe('error');
    expect(iconCss).toMatch(new RegExp(`variant-error[^{]*\\{\\s*color: var\\(${mark}[,)]`));
    const background = customProperty(colorBackgroundLayoutPanelContent);
    for (const mode of ['light', 'dark'] as const) {
      const ratio = contrast(resolve(mark, mode), resolve(background, mode));
      expect(ratio, mode).toBeGreaterThanOrEqual(3);
    }
  });

  it("the mark's CSS: every rule starts at its own class; no awsui class, --st-* or hashed property; no literal colour, space, font, radius, shadow or duration", () => {
    const css = readFileSync(path.join(import.meta.dirname, 'no-screen-mark.css'), 'utf8').replace(
      /\/\*[\s\S]*?\*\//g,
      '',
    );
    const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)];
    expect(rules.length).toBeGreaterThan(0);
    for (const [, selectors = '', body = ''] of rules) {
      for (const selector of selectors.split(',').map((part) => part.trim())) {
        expect(selector.startsWith('.aws-area-no-screen-mark'), selector).toBe(true);
        expect(selector).not.toMatch(/awsui/);
      }
      for (const declaration of body.split(';').map((part) => part.trim())) {
        if (declaration === '') continue;
        const [property = '', value = ''] = declaration.split(/:(.*)/s).map((part) => part.trim());
        expect(declaration).not.toMatch(/--st-|awsui/);
        for (const name of value.matchAll(/var\((--[a-z0-9-]+)/g)) {
          expect(name[1], declaration).toMatch(/^--aws-area-no-screen-mark-/);
        }
        if (TOKEN_PROPERTIES.test(property)) {
          const literal = value
            .replace(/var\([^)]*\)/g, '')
            .replace(/\bsolid\b/g, '')
            .trim();
          expect(literal, declaration).toBe('');
        }
      }
    }
  });
});

/** The properties whose values must come from tokens: colours, spaces, fonts, radii, shadows and durations. */
const TOKEN_PROPERTIES =
  /^(color|background(-color)?|border(-color)?|border-(block|inline)(-start|-end)?(-color)?|outline(-color)?|gap|row-gap|column-gap|padding.*|margin.*|font.*|line-height|border-radius|box-shadow|transition.*|animation.*)$/;

/** The custom property a token of `@cloudscape-design/design-tokens` names (`var(--x-hash, fallback)`). */
function customProperty(token: string): string {
  const name = /^var\((--[a-z0-9-]+),/.exec(token)?.[1];
  expect(name, token).toBeDefined();
  return name as string;
}

/** The declarations of the first rule of `css` whose selector starts with `selector`. */
function declarations(css: string, selector: string): Map<string, string> {
  const start = css.indexOf(selector);
  expect(start, selector).toBeGreaterThanOrEqual(0);
  const body = css.slice(css.indexOf('{', start) + 1, css.indexOf('}', start));
  return new Map(
    body
      .split(';')
      .map((declaration) => declaration.split(/:(.*)/s).map((part) => part.trim()))
      .filter(([name]) => name?.startsWith('--'))
      .map(([name = '', value = '']) => [name, value]),
  );
}

let tokenValues: Record<'light' | 'dark', Map<string, string>> | undefined;

/**
 * The token values of each mode on the area's root: light, the block `base-theme-root.css` declares there; dark, the
 * same with the dark block of Cloudscape's base theme, which applies at the root while it carries `awsui-dark-mode`.
 */
function modes(): Record<'light' | 'dark', Map<string, string>> {
  if (tokenValues !== undefined) return tokenValues;
  const strip = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, '');
  const root = strip(readFileSync(path.join(import.meta.dirname, '../styles/base-theme-root.css'), 'utf8'));
  const theme = strip(
    readFileSync(
      path.join(STUDIO, 'node_modules/@cloudscape-design/components/internal/base-theme/styles.scoped.css'),
      'utf8',
    ),
  );
  const light = declarations(root, `:where(.${AREA_ROOT_CLASS})`);
  tokenValues = { light, dark: new Map([...light, ...declarations(theme, '.awsui-dark-mode:not(#\\9)')]) };
  return tokenValues;
}

/** A custom property's colour in a mode, through every alias, as a hex colour. */
function resolve(name: string, mode: 'light' | 'dark'): string {
  const values = modes()[mode];
  expect(values.has(name), `${name} on the area's root`).toBe(true);
  let value = `var(${name})`;
  for (let depth = 0; depth < 20; depth += 1) {
    const alias = /^var\((--[a-z0-9-]+)(?:,\s*(.*))?\)$/.exec(value);
    if (alias === null) break;
    value = values.get(alias[1] as string) ?? (alias[2] as string);
  }
  expect(value, name).toMatch(/^#[0-9a-f]{6}$/i);
  return value;
}

function luminance(hex: string): number {
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map((index) => {
    const channel = parseInt(hex.slice(index, index + 2), 16) / 255;
    return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (high + 0.05) / (low + 0.05);
}
