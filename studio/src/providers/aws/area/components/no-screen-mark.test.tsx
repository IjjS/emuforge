import SideNavigation from '@cloudscape-design/components/side-navigation';
import {
  colorBackgroundLayoutPanelContent,
  colorBorderControlDefault,
  colorTextStatusError,
} from '@cloudscape-design/design-tokens';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { act, fireEvent, isInaccessible, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router';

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
    const icon = createWrapper(item).findIcon()?.getElement();
    expect(icon).toBeInstanceOf(HTMLElement);
    // Everything the icon draws is outside the accessibility tree, and it holds no text.
    expect(icon?.textContent).toBe('');
    expect(icon?.children.length).toBeGreaterThan(0);
    for (const drawn of icon?.children ?? []) expect(isInaccessible(drawn)).toBe(true);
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
    fireEvent.pointerEnter(tags().closest('li') as HTMLElement);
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

  it("the shown words: out of the rows' flow (fixed, in the area's root), after the name where its last line has room, inside the navigation; showing them moves no entry", async () => {
    const user = userEvent.setup();
    const { container } = renderNavigation();
    const root = container.querySelector(`.${AREA_ROOT_CLASS}`) as HTMLElement;
    const item = tags().closest('li') as HTMLElement;
    const box = (left: number, top: number, width: number, height: number) =>
      DOMRect.fromRect({ x: left, y: top, width, height });
    // A navigation panel at 1280: rows 248 wide; the name ends where the slot's room begins.
    const original = Element.prototype.getBoundingClientRect;
    const originalRange = document.createRange;
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      if (this.classList.contains('aws-area-no-screen-mark-words')) return box(0, 0, 97, 20);
      if (this === item) return box(20, 40, 228, 24);
      return original.call(this);
    });
    vi.spyOn(document, 'createRange').mockImplementation(() => {
      const range = originalRange.call(document);
      range.getBoundingClientRect = () => box(36, 42, 107, 20);
      return range;
    });
    await user.hover(tags());
    const shown = words();
    expect(shown).toBeVisible();
    expect(shown.parentElement).toBe(root);
    expect(item).not.toContainElement(shown);
    const before = item.getBoundingClientRect();
    const left = parseFloat(shown.style.left);
    const top = parseFloat(shown.style.top);
    // After the name (it ends at 143), wholly inside the row and so inside the navigation; at the row's height.
    expect(left).toBe(151);
    expect(left + 97).toBeLessThanOrEqual(248);
    expect(top).toBe(42);
    expect(top + 20).toBeLessThanOrEqual(64);
    expect(item.getBoundingClientRect()).toEqual(before);
    const css = readFileSync(path.join(import.meta.dirname, 'no-screen-mark.css'), 'utf8');
    expect(/\.aws-area-no-screen-mark-words\s*\{[^}]*position:\s*fixed;/.exec(css)).not.toBeNull();
    expect(css).not.toMatch(/pointer-events|@media/);
  });

  it('at rest, nothing is reserved on the entry: its slot is empty and takes no width, so a label keeps its one-line width when the row could hold it', () => {
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(() =>
      DOMRect.fromRect({ x: 0, y: 0, width: 96.7, height: 20 }),
    );
    renderNavigation();
    const item = tags().closest('li') as HTMLElement;
    const slot = item.querySelector('.aws-area-no-screen-mark') as HTMLElement;
    expect(slot.getAttribute('style')).toBeNull();
    expect(slot.childNodes).toHaveLength(0);
    expect(slot.textContent).toBe('');
    const css = readFileSync(path.join(import.meta.dirname, 'no-screen-mark.css'), 'utf8').replace(
      /\/\*[\s\S]*?\*\//g,
      '',
    );
    const rule = /\.aws-area-no-screen-mark\s*\{([^}]*)\}/.exec(css)?.[1] ?? '';
    expect(rule).not.toMatch(/inline-size|width|padding|margin/);
    expect(css).not.toMatch(/min-inline-size|min-width/);
  });

  it("a last line without room for the words: wholly past the panel's edge at the entry's height, a bridge back to the row; the box never meets the link's text", async () => {
    const user = userEvent.setup();
    const { container } = renderNavigation();
    const item = tags().closest('li') as HTMLElement;
    // The navigation panel the area's layout puts around SideNavigation: a nav element.
    const root = container.querySelector(`.${AREA_ROOT_CLASS}`) as HTMLElement;
    const nav = document.createElement('nav');
    root.insertBefore(nav, root.firstChild);
    nav.appendChild(root.children[1] as HTMLElement);
    const box = (left: number, top: number, width: number, height: number) =>
      DOMRect.fromRect({ x: left, y: top, width, height });
    const lines = [box(36, 42, 200, 20), box(36, 64, 194, 20)];
    const original = Element.prototype.getBoundingClientRect;
    const originalRange = document.createRange;
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      if (this.classList.contains('aws-area-no-screen-mark-words')) return box(0, 0, 97, 24);
      if (this === item) return box(20, 40, 228, 48);
      if (this === nav || (this.tagName === 'NAV' && this.contains(item))) return box(0, 0, 281, 800);
      return original.call(this);
    });
    vi.spyOn(document, 'createRange').mockImplementation(() => {
      const range = originalRange.call(document);
      // Two lines; the last ends at 230, 18px before the row's end.
      range.getClientRects = () => lines as unknown as DOMRectList;
      range.getBoundingClientRect = () => box(36, 42, 200, 42);
      return range;
    });
    await user.hover(tags());
    const shown = words();
    const left = parseFloat(shown.style.left);
    const top = parseFloat(shown.style.top);
    expect(left).toBe(281);
    expect(top).toBe(62);
    expect(shown.style.getPropertyValue('--aws-area-no-screen-mark-bridge')).toBe('37px');
    const words_ = box(left, top, 97, 24);
    for (const line of lines) {
      const meets = !(
        words_.right <= line.left ||
        words_.left >= line.right ||
        words_.bottom <= line.top ||
        words_.top >= line.bottom
      );
      expect(meets).toBe(false);
    }
    // At the entry's height: over no other entry.
    expect(top).toBeGreaterThanOrEqual(40);
    expect(top + 24).toBeLessThanOrEqual(88);
    const css = readFileSync(path.join(import.meta.dirname, 'no-screen-mark.css'), 'utf8');
    expect(css).toMatch(
      /\.aws-area-no-screen-mark-words::before\s*\{[^}]*inline-size:\s*var\(--aws-area-no-screen-mark-bridge/,
    );
  });

  it('shown by focus alone: the words take no click (pointer-events none), so a press under them reaches the content; the pointer on the entry: hoverable again', async () => {
    const user = userEvent.setup();
    renderNavigation();
    act(() => {
      tags().focus();
    });
    expect(words()).toBeVisible();
    expect(words().style.pointerEvents).toBe('none');
    // What lies under them gets the press, and the link's blur hides them.
    const content = screen.getByRole('heading', { name: 'Elsewhere' });
    let pressed = false;
    content.addEventListener('click', () => {
      pressed = true;
    });
    await user.click(content);
    expect(pressed).toBe(true);
    act(() => {
      tags().blur();
    });
    expect(words()).not.toBeVisible();
    act(() => {
      tags().focus();
    });
    await user.hover(tags());
    expect(words()).toBeVisible();
    expect(words().style.pointerEvents).toBe('');
  });

  it("the words' border token, against the side navigation's background in the same mode: at least 3:1 in light and in dark", () => {
    const source = readFileSync(path.join(import.meta.dirname, 'no-screen-mark.tsx'), 'utf8');
    expect(source).toContain("'--aws-area-no-screen-mark-border-colour': colorBorderControlDefault,");
    const border = customProperty(colorBorderControlDefault);
    const background = customProperty(colorBackgroundLayoutPanelContent);
    for (const mode of ['light', 'dark'] as const) {
      expect(contrast(resolve(border, mode), resolve(background, mode)), mode).toBeGreaterThanOrEqual(3);
    }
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
    fireEvent.pointerLeave(words(), { relatedTarget: item });
    fireEvent.pointerEnter(item, { relatedTarget: words() });
    expect(words()).not.toBeVisible();
    // The pointer leaves the entry for the page, then comes back.
    fireEvent.pointerLeave(item, { relatedTarget: screen.getByRole('heading', { name: 'Elsewhere' }) });
    expect(words()).not.toBeVisible();
    fireEvent.pointerEnter(item);
    expect(words()).toBeVisible();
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

  it('a touch tap on the entry: the words are not shown by it (focus alone may show them, taking no click), and the tap opens the entry', async () => {
    const user = userEvent.setup();
    renderNavigation();
    const followed: string[] = [];
    tags().addEventListener('click', (event) => {
      event.preventDefault();
      followed.push((event.currentTarget as HTMLAnchorElement).getAttribute('href') ?? '');
    });
    await user.pointer([{ keys: '[TouchA]', target: tags() }]);
    expect(followed).toEqual(['/aws/example/tags']);
    if (!words().hidden) expect(words().style.pointerEvents).toBe('none');
    // A touch's enter and leave change nothing.
    fireEvent.pointerEnter(tags().closest('li') as HTMLElement, { pointerType: 'touch' });
    if (!words().hidden) expect(words().style.pointerEvents).toBe('none');
    act(() => {
      tags().blur();
    });
    expect(words()).not.toBeVisible();
  });

  it('shown by the pointer, then the route changes (the drawer closes, no pointer leave follows): not shown', async () => {
    const user = userEvent.setup();
    let navigate: ((to: string) => unknown) | undefined;
    function Navigation() {
      navigate = useNavigate();
      return (
        <SideNavigation
          items={[
            { type: 'link', text: 'Tags', href: '/aws/example/tags', icon: <NoScreenMark />, info: <NoScreenWords /> },
          ]}
        />
      );
    }
    render(
      <MemoryRouter initialEntries={['/aws/example']}>
        <div className={AREA_ROOT_CLASS}>
          <Navigation />
          <Routes>
            <Route path="*" element={<h1>Page</h1>} />
          </Routes>
        </div>
      </MemoryRouter>,
    );
    await user.hover(tags());
    expect(words()).toBeVisible();
    act(() => {
      void navigate?.('/aws/example/tags');
    });
    expect(words()).not.toBeVisible();
    // The pointer comes back: shown again.
    fireEvent.pointerLeave(tags().closest('li') as HTMLElement);
    fireEvent.pointerEnter(tags().closest('li') as HTMLElement);
    expect(words()).toBeVisible();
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
