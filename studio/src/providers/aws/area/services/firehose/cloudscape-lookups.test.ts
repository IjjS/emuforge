import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { fireEvent, isInaccessible } from '@testing-library/react';
import { expect } from 'vitest';

// Shared by the tests of Firehose, and no test itself. It finds the parts of Cloudscape's components with Cloudscape's
// own wrappers. As a query by role does, each lookup leaves out what assistive technology cannot reach unless `hidden`
// is asked for, compares the whole name, and fails when more than one part answers to it.

type Name = string | RegExp;

interface Where {
  inside?: HTMLElement;
  /** Also take what is hidden, as the page behind an open dialog is. */
  hidden?: boolean;
}

function present<T>(value: T | null | undefined, what: string): T {
  if (value == null) throw new Error(`${what} is missing`);
  return value;
}

const answersTo = (text: string, name: Name) => (typeof name === 'string' ? text === name : name.test(text));

function onlyOne(found: HTMLElement[], name: Name): HTMLElement | null {
  if (found.length > 1) throw new Error(`${String(found.length)} parts are named ${String(name)}.`);
  return found[0] ?? null;
}

/** The Cloudscape button of that name, one that leads to an address included. */
export function queryButton(name: Name, { inside = document.body, hidden = false }: Where = {}): HTMLElement | null {
  const found = createWrapper(inside)
    .findAllButtons()
    .filter((button) => {
      const label = button.getElement().getAttribute('aria-label');
      return answersTo(label ?? button.findTextRegion()?.getElement().textContent.trim() ?? '', name);
    })
    .map((button) => button.getElement())
    .filter((element) => hidden || !isInaccessible(element));
  return onlyOne(found, name);
}

export const getButton = (name: Name, where?: Where) => present(queryButton(name, where), `button ${String(name)}`);

type Level = 1 | 2 | 3;

/** The heading text of each Cloudscape header, of that level when one is given, in order. */
export function headings(level?: Level): HTMLElement[] {
  return createWrapper()
    .findAllHeaders()
    .filter((header) => level === undefined || header.find(`h${String(level)}`) !== null)
    .map((header) => present(header.findHeadingText(), 'heading text').getElement())
    .filter((element) => !isInaccessible(element));
}

export function queryHeading(name: Name, level?: Level): HTMLElement | null {
  const found = headings(level).filter((element) => answersTo(element.textContent, name));
  return onlyOne(found, name);
}

export const getHeading = (name: Name, level?: Level) => present(queryHeading(name, level), `heading ${String(name)}`);

/** What the Cloudscape header with that heading text says below it. */
export function headerDescription(name: Name): string | undefined {
  const [header, ...others] = createWrapper()
    .findAllHeaders()
    .filter((each) => answersTo(each.findHeadingText()?.getElement().textContent ?? '', name));
  if (others.length > 0) throw new Error(`${String(others.length + 1)} headers are named ${String(name)}.`);
  return present(header, `header ${String(name)}`)
    .findDescription()
    ?.getElement().textContent;
}

/** Follow the arrow of that name in the pagination of the page's table. */
export function turnPage(name: 'Next page' | 'Previous page') {
  const pagination = present(createWrapper().findTable()?.findPagination() ?? null, 'pagination');
  const arrow = name === 'Next page' ? pagination.findNextPageButton() : pagination.findPreviousPageButton();
  expect(arrow.getElement()).toHaveAccessibleName(name);
  fireEvent.click(arrow.getElement());
}
