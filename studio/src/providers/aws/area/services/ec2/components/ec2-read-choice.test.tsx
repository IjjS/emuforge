import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { RequestError, type RequestFailure } from '../../../../../../lib/aws/request';
import type { AreaConnection } from '../../../components/emulator-line';
import type { ChoiceSource } from '../../../components/use-paged-choices';
import type { TokenPage } from '../../../components/use-token-listing';
import { Ec2ReadMultiselect, Ec2ReadSelect } from './ec2-read-choice';

// The two fields with a stand-in reader: its answers are the case's.

const ENGINE = 'http://127.0.0.1:8398';
const EMULATOR = { port: 9398, endpoint: 'https://127.0.0.1:9398' };
const CONNECTED: AreaConnection = {
  engineOrigin: ENGINE,
  result: { kind: 'connected', checkedAt: 0, emulator: EMULATOR },
};
const DOWN: AreaConnection = {
  engineOrigin: ENGINE,
  result: { kind: 'emulator-unreachable', checkedAt: 0, reason: 'not_started', message: '', emulator: EMULATOR },
};
const REASON = 'The emulator answered 501 Not Implemented for DescribeThings';

type Reader = (
  parent: string,
  token: string | undefined,
) => Promise<TokenPage<string> & { readNext?: () => Promise<TokenPage<string>> }>;
let read: ReturnType<typeof vi.fn<Reader>>;

const failed = (failure: RequestFailure) => new RequestError(failure);
const lacks = () => failed({ kind: 'not-implemented', operation: 'DescribeThings' });

const source = (parent: string, readAgainOnOpen: boolean): ChoiceSource<string> => ({
  key: ['things', parent],
  endpoint: ENGINE,
  operation: 'DescribeThings',
  readAgainOnOpen,
  read: (_endpoint, _text, token) => read(parent, token),
  optionOf: (id) => ({ value: id, label: id }),
});

interface FieldProps {
  multiple: boolean;
  parent?: string;
  connection?: AreaConnection;
  fixed?: string;
  start?: string[];
  readAgainOnOpen?: boolean;
}

function Field({
  multiple,
  parent = 'one',
  connection = CONNECTED,
  start = [],
  readAgainOnOpen = true,
  fixed,
}: FieldProps) {
  const [value, setValue] = useState<string[]>(start);
  const shared = { source: source(parent, readAgainOnOpen), connection, things: 'things', none: 'No things.', fixed };
  return multiple ? (
    <Ec2ReadMultiselect<string> {...shared} value={value} onChange={setValue} />
  ) : (
    <Ec2ReadSelect<string>
      {...shared}
      value={value[0]}
      onChange={(choice) => setValue(choice === undefined ? [] : [choice])}
    />
  );
}

const PAGE = createWrapper(document.body);

function show(props: FieldProps) {
  const client = new QueryClient();
  const view = render(<Field {...props} />, {
    wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
  });
  const field = () => {
    const found = props.multiple ? PAGE.findMultiselect() : PAGE.findSelect();
    if (found === null) throw new Error('Missing field');
    return found;
  };
  return {
    field,
    again: (changes: Partial<FieldProps>) => view.rerender(<Field {...props} {...changes} />),
    open: () => act(() => field().openDropdown()),
    close: () =>
      act(async () => {
        field().closeDropdown();
        await Promise.resolve();
      }),
    option: (value: string) => field().findDropdown().findOptionByValue(value),
    choose: (value: string) =>
      act(async () => {
        field().selectOptionByValue(value);
        await Promise.resolve();
      }),
    /** What the field shows as chosen. */
    chosen: () =>
      props.multiple
        ? (PAGE.findMultiselect()?.findTokens() ?? []).map((token) => token.findLabel().getElement().textContent)
        : [PAGE.findSelect()?.findTrigger().getElement().textContent],
  };
}

/** The state under the field, which is there whether the list is open or closed. */
const state = () =>
  PAGE.findAllStatusIndicators().find((each) => each.getElement().textContent === 'Not implemented by the emulator');

beforeEach(() => {
  read = vi.fn<Reader>();
});

describe.each([
  ['Ec2ReadSelect', false],
  ['Ec2ReadMultiselect', true],
])('%s', (_name, multiple) => {
  it('names the operation answered 501, keeps the value and asks nothing more, whatever is opened or changed', async () => {
    read.mockRejectedValue(lacks());
    const { field, again, open, close, chosen } = show({ multiple, start: ['kept'] });
    const region = document.querySelector('[aria-live="polite"]');
    open();
    await waitFor(() => expect(state()).toBeDefined());
    expect(region).toContainElement(state()?.getElement() ?? null);
    expect(region).toHaveTextContent(`${REASON}, so Studio cannot show the things.`);
    await waitFor(() => expect(field().findDropdown().getElement()).toHaveTextContent(`${REASON}.`));
    expect(field().findErrorRecoveryButton()).toBeNull();
    await close();
    open();
    await waitFor(() => expect(field().findDropdown().getElement()).toHaveTextContent(`${REASON}.`));
    await close();
    again({ parent: 'two' });
    open();
    await waitFor(() => expect(field().findDropdown().getElement()).toHaveTextContent(`${REASON}.`));
    expect(read).toHaveBeenCalledExactlyOnceWith('one', undefined);
    expect(chosen()).toEqual(['kept']);
  });

  it('still lets the fixed first choice replace a value', async () => {
    read.mockRejectedValue(lacks());
    const { open, option, choose, chosen } = show({ multiple, start: ['kept'], fixed: 'Leave it out' });
    open();
    await waitFor(() => expect(state()).toBeDefined());
    await waitFor(() => expect(option('')).not.toBeNull());
    await choose('');
    expect(chosen()).toEqual(['Leave it out']);
    expect(read).toHaveBeenCalledOnce();
  });

  it.each([
    ['on a token', () => ({ items: ['a'], next: 'more' })],
    ['on a continuation', () => ({ items: ['a'], next: 'more', readNext: () => read('one', 'more') })],
  ])('keeps the choices read before a further page %s ends in 501, of that list alone', async (_, first) => {
    read.mockResolvedValueOnce(first()).mockRejectedValue(lacks());
    const { field, again, open, close, option, choose, chosen } = show({ multiple });
    open();
    await waitFor(() => expect(option('a')).not.toBeNull());
    act(() => field().findDropdownFooter()?.findButton()?.click());
    await waitFor(() => expect(state()).toBeDefined());
    await waitFor(() => expect(option('a')).not.toBeNull());
    expect(field().findErrorRecoveryButton()).toBeNull();
    expect(field().findDropdownFooter()?.findButton() ?? null).toBeNull();
    await choose('a');
    expect(chosen()).toEqual(['a']);
    await close();
    again({ parent: 'two' });
    open();
    await waitFor(() => expect(field().findDropdown().getElement()).toHaveTextContent(`${REASON}.`));
    expect(option('a')).toBeNull();
    expect(read.mock.calls).toEqual([
      ['one', undefined],
      ['one', 'more'],
    ]);
  });

  it('reads again on a new opening after a lost connection is back', async () => {
    read.mockRejectedValueOnce(lacks()).mockResolvedValue({ items: ['a'] });
    const { again, open, close, option } = show({ multiple });
    open();
    await waitFor(() => expect(state()).toBeDefined());
    await close();
    again({ connection: DOWN });
    expect(state()).toBeDefined();
    again({ connection: CONNECTED });
    expect(state()).toBeUndefined();
    open();
    await waitFor(() => expect(option('a')).not.toBeNull());
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('drops a 501 that answers a closed list’s read', async () => {
    let refuse!: (reason: unknown) => void;
    read.mockReturnValueOnce(new Promise((_, reject) => (refuse = reject))).mockResolvedValue({ items: ['a'] });
    const { open, close, option } = show({ multiple });
    open();
    await waitFor(() => expect(read).toHaveBeenCalledOnce());
    await close();
    open();
    await waitFor(() => expect(option('a')).not.toBeNull());
    await act(async () => {
      refuse(lacks());
      await Promise.resolve();
    });
    expect(state()).toBeUndefined();
    expect(option('a')).not.toBeNull();
  });

  it.each<[RequestFailure, string]>([
    [{ kind: 'access-denied', operation: 'DescribeThings', message: 'No policy' }, 'Access denied. DescribeThings'],
    [{ kind: 'engine-did-not-answer', operation: 'DescribeThings' }, `engine at ${ENGINE} did not answer`],
    [{ kind: 'emulator-did-not-answer', operation: 'DescribeThings', message: 'Gone' }, 'emulator did not answer'],
    [{ kind: 'other', operation: 'DescribeThings', code: 'Refused', message: '<b>No</b>' }, 'Refused: <b>No</b>'],
  ])('keeps the area’s Retry for %o', async (failure, words) => {
    read.mockRejectedValueOnce(failed(failure)).mockResolvedValue({ items: ['a'] });
    const { field, open, option } = show({ multiple });
    open();
    await waitFor(() => expect(field().findDropdown().getElement()).toHaveTextContent(words));
    expect(state()).toBeUndefined();
    act(() => field().findErrorRecoveryButton()?.click());
    await waitFor(() => expect(option('a')).not.toBeNull());
    expect(read).toHaveBeenCalledTimes(2);
  });
});
