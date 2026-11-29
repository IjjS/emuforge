// @vitest-environment node
import * as tokens from '@cloudscape-design/design-tokens';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

import { AREA_ROOT_CLASS } from './root-class';

const AREA = path.resolve(import.meta.dirname, '..');
const STUDIO = path.resolve(AREA, '../../../..');
const TOKENS = tokens as unknown as Record<string, string>;

const strip = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, '');
const read = (file: string) => readFileSync(file, 'utf8');

/** The tokens a source file imports from `@cloudscape-design/design-tokens`, by name. */
function importedTokens(file: string): string[] {
  const source = read(path.join(AREA, file));
  const block = /import\s*\{([^}]*)\}\s*from\s*'@cloudscape-design\/design-tokens'/.exec(source)?.[1] ?? '';
  return block
    .split(',')
    .map((name) => name.trim())
    .filter((name) => name !== '');
}

/** The custom property a token names (`var(--x-hash, fallback)`). */
function customProperty(token: string): string {
  const name = /^var\((--[a-z0-9-]+),/.exec(token)?.[1];
  expect(name, token).toBeDefined();
  return name as string;
}

/** The custom properties the first rule starting with `selector` declares, with their values. */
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

const ROOT_BLOCK = declarations(
  strip(read(path.join(AREA, 'styles/base-theme-root.css'))),
  `:where(.${AREA_ROOT_CLASS})`,
);
const DARK_BLOCK = declarations(
  strip(read(path.join(STUDIO, 'node_modules/@cloudscape-design/components/internal/base-theme/styles.scoped.css'))),
  '.awsui-dark-mode:not(#\\9)',
);
/** Light: what `base-theme-root.css` declares on the area's root; dark: that with Cloudscape's dark block over it. */
const MODES = { light: ROOT_BLOCK, dark: new Map([...ROOT_BLOCK, ...DARK_BLOCK]) };

function resolve(name: string, mode: 'light' | 'dark'): string {
  const values = MODES[mode];
  let value = `var(${name})`;
  for (let depth = 0; depth < 20; depth += 1) {
    const alias = /^var\((--[a-z0-9-]+)(?:,\s*(.*))?\)$/.exec(value);
    if (alias === null) break;
    const next = values.get(alias[1] as string) ?? alias[2];
    expect(next, `${alias[1] ?? ''} in ${mode}`).toBeDefined();
    value = next as string;
  }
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

/** The rules of `landing-page.css`: each with its selectors and its declarations. */
function rules(): { selectors: string[]; declarations: [string, string][] }[] {
  const css = strip(read(path.join(AREA, 'styles/landing-page.css')));
  return [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, selectors = '', body = '']) => ({
    selectors: selectors.split(',').map((selector) => selector.trim()),
    declarations: body
      .split(';')
      .map((declaration) => declaration.trim())
      .filter((declaration) => declaration !== '')
      .map((declaration) => {
        const [property = '', value = ''] = declaration.split(/:(.*)/s).map((part) => part.trim());
        return [property, value];
      }),
  }));
}

/** The properties whose values come from tokens: colours, spaces, fonts, font sizes, radii, shadows and durations. */
const TOKEN_PROPERTIES =
  /^(color|background(-color)?|border(-color)?|outline(-color)?|outline-offset|gap|row-gap|column-gap|padding.*|margin.*|font.*|line-height|border-radius|box-shadow|transition.*|animation.*)$/;

/** What a value may hold beside the page's own properties: no token exists for a column's or a line's width, or `0`. */
function literals(property: string, value: string): string[] {
  // A line's width and style, in the shorthand of a border or an outline.
  const line = property === 'border' || property === 'outline' ? ['solid', '1px', '2px'] : [];
  return value
    .replace(/var\(--aws-area-landing-[a-z0-9-]+\)/g, '')
    .split(/\s+/)
    .filter((part) => part !== '' && part !== '0' && part !== 'none' && !line.includes(part));
}

describe("the landing page's own CSS and Cloudscape's tokens (issue 699, R8.2)", () => {
  it("every custom property a token of the page or the mark names: declared on the area's root, in light and in dark", () => {
    const used = [
      ...importedTokens('pages/landing-page.tsx'),
      ...importedTokens('components/no-screen-mark.tsx'),
      // The mark's colour, through `Icon`'s `error` variant.
      'colorTextStatusError',
    ];
    expect(used.length).toBeGreaterThan(10);
    for (const name of used) {
      const token = TOKENS[name];
      expect(token, name).toBeDefined();
      const property = customProperty(token as string);
      expect(ROOT_BLOCK.has(property), `${name}: ${property}`).toBe(true);
      for (const mode of ['light', 'dark'] as const) {
        expect(resolve(property, mode), `${name} in ${mode}`).not.toMatch(/var\(/);
      }
    }
  });

  it("the focus indicator of a part's link, against the page's background in the same mode: at least 3:1 in each", () => {
    const focus = customProperty(tokens.colorBorderItemFocused);
    for (const background of [tokens.colorBackgroundContainerContent, tokens.colorBackgroundLayoutMain]) {
      for (const mode of ['light', 'dark'] as const) {
        const ratio = contrast(resolve(focus, mode), resolve(customProperty(background), mode));
        expect(ratio, `${background} in ${mode}`).toBeGreaterThanOrEqual(3);
      }
    }
    const focusRule = rules().find(({ selectors }) =>
      selectors.some((selector) => selector.endsWith(':focus-visible')),
    );
    expect(focusRule?.declarations).toContainEqual(['outline', '2px solid var(--aws-area-landing-focus-colour)']);
    expect(read(path.join(AREA, 'pages/landing-page.tsx'))).toContain(
      "'--aws-area-landing-focus-colour': colorBorderItemFocused",
    );
  });

  it("the quiet mark of a part without a screen: Icon's subtle colour, against the page's background, at least 3:1 in light and in dark", () => {
    const iconCss = read(path.join(STUDIO, 'node_modules/@cloudscape-design/components/icon/styles.scoped.css'));
    const mark = customProperty(tokens.colorTextIconSubtle);
    expect(iconCss).toMatch(new RegExp(`variant-subtle[^{]*\\{\\s*color: var\\(${mark}[,)]`));
    expect(read(path.join(AREA, 'pages/landing-page.tsx'))).toContain('<NoScreenMark quiet />');
    expect(read(path.join(AREA, 'components/no-screen-mark.tsx'))).toContain(
      "export const NO_SCREEN_QUIET_MARK_VARIANT = 'subtle';",
    );
    expect(ROOT_BLOCK.has(mark)).toBe(true);
    for (const background of [tokens.colorBackgroundContainerContent, tokens.colorBackgroundLayoutMain]) {
      for (const mode of ['light', 'dark'] as const) {
        const ratio = contrast(resolve(mark, mode), resolve(customProperty(background), mode));
        expect(ratio, `${background} in ${mode}`).toBeGreaterThanOrEqual(3);
      }
    }
  });

  it("every rule starts at the page's own root class; none names an awsui class, an --st-* property or a hashed one", () => {
    const all = rules();
    expect(all.length).toBeGreaterThan(0);
    for (const { selectors, declarations } of all) {
      for (const selector of selectors) {
        expect(selector.startsWith('.aws-area-landing '), selector).toBe(true);
        expect(selector).not.toMatch(/awsui/);
      }
      for (const [property, value] of declarations) {
        expect(`${property}: ${value}`).not.toMatch(/--st-|awsui/);
        for (const [, name] of value.matchAll(/var\((--[a-z0-9-]+)/g)) {
          expect(name, `${property}: ${value}`).toMatch(/^--aws-area-landing-/);
        }
      }
    }
  });

  it('every colour, space, font, radius, shadow and duration is a var(--aws-area-landing-…), no literal', () => {
    for (const { selectors, declarations } of rules()) {
      for (const [property, value] of declarations) {
        if (!TOKEN_PROPERTIES.test(property)) continue;
        expect(literals(property, value), `${selectors.join(', ')} { ${property}: ${value} }`).toEqual([]);
      }
    }
  });
});
