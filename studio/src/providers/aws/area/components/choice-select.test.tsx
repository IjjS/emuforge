import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider, useIsFetching } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { RequestError } from '../../../../lib/aws/request';
import { ChoiceSelect, type ChoiceSelectProps } from './choice-select';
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

describe('the open list and the bars over the page', () => {
  const VIEWPORT = 800;
  const STUDIO_BAR = 56;
  /** Where the area's own toolbar ends on a narrow page, below Studio's bar. */
  const TOOLBAR_END = 96;
  const FIELD_HEIGHT = 32;

  afterEach(() => {
    vi.restoreAllMocks();
    document.documentElement.removeAttribute('style');
    document.querySelector('[data-testid="toolbar"]')?.remove();
  });

  /** Gives the page the layout jsdom has none of: the bars, the field's top edge and a list longer than the page. */
  function layOut(fieldTop: number, { toolbar = false, height = VIEWPORT, above = Infinity } = {}) {
    let scrolled = 0;
    let windowHeight = height;
    document.documentElement.style.setProperty('scroll-padding-top', `${String(STUDIO_BAR)}px`);
    if (toolbar) {
      const bar = document.createElement('div');
      bar.className = 'awsui_mobile-bar_test';
      bar.dataset.testid = 'toolbar';
      document.body.append(bar);
    }
    vi.spyOn(window, 'innerHeight', 'get').mockImplementation(() => windowHeight);
    // The page holds `above` over what it shows at first, and no more can be scrolled back to.
    const scrollBy = vi.spyOn(window, 'scrollBy').mockImplementation((...[by]: unknown[]) => {
      scrolled = Math.max(scrolled + ((by as ScrollToOptions).top ?? 0), -above);
    });
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) {
      return this.hasAttribute('data-open') ? 2000 : FIELD_HEIGHT;
    });
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      return this.matches('[data-testid="toolbar"]')
        ? new DOMRect(0, STUDIO_BAR, 390, TOOLBAR_END - STUDIO_BAR)
        : new DOMRect(0, fieldTop - scrolled, 300, FIELD_HEIGHT);
    });
    return {
      scrollBy,
      scrollPage: (by: number) => {
        scrolled += by;
      },
      resize: (to: number) => {
        windowHeight = to;
        fireEvent(window, new Event('resize'));
      },
      fieldBox: () => ({ top: fieldTop - scrolled, bottom: fieldTop - scrolled + FIELD_HEIGHT }),
      /** The top edge of the list, which stands on the field, once it is as high as it may be. */
      listTop: () => fieldTop - scrolled - listLimit(),
    };
  }

  function openList(): HTMLElement {
    const list = document.querySelector<HTMLElement>('[data-open="true"]');
    if (list === null) throw new Error('no open list');
    return list;
  }

  function listLimit(): number {
    const content = openList().querySelector<HTMLElement>('[class*="awsui_dropdown-content_"]');
    return Number.parseFloat(content?.style.maxBlockSize ?? '');
  }

  function loadMore() {
    const footer = select().findDropdownFooter()?.getElement();
    if (footer === undefined) throw new Error('no footer');
    return createWrapper(footer).findButton();
  }

  it.each([
    ["Studio's bar", false, STUDIO_BAR],
    ["the area's toolbar", true, TOOLBAR_END],
  ])('a list that opens upward ends below %s, on open and after "Load more"', async (_bar, toolbar, end) => {
    const page = layOut(590, { toolbar });
    read
      .mockResolvedValueOnce({ items: [thing('a')], next: 'tok-1' })
      .mockResolvedValueOnce({ items: [thing('b')], next: 'tok-2' });
    open();
    select().openDropdown();
    await waitFor(() => expectOptions({ a: 'a' }));
    expect(openList().className).toContain('awsui_dropdown-drop-up_');
    expect(page.listTop()).toBeGreaterThan(end);
    expect(page.listTop()).toBeLessThan(end + 20);

    loadMore()?.click();
    await waitFor(() => expectOptions({ a: 'a', b: 'b' }));
    expect(page.listTop()).toBeGreaterThan(end);
    expect(page.scrollBy).not.toHaveBeenCalled();
  });

  it('a list that opens downward keeps the height Cloudscape gives it', async () => {
    const page = layOut(200);
    read.mockResolvedValue({ items: [thing('a')] });
    open();
    select().openDropdown();
    await waitFor(() => expectOptions({ a: 'a' }));
    expect(openList().className).not.toContain('awsui_dropdown-drop-up_');
    expect(listLimit()).toBeGreaterThan(400);
    expect(page.scrollBy).not.toHaveBeenCalled();
  });

  it('opening never scrolls the page, even with little room, so the press that opened it stays on the field', async () => {
    const page = layOut(190);
    vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(300);
    read.mockResolvedValue({ items: [thing('a')] });
    open();
    select().openDropdown();
    await waitFor(() => expectOptions({ a: 'a' }));
    expect(openList().className).toContain('awsui_dropdown-drop-up_');
    expect(page.listTop()).toBeGreaterThan(STUDIO_BAR);
    expect(page.scrollBy).not.toHaveBeenCalled();
  });

  it('"Load more" after the page was scrolled brings the filter back from under the bars', async () => {
    const page = layOut(600);
    read.mockResolvedValueOnce({ items: [thing('a')], next: 'tok-1' }).mockResolvedValueOnce({ items: [thing('b')] });
    open();
    select().openDropdown();
    await waitFor(() => expectOptions({ a: 'a' }));
    page.scrollPage(480);
    expect(page.listTop()).toBeLessThan(STUDIO_BAR);

    loadMore()?.click();
    await waitFor(() => expectOptions({ a: 'a', b: 'b' }));
    expect(page.scrollBy).toHaveBeenCalledTimes(1);
    expect(page.listTop()).toBeGreaterThanOrEqual(STUDIO_BAR);
    expect(listLimit()).toBeGreaterThan(100);
    expect(select().findFilteringInput()?.findNativeInput().getElement()).toHaveFocus();
  });

  /** What the list needs for its filter, an option and "Load more". */
  const USABLE = 140;
  const upward = () => openList().className.includes('awsui_dropdown-drop-up_');

  /** The open list stands between the bars and the window's end, high enough to use. */
  function expectUsable(page: ReturnType<typeof layOut>, height: number) {
    const { top, bottom } = page.fieldBox();
    const [start, end] = upward() ? [top - listLimit(), top] : [bottom, bottom + listLimit()];
    expect(start).toBeGreaterThanOrEqual(TOOLBAR_END);
    expect(end).toBeLessThanOrEqual(height);
    expect(listLimit()).toBeGreaterThanOrEqual(USABLE);
  }

  const SHORT_WINDOWS = [
    [256, 125],
    [256, 170],
    [375, 153],
    [375, 220],
    [400, 164],
    [400, 245],
  ] as const;

  it.each(SHORT_WINDOWS)(
    'a window %i high, field at %i: the page waits for the click to end, then the list has a usable height',
    async (height, fieldTop) => {
      const page = layOut(fieldTop, { toolbar: true, height });
      read.mockResolvedValueOnce({ items: [thing('a')], next: 'tok-1' }).mockResolvedValueOnce({ items: [thing('b')] });
      open();
      const trigger = select().findTrigger().getElement();
      fireEvent.mouseDown(trigger);
      await waitFor(() => expectOptions({ a: 'a' }));
      expect(page.scrollBy).not.toHaveBeenCalled();
      expect(page.fieldBox().top).toBe(fieldTop);

      fireEvent.mouseUp(trigger);
      fireEvent.click(trigger);
      expectUsable(page, height);
      expect(select().findFilteringInput()?.findNativeInput().getElement()).toHaveFocus();

      loadMore()?.click();
      await waitFor(() => expectOptions({ a: 'a', b: 'b' }));
      expectUsable(page, height);
      select().selectOptionByValue('b');
      expect(chosen).toEqual([thing('b')]);
    },
  );

  it.each(SHORT_WINDOWS)(
    'a window %i high, field at %i: usable at once when opened by keyboard',
    async (height, top) => {
      const page = layOut(top, { toolbar: true, height });
      read.mockResolvedValue({ items: [thing('a')] });
      open();
      select().findTrigger().keydown(13);
      await waitFor(() => expectOptions({ a: 'a' }));
      expectUsable(page, height);
      expect(select().findFilteringInput()?.findNativeInput().getElement()).toHaveFocus();
    },
  );

  it('a list that would open upward goes below its field when the page has nothing above to scroll to', async () => {
    const page = layOut(150, { toolbar: true, height: 256, above: 0 });
    read.mockResolvedValue({ items: [thing('a')] });
    open();
    select().findTrigger().keydown(13);
    await waitFor(() => expectOptions({ a: 'a' }));
    expect(upward()).toBe(false);
    expectUsable(page, 256);
  });

  it('after the developer has scrolled, options that arrive do not move the page', async () => {
    let answer: (page: TokenPage<Thing>) => void = () => undefined;
    const page = layOut(245, { toolbar: true, height: 400 });
    read.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    open();
    select().findTrigger().keydown(13);
    await waitFor(() => expect(statusText()).toBe('Loading things'));
    page.scrollBy.mockClear();
    fireEvent.wheel(window);
    page.scrollPage(200);
    act(() => answer({ items: [thing('a')] }));
    await waitFor(() => expectOptions({ a: 'a' }));
    expect(page.scrollBy).not.toHaveBeenCalled();
  });

  it('the height cut by "Load more" on a scrolled page is given back as the page is scrolled back', async () => {
    const page = layOut(600);
    read.mockResolvedValueOnce({ items: [thing('a')], next: 'tok-1' }).mockResolvedValueOnce({ items: [thing('b')] });
    open();
    select().openDropdown();
    await waitFor(() => expectOptions({ a: 'a' }));
    const placed = listLimit();
    page.scrollPage(200);
    loadMore()?.click();
    await waitFor(() => expectOptions({ a: 'a', b: 'b' }));
    expect(listLimit()).toBeLessThan(placed);
    expect(page.listTop()).toBeGreaterThan(STUDIO_BAR);

    const cut = listLimit();
    page.scrollPage(-100);
    fireEvent.scroll(window);
    await waitFor(() => expect(page.listTop()).toBeGreaterThan(STUDIO_BAR));
    expect(listLimit()).toBeGreaterThan(cut);
    page.scrollPage(-100);
    fireEvent.scroll(window);
    await waitFor(() => expect(listLimit()).toBe(placed));
  });

  it('a window made higher gives the open list its room', async () => {
    const page = layOut(245, { toolbar: true, height: 400 });
    read.mockResolvedValue({ items: [thing('a')] });
    open();
    select().findTrigger().keydown(13);
    await waitFor(() => expectOptions({ a: 'a' }));
    const short = listLimit();
    page.scrollPage(-300);
    page.resize(800);
    expect(listLimit()).toBeGreaterThan(short + 200);
    expect(page.listTop()).toBeGreaterThan(TOOLBAR_END);
  });

  /** A list placed by Cloudscape alone keeps clear of the window's end by more than the list's own gap. */
  const RESERVE = 30;

  it.each([790, 760, 700, 840])(
    'a window resized to %i with the list closed: the next openings are placed for the new window',
    async (height) => {
      const page = layOut(200);
      read.mockResolvedValue({ items: [thing('a')] });
      open();
      select().openDropdown();
      await waitFor(() => expectOptions({ a: 'a' }));
      select().closeDropdown();
      page.resize(height);

      for (let opening = 0; opening < 2; opening += 1) {
        select().openDropdown();
        await waitFor(() => expectOptions({ a: 'a' }));
        expect(upward()).toBe(false);
        expect(page.fieldBox().bottom + listLimit()).toBeLessThanOrEqual(height - RESERVE);
        expect(listLimit()).toBeGreaterThan(height - page.fieldBox().bottom - 100);
        select().closeDropdown();
      }
      expect(page.scrollBy).not.toHaveBeenCalled();
    },
  );

  it('a window resized with a downward list open: the list ends within the window, lower as well as higher', async () => {
    const page = layOut(200);
    read.mockResolvedValueOnce({ items: [thing('a')], next: 'tok-1' }).mockResolvedValueOnce({ items: [thing('b')] });
    open();
    select().openDropdown();
    await waitFor(() => expectOptions({ a: 'a' }));
    for (const height of [760, 600, 900]) {
      page.resize(height);
      expect(upward()).toBe(false);
      const { bottom } = page.fieldBox();
      expect(bottom + listLimit()).toBeLessThanOrEqual(height);
      expect(bottom + listLimit()).toBeGreaterThan(height - 60);
    }
    expect(page.scrollBy).not.toHaveBeenCalled();

    loadMore()?.click();
    await waitFor(() => expectOptions({ a: 'a', b: 'b' }));
    expect(page.fieldBox().bottom + listLimit()).toBeLessThanOrEqual(900);
  });

  it('a window made short under an open downward list: the page is scrolled until the list is usable', async () => {
    const page = layOut(340, { toolbar: true });
    read.mockResolvedValue({ items: [thing('a')] });
    open();
    select().findTrigger().keydown(13);
    await waitFor(() => expectOptions({ a: 'a' }));
    expect(upward()).toBe(false);
    page.resize(400);
    expectUsable(page, 400);
  });

  it('a window made shorter than where an upward list ends: the page is scrolled until list and field are in it', async () => {
    const page = layOut(645, { toolbar: true });
    read.mockResolvedValue({ items: [thing('a')] });
    open();
    select().findTrigger().keydown(13);
    await waitFor(() => expectOptions({ a: 'a' }));
    expect(upward()).toBe(true);
    page.resize(600);
    expectUsable(page, 600);
    expect(page.fieldBox().bottom).toBeLessThanOrEqual(600);
  });

  it('a downward list ends within the window as the page is scrolled back, and has its height again after', async () => {
    const page = layOut(200);
    read.mockResolvedValue({ items: [thing('a')] });
    open();
    select().openDropdown();
    await waitFor(() => expectOptions({ a: 'a' }));
    const placed = listLimit();
    page.scrollPage(-150);
    fireEvent.scroll(window);
    expect(page.fieldBox().bottom + listLimit()).toBeLessThanOrEqual(VIEWPORT);
    page.scrollPage(150);
    fireEvent.scroll(window);
    expect(listLimit()).toBe(placed);
  });

  /** Opens a list in a short window, presses `key` in its filter while the page of choices is read, and lets it arrive. */
  async function pressWhileReading(key: string, keyCode: number) {
    let answer: (page: TokenPage<Thing>) => void = () => undefined;
    const page = layOut(245, { toolbar: true, height: 400 });
    read.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    open();
    select().findTrigger().keydown(13);
    await waitFor(() => expect(statusText()).toBe('Loading things'));
    page.scrollBy.mockClear();
    const filter = select().findFilteringInput()?.findNativeInput().getElement();
    if (filter === undefined) throw new Error('no filter');
    fireEvent.keyDown(filter, { key, keyCode });
    page.scrollPage(200);
    act(() => answer({ items: [thing('a')] }));
    await waitFor(() => expectOptions({ a: 'a' }));
    return page;
  }

  it.each([
    ['PageUp', 33],
    ['PageDown', 34],
  ])('after %s in the filter, options that arrive do not move the page', async (key, keyCode) => {
    const page = await pressWhileReading(key, keyCode);
    expect(page.scrollBy).not.toHaveBeenCalled();
  });

  it('a key the list takes is no scroll: options that arrive still bring the list into view', async () => {
    const page = await pressWhileReading('ArrowDown', 40);
    expect(page.scrollBy).toHaveBeenCalled();
  });
});
