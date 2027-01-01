import { readFileSync } from 'node:fs';
import path from 'node:path';

import Select from '@cloudscape-design/components/select';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider, useIsFetching } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { RequestError } from '../../../../lib/aws/request';
import { ChoiceSelect, useChoiceField, type ChoiceSelectProps } from './choice-select';
import type { AreaConnection } from './emulator-line';
import type { ChoiceFiltering, ChoiceSource } from './use-paged-choices';
import type { TokenPage } from './use-token-listing';

// The single field with a stand-in reader and stand-in words: the reader's answers are the case's.

const ENGINE = 'http://127.0.0.1:8398';
const CONNECTION: AreaConnection = {
  result: { kind: 'connected', checkedAt: 0, emulator: { port: 9398, endpoint: 'https://127.0.0.1:9398' } },
  engineOrigin: ENGINE,
};

interface Thing {
  id: string;
  name: string;
  size: string;
  note?: string;
  disabledReason?: string;
  group?: string;
}

const thing = (id: string, name = id, size = '1', note?: string): Thing => ({
  id,
  name,
  size,
  ...(note === undefined ? {} : { note }),
});

type Reader = (text: string, token: string | undefined) => Promise<TokenPage<Thing>>;

let read: ReturnType<typeof vi.fn<Reader>>;
let chosen: (Thing | undefined)[];

function source(filtering: ChoiceFiltering | undefined): ChoiceSource<Thing> {
  return {
    key: ['test', 'things'],
    endpoint: ENGINE,
    operation: 'ListThings',
    filtering,
    read: (_endpoint, text, token) => read(text, token),
    optionOf: (each) => ({
      value: each.id,
      label: each.name,
      ...(each.note === undefined ? {} : { description: each.note }),
      tags: [each.id, `size ${each.size}`],
      ...(each.group === undefined ? {} : { group: each.group }),
      ...(each.disabledReason === undefined ? {} : { disabled: true, disabledReason: each.disabledReason }),
    }),
  };
}

interface FieldOptions extends Pick<
  ChoiceSelectProps<Thing>,
  'fixed' | 'fixedDescription' | 'triggerVariant' | 'lockedBy' | 'none' | 'held' | 'onOpen'
> {
  filtering?: ChoiceFiltering;
  readAgainOnOpen?: boolean;
  byPrefix?: boolean;
}

function Field({ filtering = 'sent', readAgainOnOpen, byPrefix, ...options }: FieldOptions) {
  const [value, setValue] = useState<Thing>();
  return (
    <ChoiceSelect<Thing>
      source={{ ...source(filtering), readAgainOnOpen, byPrefix }}
      connection={CONNECTION}
      things="things"
      placeholder="Choose a thing"
      value={value}
      {...options}
      onChange={(choice) => {
        chosen.push(choice);
        setValue(choice);
      }}
    />
  );
}

/** How many reads are in flight, for a case that must know a read has ended while the closed field shows nothing of it. */
function ReadsInFlight() {
  return <span data-testid="reads-in-flight">{useIsFetching()}</span>;
}

function open(options: FieldOptions = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(<Field {...options} />, {
    wrapper: ({ children }) => (
      <QueryClientProvider client={client}>
        {children}
        <ReadsInFlight />
      </QueryClientProvider>
    ),
  });
  return (changes: Partial<FieldOptions>) => view.rerender(<Field {...options} {...changes} />);
}

const PAGE = createWrapper(document.body);
const text = (element: Element | null | undefined) => (element?.textContent ?? '').replace(/\s+/g, ' ').trim();

function select() {
  const found = PAGE.findSelect();
  if (found === null) {
    throw new Error('no select');
  }
  return found;
}

function shown(): string[] {
  return (select().findDropdown().findOptions() ?? []).map((option) => text(option.findLabel().getElement()));
}

function expectOptions(labelsByValue: Record<string, string>) {
  const dropdown = select().findDropdown();
  expect(dropdown.findOptions()).toHaveLength(Object.keys(labelsByValue).length);
  for (const [value, label] of Object.entries(labelsByValue)) {
    expect(text(dropdown.findOptionByValue(value)?.findLabel().getElement())).toBe(label);
  }
}

function dropdownText(): string {
  return text(select().findDropdown().getElement());
}

function statusText(): string {
  return select().findDropdown().findFooterRegion()?.getElement().textContent ?? '';
}

/** The one control in the footer of the field's own list, whose name is "Retry": Cloudscape's, or that of the box. */
function onlyRetry(from: 'status' | 'box'): HTMLElement {
  const dropdown = select().findDropdown();
  const footer = (from === 'status' ? dropdown.findFooterRegion() : select().findDropdownFooter())?.getElement();
  if (footer === undefined) throw new Error('no footer');
  const retry =
    from === 'status'
      ? select().findErrorRecoveryButton()?.getElement()
      : within(footer).getByRole('button', { name: 'Retry' });
  if (retry === undefined) throw new Error('no "Retry"');
  expect(within(footer).getAllByRole('button')).toEqual([retry]);
  expect(retry).toHaveAccessibleName('Retry');
  return retry;
}

function triggerText(): string {
  return text(select().findTrigger().getElement());
}

beforeEach(() => {
  read = vi.fn<Reader>();
  chosen = [];
});

describe('ChoiceSelect', () => {
  it('labels choices with their identities and keeps the stored name as the selected value', async () => {
    const oneSpace = thing('a b');
    const twoSpaces = thing('a  b');
    const identity = 'a\\u0020\\u0020b';
    read.mockResolvedValue({ items: [oneSpace, twoSpaces] });
    open();
    select().openDropdown();
    await waitFor(() => expect(shown()).toEqual(['a b', identity]));

    expect(select().findDropdown().findOptionByValue(twoSpaces.id)?.findLabel().getElement().textContent).toBe(
      identity,
    );
    expect(select().findDropdown().findOptionByValue(oneSpace.id)?.findLabel().getElement().textContent).toBe('a b');
    select().selectOptionByValue(twoSpaces.id);
    expect(triggerText()).toBe(identity);
    expect(chosen).toEqual([twoSpaces]);
  });

  it('selects the two-space name by keyboard immediately after entering the filter', async () => {
    const oneSpace = thing('id-1', 'a b');
    const twoSpaces = thing('id-2', 'a  b');
    read.mockResolvedValue({ items: [oneSpace, twoSpaces] });
    open({ filtering: 'local' });
    select().openDropdown();
    await waitFor(() => expect(shown()).toEqual(['a b', 'a\\u0020\\u0020b']));

    const input = select().findFilteringInput();
    const native = input?.findNativeInput()?.getElement();
    if (!input || !native) throw new Error('no filtering input');
    act(() => native.focus());
    input.setInputValue(twoSpaces.name);
    expect(native).toHaveFocus();
    const dropdown = select().findDropdown();
    expect(dropdown.findOptionByValue(oneSpace.id)).toBeNull();
    expect(dropdown.findOptionByValue(twoSpaces.id)).not.toBeNull();
    fireEvent.keyDown(native, { key: 'ArrowDown', code: 'ArrowDown', keyCode: 40 });
    fireEvent.keyDown(native, { key: 'Enter', code: 'Enter', keyCode: 13 });

    expect(chosen).toEqual([twoSpaces]);
    expect(triggerText()).toBe('a\\u0020\\u0020b');
  });

  it('filters by the stored name, id or description and shows the escaped label with the usual option details', async () => {
    const identity = 'a\\u0020\\u0020b';
    read.mockResolvedValue({ items: [thing('id-1', 'a b', '1', 'Primary'), thing('id-2', 'a  b', '2', 'Replica')] });
    open({ filtering: 'local' });
    select().openDropdown();
    await waitFor(() => expect(shown()).toEqual(['a b', identity]));

    const input = select().findFilteringInput();
    input?.setInputValue('a  b');
    await waitFor(() => expect(shown()).toEqual([identity]));
    const option = select().findDropdown().findOptionByValue('id-2')?.getElement();
    expect(option?.textContent).not.toContain('a  b');
    expect(option).toHaveTextContent(identity);
    expect(option).toHaveTextContent('Replica');
    expect(option).toHaveTextContent('id-2');
    expect(option).toHaveTextContent('size 2');

    input?.setInputValue('ID-1');
    await waitFor(() => expect(shown()).toEqual(['a b']));
    input?.setInputValue('Replica');
    await waitFor(() => expect(shown()).toEqual([identity]));
    input?.setInputValue('missing');
    expect(statusText()).toBe('No things match');
    input?.setInputValue('');
    await waitFor(() => expect(shown()).toEqual(['a b', identity]));
    expect(read.mock.calls).toEqual([['', undefined]]);
  });

  it('shows loading and retry for a local source and says "No things" when the successful read is empty', async () => {
    let reject: (error: Error) => void = () => undefined;
    read.mockImplementationOnce(
      () =>
        new Promise((_resolve, fail) => {
          reject = fail;
        }),
    );
    read.mockResolvedValueOnce({ items: [] });
    open({ filtering: 'local' });
    select().openDropdown();
    await waitFor(() => expect(statusText()).toBe('Loading things'));

    reject(new RequestError({ kind: 'other', operation: 'ListThings', code: 'Broken' }));
    await waitFor(() => {
      const footer = select().findDropdown().findFooterRegion()?.getElement();
      const status = footer && createWrapper(footer).findStatusIndicator()?.getElement();
      expect(status?.textContent?.trim()).toBe('The things could not be loaded: Broken');
    });
    const retry = select().findErrorRecoveryButton();
    expect(retry?.getElement()).toHaveAccessibleName('Retry');
    retry?.click();
    await waitFor(() => expect(statusText()).toBe('No things'));
  });

  it('filters a fixed first choice even when the source is empty, restoring it when the text is cleared', async () => {
    read.mockResolvedValue({ items: [] });
    open({ filtering: 'local', fixed: 'No key pair' });
    select().openDropdown();
    await waitFor(() => expect(statusText()).toBe('No things'));

    const input = select().findFilteringInput();
    input?.setInputValue('missing');
    expect(statusText()).toBe('No things match');
    expect(shown()).toEqual([]);
    input?.setInputValue('');
    await waitFor(() => expect(shown()).toEqual(['No key pair']));
  });

  it('matches a fixed first choice by label alongside a source with options', async () => {
    read.mockResolvedValue({ items: [thing('id-1', 'existing key', '2', 'Replica')] });
    open({ filtering: 'local', fixed: 'No key pair' });
    select().openDropdown();
    await waitFor(() => expect(shown()).toEqual(['No key pair', 'existing key']));
    const option = select().findDropdown().findOptionByValue('id-1')?.getElement();
    expect(option).toHaveTextContent('Replica');
    expect(option).toHaveTextContent('size 2');

    select().findFilteringInput()?.setInputValue('pair');
    await waitFor(() => expect(shown()).toEqual(['No key pair']));
  });

  it('offers another page when a local filter hides the first page and narrows the new options too', async () => {
    read.mockResolvedValueOnce({ items: [thing('id-1', 'one')], next: 'next' });
    read.mockResolvedValueOnce({ items: [thing('id-2', 'a  b'), thing('id-3', 'three')] });
    open({ filtering: 'local' });
    select().openDropdown();
    await waitFor(() => expect(shown()).toEqual(['one']));

    select().findFilteringInput()?.setInputValue('a  b');
    await waitFor(() => expect(shown()).toEqual([]));
    const footer = select().findDropdownFooter()?.getElement();
    const loadMore = footer && createWrapper(footer).findButton();
    expect(loadMore?.getElement()).toHaveAccessibleName('Load more');
    loadMore?.click();
    await waitFor(() => expect(shown()).toEqual(['a\\u0020\\u0020b']));
    expect(read.mock.calls).toEqual([
      ['', undefined],
      ['', 'next'],
    ]);
  });

  it('sends the typed text with both spaces to a remote source', async () => {
    read.mockResolvedValue({ items: [] });
    open({ filtering: 'sent' });
    select().openDropdown();
    await waitFor(() => expect(read).toHaveBeenCalledWith('', undefined));
    select().findFilteringInput()?.setInputValue('a  b');
    await waitFor(() => expect(read).toHaveBeenLastCalledWith('a  b', undefined));
  });

  it('opened → "Loading {things}", then the first page\'s choices, each with its label and its further values', async () => {
    let answer: (page: TokenPage<Thing>) => void = () => undefined;
    read.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    open();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(read).not.toHaveBeenCalled();
    expect(triggerText()).toBe('Choose a thing');
    select().openDropdown();
    await waitFor(() => {
      expect(dropdownText()).toContain('Loading things');
    });
    expect(read).toHaveBeenCalledWith('', undefined);
    act(() => {
      answer({ items: [thing('t-1', 'alpha', '2'), thing('t-2', 'beta')] });
    });
    await waitFor(() => {
      expect(shown()).toEqual(['alpha', 'beta']);
    });
    const first = select().findDropdown().findOptionByValue('t-1');
    expect(text(first?.getElement())).toContain('t-1');
    expect(text(first?.getElement())).toContain('size 2');
    select().selectOptionByValue('t-2');
    expect(chosen).toEqual([thing('t-2', 'beta')]);
    expect(triggerText()).toContain('beta');
  });

  it('"Load more" at the end while a token remains → the next page added below', async () => {
    read.mockResolvedValueOnce({ items: [thing('a')], next: 'tok-1' }).mockResolvedValueOnce({ items: [thing('b')] });
    open();
    select().openDropdown();
    await waitFor(() => {
      expect(shown()).toEqual(['a']);
    });
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
    await waitFor(() => {
      expect(shown()).toEqual(['a', 'b']);
    });
    expect(read).toHaveBeenLastCalledWith('', 'tok-1');
    expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull();
  });

  it('a text typed → the choices start again for that text; none → "No {things} match"; none without a text → "No {things}"', async () => {
    read.mockImplementation((typed) =>
      Promise.resolve(
        typed === ''
          ? { items: [thing('a')], next: 'tok-1' }
          : typed === 'or'
            ? { items: [thing('orders')] }
            : { items: [] },
      ),
    );
    open();
    select().openDropdown();
    await waitFor(() => {
      expect(shown()).toEqual(['a']);
    });
    select().findFilteringInput()?.setInputValue('or');
    await waitFor(() => {
      expect(shown()).toEqual(['orders']);
    });
    expect(read).toHaveBeenLastCalledWith('or', undefined);
    select().findFilteringInput()?.setInputValue('zz');
    await waitFor(() => {
      expect(dropdownText()).toContain('No things match');
    });

    read.mockResolvedValue({ items: [] });
    select().findFilteringInput()?.setInputValue('');
    await waitFor(() => {
      expect(read).toHaveBeenLastCalledWith('', undefined);
    });
    await waitFor(() => {
      expect(dropdownText()).toContain('No things');
    });
    expect(dropdownText()).not.toContain('match');
  });

  it('a source that matches the start of a name says so in the filter and when nothing matches, and sends the text as typed', async () => {
    read.mockResolvedValueOnce({ items: [thing('orders-dlq')] }).mockResolvedValue({ items: [] });
    open({ byPrefix: true });
    select().openDropdown();
    await waitFor(() => expectOptions({ 'orders-dlq': 'orders-dlq' }));
    const input = select().findFilteringInput()?.findNativeInput().getElement();
    expect(input).toHaveAttribute('placeholder', 'Find things by name prefix');
    expect(input).toHaveAccessibleName('Find things by name prefix');

    select().findFilteringInput()?.setInputValue('dlq');
    await waitFor(() => expect(dropdownText()).toContain('No things have a name that starts with "dlq"'));
    expect(read.mock.calls).toEqual([
      ['', undefined],
      ['dlq', undefined],
    ]);
  });

  it('a source that does not match by the start of a name keeps the plain words', async () => {
    read.mockResolvedValueOnce({ items: [thing('a')] }).mockResolvedValue({ items: [] });
    open();
    select().openDropdown();
    await waitFor(() => expectOptions({ a: 'a' }));
    expect(select().findFilteringInput()?.findNativeInput().getElement()).toHaveAttribute('placeholder', 'Find things');
    select().findFilteringInput()?.setInputValue('dlq');
    await waitFor(() => expect(dropdownText()).toContain('No things match'));
    expect(dropdownText()).not.toContain('starts with');
  });

  it('a failed page → "The {things} could not be loaded" with "Retry", the choices already shown kept', async () => {
    read
      .mockResolvedValueOnce({ items: [thing('a')], next: 'tok-1' })
      .mockRejectedValueOnce(
        new RequestError({ kind: 'other', operation: 'ListThings', code: 'Throttling', message: 'slow' }),
      )
      .mockResolvedValueOnce({ items: [thing('b')] });
    open();
    select().openDropdown();
    await waitFor(() => {
      expect(shown()).toEqual(['a']);
    });
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
    await waitFor(() => {
      expect(dropdownText()).toContain('The things could not be loaded');
    });
    expect(dropdownText()).toContain('Throttling: slow');
    expect(shown()).toEqual(['a']);
    const retry = select().findErrorRecoveryButton();
    expect(text(retry?.getElement())).toBe('Retry');
    retry?.click();
    await waitFor(() => {
      expect(shown()).toEqual(['a', 'b']);
    });
    expect(read).toHaveBeenLastCalledWith('', 'tok-1');
  });

  it("a failed page that is not implemented names the operation; one refused shows the engine's reason", async () => {
    read
      .mockRejectedValueOnce(new RequestError({ kind: 'not-implemented', operation: 'ListThings' }))
      .mockRejectedValueOnce(
        new RequestError({ kind: 'access-denied', operation: 'ListThings', message: 'User is not allowed to list' }),
      );
    open();
    select().openDropdown();
    await waitFor(() => {
      expect(dropdownText()).toContain(
        'The things could not be loaded: Not implemented by the emulator. The emulator answered 501 Not Implemented for ListThings.',
      );
    });
    select().findErrorRecoveryButton()?.click();
    await waitFor(() => {
      expect(dropdownText()).toContain(
        'The things could not be loaded: Access denied. ListThings was refused: User is not allowed to list',
      );
    });
  });

  it('a field given no filter takes no typed text, and its choices are the pages read', async () => {
    read.mockResolvedValueOnce({ items: [thing('a'), thing('b')] });
    open({ filtering: 'none' });
    select().openDropdown();
    await waitFor(() => {
      expect(shown()).toEqual(['a', 'b']);
    });
    expect(select().findFilteringInput()).toBeNull();
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('a fixed first choice, when the field is given one, is offered above the others and is the choice at start', async () => {
    read.mockResolvedValueOnce({ items: [thing('a')] });
    open({ fixed: 'Nothing chosen' });
    expect(triggerText()).toBe('Nothing chosen');
    select().openDropdown();
    await waitFor(() => {
      expect(shown()).toEqual(['Nothing chosen', 'a']);
    });
    select().selectOptionByValue('a');
    expect(triggerText()).toContain('a');
    select().openDropdown();
    select().selectOptionByValue('');
    expect(chosen).toEqual([thing('a'), undefined]);
    expect(triggerText()).toBe('Nothing chosen');
  });

  it('a fixed first choice with nothing read → "No {things}" at the list\'s end', async () => {
    read.mockResolvedValueOnce({ items: [] });
    open({ fixed: 'Nothing chosen' });
    select().openDropdown();
    await waitFor(() => {
      expect(dropdownText()).toContain('No things');
    });
    expect(shown()).toEqual(['Nothing chosen']);
  });

  it('a choice made stays shown as chosen after the text or the list changes', async () => {
    read.mockImplementation((typed) =>
      Promise.resolve(
        typed === '' ? { items: [thing('a', 'alpha'), thing('b', 'beta')] } : { items: [thing('c', 'gamma')] },
      ),
    );
    open();
    select().openDropdown();
    await waitFor(() => {
      expect(shown()).toEqual(['alpha', 'beta']);
    });
    select().selectOptionByValue('b');
    select().openDropdown();
    select().findFilteringInput()?.setInputValue('ga');
    await waitFor(() => {
      expect(shown()).toEqual(['gamma']);
    });
    expect(triggerText()).toContain('beta');
  });

  it("without a trigger variant → the closed field shows the chosen option's label alone, as before", async () => {
    read.mockResolvedValueOnce({ items: [thing('t-1', 'alpha', '2', 'the first')] });
    open();
    select().openDropdown();
    await waitFor(() => {
      expect(shown()).toEqual(['alpha']);
    });
    select().selectOptionByValue('t-1');
    expect(triggerText()).toBe('alpha');
  });

  it('with the trigger variant "option" → the closed field shows the chosen option\'s label, its description and its tags', async () => {
    read.mockResolvedValueOnce({ items: [thing('t-1', 'alpha', '2', 'the first')] });
    open({ triggerVariant: 'option' });
    select().openDropdown();
    await waitFor(() => {
      expect(shown()).toEqual(['alpha']);
    });
    select().selectOptionByValue('t-1');
    expect(triggerText()).toContain('alpha');
    expect(triggerText()).toContain('the first');
    expect(triggerText()).toContain('t-1');
    expect(triggerText()).toContain('size 2');
  });
});

describe('described and dependent choices', () => {
  it.each([
    ["The emulator's default", '18.3, the version the emulator creates when none is sent.'],
    ['Chosen by the emulator', 'The emulator puts the cluster in its subnet group named default.'],
    ['Default VPC', 'The emulator creates the group in its default VPC, vpc-0123456789abcdef0.'],
  ])('wraps the selected %s description and retains it in the open list', async (fixed, description) => {
    read.mockResolvedValue({ items: [thing('a')] });
    open({ fixed, fixedDescription: description });
    expect(triggerText()).toContain(fixed);
    const help = screen.getByText(description);
    expect(select().findTrigger().getElement()).toContainElement(help);
    expect(help).toHaveStyle({ whiteSpace: 'normal', overflowWrap: 'anywhere' });

    select().openDropdown();
    await waitFor(() => expectOptions({ '': fixed, a: 'a' }));
    const fixedOption = select().findDropdown().findOptionByValue('');
    expect(fixedOption?.findDescription()?.getElement()).toHaveTextContent(description);
    select().selectOptionByValue('a');
    expect(triggerText()).not.toContain(description);
  });

  it('shows a disabled option and its reason and does not choose it', async () => {
    read.mockResolvedValue({ items: [{ ...thing('a'), disabledReason: 'Already used' }] });
    open();
    select().openDropdown();
    await waitFor(() => {
      const option = select().findDropdown().findOptionByValue('a')?.getElement().closest('[role="option"]');
      expect(option).toHaveAttribute('aria-disabled', 'true');
      expect(option).toHaveAccessibleDescription('Already used');
    });
    select().selectOptionByValue('a');
    expect(chosen).toEqual([]);
  });

  it('is locked until the named parent is chosen', async () => {
    read.mockResolvedValue({ items: [thing('a')] });
    const update = open({ lockedBy: 'VPC', fixed: 'No choice' });
    expect(select().findTrigger().getElement()).toBeDisabled();
    expect(triggerText()).toBe('Choose VPC first');
    select().openDropdown();
    expect(read).not.toHaveBeenCalled();

    update({ lockedBy: undefined });
    select().openDropdown();
    await waitFor(() => expectOptions({ '': 'No choice', a: 'a' }));
    expect(read).toHaveBeenCalledTimes(1);
  });

  it.each([undefined, 'Nothing chosen'])('uses the custom empty words with fixed choice %s', async (fixed) => {
    read.mockResolvedValue({ items: [] });
    open({ fixed, none: 'No security groups in vpc-1' });
    select().openDropdown();
    await waitFor(() => expect(dropdownText()).toContain('No security groups in vpc-1'));
  });

  it('shows the holding status and locks the options while keeping the chosen value', async () => {
    read.mockResolvedValue({ items: [thing('a'), thing('b')] });
    const update = open({ fixed: 'No choice' });
    select().openDropdown();
    await waitFor(() => expectOptions({ '': 'No choice', a: 'a', b: 'b' }));
    select().selectOptionByValue('a');
    update({ held: 'Checking VPC' });
    expect(triggerText()).toBe('a');
    expect(screen.getByRole('status')).toHaveTextContent('Checking VPC');

    select().openDropdown();
    const dropdown = select().findDropdown();
    expect(dropdown.findOptions()).toHaveLength(3);
    for (const value of ['', 'a', 'b']) {
      const option = dropdown.findOptionByValue(value)?.getElement().closest('[role="option"]');
      expect(option).toHaveAttribute('aria-disabled', 'true');
    }
    select().selectOptionByValue('b');
    expect(chosen).toEqual([thing('a')]);

    update({ held: undefined });
    select().selectOptionByValue('b');
    expect(chosen).toEqual([thing('a'), thing('b')]);
  });
});

describe('option groups', () => {
  const named = (id: string, group?: string): Thing => ({ ...thing(id), ...(group === undefined ? {} : { group }) });

  it('gathers the choices that name a group under its heading, the group where its first choice stood', async () => {
    read.mockResolvedValue({ items: [named('a1', 'A'), named('b1', 'B'), named('a2', 'A'), named('b2', 'B')] });
    open();
    select().openDropdown();
    await waitFor(() => expect(select().findDropdown().findGroups()).toHaveLength(2));
    const dropdown = select().findDropdown();
    expect(dropdown.findGroups().map((group) => text(group.getElement()))).toEqual(['A', 'B']);
    expect(shown()).toEqual(['a1', 'a2', 'b1', 'b2']);
    select().selectOptionByValue('b2');
    expect(chosen.map((each) => each?.id)).toEqual(['b2']);
  });

  it('lists choices that name no group flat, as before', async () => {
    read.mockResolvedValue({ items: [named('x'), named('y')] });
    open();
    select().openDropdown();
    await waitFor(() => expect(shown()).toEqual(['x', 'y']));
    expect(select().findDropdown().findGroups()).toHaveLength(0);
  });
});

describe('openings', () => {
  it('reads again after Esc even if the trigger retains focus', async () => {
    read.mockResolvedValueOnce({ items: [thing('a')] }).mockResolvedValueOnce({ items: [thing('b')] });
    open({ readAgainOnOpen: true });
    select().openDropdown();
    await waitFor(() => expectOptions({ a: 'a' }));
    const filter = screen.getByRole('combobox');
    fireEvent.keyDown(filter, { key: 'Escape', code: 'Escape', keyCode: 27 });
    expect(select().findTrigger().getElement()).toHaveFocus();

    select().openDropdown();
    await waitFor(() => expectOptions({ b: 'b' }));
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('focus alone does not read and a later opening sees a change made after focus', async () => {
    read.mockResolvedValue({ items: [thing('a')] });
    open({ readAgainOnOpen: true });
    select().openDropdown();
    await waitFor(() => expectOptions({ a: 'a' }));
    select().closeDropdown();
    act(() => {
      (document.activeElement as HTMLElement | null)?.blur();
      select().findTrigger().focus();
    });
    expect(read).toHaveBeenCalledTimes(1);

    read.mockResolvedValue({ items: [thing('a'), thing('b')] });
    select().openDropdown();
    await waitFor(() => expectOptions({ a: 'a', b: 'b' }));
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('reads an unmarked source once and calls onOpen once per opening', async () => {
    read.mockResolvedValue({ items: [thing('a')] });
    const onOpen = vi.fn();
    open({ onOpen });
    select().openDropdown();
    await waitFor(() => expectOptions({ a: 'a' }));
    expect(onOpen).toHaveBeenCalledTimes(1);
    select().closeDropdown();
    select().openDropdown();
    await waitFor(() => expect(onOpen).toHaveBeenCalledTimes(2));
    expect(read).toHaveBeenCalledTimes(1);
  });
});

describe('"Load more" by keyboard', () => {
  // Cloudscape reads a key by its code number, which user-event does not send.
  const ENTER = 13;
  const ESCAPE = 27;

  function loadMoreButton() {
    const footer = select().findDropdownFooter()?.getElement();
    return footer === undefined ? null : createWrapper(footer).findButton();
  }

  /** What holds the focus while the list is open: the filter, or the list of a field that takes no typed text. */
  function listFocus(filtering: ChoiceFiltering): HTMLElement {
    const target =
      filtering === 'none'
        ? select().findDropdown().findOptionsContainer()?.getElement()
        : select().findFilteringInput()?.findNativeInput().getElement();
    if (target === undefined) throw new Error('nothing in the list takes focus');
    return target;
  }

  /** Opens the field on a first page of one choice and presses "Load more" with Enter; the next page waits. */
  async function pressLoadMore(filtering: ChoiceFiltering) {
    let answer: (page: TokenPage<Thing>) => void = () => undefined;
    let refuse: (error: Error) => void = () => undefined;
    read.mockResolvedValueOnce({ items: [thing('a')], next: 'tok-1' }).mockImplementationOnce(
      () =>
        new Promise((resolve, reject) => {
          answer = resolve;
          refuse = reject;
        }),
    );
    const user = userEvent.setup();
    open({ filtering });
    select().openDropdown();
    await waitFor(() => expectOptions({ a: 'a' }));
    expect(listFocus(filtering)).toHaveFocus();
    await user.tab();
    expect(loadMoreButton()?.getElement()).toHaveFocus();
    await user.keyboard('{Enter}');
    await waitFor(() => expect(statusText()).toBe('Loading things'));
    expect(loadMoreButton()).toBeNull();
    return {
      user,
      answer: (page: TokenPage<Thing>) => act(() => answer(page)),
      refuse: () => act(() => refuse(new RequestError({ kind: 'other', operation: 'ListThings', code: 'Broken' }))),
    };
  }

  it.each<ChoiceFiltering>(['sent', 'local', 'none'])(
    'filter "%s": focus stays in the open list while the page is read and once it is added',
    async (filtering) => {
      const { user, answer } = await pressLoadMore(filtering);
      expect(listFocus(filtering)).toHaveFocus();

      answer({ items: [thing('b')], next: 'tok-2' });
      await waitFor(() => expectOptions({ a: 'a', b: 'b' }));
      expect(select().findDropdown().findOpenDropdown()).not.toBeNull();
      expect(listFocus(filtering)).toHaveFocus();
      await user.tab();
      expect(loadMoreButton()?.getElement()).toHaveFocus();
      expect(read.mock.calls).toEqual([
        ['', undefined],
        ['', 'tok-1'],
      ]);
    },
  );

  it.each<ChoiceFiltering>(['sent', 'local', 'none'])(
    'filter "%s": after a failed page Tab goes on to "Retry", which reads that page again',
    async (filtering) => {
      const { user, refuse } = await pressLoadMore(filtering);
      refuse();
      await waitFor(() => expect(select().findErrorRecoveryButton()).not.toBeNull());
      expect(listFocus(filtering)).toHaveFocus();
      await user.tab();
      const retry = select().findErrorRecoveryButton();
      expect(retry?.getElement()).toHaveFocus();

      read.mockResolvedValueOnce({ items: [thing('b')] });
      retry?.keydown(ENTER);
      await waitFor(() => expectOptions({ a: 'a', b: 'b' }));
      expect(listFocus(filtering)).toHaveFocus();
      expect(read).toHaveBeenLastCalledWith('', 'tok-1');
    },
  );

  it.each(['answers', 'fails'])('closed while the page is read → focus is not taken back when it %s', async (end) => {
    const { answer, refuse } = await pressLoadMore('sent');
    select().findFilteringInput()?.findNativeInput().keydown(ESCAPE);
    const trigger = select().findTrigger().getElement();
    expect(select().findDropdown().findOpenDropdown()).toBeNull();
    expect(trigger).toHaveFocus();

    expect(screen.getByTestId('reads-in-flight')).toHaveTextContent('1');
    if (end === 'answers') answer({ items: [thing('b')] });
    else refuse();
    await waitFor(() => expect(screen.getByTestId('reads-in-flight')).toHaveTextContent('0'));
    expect(trigger).toHaveFocus();
    expect(select().findDropdown().findOpenDropdown()).toBeNull();
    // Read at once, without a wait: the field had already taken the end of the read when the focus was checked.
    select().openDropdown();
    expect(shown()).toEqual(end === 'answers' ? ['a', 'b'] : ['a']);
    expect(text(select().findDropdown().findFooterRegion()?.getElement())).toBe(
      end === 'answers' ? '' : 'The things could not be loaded: Broken Retry',
    );
  });
});

describe('the open list and the page', () => {
  const filter = () => {
    const input = select().findFilteringInput()?.findNativeInput().getElement();
    if (input === undefined) throw new Error('no filter');
    return input;
  };
  const loadMore = () => {
    const footer = select().findDropdownFooter()?.getElement();
    if (footer === undefined) throw new Error('no footer');
    const button = createWrapper(footer).findButton();
    expect(button?.getElement()).toHaveTextContent('Load more');
    button?.click();
  };
  /** A first page of one choice, then a further page that waits for the case's answer. */
  const holdSecondPage = () => {
    let answer: (page: TokenPage<Thing>) => void = () => undefined;
    let refuse: (error: Error) => void = () => undefined;
    read.mockResolvedValueOnce({ items: [thing('a')], next: 'tok-1' }).mockImplementationOnce(
      () =>
        new Promise((resolve, reject) => {
          answer = resolve;
          refuse = reject;
        }),
    );
    return {
      answer: (page: TokenPage<Thing>) => act(() => answer(page)),
      refuse: () => act(() => refuse(new RequestError({ kind: 'other', operation: 'ListThings', code: 'Broken' }))),
    };
  };
  /** The filter's scrolls into view, each with the choices rendered as it ran. jsdom has no `scrollIntoView`. */
  const watchScrolls = () => {
    const listed: string[][] = [];
    const scrollIntoView = vi.fn(() => {
      listed.push(shown());
    });
    filter().scrollIntoView = scrollIntoView;
    return { scrollIntoView, listed };
  };
  const resize = (height: number) => {
    vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(height);
    fireEvent(window, new Event('resize'));
  };
  const OPENINGS = [
    ['a press', () => select().openDropdown()],
    ['the keyboard', () => select().findTrigger().keydown(13)],
  ] as const;

  let scrolls: ReturnType<typeof vi.spyOn>[];
  beforeEach(() => {
    scrolls = [
      vi.spyOn(window, 'scrollBy').mockImplementation(() => undefined),
      vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined),
    ];
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });
  const expectPageNotScrolled = () => {
    for (const scroll of scrolls) expect(scroll).not.toHaveBeenCalled();
  };

  it.each([
    ['a press', () => loadMore()],
    [
      'the keyboard',
      async () => {
        const user = userEvent.setup();
        await user.tab();
        await user.keyboard('{Enter}');
      },
    ],
  ])(
    '"Load more" by %s gives the filter the focus once and brings it into view, again once the choices are rendered',
    async (_, press) => {
      const { answer } = holdSecondPage();
      open();
      select().openDropdown();
      await waitFor(() => expectOptions({ a: 'a' }));
      const focus = vi.spyOn(filter(), 'focus');
      const { scrollIntoView, listed } = watchScrolls();
      await press();
      await waitFor(() => expect(statusText()).toBe('Loading things'));
      expect(filter()).toHaveFocus();
      expect(focus.mock.calls).toEqual([[{ preventScroll: true }]]);
      expect(scrollIntoView.mock.calls).toEqual([[{ block: 'nearest' }]]);
      expect(focus.mock.invocationCallOrder[0]).toBeLessThan(scrollIntoView.mock.invocationCallOrder[0] ?? 0);

      answer({ items: [thing('b')], next: 'tok-2' });
      await waitFor(() => expectOptions({ a: 'a', b: 'b' }));
      expect(scrollIntoView.mock.calls).toEqual([[{ block: 'nearest' }], [{ block: 'nearest' }]]);
      expect(listed).toEqual([['a'], ['a', 'b']]);
      expect(filter()).toHaveFocus();
      expect(focus).toHaveBeenCalledTimes(1);
    },
  );

  it('a failed further page → the filter is brought into view again only once "Retry" has added the choices', async () => {
    const { refuse } = holdSecondPage();
    open();
    select().openDropdown();
    await waitFor(() => expectOptions({ a: 'a' }));
    const { listed } = watchScrolls();
    loadMore();
    await waitFor(() => expect(statusText()).toBe('Loading things'));
    refuse();
    await waitFor(() => expect(select().findErrorRecoveryButton()).not.toBeNull());
    expect(listed).toEqual([['a']]);

    read.mockResolvedValueOnce({ items: [thing('b')] });
    select().findErrorRecoveryButton()?.click();
    await waitFor(() => expectOptions({ a: 'a', b: 'b' }));
    expect(filter()).toHaveFocus();
    expect(listed).toEqual([['a'], ['a', 'b']]);
  });

  it.each([
    ['closed', false],
    ['closed and opened again', true],
  ])('%s while the further page is read → its choices neither scroll the page nor move the focus', async (_, again) => {
    const { answer } = holdSecondPage();
    open();
    select().openDropdown();
    await waitFor(() => expectOptions({ a: 'a' }));
    const { scrollIntoView } = watchScrolls();
    loadMore();
    await waitFor(() => expect(statusText()).toBe('Loading things'));
    // Escape, which Cloudscape reads by its code number.
    select().findFilteringInput()?.findNativeInput().keydown(27);
    const trigger = select().findTrigger().getElement();
    // Awaited so that the field's own observer of the trigger has seen the closing before the next opening.
    await act(() => Promise.resolve());
    expect(select().findDropdown().findOpenDropdown()).toBeNull();
    if (again) select().openDropdown();
    const holder = again ? filter() : trigger;
    expect(holder).toHaveFocus();

    answer({ items: [thing('b')] });
    await waitFor(() => expect(screen.getByTestId('reads-in-flight')).toHaveTextContent('0'));
    expect(holder).toHaveFocus();
    if (!again) select().openDropdown();
    expect(shown()).toEqual(['a', 'b']);
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
  });

  it('the focus moved to another control of the open list while the further page is read → nothing scrolls', async () => {
    const { answer } = holdSecondPage();
    open({ filtering: 'local' });
    select().openDropdown();
    await waitFor(() => expectOptions({ a: 'a' }));
    select().findFilteringInput()?.setInputValue('a');
    const { scrollIntoView } = watchScrolls();
    loadMore();
    await waitFor(() => expect(statusText()).toBe('Loading things'));
    const clear = select().findFilteringInput()?.findClearButton()?.getElement();
    act(() => clear?.focus());
    expect(clear).toHaveFocus();

    answer({ items: [thing('ab')] });
    await waitFor(() => expectOptions({ a: 'a', ab: 'ab' }));
    expect(select().findDropdown().findOpenDropdown()).not.toBeNull();
    expect(clear).toHaveFocus();
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
  });

  it('the focus moved out of the field while the further page is read → it stays there and nothing scrolls', async () => {
    const { answer } = holdSecondPage();
    open();
    render(<button type="button">Elsewhere</button>);
    select().openDropdown();
    await waitFor(() => expectOptions({ a: 'a' }));
    const { scrollIntoView } = watchScrolls();
    loadMore();
    await waitFor(() => expect(statusText()).toBe('Loading things'));
    const elsewhere = screen.getByRole('button', { name: 'Elsewhere' });
    act(() => elsewhere.focus());

    answer({ items: [thing('b')] });
    await waitFor(() => expect(screen.getByTestId('reads-in-flight')).toHaveTextContent('0'));
    expect(elsewhere).toHaveFocus();
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
  });

  it.each(OPENINGS.flatMap(([name, opens]) => [256, 400, 800].map((height) => [name, height, opens] as const)))(
    'opened by %s in a window %i high → the page stays, the filter has the focus, and a choice of a further page is made',
    async (_name, height, opens) => {
      resize(height);
      read.mockResolvedValueOnce({ items: [thing('a')], next: 'tok-1' }).mockResolvedValueOnce({ items: [thing('b')] });
      open();
      opens();
      await waitFor(() => expectOptions({ a: 'a' }));
      expect(filter()).toHaveFocus();
      loadMore();
      await waitFor(() => expectOptions({ a: 'a', b: 'b' }));
      expectPageNotScrolled();
      select().selectOptionByValue('b');
      expect(chosen).toEqual([thing('b')]);
    },
  );

  it.each([
    ['a wheel', () => fireEvent.wheel(window)],
    ['a scroll', () => fireEvent.scroll(window)],
    ['PageUp in the filter', () => fireEvent.keyDown(filter(), { key: 'PageUp', keyCode: 33 })],
    ['PageDown in the filter', () => fireEvent.keyDown(filter(), { key: 'PageDown', keyCode: 34 })],
    ['a lower window', () => resize(400)],
    ['a higher window', () => resize(1000)],
  ])(
    '%s while the choices are read → the list stays open, and their arrival does not move the page',
    async (_, move) => {
      let answer: (page: TokenPage<Thing>) => void = () => undefined;
      read.mockReturnValue(new Promise((resolve) => (answer = resolve)));
      open();
      select().openDropdown();
      await waitFor(() => expect(statusText()).toBe('Loading things'));
      const { scrollIntoView } = watchScrolls();
      move();
      act(() => answer({ items: [thing('a')] }));
      await waitFor(() => expectOptions({ a: 'a' }));
      expect(select().findDropdown().findOpenDropdown()).not.toBeNull();
      expect(filter()).toHaveFocus();
      expectPageNotScrolled();
      expect(scrollIntoView).not.toHaveBeenCalled();
      select().selectOptionByValue('a');
      expect(chosen).toEqual([thing('a')]);
    },
  );

  it('a window resized with the list closed → the next openings show the choices as before', async () => {
    read.mockResolvedValue({ items: [thing('a')] });
    open();
    for (const height of [800, 760, 840]) {
      resize(height);
      select().openDropdown();
      await waitFor(() => expectOptions({ a: 'a' }));
      expect(filter()).toHaveFocus();
      select().closeDropdown();
      expect(select().findDropdown().findOpenDropdown()).toBeNull();
    }
    expectPageNotScrolled();
  });
});

describe('the open list in the part of the page that is seen (issue 891)', () => {
  // jsdom has no layout: a case states where the field and its list stand, and reads what the page is asked to do.
  type Edges = [top: number, bottom: number];
  const WINDOW = 800;
  let places: Partial<Record<'trigger' | 'filter' | 'list' | 'choice', Edges>>;
  /** Where every element stands across the window, for a case that states the window's width. */
  let across: [left: number, right: number];
  let movesOfPage: () => (number | undefined)[];

  function placeOf(element: Element): Edges {
    if (element.matches('button[aria-haspopup][aria-expanded]')) return places.trigger ?? [0, 0];
    if (element.matches('input[role="combobox"]')) return places.filter ?? [0, 0];
    if (element.matches('[role="dialog"], [role="listbox"]')) return places.list ?? [0, 0];
    if (element.matches('[role="option"]')) return places.choice ?? [0, 0];
    return [0, 0];
  }

  beforeEach(() => {
    places = {};
    across = [0, 0];
    vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(WINDOW);
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      const [top, bottom] = placeOf(this);
      const [left, right] = across;
      return new DOMRect(left, top, right - left, bottom - top);
    });
    const moves: (number | undefined)[] = [];
    vi.spyOn(window, 'scrollBy').mockImplementation((to?: ScrollToOptions | number) => {
      moves.push(typeof to === 'object' ? to.top : to);
    });
    movesOfPage = () => moves;
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  const isOpen = () => select().findDropdown().findOpenDropdown() !== null;
  const press = () => select().openDropdown();
  const enter = () => select().findTrigger().keydown(13);
  /** What holds the focus while the list is open: the filter, or the list of a field without one. */
  const holder = (filtering: ChoiceFiltering) => {
    const found =
      filtering === 'none'
        ? select().findDropdown().findOptionsContainer()?.getElement()
        : select().findFilteringInput()?.findNativeInput().getElement();
    if (found === undefined) throw new Error('nothing in the list takes focus');
    return found;
  };
  const pageAt = (top: number) => {
    vi.spyOn(window, 'scrollY', 'get').mockReturnValue(top);
    fireEvent.scroll(window);
  };

  // The rule is the stylesheet's, which jsdom does not lay out: a case reads which element it takes and when.
  describe('the containment of the open list in its field', () => {
    const css = readFileSync(path.join(import.meta.dirname, 'choice-placement.css'), 'utf8');
    const contained = () => {
      const rule = /^(\.aws-area-choice-field\S*:has\(.+) \{\n {2}contain: layout;/m.exec(css)?.[1];
      if (rule === undefined) throw new Error('no rule contains the field');
      return [...document.querySelectorAll(rule)];
    };

    it.each(['sent', 'none'] as const)(
      'filter "%s": held by the field alone, while its list is open',
      async (filtering) => {
        read.mockResolvedValue({ items: [thing('a')] });
        open({ filtering });
        // The filter of a closed list says that it is expanded.
        expect(contained()).toEqual([]);
        press();
        await waitFor(() => expectOptions({ a: 'a' }));
        expect(contained()).toEqual([select().getElement().parentElement]);
        select().closeDropdown();
        expect(contained()).toEqual([]);
      },
    );

    it('in a dialog, which scrolls what it holds → not held', async () => {
      read.mockResolvedValue({ items: [thing('a')] });
      open();
      const around = select().getElement().parentElement?.parentElement;
      around?.setAttribute('role', 'dialog');
      press();
      await waitFor(() => expectOptions({ a: 'a' }));
      expect(contained()).toEqual([]);
    });
  });

  describe('opening', () => {
    it.each([
      ['a press', 'sent', press],
      ['a press', 'none', press],
      ['the keyboard', 'sent', enter],
      ['the keyboard', 'none', enter],
    ] as const)('by %s, filter "%s": each opening is told once, reads afresh and has the focus', async (...given) => {
      const [, filtering, opens] = given;
      read.mockResolvedValueOnce({ items: [thing('a')] }).mockResolvedValueOnce({ items: [thing('b')] });
      const onOpen = vi.fn();
      open({ filtering, readAgainOnOpen: true, onOpen });
      opens();
      await waitFor(() => expectOptions({ a: 'a' }));
      expect(onOpen).toHaveBeenCalledTimes(1);
      expect(holder(filtering)).toHaveFocus();
      select().closeDropdown();
      opens();
      await waitFor(() => expectOptions({ b: 'b' }));
      expect(onOpen).toHaveBeenCalledTimes(2);
      expect(holder(filtering)).toHaveFocus();
    });

    it.each([
      ['a press', press],
      ['the keyboard', enter],
    ])('by %s low in the window → the page is moved until the list has its room below the field', async (_, opens) => {
      read.mockResolvedValue({ items: [thing('a')] });
      places = { trigger: [740, 780] };
      open();
      opens();
      await waitFor(() => expectOptions({ a: 'a' }));
      // The field's middle comes a row above the window's, from where Cloudscape opens the list downward and keeps it
      // there for a small scroll.
      expect(movesOfPage()).toEqual([404]);
    });

    it('with the room below the field already there → the page stays', async () => {
      read.mockResolvedValue({ items: [thing('a')] });
      places = { trigger: [200, 240] };
      open();
      press();
      await waitFor(() => expectOptions({ a: 'a' }));
      expect(movesOfPage()).toEqual([]);
    });

    it('low in the window → the page gets its room inside the content of the area, and gives it back on closing', async () => {
      read.mockResolvedValue({ items: [thing('a')] });
      places = { trigger: [740, 780] };
      open();
      const field = select().getElement().parentElement;
      const content = field?.parentElement;
      if (field === null || content === null || content === undefined) throw new Error('no field');
      content.className = 'aws-area-content';
      const before = [...content.children];
      press();
      await waitFor(() => expectOptions({ a: 'a' }));
      expect(content.children).toHaveLength(before.length + 1);
      expect(content.lastElementChild).toHaveAttribute('aria-hidden', 'true');
      expect(field).not.toContainElement(content.lastElementChild as HTMLElement);
      select().closeDropdown();
      await waitFor(() => expect([...content.children]).toEqual(before));
    });

    it('the release of the press that moved the page chooses nothing; the next press on a choice does', async () => {
      read.mockResolvedValue({ items: [thing('a')] });
      places = { trigger: [740, 780] };
      open();
      press();
      await waitFor(() => expectOptions({ a: 'a' }));
      const choice = () => {
        const found = select().findDropdown().findOptionByValue('a')?.getElement();
        if (found === undefined) throw new Error('no choice');
        return found;
      };
      fireEvent.mouseUp(choice());
      expect(chosen).toEqual([]);
      expect(isOpen()).toBe(true);
      fireEvent.mouseUp(choice());
      expect(chosen).toEqual([thing('a')]);
    });

    /** Opens the field by a press that moves the page, then closes it with Escape and opens it by a key, moving it again. */
    const pressThenReopenByKey = async (release: () => void) => {
      read.mockResolvedValue({ items: [thing('a')] });
      places = { trigger: [740, 780] };
      open();
      press();
      await waitFor(() => expectOptions({ a: 'a' }));
      release();
      expect(chosen).toEqual([]);
      select().findFilteringInput()?.findNativeInput().keydown(27);
      // Awaited so that the field's own observer of the trigger has seen each change before the next.
      await act(() => Promise.resolve());
      expect(isOpen()).toBe(false);
      const moved = movesOfPage().length;
      enter();
      await act(() => Promise.resolve());
      expect(isOpen()).toBe(true);
      expect(movesOfPage().length).toBeGreaterThan(moved);
    };
    const choiceA = () => {
      const found = select().findDropdown().findOptionByValue('a')?.getElement();
      if (found === undefined) throw new Error('no choice');
      return found;
    };

    it('that release on a choice, then Escape and a key that opens the list → one press on a choice chooses it', async () => {
      await pressThenReopenByKey(() => fireEvent.mouseUp(choiceA()));
      fireEvent.mouseDown(choiceA());
      fireEvent.mouseUp(choiceA());
      expect(chosen).toEqual([thing('a')]);
    });

    it('that release outside the window, never told → the next press on a choice still chooses it', async () => {
      await pressThenReopenByKey(() => undefined);
      fireEvent.mouseDown(choiceA());
      fireEvent.mouseUp(choiceA());
      expect(chosen).toEqual([thing('a')]);
    });

    it('in a window too short for field and list → the fixed choice still says its description', async () => {
      vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(256);
      places = { trigger: [150, 210] };
      read.mockResolvedValue({ items: [thing('a')] });
      open({ fixed: 'None', fixedDescription: 'Nothing is sent.' });
      press();
      fireEvent.mouseUp(select().findTrigger().getElement());
      await waitFor(() => expect(dropdownText()).toContain('size 1'));
      expect(text(select().findDropdown().findOptionByValue('')?.getElement())).toContain('None Nothing is sent.');
      select().selectOptionByValue('a');
      press();
      fireEvent.mouseUp(select().findTrigger().getElement());
      select().selectOptionByValue('');
      expect(chosen).toEqual([thing('a'), undefined]);
    });

    it('a prefix nothing has → it stays typed, and the fixed choice stands with the words and can be chosen', async () => {
      read.mockImplementation((typed) => Promise.resolve({ items: typed === '' ? [thing('a')] : [] }));
      open({ byPrefix: true, fixed: 'None', fixedDescription: 'Nothing is sent.' });
      press();
      await waitFor(() => expect(select().findDropdown().findOptionByValue('a')).not.toBeNull());
      select().selectOptionByValue('a');
      press();
      select().findFilteringInput()?.setInputValue('zz');
      await waitFor(() => expect(dropdownText()).toContain('No things have a name that starts with "zz"'));
      expect(holder('sent')).toHaveValue('zz');
      const none = select().findDropdown().findOptionByValue('');
      expect(text(none?.findLabel().getElement())).toBe('None');
      expect(text(none?.findDescription()?.getElement())).toBe('Nothing is sent.');
      select().selectOptionByValue('');
      expect(chosen).toEqual([thing('a'), undefined]);
      expect(triggerText()).toContain('None');
    });

    it('the page moved while the first choices are read → their arrival does not pull it back', async () => {
      let answer: (page: TokenPage<Thing>) => void = () => undefined;
      read.mockReturnValue(new Promise((resolve) => (answer = resolve)));
      open();
      press();
      await waitFor(() => expect(statusText()).toBe('Loading things'));
      pageAt(300);
      places = { trigger: [-340, -300], filter: [-300, -270], list: [-300, 0] };
      act(() => answer({ items: [thing('a')] }));
      await waitFor(() => expectOptions({ a: 'a' }));
      expect(movesOfPage()).toEqual([]);
    });
  });

  describe('the page scrolled a little by the developer while the first choices are read', () => {
    const FILTERINGS = ['sent', 'none'] as const;
    const OUTCOMES = ['answered', 'refused'] as const;
    const CASES = FILTERINGS.flatMap((filtering) => OUTCOMES.map((outcome) => [filtering, outcome] as const));
    const BARS = 96;
    /** The list as Cloudscape turns it up for a field that is lower in the window than it was. */
    const TURNED_UP = { trigger: [526, 558] as Edges, filter: [11, 41] as Edges, list: [10, 522] as Edges };

    beforeEach(() => {
      document.documentElement.style.scrollPaddingTop = `${String(BARS)}px`;
    });
    afterEach(() => {
      document.documentElement.style.scrollPaddingTop = '';
    });

    /** Past the frames in which the field looks at its list again. */
    const frames = () =>
      act(async () => {
        for (let frame = 0; frame < 3; frame += 1) await new Promise((resolve) => requestAnimationFrame(resolve));
      });
    /** Opens the field, whose read waits for the case, and has the developer scroll the page up by 120 pixels. */
    const scrollInRead = async (filtering: ChoiceFiltering, scroll = () => void fireEvent.wheel(document.body)) => {
      let answer: (page: TokenPage<Thing>) => void = () => undefined;
      let refuse: (error: Error) => void = () => undefined;
      read.mockImplementationOnce(
        () =>
          new Promise((resolve, reject) => {
            answer = resolve;
            refuse = reject;
          }),
      );
      places = { trigger: [406, 438], filter: [442, 472], list: [442, 520] };
      open({ filtering, readAgainOnOpen: true });
      enter();
      // "Loading" stands in the list before the read is asked for.
      await waitFor(() => expect(read).toHaveBeenCalledTimes(1));
      expect(statusText()).toBe('Loading things');
      const moved = movesOfPage().length;
      scroll();
      pageAt(-120);
      expect(isOpen()).toBe(true);
      const end = async (outcome: (typeof OUTCOMES)[number]) => {
        act(() => {
          if (outcome === 'answered') answer({ items: [thing('a'), thing('b')] });
          else refuse(new RequestError({ kind: 'other', operation: 'ListThings', code: 'Broken' }));
        });
        await waitFor(() => expect(screen.getByTestId('reads-in-flight')).toHaveTextContent('0'));
        await frames();
        // The page stays where the developer scrolled it to.
        expect(movesOfPage()).toHaveLength(moved);
      };
      return end;
    };

    it.each(CASES)(
      'filter "%s", %s, the list turned up under the bars → it closes to its field and opens again',
      async (filtering, outcome) => {
        const end = await scrollInRead(filtering);
        places = TURNED_UP;
        await end(outcome);
        expect(isOpen()).toBe(false);
        expect(select().findTrigger().getElement()).toHaveFocus();
        expect(chosen).toEqual([]);
        read.mockResolvedValueOnce({ items: [thing('a'), thing('b')] });
        places = { trigger: [406, 438], filter: [442, 472], list: [442, 780] };
        enter();
        await waitFor(() => expectOptions({ a: 'a', b: 'b' }));
        await frames();
        expect(isOpen()).toBe(true);
        expect(holder(filtering)).toHaveFocus();
      },
    );

    it('by a finger → the same', async () => {
      const end = await scrollInRead('sent', () => void fireEvent.touchMove(document.body));
      places = TURNED_UP;
      await end('answered');
      expect(isOpen()).toBe(false);
      expect(select().findTrigger().getElement()).toHaveFocus();
    });

    it.each(FILTERINGS)('filter "%s", so far that the field is below the window → the same', async (filtering) => {
      const end = await scrollInRead(filtering);
      places = { trigger: [906, 938], filter: [19, 49], list: [18, 902] };
      await end('answered');
      expect(isOpen()).toBe(false);
      expect(select().findTrigger().getElement()).toHaveFocus();
    });

    it.each(
      FILTERINGS.flatMap((filtering) => [
        [filtering, 'down from its field', { ...TURNED_UP, filter: [562, 592], list: [562, 790] }] as const,
        [filtering, 'up, clear of the bars', { ...TURNED_UP, filter: [101, 131], list: [100, 522] }] as const,
      ]),
    )('filter "%s", the list %s in sight → it stays open and usable', async (filtering, _, to) => {
      const end = await scrollInRead(filtering);
      places = to as typeof places;
      await end('answered');
      expect(isOpen()).toBe(true);
      expect(holder(filtering)).toHaveFocus();
      select().selectOptionByValue('b');
      expect(chosen).toEqual([thing('b')]);
    });

    it.each(CASES)(
      'filter "%s", %s, the list scrolled past with its field → list and page stay as they are',
      async (filtering, outcome) => {
        const end = await scrollInRead(filtering);
        places = { trigger: [-60, -28], filter: [-24, 6], list: [-24, 400] };
        await end(outcome);
        expect(isOpen()).toBe(true);
        expect(holder(filtering)).toHaveFocus();
      },
    );

    /** The list below its field, filled to its height, with its end a pixel past the window's. */
    const PIXEL_PAST = { trigger: [346, 378] as Edges, filter: [382, 412] as Edges, list: [382, WINDOW + 1] as Edges };

    it.each(CASES)(
      'filter "%s", %s, the end of the list a pixel past the window\'s → it stays open and usable',
      async (filtering, outcome) => {
        const end = await scrollInRead(filtering);
        places = PIXEL_PAST;
        await end(outcome);
        expect(isOpen()).toBe(true);
        expect(holder(filtering)).toHaveFocus();
        if (outcome === 'refused') return;
        select().selectOptionByValue('b');
        expect(chosen).toEqual([thing('b')]);
      },
    );

    it('while a typed prefix is read → the list stays open and the prefix typed', async () => {
      const end = await scrollInRead('sent');
      await end('answered');
      let answer: (page: TokenPage<Thing>) => void = () => undefined;
      read.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
      select().findFilteringInput()?.setInputValue('b');
      await waitFor(() => expect(read).toHaveBeenCalledTimes(2));
      fireEvent.wheel(document.body);
      pageAt(-118);
      places = PIXEL_PAST;
      act(() => answer({ items: [thing('b')] }));
      await waitFor(() => expectOptions({ b: 'b' }));
      await frames();
      expect(isOpen()).toBe(true);
      expect(holder('sent')).toHaveValue('b');
      expect(holder('sent')).toHaveFocus();
    });

    it('and the window resized too, the end of the list past it → it closes to its field, as before', async () => {
      const end = await scrollInRead('sent');
      fireEvent(window, new Event('resize'));
      await frames();
      expect(isOpen()).toBe(true);
      places = PIXEL_PAST;
      await end('answered');
      expect(isOpen()).toBe(false);
      expect(select().findTrigger().getElement()).toHaveFocus();
    });

    describe('and once they are shown, Cloudscape still measuring as the page scrolls', () => {
      const BELOW_FIELD = { trigger: [406, 438] as Edges, filter: [442, 472] as Edges, list: [442, 780] as Edges };
      /** Opens the field on its choices; the scroll that follows has Cloudscape place the list at `to`. */
      const scrollOnChoices = async (filtering: ChoiceFiltering, from: typeof places, to: typeof places) => {
        read.mockResolvedValue({ items: [thing('a'), thing('b')] });
        places = from;
        open({ filtering });
        enter();
        await waitFor(() => expectOptions({ a: 'a', b: 'b' }));
        await frames();
        const moved = movesOfPage().length;
        // Told after the field, as Cloudscape is.
        window.addEventListener('scroll', () => (places = to), { once: true });
        fireEvent.wheel(document.body);
        pageAt(-120);
        await frames();
        expect(movesOfPage()).toHaveLength(moved);
      };

      it.each(FILTERINGS)('filter "%s", turned up under the bars → it closes to its field', async (filtering) => {
        await scrollOnChoices(filtering, BELOW_FIELD, TURNED_UP);
        expect(isOpen()).toBe(false);
        expect(select().findTrigger().getElement()).toHaveFocus();
      });

      it.each(
        FILTERINGS.flatMap((filtering) => [
          [filtering, 'still below its field', BELOW_FIELD, { ...BELOW_FIELD, trigger: [526, 558], list: [562, 900] }],
          [filtering, 'above it from the start', { ...TURNED_UP, list: [100, 522] }, TURNED_UP],
        ]),
      )('filter "%s", %s → it stays open where the developer scrolled it to', async (filtering, _, from, to) => {
        await scrollOnChoices(filtering as ChoiceFiltering, from as typeof places, to as typeof places);
        expect(isOpen()).toBe(true);
        expect(holder(filtering as ChoiceFiltering)).toHaveFocus();
      });
    });

    it('the focus moved to another control before the answer → it stays there', async () => {
      const end = await scrollInRead('sent');
      render(<button type="button">Elsewhere</button>);
      const elsewhere = screen.getByRole('button', { name: 'Elsewhere' });
      act(() => elsewhere.focus());
      places = TURNED_UP;
      await end('answered');
      expect(elsewhere).toHaveFocus();
    });
  });

  describe('"Retry" of a refused first read', () => {
    /** Opens the field on a refused first read and presses "Retry"; what it asks for waits for the case. */
    const askAgain = async (filtering: ChoiceFiltering) => {
      let answer: (page: TokenPage<Thing>) => void = () => undefined;
      let refuse: (error: Error) => void = () => undefined;
      const broken = new RequestError({ kind: 'other', operation: 'ListThings', code: 'Broken' });
      read.mockRejectedValueOnce(broken).mockImplementationOnce(
        () =>
          new Promise((resolve, reject) => {
            answer = resolve;
            refuse = reject;
          }),
      );
      open({ filtering });
      press();
      await waitFor(() => expect(select().findErrorRecoveryButton()).not.toBeNull());
      // The page was scrolled down to "Retry", below a long reason.
      pageAt(200);
      places = COVERED;
      select().findErrorRecoveryButton()?.click();
      await waitFor(() => expect(statusText()).toBe('Loading things'));
      expect(holder(filtering)).toHaveFocus();
      expect(movesOfPage()).toEqual([]);
      const scrollIntoView = vi.fn();
      holder(filtering).scrollIntoView = scrollIntoView;
      const settled = () => waitFor(() => expect(screen.getByTestId('reads-in-flight')).toHaveTextContent('0'));
      return {
        scrollIntoView,
        answer: async () => {
          act(() => answer({ items: [thing('a')] }));
          await settled();
        },
        refuse: async () => {
          act(() => refuse(broken));
          await settled();
        },
      };
    };
    /** The filter, or the list of a field without one, 40 pixels above the part of the page that is seen. */
    const COVERED = { filter: [-40, -10] as Edges, list: [-40, 300] as Edges };
    const FILTERINGS = ['sent', 'none'] as const;

    it.each(FILTERINGS)(
      'filter "%s", the page left alone → what has the focus is in sight again',
      async (filtering) => {
        const { answer } = await askAgain(filtering);
        await answer();
        expectOptions({ a: 'a' });
        expect(movesOfPage()).toEqual([-40]);
        expect(holder(filtering)).toHaveFocus();
        expect(read).toHaveBeenCalledTimes(2);
      },
    );

    it.each(FILTERINGS)('filter "%s", refused again, then answered → in sight again each time', async (filtering) => {
      const { refuse } = await askAgain(filtering);
      await refuse();
      expect(movesOfPage()).toEqual([-40]);
      read.mockResolvedValueOnce({ items: [thing('a')] });
      select().findErrorRecoveryButton()?.click();
      await waitFor(() => expectOptions({ a: 'a' }));
      expect(movesOfPage()).toEqual([-40, -40]);
      expect(holder(filtering)).toHaveFocus();
      expect(read).toHaveBeenCalledTimes(3);
    });

    it.each(
      FILTERINGS.flatMap((filtering) => [
        [filtering, 'scrolled meanwhile', [260]] as const,
        [filtering, 'scrolled away and back', [260, 200]] as const,
      ]),
    )('filter "%s", the page %s → it stays where it is', async (filtering, _, stops) => {
      const { answer, scrollIntoView } = await askAgain(filtering);
      for (const stop of stops) pageAt(stop);
      await answer();
      expectOptions({ a: 'a' });
      expect(movesOfPage()).toEqual([]);
      expect(scrollIntoView).not.toHaveBeenCalled();
      expect(holder(filtering)).toHaveFocus();
    });

    it.each(
      FILTERINGS.flatMap((filtering) =>
        (['closed', 'closed and opened again', 'left for another control'] as const).map(
          (left) => [filtering, left] as const,
        ),
      ),
    )('filter "%s", the list %s meanwhile → neither the page nor the focus moves', async (filtering, left) => {
      const { answer, scrollIntoView } = await askAgain(filtering);
      let focused: HTMLElement;
      if (left === 'left for another control') {
        render(<button type="button">Elsewhere</button>);
        focused = screen.getByRole('button', { name: 'Elsewhere' });
        act(() => focused.focus());
      } else {
        createWrapper(holder(filtering)).keydown(27);
        // Awaited so that the field's own observer of the trigger has seen the closing before the next opening.
        await act(() => Promise.resolve());
        expect(isOpen()).toBe(false);
        focused = select().findTrigger().getElement();
        if (left === 'closed and opened again') {
          press();
          focused = holder(filtering);
          await act(() => Promise.resolve());
        }
      }
      expect(focused).toHaveFocus();
      const moved = movesOfPage().length;
      await answer();
      expect(focused).toHaveFocus();
      expect(movesOfPage()).toHaveLength(moved);
      expect(scrollIntoView).not.toHaveBeenCalled();
    });
  });

  describe('"Retry" of a refused first read whose long reason held the page down', () => {
    /** The page at 1713, its end while the reason is shown; the document ends at 1613 once "Loading" stands there. */
    const RETRY_AT = 1713;
    const SHORTER_END = 1613;
    let at: number;
    let end: number;

    beforeEach(() => {
      at = 0;
      end = RETRY_AT;
      vi.spyOn(window, 'scrollY', 'get').mockImplementation(() => at);
      vi.spyOn(document.documentElement, 'scrollHeight', 'get').mockImplementation(() => end);
      // What has the focus stands 1400 pixels down the document, and moves on the window as the page does.
      const moves = vi.mocked(window.scrollBy).getMockImplementation();
      vi.mocked(window.scrollBy).mockImplementation((to?: ScrollToOptions | number) => {
        at += typeof to === 'object' ? (to.top ?? 0) : 0;
        place();
        (moves as ((to?: ScrollToOptions | number) => void) | undefined)?.(to);
      });
    });
    const place = () => {
      places = { filter: [1400 - at, 1430 - at], list: [1400 - at, 1700 - at] };
    };
    const scrollTo = (top: number) => {
      at = top;
      place();
      fireEvent.scroll(window);
    };
    /** Presses "Retry" at the page's end; the document gets shorter under it, as far as the browser tells or not yet. */
    const askAgain = async (filtering: ChoiceFiltering, told: 'told' | 'not told') => {
      let answer: (page: TokenPage<Thing>) => void = () => undefined;
      read
        .mockRejectedValueOnce(new RequestError({ kind: 'other', operation: 'ListThings', code: 'Broken' }))
        .mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
      open({ filtering });
      press();
      await waitFor(() => expect(select().findErrorRecoveryButton()).not.toBeNull());
      scrollTo(RETRY_AT);
      select().findErrorRecoveryButton()?.click();
      await waitFor(() => expect(statusText()).toBe('Loading things'));
      expect(movesOfPage()).toEqual([]);
      return {
        shorten: () => {
          end = SHORTER_END;
          at = SHORTER_END;
          place();
          if (told === 'told') fireEvent.scroll(window);
        },
        answer: async () => {
          act(() => answer({ items: [thing('a')] }));
          await waitFor(() => expect(screen.getByTestId('reads-in-flight')).toHaveTextContent('0'));
        },
      };
    };
    const FILTERINGS = ['sent', 'none'] as const;

    it.each(FILTERINGS.flatMap((filtering) => [[filtering, 'told'] as const, [filtering, 'not told'] as const]))(
      'filter "%s", the page brought up to the new end, %s before the answer → what has the focus is in sight',
      async (filtering, told) => {
        const { shorten, answer } = await askAgain(filtering, told);
        shorten();
        await answer();
        expect(movesOfPage()).toEqual([1400 - SHORTER_END]);
        expect(at).toBe(1400);
        expect(holder(filtering)).toHaveFocus();
        expect(read).toHaveBeenCalledTimes(2);
      },
    );

    it.each(
      FILTERINGS.flatMap((filtering) => [
        [filtering, 'up from there', [1550]] as const,
        [filtering, 'away and back to it', [1340, 1400]] as const,
        [filtering, 'back down to the end', [1500, SHORTER_END]] as const,
      ]),
    )('filter "%s", then scrolled %s by the developer → it stays there', async (filtering, _, stops) => {
      const { shorten, answer } = await askAgain(filtering, 'told');
      shorten();
      const moved = movesOfPage().length;
      for (const stop of stops) scrollTo(stop);
      await answer();
      expect(movesOfPage()).toHaveLength(moved);
      expect(at).toBe(stops.at(-1));
      expect(holder(filtering)).toHaveFocus();
    });

    it('scrolled by the developer before the document gets shorter → the page is not brought back', async () => {
      const { shorten, answer } = await askAgain('sent', 'told');
      scrollTo(1650);
      shorten();
      await answer();
      expect(movesOfPage()).toEqual([]);
      expect(at).toBe(SHORTER_END);
    });

    it('the focus on another control as the document gets shorter → the page is not brought back', async () => {
      render(<button type="button">Elsewhere</button>);
      const elsewhere = screen.getByRole('button', { name: 'Elsewhere' });
      const { shorten, answer } = await askAgain('sent', 'told');
      act(() => elsewhere.focus());
      shorten();
      await answer();
      expect(movesOfPage()).toEqual([]);
      expect(elsewhere).toHaveFocus();
    });
  });

  describe('a refused first read whose reason does not fit in the list', () => {
    const REASON = 'The user is not allowed to list the things. '.repeat(12).trim();
    const DENIED = new RequestError({ kind: 'access-denied', operation: 'ListThings', message: REASON });
    /** The list has 140 pixels; Cloudscape's own status needs `needed`, and the words in their box more than it has. */
    const stateList = (needed: number) => {
      const boxed = () => document.querySelector('.aws-area-choice-failure') !== null;
      vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockImplementation(function (this: Element) {
        if (this.matches('.aws-area-choice-failure')) return 380;
        return this.matches('[role="dialog"]') ? (boxed() ? 140 : needed) : 0;
      });
      vi.spyOn(Element.prototype, 'clientHeight', 'get').mockImplementation(function (this: Element) {
        if (this.matches('.aws-area-choice-failure')) return 64;
        return this.matches('[role="dialog"]') ? 140 : 0;
      });
    };

    it.each(['sent', 'none'] as const)(
      'filter "%s" → the whole reason scrolls by key inside the list, alone, and "Retry" beside it reads again',
      async (filtering) => {
        stateList(583);
        read.mockRejectedValueOnce(DENIED).mockResolvedValueOnce({ items: [thing('a')] });
        open({ filtering });
        press();
        const reason = await screen.findByRole('region', { name: /The things could not be loaded/ });
        expect(text(reason)).toContain(REASON);
        expect(dropdownText()).not.toContain('No things');
        expect(select().findErrorRecoveryButton()).toBeNull();
        expect(holder(filtering)).toHaveFocus();
        await userEvent.tab();
        expect(reason).toHaveFocus();
        await userEvent.tab();
        const retry = screen.getByRole('button', { name: 'Retry' });
        expect(retry).toHaveFocus();
        createWrapper(retry).keydown(13);
        expect(holder(filtering)).toHaveFocus();
        await waitFor(() => expectOptions({ a: 'a' }));
        expect(screen.queryByRole('region')).toBeNull();
        expect(read).toHaveBeenCalledTimes(2);
      },
    );

    it('a reason that fits → Cloudscape says it, as before', async () => {
      stateList(141);
      read.mockRejectedValue(DENIED);
      open();
      press();
      await waitFor(() => expect(dropdownText()).toContain(REASON));
      expect(select().findErrorRecoveryButton()).not.toBeNull();
      expect(document.querySelector('.aws-area-choice-failure')).toBeNull();
    });

    it('an operation the emulator lacks → Cloudscape says it, as before', async () => {
      stateList(583);
      read.mockRejectedValue(new RequestError({ kind: 'not-implemented', operation: 'ListThings' }));
      open();
      press();
      await waitFor(() => expect(dropdownText()).toContain('501 Not Implemented for ListThings.'));
      expect(document.querySelector('.aws-area-choice-failure')).toBeNull();
    });
  });

  describe('a window of another size', () => {
    /** Sizes the window as a phone held upright, or on its side; the page's width is the window's. */
    const sizeWindow = (width: number, height: number) => {
      vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(width);
      vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(height);
      vi.spyOn(Element.prototype, 'clientWidth', 'get').mockImplementation(function (this: Element) {
        return this === document.documentElement ? width : 0;
      });
    };
    /** Past the frames in which the field looks at its list again. */
    const frames = () =>
      act(async () => {
        for (let frame = 0; frame < 3; frame += 1) await new Promise((resolve) => requestAnimationFrame(resolve));
      });
    /** States the height the open list needs and the height it has. */
    const stateDialog = (heights: () => [needed: number, has: number]) => {
      vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockImplementation(function (this: Element) {
        return this.matches('[role="dialog"]') ? heights()[0] : 0;
      });
      vi.spyOn(Element.prototype, 'clientHeight', 'get').mockImplementation(function (this: Element) {
        return this.matches('[role="dialog"]') ? heights()[1] : 0;
      });
    };
    const turn = async (width = 0) => {
      sizeWindow(width, 390);
      fireEvent(window, new Event('resize'));
      await frames();
    };
    const openOnChoice = async () => {
      read.mockResolvedValue({ items: [thing('a'), thing('b')] });
      open();
      press();
      await waitFor(() => expectOptions({ a: 'a', b: 'b' }));
      select().selectOptionByValue('a');
      press();
      expect(isOpen()).toBe(true);
    };

    it('the list still wholly in sight → it stays open, and the keyboard goes on in it', async () => {
      await openOnChoice();
      places = { trigger: [60, 100], filter: [104, 134], list: [104, 380] };
      await turn();
      expect(isOpen()).toBe(true);
      expect(holder('sent')).toHaveFocus();
      expect(triggerText()).toContain('a');
      const input = select().findFilteringInput()?.findNativeInput();
      input?.keydown(40);
      input?.keydown(40);
      input?.keydown(13);
      expect(chosen).toEqual([thing('a'), thing('b')]);
    });

    it('the list no longer wholly in sight → it closes to its field, keeps the choice and opens again', async () => {
      await openOnChoice();
      places = { trigger: [60, 100], filter: [104, 134], list: [104, 700] };
      await turn();
      expect(isOpen()).toBe(false);
      expect(select().findTrigger().getElement()).toHaveFocus();
      expect(triggerText()).toContain('a');
      enter();
      await waitFor(() => expectOptions({ a: 'a', b: 'b' }));
      expect(holder('sent')).toHaveFocus();
      expect(chosen).toEqual([thing('a')]);
    });

    describe('from upright, 390 by 844, to its side, 844 by 390, with a choice made', () => {
      const upright = async () => {
        sizeWindow(390, 844);
        across = [16, 374];
        places = { trigger: [200, 240], filter: [244, 274], list: [244, 600] };
        await openOnChoice();
        expect(triggerText()).toContain('a');
      };

      it('the list, now wider than the window was, in sight → it stays open, and the keyboard goes on in it', async () => {
        await upright();
        across = [16, 828];
        places = { trigger: [60, 100], filter: [104, 134], list: [104, 380] };
        await turn(844);
        expect(isOpen()).toBe(true);
        expect(holder('sent')).toHaveFocus();
        expect(triggerText()).toContain('a');
        expect(chosen).toEqual([thing('a')]);
        const input = select().findFilteringInput()?.findNativeInput();
        input?.keydown(40);
        input?.keydown(40);
        input?.keydown(13);
        expect(chosen).toEqual([thing('a'), thing('b')]);
        expect(triggerText()).toContain('b');
      });

      it.each([
        ['beyond the end of the window', [16, 828], [104, 700]],
        ['beyond the side of the window', [500, 858], [104, 380]],
      ] as const)('the list %s → it closes to its field, keeps the choice and opens again', async (...given) => {
        const [, [left, right], [top, bottom]] = given;
        await upright();
        across = [left, right];
        places = { trigger: [60, 100], filter: [104, 134], list: [top, bottom] };
        await turn(844);
        expect(isOpen()).toBe(false);
        expect(select().findTrigger().getElement()).toHaveFocus();
        expect(triggerText()).toContain('a');
        enter();
        await waitFor(() => expectOptions({ a: 'a', b: 'b' }));
        expect(isOpen()).toBe(true);
        expect(holder('sent')).toHaveFocus();
        expect(triggerText()).toContain('a');
        expect(chosen).toEqual([thing('a')]);
      });
    });

    describe('the page laid out again only after the list has closed', () => {
      const frame = () => act(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));
      /** Closes the list by a resize, then lets the page take its new layout, which carries the field away. */
      const closeAndCarryAway = async () => {
        await openOnChoice();
        places = { trigger: [60, 100], filter: [104, 134], list: [104, 700] };
        vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(390);
        fireEvent(window, new Event('resize'));
        await frame();
        expect(isOpen()).toBe(false);
        expect(movesOfPage()).toEqual([]);
        places = { trigger: [-240, -200] };
      };
      const settled = async () => {
        for (let each = 0; each < 3; each += 1) await frame();
      };

      it('→ the field, which has the focus, is brought back once', async () => {
        await closeAndCarryAway();
        await settled();
        expect(movesOfPage()).toEqual([-240]);
        expect(select().findTrigger().getElement()).toHaveFocus();
        await settled();
        expect(movesOfPage()).toEqual([-240]);
      });

      it.each([
        ['the wheel', () => fireEvent.wheel(document.body)],
        ['a finger', () => fireEvent.touchMove(document.body)],
        ['a key', () => fireEvent.keyDown(select().findTrigger().getElement(), { key: 'PageDown' })],
        ['the scrollbar', () => fireEvent.pointerDown(document.documentElement)],
      ])('and moved by %s → the page stays where the developer put it', async (_, move) => {
        await closeAndCarryAway();
        move();
        await settled();
        expect(movesOfPage()).toEqual([]);
      });

      it('and the focus on another control → the page is not moved', async () => {
        await closeAndCarryAway();
        render(<button type="button">Elsewhere</button>);
        const elsewhere = screen.getByRole('button', { name: 'Elsewhere' });
        act(() => elsewhere.focus());
        await settled();
        expect(movesOfPage()).toEqual([]);
        expect(elsewhere).toHaveFocus();
      });
    });

    it.each([
      ['still in the list → it stays open', [340, 384] as Edges, true],
      ['under what stands below the choices → it closes to its field', [384, 428] as Edges, false],
    ])('the choice the keyboard is on %s', async (...given) => {
      const [, choice, open] = given;
      await openOnChoice();
      select().findFilteringInput()?.findNativeInput().keydown(40);
      places = { trigger: [60, 100], filter: [104, 134], list: [104, 388], choice };
      await turn();
      expect(isOpen()).toBe(open);
      expect(open ? holder('sent') : select().findTrigger().getElement()).toHaveFocus();
      expect(triggerText()).toContain('a');
    });

    it.each(['the filter', 'the reason'])(
      'a further page refused at length, then the choices left without room, the focus in %s → closes to its field, keeps the choice and opens again',
      async (focused) => {
        vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(256);
        places = { trigger: [150, 210] };
        read
          .mockResolvedValueOnce({ items: [thing('a')], next: 'tok-1' })
          .mockRejectedValueOnce(new RequestError({ kind: 'other', operation: 'ListThings', code: 'Broken' }));
        open();
        const pressAndRelease = () => {
          press();
          fireEvent.mouseUp(select().findTrigger().getElement());
        };
        pressAndRelease();
        await waitFor(() => expectOptions({ a: 'a' }));
        select().selectOptionByValue('a');
        pressAndRelease();
        // The choices keep one line's height until the window grows.
        let room = 50;
        vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockImplementation(function (this: Element) {
          return this.matches('[role="listbox"], .aws-area-choice-failure') ? 600 : 0;
        });
        vi.spyOn(Element.prototype, 'clientHeight', 'get').mockImplementation(function (this: Element) {
          return this.matches('[role="listbox"]') ? room : 0;
        });
        const footer = select().findDropdownFooter()?.getElement();
        if (footer === undefined) throw new Error('no footer');
        createWrapper(footer).findButton()?.click();
        const reason = await screen.findByRole('region', { name: /The things could not be loaded: Broken/ });
        if (focused === 'the reason') act(() => reason.focus());
        places = { trigger: [60, 100], filter: [104, 134], list: [104, 380] };
        await turn();
        expect(isOpen()).toBe(true);
        expect(focused === 'the reason' ? reason : holder('sent')).toHaveFocus();

        room = 0;
        await turn();
        expect(isOpen()).toBe(false);
        expect(select().findTrigger().getElement()).toHaveFocus();
        expect(triggerText()).toContain('a');
        enter();
        expect(shown()).toEqual(['a']);
        expect(holder('sent')).toHaveFocus();
        expect(chosen).toEqual([thing('a')]);
      },
    );

    describe('resized while the first choices are read, the short list still in sight', () => {
      const FILTERINGS = ['sent', 'none'] as const;
      const OUTCOMES = ['answered', 'refused'] as const;
      const CASES = FILTERINGS.flatMap((filtering) => OUTCOMES.map((outcome) => [filtering, outcome] as const));
      const FITS = { trigger: [60, 100] as Edges, filter: [104, 134] as Edges, list: [104, 380] as Edges };
      const UNDER_THE_END = { ...FITS, list: [104, 700] as Edges };
      const SCROLLED_AWAY = {
        trigger: [-240, -200] as Edges,
        filter: [-196, -166] as Edges,
        list: [-196, 80] as Edges,
      };

      /** Opens the field again with "a" chosen; the read of this opening waits for the case, and the window is resized. */
      const resizeInRead = async (filtering: ChoiceFiltering) => {
        let answer: (page: TokenPage<Thing>) => void = () => undefined;
        let refuse: (error: Error) => void = () => undefined;
        read.mockResolvedValueOnce({ items: [thing('a')] }).mockImplementationOnce(
          () =>
            new Promise((resolve, reject) => {
              answer = resolve;
              refuse = reject;
            }),
        );
        open({ filtering, readAgainOnOpen: true });
        press();
        await waitFor(() => expectOptions({ a: 'a' }));
        select().selectOptionByValue('a');
        await act(() => Promise.resolve());
        press();
        await waitFor(() => expect(statusText()).toBe('Loading things'));
        places = { ...FITS, list: [104, 180] };
        await turn();
        expect(isOpen()).toBe(true);
        expect(holder(filtering)).toHaveFocus();
        expect(movesOfPage()).toEqual([]);
        return async (outcome: (typeof OUTCOMES)[number]) => {
          act(() => {
            if (outcome === 'answered') answer({ items: [thing('a'), thing('b')] });
            else refuse(new RequestError({ kind: 'other', operation: 'ListThings', code: 'Broken' }));
          });
          await waitFor(() => expect(screen.getByTestId('reads-in-flight')).toHaveTextContent('0'));
          await frames();
        };
      };

      it.each(CASES)(
        'filter "%s", %s beyond the end of the window → it closes to its field, keeps the choice and opens again',
        async (filtering, outcome) => {
          const end = await resizeInRead(filtering);
          places = UNDER_THE_END;
          await end(outcome);
          expect(isOpen()).toBe(false);
          expect(select().findTrigger().getElement()).toHaveFocus();
          expect(triggerText()).toContain('a');
          expect(chosen).toEqual([thing('a')]);
          read.mockResolvedValueOnce({ items: [thing('a'), thing('b')] });
          places = FITS;
          enter();
          await waitFor(() => expectOptions({ a: 'a', b: 'b' }));
          await frames();
          expect(isOpen()).toBe(true);
          expect(holder(filtering)).toHaveFocus();
        },
      );

      it.each(CASES)('filter "%s", %s wholly in sight → it stays open and usable', async (filtering, outcome) => {
        const end = await resizeInRead(filtering);
        places = FITS;
        await end(outcome);
        expect(isOpen()).toBe(true);
        expect(holder(filtering)).toHaveFocus();
        expect(movesOfPage()).toEqual([]);
        if (outcome === 'refused') {
          read.mockResolvedValueOnce({ items: [thing('a'), thing('b')] });
          select().findErrorRecoveryButton()?.click();
          await waitFor(() => expectOptions({ a: 'a', b: 'b' }));
        }
        select().selectOptionByValue('b');
        expect(chosen).toEqual([thing('a'), thing('b')]);
      });

      it.each(CASES)(
        'filter "%s", the page then scrolled away by the developer, %s → list and page stay as they are',
        async (filtering, outcome) => {
          const end = await resizeInRead(filtering);
          fireEvent.wheel(document.body);
          places = SCROLLED_AWAY;
          pageAt(300);
          await end(outcome);
          expect(isOpen()).toBe(true);
          expect(holder(filtering)).toHaveFocus();
          expect(movesOfPage()).toEqual([]);
        },
      );

      it('the page moved by the browser alone for its new layout → the list closes and its field is brought back', async () => {
        const end = await resizeInRead('sent');
        places = SCROLLED_AWAY;
        pageAt(300);
        await end('answered');
        expect(isOpen()).toBe(false);
        expect(movesOfPage()[0]).toBe(-240);
        expect(select().findTrigger().getElement()).toHaveFocus();
      });

      it('scrolled away, then refused with words that go past the list → it closes and the page stays', async () => {
        const end = await resizeInRead('sent');
        fireEvent.wheel(document.body);
        places = SCROLLED_AWAY;
        pageAt(300);
        stateDialog(() => [300, 140]);
        await end('refused');
        expect(isOpen()).toBe(false);
        expect(movesOfPage()).toEqual([]);
        expect(select().findTrigger().getElement()).toHaveFocus();
      });

      it('still sliding into its place, which is beyond the end of the window → it closes once it is there', async () => {
        const end = await resizeInRead('sent');
        class Effect {
          target = document.querySelector('[role="dialog"]');
        }
        vi.stubGlobal('KeyframeEffect', Effect);
        let arrive: () => void = () => undefined;
        const finished = new Promise<void>((resolve) => (arrive = resolve));
        const getAnimations = () => [{ effect: new Effect(), finished }];
        Object.defineProperty(Element.prototype, 'getAnimations', { configurable: true, value: getAnimations });
        try {
          places = FITS;
          await end('answered');
          expect(isOpen()).toBe(true);
          places = UNDER_THE_END;
          arrive();
          await frames();
          expect(isOpen()).toBe(false);
          expect(select().findTrigger().getElement()).toHaveFocus();
        } finally {
          Reflect.deleteProperty(Element.prototype, 'getAnimations');
          vi.unstubAllGlobals();
        }
      });

      it.each(OUTCOMES)('closed and opened again before it is %s → the new opening is left alone', async (outcome) => {
        const end = await resizeInRead('sent');
        createWrapper(holder('sent')).keydown(27);
        await act(() => Promise.resolve());
        expect(isOpen()).toBe(false);
        read.mockResolvedValueOnce({ items: [thing('a'), thing('b')] });
        press();
        await waitFor(() => expectOptions({ a: 'a', b: 'b' }));
        const moved = movesOfPage().length;
        places = UNDER_THE_END;
        await end(outcome);
        expect(isOpen()).toBe(true);
        expect(holder('sent')).toHaveFocus();
        expect(movesOfPage()).toHaveLength(moved);
      });

      it.each(OUTCOMES)('the focus moved to another control before it is %s → it stays there', async (outcome) => {
        const end = await resizeInRead('sent');
        render(<button type="button">Elsewhere</button>);
        const elsewhere = screen.getByRole('button', { name: 'Elsewhere' });
        act(() => elsewhere.focus());
        places = UNDER_THE_END;
        await end(outcome);
        expect(elsewhere).toHaveFocus();
        expect(movesOfPage()).toEqual([]);
      });
    });

    describe('the page laid out again later than the frames after the resize, the choices shown', () => {
      const FILTERINGS = ['sent', 'none'] as const;
      const FITS = { trigger: [60, 100] as Edges, filter: [104, 134] as Edges, list: [104, 380] as Edges };
      const BELOW = { trigger: [300, 340] as Edges, filter: [344, 374] as Edges, list: [344, 620] as Edges };
      const UNDER_THE_BARS = { trigger: [300, 340] as Edges, filter: [48, 78] as Edges, list: [48, 296] as Edges };
      const CARRIED = FILTERINGS.flatMap((filtering) => [
        [filtering, 'below the window', BELOW] as const,
        [filtering, 'under the bars', UNDER_THE_BARS] as const,
      ]);
      /** What tells a layout to those that follow a size, each with the elements it follows. */
      let followers: Map<() => void, Set<Element>>;

      beforeEach(() => {
        followers = new Map();
        class Observer {
          constructor(private readonly tell: () => void) {}
          observe(element: Element) {
            followers.set(this.tell, (followers.get(this.tell) ?? new Set()).add(element));
          }
          unobserve(element: Element) {
            followers.get(this.tell)?.delete(element);
          }
          disconnect() {
            followers.delete(this.tell);
          }
        }
        vi.stubGlobal('ResizeObserver', Observer);
        document.documentElement.style.scrollPaddingTop = '56px';
      });
      afterEach(() => {
        document.documentElement.style.scrollPaddingTop = '';
        vi.unstubAllGlobals();
      });

      /** The page takes a part of its layout: an element around the field gets another size, which moves the field. */
      const layOut = async (to: typeof places) => {
        places = to;
        act(() => {
          for (const [tell, elements] of [...followers]) if (elements.has(document.body)) tell();
        });
        await frames();
      };
      /** Opens the field again with "a" chosen, then resizes the window, the list still in sight in the frames after. */
      const resizeOnChoice = async (filtering: ChoiceFiltering) => {
        read.mockResolvedValue({ items: [thing('a'), thing('b')] });
        places = FITS;
        open({ filtering });
        press();
        await waitFor(() => expectOptions({ a: 'a', b: 'b' }));
        select().selectOptionByValue('a');
        press();
        await turn();
        expect(isOpen()).toBe(true);
        expect(holder(filtering)).toHaveFocus();
      };

      it.each(CARRIED)(
        'filter "%s", the list carried %s → it closes to its field, keeps the choice and opens again',
        async (filtering, _, to) => {
          await resizeOnChoice(filtering);
          await layOut(to);
          expect(isOpen()).toBe(false);
          expect(select().findTrigger().getElement()).toHaveFocus();
          expect(triggerText()).toContain('a');
          expect(chosen).toEqual([thing('a')]);
          places = FITS;
          enter();
          await waitFor(() => expectOptions({ a: 'a', b: 'b' }));
          expect(isOpen()).toBe(true);
          expect(holder(filtering)).toHaveFocus();
        },
      );

      it.each(FILTERINGS)('filter "%s", each part leaving the list in sight → it stays open', async (filtering) => {
        await resizeOnChoice(filtering);
        await layOut({ trigger: [90, 130], filter: [134, 164], list: [134, 384] });
        await layOut(FITS);
        expect(isOpen()).toBe(true);
        expect(holder(filtering)).toHaveFocus();
        expect(movesOfPage()).toEqual([]);
        select().selectOptionByValue('b');
        expect(chosen).toEqual([thing('a'), thing('b')]);
      });

      it('carried away only by the second part, a key pressed before it → it closes to its field', async () => {
        await resizeOnChoice('sent');
        select().findFilteringInput()?.findNativeInput().keydown(40);
        await layOut({ ...FITS, choice: [140, 184] });
        expect(isOpen()).toBe(true);
        await layOut({ ...BELOW, choice: [380, 424] });
        expect(isOpen()).toBe(false);
        expect(select().findTrigger().getElement()).toHaveFocus();
        expect(chosen).toEqual([thing('a')]);
      });

      it.each([
        ['the wheel', () => fireEvent.wheel(document.body)],
        ['a finger', () => fireEvent.touchMove(document.body)],
        ['the scrollbar', () => fireEvent.pointerDown(document.documentElement)],
        ['PageDown', () => fireEvent.keyDown(holder('sent'), { key: 'PageDown', keyCode: 34 })],
      ])('the page scrolled by %s before it → list, focus and page stay as they are', async (_, move) => {
        await resizeOnChoice('sent');
        move();
        pageAt(300);
        await layOut(BELOW);
        expect(isOpen()).toBe(true);
        expect(holder('sent')).toHaveFocus();
        expect(movesOfPage()).toEqual([]);
      });

      const optionsList = () => {
        const found = select().findDropdown().findOptionsContainer()?.getElement();
        if (found === undefined) throw new Error('no options');
        return found;
      };
      /** The developer scrolls the options, and the page only if the case says so afterwards. */
      const SCROLL_OPTIONS = [
        ['the wheel', () => fireEvent.wheel(optionsList(), { deltaY: 40 })],
        [
          'a finger',
          () => {
            fireEvent.pointerDown(optionsList());
            fireEvent.touchMove(optionsList());
          },
        ],
      ] as const;
      const ONLY_OPTIONS = SCROLL_OPTIONS.flatMap(([by, move]) =>
        CARRIED.map(([filtering, where, to]) => [by, filtering, where, move, to] as const),
      );

      it.each(ONLY_OPTIONS)(
        'only the options scrolled by %s before it, filter "%s", the list carried %s → it closes, the choice kept',
        async (_, filtering, __, move, to) => {
          await resizeOnChoice(filtering);
          move();
          optionsList().scrollTop = 40;
          fireEvent.scroll(optionsList());
          await frames();
          expect(isOpen()).toBe(true);
          await layOut(to);
          expect(isOpen()).toBe(false);
          expect(select().findTrigger().getElement()).toHaveFocus();
          expect(triggerText()).toContain('a');
          expect(chosen).toEqual([thing('a')]);
          places = FITS;
          enter();
          await waitFor(() => expectOptions({ a: 'a', b: 'b' }));
          expect(holder(filtering)).toHaveFocus();
        },
      );

      it.each(SCROLL_OPTIONS)(
        'the options scrolled by %s, the page moved by its own layout with the list → it closes to its field',
        async (_, move) => {
          await resizeOnChoice('sent');
          move();
          places = BELOW;
          act(() => {
            for (const [tell, elements] of [...followers]) if (elements.has(document.body)) tell();
          });
          pageAt(300);
          await frames();
          expect(isOpen()).toBe(false);
          expect(select().findTrigger().getElement()).toHaveFocus();
          expect(chosen).toEqual([thing('a')]);
        },
      );

      /** The page takes a part of its layout, and the frame in which the list is looked at has not come yet. */
      const tellLayout = () =>
        act(() => {
          for (const [tell, elements] of [...followers]) if (elements.has(document.body)) tell();
        });
      const up = ([top, bottom]: Edges, by: number): Edges => [top - by, bottom - by];
      /** The field and its list on the window once the page is scrolled `by` further down. */
      const scrolledBy = (by: number) => ({
        trigger: up(FITS.trigger, by),
        filter: up(FITS.filter, by),
        list: up(FITS.list, by),
      });
      const PENDING = SCROLL_OPTIONS.flatMap(([by, move]) =>
        FILTERINGS.flatMap((filtering) =>
          (['before', 'after'] as const).map((when) => [by, filtering, when, move] as const),
        ),
      );

      it.each(PENDING)(
        'the page scrolled on from the options by %s, filter "%s", a layout told %s the gesture and not looked at yet → list, focus and page stay as they are',
        async (_, filtering, when, move) => {
          await resizeOnChoice(filtering);
          if (when === 'before') tellLayout();
          move();
          if (when === 'after') tellLayout();
          places = scrolledBy(300);
          pageAt(300);
          await frames();
          await layOut(scrolledBy(300));
          expect(isOpen()).toBe(true);
          expect(holder(filtering)).toHaveFocus();
          expect(window.scrollY).toBe(300);
          expect(movesOfPage()).toEqual([]);
          expect(chosen).toEqual([thing('a')]);
        },
      );

      /** The field moved 440 down in the document as the page was scrolled 40 down. */
      const PUSHED = { trigger: [460, 500] as Edges, filter: [504, 534] as Edges, list: [504, 780] as Edges };
      it.each(PENDING)(
        'the page scrolled on from the options by %s, filter "%s", a layout told %s the gesture, and seen first together with a layout that moved the field further → list, focus and page stay as they are',
        async (_, filtering, when, move) => {
          await resizeOnChoice(filtering);
          if (when === 'before') tellLayout();
          move();
          if (when === 'after') tellLayout();
          expect(select().findTrigger().getElement().getBoundingClientRect().top).toBe(60);
          places = PUSHED;
          pageAt(40);
          await frames();
          await layOut(PUSHED);
          expect(isOpen()).toBe(true);
          expect(holder(filtering)).toHaveFocus();
          expect(window.scrollY).toBe(40);
          expect(movesOfPage()).toEqual([]);
          expect(chosen).toEqual([thing('a')]);
        },
      );

      /** The field half a pixel lower on the window as the page was scrolled 40 down: it moved 40.5 in the document. */
      const NUDGED = {
        trigger: [60.5, 100.5] as Edges,
        filter: [104.5, 134.5] as Edges,
        list: [104.5, 380.5] as Edges,
      };
      it.each(PENDING)(
        'the page scrolled on from the options by %s, filter "%s", a layout told %s the gesture, the field seen half a pixel from its place, then a late layout → list, focus and page stay as they are',
        async (_, filtering, when, move) => {
          await resizeOnChoice(filtering);
          if (when === 'before') tellLayout();
          move();
          if (when === 'after') tellLayout();
          expect(select().findTrigger().getElement().getBoundingClientRect().top).toBe(60);
          places = NUDGED;
          pageAt(40);
          await frames();
          expect(isOpen()).toBe(true);
          await layOut(BELOW);
          expect(isOpen()).toBe(true);
          expect(holder(filtering)).toHaveFocus();
          expect(window.scrollY).toBe(40);
          expect(movesOfPage()).toEqual([]);
          expect(chosen).toEqual([thing('a')]);
        },
      );

      it.each(SCROLL_OPTIONS)(
        'the page already scrolled on from the options as %s is told, then a layout → list, focus and page stay as they are',
        async (_, move) => {
          await resizeOnChoice('sent');
          places = scrolledBy(40);
          vi.spyOn(window, 'scrollY', 'get').mockReturnValue(40);
          move();
          fireEvent.scroll(window);
          await layOut(PUSHED);
          expect(isOpen()).toBe(true);
          expect(holder('sent')).toHaveFocus();
          expect(movesOfPage()).toEqual([]);
        },
      );

      it.each(SCROLL_OPTIONS)(
        'the page scrolled on from the options by %s after a layout that moved the field → list, focus and page stay as they are',
        async (_, move) => {
          await resizeOnChoice('sent');
          move();
          places = { trigger: [90, 130], filter: [134, 164], list: [134, 384] };
          tellLayout();
          places = { trigger: [-210, -170], filter: [-166, -136], list: [-166, 84] };
          pageAt(300);
          await frames();
          expect(isOpen()).toBe(true);
          expect(holder('sent')).toHaveFocus();
          expect(movesOfPage()).toEqual([]);
        },
      );

      it.each(SCROLL_OPTIONS)(
        'the options scrolled by %s, the page brought up by a shorter document with the list → it closes to its field',
        async (_, move) => {
          let end = 1400;
          vi.spyOn(document.documentElement, 'scrollHeight', 'get').mockImplementation(() => end);
          await resizeOnChoice('sent');
          vi.spyOn(window, 'scrollY', 'get').mockReturnValue(1399.6);
          move();
          end = 1160;
          vi.spyOn(window, 'scrollY', 'get').mockReturnValue(1159.6);
          places = BELOW;
          tellLayout();
          fireEvent.scroll(window);
          await frames();
          expect(isOpen()).toBe(false);
          expect(select().findTrigger().getElement()).toHaveFocus();
          expect(chosen).toEqual([thing('a')]);
        },
      );

      it.each(SCROLL_OPTIONS)(
        'the options scrolled to their end by %s, and the page with them → list, focus and page stay as they are',
        async (_, move) => {
          await resizeOnChoice('sent');
          move();
          pageAt(300);
          await layOut(BELOW);
          expect(isOpen()).toBe(true);
          expect(holder('sent')).toHaveFocus();
          expect(movesOfPage()).toEqual([]);
        },
      );

      it('the options scrolled away from the highlighted choice → the list closes to its field, the choice kept', async () => {
        await resizeOnChoice('sent');
        select().findFilteringInput()?.findNativeInput().keydown(40);
        places = { ...FITS, choice: [140, 184] };
        fireEvent.wheel(optionsList(), { deltaY: 400 });
        places = { ...FITS, choice: [-300, -256] };
        fireEvent.scroll(optionsList());
        await frames();
        expect(isOpen()).toBe(true);
        await layOut({ ...FITS, choice: [-300, -256] });
        expect(isOpen()).toBe(false);
        expect(select().findTrigger().getElement()).toHaveFocus();
        expect(triggerText()).toContain('a');
        expect(chosen).toEqual([thing('a')]);
      });

      it('the list closed and opened again before it → the new opening is left alone', async () => {
        await resizeOnChoice('sent');
        createWrapper(holder('sent')).keydown(27);
        await act(() => Promise.resolve());
        expect(isOpen()).toBe(false);
        press();
        await act(() => Promise.resolve());
        const moved = movesOfPage().length;
        await layOut(BELOW);
        expect(isOpen()).toBe(true);
        expect(holder('sent')).toHaveFocus();
        expect(movesOfPage()).toHaveLength(moved);
      });
    });

    describe('a first read refused, then the window made higher', () => {
      const REASON = 'The user is not allowed to list the things. '.repeat(5).trim();
      /** Opens the field on the refusal; `boxed` when Cloudscape's own status does not fit in the 140 pixels of the list. */
      const refused = async (boxed: boolean) => {
        let words = boxed ? 300 : 140;
        const inBox = () => document.querySelector('.aws-area-choice-failure') !== null;
        stateDialog(() => [boxed && inBox() && words === 300 ? 140 : words, 140]);
        read.mockRejectedValueOnce(
          new RequestError({ kind: 'access-denied', operation: 'ListThings', message: REASON }),
        );
        open();
        press();
        await waitFor(() => expect(dropdownText()).toContain(REASON));
        expect(inBox()).toBe(boxed);
        places = { trigger: [60, 100], filter: [104, 134], list: [104, 244] };
        return (needed: number) => (words = needed);
      };

      it.each([
        ["Cloudscape's status", false],
        ['its scrolling box', true],
      ])('the reason in %s goes past the list → it closes to its field and opens again', async (_, boxed) => {
        const need = await refused(boxed);
        need(190);
        await turn();
        expect(isOpen()).toBe(false);
        expect(select().findTrigger().getElement()).toHaveFocus();
        need(140);
        enter();
        await waitFor(() => expect(dropdownText()).toContain(REASON));
        read.mockResolvedValueOnce({ items: [thing('a')] });
        onlyRetry(boxed ? 'box' : 'status').click();
        await waitFor(() => expectOptions({ a: 'a' }));
        expect(holder('sent')).toHaveFocus();
      });

      it.each([
        ["Cloudscape's status", false],
        ['its scrolling box', true],
      ])('the reason in %s still fits → the list stays open with "Retry"', async (_, boxed) => {
        const need = await refused(boxed);
        need(141);
        await turn();
        expect(isOpen()).toBe(true);
        expect(holder('sent')).toHaveFocus();
        expect(onlyRetry(boxed ? 'box' : 'status')).toBeInTheDocument();
      });
    });
  });

  describe('a further page', () => {
    /** Opens the field on one choice and presses "Load more"; the next page waits for the case. */
    const askForMore = async (filtering: ChoiceFiltering) => {
      let answer: (page: TokenPage<Thing>) => void = () => undefined;
      let refuse: (error: Error) => void = () => undefined;
      read.mockResolvedValueOnce({ items: [thing('a')], next: 'tok-1' }).mockImplementationOnce(
        () =>
          new Promise((resolve, reject) => {
            answer = resolve;
            refuse = reject;
          }),
      );
      open({ filtering });
      press();
      await waitFor(() => expectOptions({ a: 'a' }));
      const footer = select().findDropdownFooter()?.getElement();
      if (footer === undefined) throw new Error('no footer');
      createWrapper(footer).findButton()?.click();
      await waitFor(() => expect(statusText()).toBe('Loading things'));
      expect(holder(filtering)).toHaveFocus();
      const scrollIntoView = vi.fn();
      holder(filtering).scrollIntoView = scrollIntoView;
      const end = async (outcome: Outcome) => {
        act(() => {
          if (outcome === 'answered') answer({ items: [thing('b')] });
          else refuse(new RequestError({ kind: 'other', operation: 'ListThings', code: 'Broken' }));
        });
        await waitFor(() => expect(screen.getByTestId('reads-in-flight')).toHaveTextContent('0'));
      };
      return { end, scrollIntoView };
    };
    type Outcome = 'answered' | 'failed';
    const expectOutcome = (outcome: Outcome) => {
      expect(shown()).toEqual(outcome === 'answered' ? ['a', 'b'] : ['a']);
      expect(select().findErrorRecoveryButton() !== null).toBe(outcome === 'failed');
    };
    /** The filter, or the list, 40 pixels above the part of the page that is seen. */
    const COVERED = { filter: [-40, -10] as Edges, list: [-40, 300] as Edges };
    const CASES = (['answered', 'failed'] as const).flatMap((outcome) =>
      (['sent', 'none'] as const).map((filtering) => [outcome, filtering] as const),
    );

    it.each(CASES)('%s, filter "%s", the page left alone → what has the focus is in sight again', async (...given) => {
      const [outcome, filtering] = given;
      const { end } = await askForMore(filtering);
      places = COVERED;
      await end(outcome);
      expectOutcome(outcome);
      expect(movesOfPage()).toEqual([-40]);
      expect(holder(filtering)).toHaveFocus();
      if (outcome === 'answered') return;

      places = {};
      read.mockResolvedValueOnce({ items: [thing('b')] });
      select().findErrorRecoveryButton()?.click();
      await waitFor(() => expectOptions({ a: 'a', b: 'b' }));
      expect(holder(filtering)).toHaveFocus();
    });

    it.each(CASES)('%s, filter "%s", the page scrolled meanwhile → it stays where it is', async (...given) => {
      const [outcome, filtering] = given;
      const { end, scrollIntoView } = await askForMore(filtering);
      pageAt(200);
      places = COVERED;
      expect(holder(filtering)).toHaveFocus();
      await end(outcome);
      expectOutcome(outcome);
      expect(movesOfPage()).toEqual([]);
      expect(scrollIntoView).not.toHaveBeenCalled();
      expect(holder(filtering)).toHaveFocus();
    });

    it.each(CASES)('%s, filter "%s", the page scrolled away and back → it stays where it is', async (...given) => {
      const [outcome, filtering] = given;
      const { end, scrollIntoView } = await askForMore(filtering);
      pageAt(200);
      pageAt(0);
      places = COVERED;
      expect(holder(filtering)).toHaveFocus();
      await end(outcome);
      expectOutcome(outcome);
      expect(movesOfPage()).toEqual([]);
      expect(scrollIntoView).not.toHaveBeenCalled();
      expect(holder(filtering)).toHaveFocus();
    });

    describe('the page at the end of a document that keeps its height', () => {
      const END = 1400;
      let at: number;
      beforeEach(() => {
        at = END;
        vi.spyOn(window, 'scrollY', 'get').mockImplementation(() => at);
      });
      /** The range as the browser tells it, in whole pixels. */
      const stateEnd = (end: number) =>
        vi.spyOn(document.documentElement, 'scrollHeight', 'get').mockImplementation(() => end);
      const ONE_UP = [
        ['whole', END],
        ['with a part of a pixel, the end told below it', END + 0.4],
        ['with a part of a pixel, the end told above it', END - 0.4],
      ] as const;

      it.each(CASES.flatMap((given) => ONE_UP.map(([name, from]) => [...given, name, from] as const)))(
        '%s, filter "%s", scrolled up by one pixel meanwhile, its place %s → it stays where it is',
        async (outcome, filtering, _, from) => {
          at = from;
          stateEnd(END);
          const { end, scrollIntoView } = await askForMore(filtering);
          expect(at).toBe(from);
          places = COVERED;
          at = from - 1;
          fireEvent.scroll(window);
          expect(movesOfPage()).toEqual([]);
          expect(holder(filtering)).toHaveFocus();
          await end(outcome);
          expectOutcome(outcome);
          expect(at).toBe(from - 1);
          expect(movesOfPage()).toEqual([]);
          expect(scrollIntoView).not.toHaveBeenCalled();
          expect(holder(filtering)).toHaveFocus();
        },
      );

      it.each(CASES)('%s, filter "%s", the document then shorter → in sight again', async (outcome, filtering) => {
        stateEnd(END);
        const { end } = await askForMore(filtering);
        stateEnd(END - 1);
        at = END - 1;
        places = COVERED;
        fireEvent.scroll(window);
        expect(movesOfPage()).toEqual([-40]);
        places = {};
        await end(outcome);
        expectOutcome(outcome);
        expect(holder(filtering)).toHaveFocus();
      });

      it.each(CASES)(
        '%s, filter "%s", the document then shorter, the page between two pixels → in sight again',
        async (outcome, filtering) => {
          at = END - 0.4;
          stateEnd(END);
          const { end } = await askForMore(filtering);
          expect(at).toBe(END - 0.4);
          stateEnd(END - 1);
          at = END - 1.4;
          places = COVERED;
          fireEvent.scroll(window);
          expect(movesOfPage()).toEqual([-40]);
          expect(holder(filtering)).toHaveFocus();
          await end(outcome);
          expectOutcome(outcome);
          expect(movesOfPage()[0]).toBe(-40);
          expect(holder(filtering)).toHaveFocus();
        },
      );

      it.each(CASES)(
        '%s, filter "%s", the same told only with the outcome → in sight again',
        async (outcome, filtering) => {
          at = END - 0.4;
          stateEnd(END);
          const { end } = await askForMore(filtering);
          stateEnd(END - 1);
          at = END - 1.4;
          places = COVERED;
          expect(movesOfPage()).toEqual([]);
          await end(outcome);
          expectOutcome(outcome);
          expect(movesOfPage()[0]).toBe(-40);
          expect(holder(filtering)).toHaveFocus();
        },
      );

      it.each(CASES)(
        '%s, filter "%s", the page above the end, the document then too short for its place → in sight again',
        async (outcome, filtering) => {
          at = END - 39;
          stateEnd(END);
          const { end } = await askForMore(filtering);
          stateEnd(END - 40);
          at = END - 40;
          places = COVERED;
          fireEvent.scroll(window);
          expect(movesOfPage()).toEqual([-40]);
          places = {};
          await end(outcome);
          expectOutcome(outcome);
          expect(holder(filtering)).toHaveFocus();
        },
      );

      it.each(CASES)(
        '%s, filter "%s", the document shorter without moving the page, then scrolled up by one pixel → it stays where it is',
        async (outcome, filtering) => {
          at = END - 0.6;
          vi.spyOn(document.documentElement, 'scrollHeight', 'get').mockImplementation(() =>
            document.body.textContent.includes('Loading things') ? END - 1 : END,
          );
          const { end, scrollIntoView } = await askForMore(filtering);
          places = COVERED;
          at = END - 1.6;
          fireEvent.scroll(window);
          await end(outcome);
          expectOutcome(outcome);
          expect(at).toBe(END - 1.6);
          expect(movesOfPage()).toEqual([]);
          expect(scrollIntoView).not.toHaveBeenCalled();
          expect(holder(filtering)).toHaveFocus();
        },
      );

      const WITHIN = [
        [END - 0.25, END - 0.5],
        [END - 0.5, END - 1],
        [END + 0.5, END - 0.25],
      ] as const;
      it.each(
        CASES.flatMap((given) =>
          WITHIN.flatMap(([from, to]) =>
            (['by its scroll', 'with the outcome'] as const).map((told) => [...given, from, to, told] as const),
          ),
        ),
      )(
        '%s, filter "%s", scrolled up from %d to %d in a document that got shorter but may still hold that place, both told first %s → it stays where it is',
        async (outcome, filtering, from, to, told) => {
          at = from;
          stateEnd(END + 100);
          const { end, scrollIntoView } = await askForMore(filtering);
          expect(at).toBe(from);
          stateEnd(END);
          at = to;
          places = COVERED;
          if (told === 'by its scroll') fireEvent.scroll(window);
          expect(movesOfPage()).toEqual([]);
          await end(outcome);
          expectOutcome(outcome);
          expect(at).toBe(to);
          expect(movesOfPage()).toEqual([]);
          expect(scrollIntoView).not.toHaveBeenCalled();
          expect(holder(filtering)).toHaveFocus();
        },
      );

      it.each(
        CASES.flatMap((given) =>
          (['by its scroll', 'with the outcome'] as const).map((told) => [...given, told] as const),
        ),
      )(
        '%s, filter "%s", the end told one pixel shorter and the page half a pixel up, both told first %s → it stays where it is',
        async (outcome, filtering, told) => {
          at = END + 0.25;
          stateEnd(END + 1);
          const { end, scrollIntoView } = await askForMore(filtering);
          expect(at).toBe(END + 0.25);
          stateEnd(END);
          at = END - 0.25;
          places = COVERED;
          if (told === 'by its scroll') fireEvent.scroll(window);
          expect(movesOfPage()).toEqual([]);
          await end(outcome);
          expectOutcome(outcome);
          expect(at).toBe(END - 0.25);
          expect(movesOfPage()).toEqual([]);
          expect(scrollIntoView).not.toHaveBeenCalled();
          expect(holder(filtering)).toHaveFocus();
        },
      );
    });

    it.each(['answered', 'failed'] as const)(
      '%s, the page told of its own move by "Load more" → what has the focus is in sight again',
      async (outcome) => {
        // The press on "Load more" moves the page to 120; the browser tells of it only afterwards.
        let at = 0;
        vi.spyOn(window, 'scrollY', 'get').mockImplementation(() => at);
        const moves = vi.mocked(window.scrollBy).getMockImplementation();
        vi.mocked(window.scrollBy).mockImplementation((to?: ScrollToOptions | number) => {
          at += typeof to === 'object' ? (to.top ?? 0) : 0;
          (moves as ((to?: ScrollToOptions | number) => void) | undefined)?.(to);
        });
        places = { filter: [890, 920] };
        const { end } = await askForMore('sent');
        expect(at).toBe(120);
        fireEvent.scroll(window);
        places = COVERED;
        await end(outcome);
        expectOutcome(outcome);
        expect(movesOfPage()).toEqual([120, -40]);
      },
    );

    it.each(['answered', 'failed'] as const)(
      '%s, only the options scrolled meanwhile → the filter is brought into sight as without it',
      async (outcome) => {
        const { end } = await askForMore('sent');
        const options = select().findDropdown().findOptionsContainer()?.getElement();
        if (options === undefined) throw new Error('no options');
        options.scrollTop = 60;
        fireEvent.scroll(options);
        places = COVERED;
        await end(outcome);
        expectOutcome(outcome);
        expect(movesOfPage()).toEqual([-40]);
        expect(holder('sent')).toHaveFocus();
      },
    );

    it.each(['answered', 'failed'] as const)('%s, nothing covered → the page is not moved', async (outcome) => {
      const { end } = await askForMore('sent');
      places = { filter: [100, 130], list: [100, 400] };
      await end(outcome);
      expectOutcome(outcome);
      expect(movesOfPage()).toEqual([]);
    });

    it('failed in a window too short for field and list → the whole failure, the choices kept and "Retry"', async () => {
      vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(256);
      places = { trigger: [150, 210] };
      const { end } = await askForMore('sent');
      await end('failed');
      expect(shown()).toEqual(['a']);
      expect(dropdownText()).toContain('The things could not be loaded: Broken');
      expect(holder('sent')).toHaveFocus();
      read.mockResolvedValueOnce({ items: [thing('b')] });
      fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
      expect(holder('sent')).toHaveFocus();
      await waitFor(() => expectOptions({ a: 'a', b: 'b' }));
      expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
      expect(dropdownText()).not.toContain('could not be loaded');
    });

    describe('in a window too short for field and list, a fixed choice in the list', () => {
      const FIXED_NONE = { value: '', label: 'None' };
      /** A form with words of its own for a failure, which offers no "Retry" for an operation the emulator lacks. */
      function OwnWords() {
        const { choices, fieldRef, shown, props } = useChoiceField<Thing>(
          { source: source('none'), connection: CONNECTION, things: 'things' },
          FIXED_NONE,
        );
        const { failure } = choices;
        return (
          <div ref={fieldRef}>
            <Select
              {...props}
              selectedOption={FIXED_NONE}
              options={shown}
              dropdownRole="dialog"
              {...(failure === undefined
                ? {}
                : {
                    errorText: `The form's own words for ${failure.kind}.`,
                    recoveryText: failure.kind === 'not-implemented' ? '' : 'Retry',
                  })}
            />
          </div>
        );
      }
      const openOwnWords = () => {
        const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
        render(
          <QueryClientProvider client={client}>
            <OwnWords />
          </QueryClientProvider>,
        );
        press();
      };
      beforeEach(() => {
        vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(256);
        places = { trigger: [150, 210] };
      });
      const NOT_IMPLEMENTED = new RequestError({ kind: 'not-implemented', operation: 'ListThings' });
      const BROKEN = new RequestError({ kind: 'other', operation: 'ListThings', code: 'Broken' });

      it('a form\'s own words for a 501 → they stand alone, without "Retry", and nothing is asked again', async () => {
        read.mockRejectedValue(NOT_IMPLEMENTED);
        openOwnWords();
        await waitFor(() => expect(dropdownText()).toContain("The form's own words for not-implemented."));
        expect(shown()).toEqual(['None']);
        expect(dropdownText()).not.toContain('could not be loaded');
        expect(select().findErrorRecoveryButton()).toBeNull();
        expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
        expect(read).toHaveBeenCalledTimes(1);
      });

      it("a form's own words for a failure it can recover from → they stand alone, with the form's one Retry", async () => {
        read.mockRejectedValueOnce(BROKEN).mockResolvedValueOnce({ items: [thing('a')] });
        openOwnWords();
        await waitFor(() => expect(dropdownText()).toContain("The form's own words for other."));
        expect(shown()).toEqual(['None']);
        expect(dropdownText()).not.toContain('could not be loaded');
        onlyRetry('status').click();
        await waitFor(() => expect(shown()).toEqual(['None', 'a']));
      });

      it('the shared words for a 501 → Cloudscape says them, as in any window', async () => {
        read.mockRejectedValue(NOT_IMPLEMENTED);
        open({ filtering: 'none', fixed: 'None' });
        press();
        await waitFor(() => expect(dropdownText()).toContain('501 Not Implemented for ListThings.'));
        expect(shown()).toEqual(['None']);
        expect(select().findErrorRecoveryButton()).not.toBeNull();
        expect(document.querySelector('.aws-area-choice-failure')).toBeNull();
      });

      it('failed while the list was closed → on opening again the whole failure leaves room for the choices', async () => {
        let refuse: (error: Error) => void = () => undefined;
        read.mockReturnValueOnce(new Promise((_, reject) => (refuse = reject)));
        open({ filtering: 'none', fixed: 'None' });
        press();
        await waitFor(() => expect(statusText()).toBe('Loading things'));
        select().closeDropdown();
        await act(() => Promise.resolve());
        act(() => refuse(BROKEN));
        await waitFor(() => expect(screen.getByTestId('reads-in-flight')).toHaveTextContent('0'));
        press();
        await waitFor(() => expect(document.querySelector('.aws-area-choice-failure')).not.toBeNull());
        expect(dropdownText()).toContain('The things could not be loaded: Broken');
        expect(shown()).toEqual(['None']);
      });
    });

    /** The heights an element has, of what it holds and of itself, where a case states them. */
    const stateHeights = (heights: (element: Element) => [content: number, own: number] | undefined) => {
      vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockImplementation(function (this: Element) {
        return heights(this)?.[0] ?? 0;
      });
      vi.spyOn(Element.prototype, 'clientHeight', 'get').mockImplementation(function (this: Element) {
        return heights(this)?.[1] ?? 0;
      });
    };

    it.each([
      ['in a window too short for field and list', 256],
      ['whose words leave the choices less room than they take', WINDOW],
    ])(
      'failed %s, with a long reason → the reason is whole and scrolls by key, "Retry" beside it',
      async (...given) => {
        const [, height] = given;
        vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(height);
        places = { trigger: [150, 210] };
        const { end } = await askForMore('sent');
        stateHeights((element) => {
          if (element.matches('[role="listbox"]')) return [600, 10];
          if (element.matches('[role="dialog"]')) return [200, 200];
          return element.matches('.aws-area-choice-failure') ? [200, 40] : undefined;
        });
        await end('failed');
        expect(shown()).toEqual(['a']);
        const reason = screen.getByRole('region', { name: /The things could not be loaded: Broken/ });
        expect(reason).toHaveTextContent('The things could not be loaded: Broken');
        expect(holder('sent')).toHaveFocus();
        const retry = screen.getByRole('button', { name: 'Retry' });
        expect(reason).not.toContainElement(retry);
        await userEvent.tab();
        expect(reason).toHaveFocus();
        await userEvent.tab();
        expect(retry).toHaveFocus();
        read.mockResolvedValueOnce({ items: [thing('b')] });
        createWrapper(retry).keydown(13);
        expect(holder('sent')).toHaveFocus();
        await waitFor(() => expectOptions({ a: 'a', b: 'b' }));
        expect(screen.queryByRole('region')).toBeNull();
      },
    );

    describe('refused in a list too low for the choices and the reason together', () => {
      /** What the list leaves the choices under each height of the box; the layout is told as Cloudscape gives it. */
      let room: (box: Element | null) => number;
      let tellLayout: () => void;
      const boxOf = () => document.querySelector('.aws-area-choice-failure');
      const BROKEN = new RequestError({ kind: 'other', operation: 'ListThings', code: 'Broken' });

      beforeEach(() => {
        const followers = new Map<(entries: object[]) => void, Element>();
        class Observer {
          constructor(private readonly tell: (entries: object[]) => void) {}
          observe(element: Element) {
            if (element.matches('[role="listbox"]')) followers.set(this.tell, element);
          }
          unobserve() {
            followers.delete(this.tell);
          }
          disconnect() {
            followers.delete(this.tell);
          }
        }
        vi.stubGlobal('ResizeObserver', Observer);
        // Cloudscape follows the list too, and reads the sizes it is told.
        const size = [{ inlineSize: 0, blockSize: 0 }];
        const sizes = { contentRect: new DOMRect(), borderBoxSize: size, contentBoxSize: size };
        tellLayout = () => {
          act(() => {
            for (const [tell, target] of [...followers]) tell([{ ...sizes, target }]);
          });
        };
        stateHeights((element) => {
          if (element.matches('[role="listbox"]')) return [66, room(boxOf())];
          if (element.matches('[role="dialog"]')) return [140, 140];
          return element.matches('.aws-area-choice-failure') ? [144, 40] : undefined;
        });
      });
      afterEach(() => {
        vi.unstubAllGlobals();
      });

      const LOW = 'aws-area-choice-failure-low';
      const LOWEST = 'aws-area-choice-failure-lowest';
      const roomUnder = (first: number, low: number, lowest: number) => (box: Element | null) => {
        if (box?.classList.contains(LOWEST) === true) return lowest;
        return box?.classList.contains(LOW) === true ? low : first;
      };

      it.each([
        ['has room for a choice → it keeps its lines', roomUnder(50, 66, 66), []],
        ['leaves no choice → it gives up lines', roomUnder(10, 50, 66), [LOW]],
        ['still leaves none → it gives up more', roomUnder(0, 18, 35), [LOWEST]],
      ])('a further page, the box of the reason %s', async (...given) => {
        const [, choices, lowered] = given;
        room = choices;
        const { end } = await askForMore('sent');
        await end('failed');
        expect(shown()).toEqual(['a']);
        expect([LOW, LOWEST].filter((name) => boxOf()?.classList.contains(name))).toEqual(lowered);
        const reason = screen.getByRole('region', { name: /The things could not be loaded: Broken/ });
        expect(reason).not.toContainElement(screen.getByRole('button', { name: 'Retry' }));
        expect(holder('sent')).toHaveFocus();
      });

      it('a first read refused before the list has its height → the choices get their room once it has', async () => {
        room = () => 66;
        read.mockRejectedValueOnce(BROKEN).mockResolvedValueOnce({ items: [thing('a')] });
        open({ fixed: 'None' });
        press();
        await waitFor(() => expect(dropdownText()).toContain('The things could not be loaded: Broken'));
        expect(boxOf()).toBeNull();
        room = roomUnder(0, 18, 35);
        tellLayout();
        expect(boxOf()).toHaveClass(LOWEST);
        expect(shown()).toEqual(['None']);
        expect(holder('sent')).toHaveFocus();
        createWrapper(screen.getByRole('button', { name: 'Retry' })).click();
        await waitFor(() => expect(shown()).toEqual(['None', 'a']));
        expect(boxOf()).toBeNull();
      });

      it('the box shown before the list has its height → it gives up lines once it has', async () => {
        room = (box) => (box === null ? 10 : 66);
        const { end } = await askForMore('none');
        await end('failed');
        expect(boxOf()).not.toHaveClass(LOW);
        room = roomUnder(10, 50, 66);
        tellLayout();
        expect(boxOf()).toHaveClass(LOW);
        expect(boxOf()).not.toHaveClass(LOWEST);
        expect(holder('none')).toHaveFocus();
      });
    });

    describe('refused while the keyboard is on a choice', () => {
      const optionsList = () => {
        const found = select().findDropdown().findOptionsContainer()?.getElement();
        if (found === undefined) throw new Error('no options');
        return found;
      };
      /** The list has room down to 300; the refusal, as it is shown at last, takes it up to `end`. */
      const refuse = async (filtering: ChoiceFiltering, choice: Edges, end: number, before?: () => void) => {
        const asked = await askForMore(filtering);
        createWrapper(holder(filtering)).keydown(40);
        places = { filter: [100, 130], list: [140, 300], choice };
        before?.();
        places = { ...places, list: [140, end] };
        await asked.end('failed');
        expect(shown()).toEqual(['a']);
        expect(movesOfPage()).toEqual([]);
        expect(asked.scrollIntoView).not.toHaveBeenCalled();
      };

      it.each([
        ['sent', 'below the list', [240, 288] as Edges, 200, 88],
        ['none', 'below the list', [240, 288] as Edges, 200, 88],
        ['sent', 'cut at its end', [180, 228] as Edges, 200, 28],
        ['sent', 'higher than the list, which then starts with its name', [180, 244] as Edges, 190, 40],
        ['sent', 'still in it, which stays as it is', [150, 198] as Edges, 200, 0],
      ] as const)('filter "%s", the choice %s → only the options are scrolled', async (...given) => {
        const [filtering, , choice, end, moved] = given;
        await refuse(filtering, choice, end);
        expect(optionsList().scrollTop).toBe(moved);
        expect(holder(filtering)).toHaveFocus();
      });

      it('the page scrolled meanwhile → the options are scrolled and the page stays', async () => {
        await refuse('sent', [240, 288], 200, () => pageAt(200));
        expect(optionsList().scrollTop).toBe(88);
      });

      it('the reason, made to scroll, takes more of the list → the choice is kept in what is left', async () => {
        vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(256);
        places = { trigger: [150, 210] };
        const { end } = await askForMore('sent');
        createWrapper(holder('sent')).keydown(40);
        vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockImplementation(function (this: Element) {
          // The list loses its room only once the reason is a region of its own.
          return this.matches('.aws-area-choice-failure') ? 200 : 0;
        });
        vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
          if (this.matches('[role="option"]')) return new DOMRect(0, 150, 0, 40);
          const low = document.querySelector('.aws-area-choice-failure[role="region"]') !== null;
          return this.matches('[role="listbox"]') ? new DOMRect(0, 140, 0, low ? 45 : 100) : new DOMRect(0, 150, 0, 10);
        });
        await end('failed');
        expect(screen.getByRole('region')).toBeInTheDocument();
        expect(optionsList().scrollTop).toBe(5);
      });

      const scrollAway = () => {
        fireEvent.wheel(optionsList());
        places = { ...places, choice: [-300, -252] };
        fireEvent.scroll(optionsList());
      };

      it('the options scrolled away from it by the wheel → they stay where the developer put them', async () => {
        await refuse('sent', [240, 288], 200, scrollAway);
        expect(optionsList().scrollTop).toBe(0);
      });

      it('scrolled away and back to it → it is kept in sight', async () => {
        await refuse('sent', [240, 288], 200, () => {
          scrollAway();
          places = { ...places, choice: [240, 288] };
          fireEvent.scroll(optionsList());
        });
        expect(optionsList().scrollTop).toBe(88);
      });

      it('the focus on another control meanwhile → the options are not scrolled', async () => {
        render(<button type="button">Elsewhere</button>);
        const elsewhere = screen.getByRole('button', { name: 'Elsewhere' });
        const scrolled = vi.spyOn(Element.prototype, 'scrollTop', 'set');
        const { end } = await askForMore('sent');
        createWrapper(holder('sent')).keydown(40);
        places = { filter: [100, 130], list: [140, 200], choice: [240, 288] };
        act(() => elsewhere.focus());
        await end('failed');
        expect(scrolled).not.toHaveBeenCalled();
        expect(elsewhere).toHaveFocus();
      });
    });

    it('scrolled away, failed, then "Retry" → the page asked for from the list is followed again', async () => {
      const { end, scrollIntoView } = await askForMore('sent');
      pageAt(200);
      await end('failed');
      expect(scrollIntoView).not.toHaveBeenCalled();
      read.mockResolvedValueOnce({ items: [thing('b')] });
      select().findErrorRecoveryButton()?.click();
      places = COVERED;
      await waitFor(() => expectOptions({ a: 'a', b: 'b' }));
      expect(movesOfPage()).toEqual([-40]);
    });

    it.each(
      (['answered', 'failed'] as const).flatMap((outcome) =>
        (['closed', 'closed and opened again', 'left for another control'] as const).map(
          (left) => [outcome, left] as const,
        ),
      ),
    )('%s after the list was %s → neither the page nor the focus moves', async (outcome, left) => {
      const { end, scrollIntoView } = await askForMore('sent');
      let focused: HTMLElement;
      if (left === 'left for another control') {
        render(<button type="button">Elsewhere</button>);
        focused = screen.getByRole('button', { name: 'Elsewhere' });
        act(() => focused.focus());
      } else {
        select().findFilteringInput()?.findNativeInput().keydown(27);
        // Awaited so that the field's own observer of the trigger has seen the closing before the next opening.
        await act(() => Promise.resolve());
        expect(isOpen()).toBe(false);
        focused = select().findTrigger().getElement();
        if (left === 'closed and opened again') {
          press();
          focused = holder('sent');
          await act(() => Promise.resolve());
        }
      }
      expect(focused).toHaveFocus();
      places = COVERED;
      await end(outcome);
      expect(focused).toHaveFocus();
      expect(movesOfPage()).toEqual([]);
      expect(scrollIntoView).not.toHaveBeenCalled();
    });
  });
});
