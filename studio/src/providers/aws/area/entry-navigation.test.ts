import type { SideNavigationProps } from '@cloudscape-design/components/side-navigation';
import { isValidElement } from 'react';
import { describe, expect, it } from 'vitest';

import { NoScreenMark, NoScreenWords } from './components/no-screen-mark';
import type { EntryGroup, ResourceEntry } from './entries';
import { entryLinks, entryNavigation, NO_SCREEN_ENTRY_STATUS } from './entry-navigation';
import type { AreaScreen, ScreenNavigation } from './screens';

function resource(label: string): ResourceEntry {
  return { label, path: `/aws/example/${label.toLowerCase()}`, listedBy: `List${label}` };
}

const widgets = resource('Widgets');
const bins = resource('Bins');
const tags = resource('Tags');
const alerts = resource('Alerts');
const navigation: ScreenNavigation = {
  header: { text: 'Example', href: '/aws/example' },
  activeHref: widgets.path,
};

function screenAt({ label, path }: ResourceEntry): AreaScreen {
  return {
    service: '/example',
    paths: [path],
    title: label,
    crumbs: [{ text: label }],
    navigation,
    Page: () => null,
  };
}

function isMark(node: unknown): boolean {
  return isValidElement(node) && node.type === NoScreenMark;
}

const subService = { name: 'Sub-service', path: '/aws/example/sub-service' };
const groups: EntryGroup[] = [
  { name: 'Example', entries: [widgets] },
  { name: 'Second', subService, entries: [bins] },
  { name: 'Third', entries: [tags] },
];

describe('navigation from service entries (issue 650, D2)', () => {
  const single = [{ entries: [widgets, tags, bins, alerts] }];
  const screens = [screenAt(bins), screenAt(widgets)];

  it('shows a single group as flat links, with built links in written order and unbuilt links by label', () => {
    const items = entryNavigation(navigation, single, screens, '/example').items;
    expect(items).toEqual([
      { type: 'link', text: 'Widgets', href: widgets.path },
      { type: 'link', text: 'Bins', href: bins.path },
      { type: 'link', text: 'Alerts', href: alerts.path, icon: expect.any(Object), info: expect.any(Object) },
      { type: 'link', text: 'Tags', href: tags.path, icon: expect.any(Object), info: expect.any(Object) },
    ]);
    // Issue 699, R5.1, R5.2: each unbuilt link carries the mark, and its info slot is not the words as its own text.
    for (const link of (items ?? []).slice(2) as SideNavigationProps.Link[]) {
      expect(isMark(link.icon)).toBe(true);
      expect(link.info).not.toBe(NO_SCREEN_ENTRY_STATUS);
      expect(isValidElement(link.info) && link.info.type === NoScreenWords).toBe(true);
    }
  });

  it('moves a newly built entry above every unbuilt entry and drops its status text', () => {
    expect(entryNavigation(navigation, single, [...screens, screenAt(alerts)], '/example').items).toEqual([
      expect.objectContaining({ href: widgets.path }),
      expect.objectContaining({ href: bins.path }),
      { type: 'link', text: 'Alerts', href: alerts.path },
      expect.objectContaining({ href: tags.path, icon: expect.any(Object), info: expect.any(Object) }),
    ]);
  });

  it('splits more than 24 unbuilt entries into ranges as before, every link in them with the mark (issue 699)', () => {
    const many = Array.from({ length: 30 }, (_, index) => resource(`${String.fromCharCode(65 + (index % 3))}${index}`));
    const items = entryNavigation(navigation, [{ entries: [widgets, ...many] }], screens, '/example').items ?? [];
    expect(items[0]).toEqual({ type: 'link', text: 'Widgets', href: widgets.path });
    const sections = items.slice(1) as SideNavigationProps.Section[];
    expect(sections.map(({ type, text }) => [type, text])).toEqual([
      ['section', 'A'],
      ['section', 'B'],
      ['section', 'C'],
    ]);
    const links = sections.flatMap(({ items }) => items) as SideNavigationProps.Link[];
    expect(links).toHaveLength(30);
    for (const link of links) {
      expect(isMark(link.icon)).toBe(true);
      expect(isValidElement(link.info) && link.info.type === NoScreenWords).toBe(true);
    }
  });

  it('gives an unbuilt entry the plain words as its status in entryLinks, which a sub-service page reads (issue 699)', () => {
    expect(entryLinks([widgets, tags], screens, '/example')).toEqual([
      { type: 'link', text: 'Widgets', href: widgets.path },
      { type: 'link', text: 'Tags', href: tags.path, info: 'No screen yet' },
    ]);
  });

  it('names each group and places the sub-service link inside its group', () => {
    expect(entryNavigation(navigation, groups, screens, '/example').items).toEqual([
      expect.objectContaining({ type: 'section', text: 'Example' }),
      expect.objectContaining({
        type: 'section',
        text: 'Second',
        items: [
          { type: 'link', text: bins.label, href: bins.path },
          {
            type: 'link',
            text: subService.name,
            href: subService.path,
            icon: expect.any(Object),
            info: expect.any(Object),
          },
        ],
      }),
      expect.objectContaining({ type: 'section', text: 'Third' }),
    ]);
  });

  it('expands the current group', () => {
    expect(entryNavigation({ ...navigation, activeHref: bins.path }, groups, screens, '/example').items).toEqual([
      expect.objectContaining({ defaultExpanded: false }),
      expect.objectContaining({ defaultExpanded: true }),
      expect.objectContaining({ defaultExpanded: false }),
    ]);
  });

  it('keeps the navigation of a service without entries unchanged', () => {
    const legacy: ScreenNavigation = {
      ...navigation,
      items: [{ type: 'link', text: widgets.label, href: widgets.path }],
    };
    expect(entryNavigation(legacy, undefined, screens, '/example')).toBe(legacy);
  });
});
