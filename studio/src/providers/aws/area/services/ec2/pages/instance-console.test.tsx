import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { RequestError, type RequestFailure } from '../../../../../../lib/aws/request';
import type { AreaConnection } from '../../../components/emulator-line';
import { creationDateText } from '../../../components/format-date';
import AwsArea from '../../../index';
import * as api from '../api';
import { GET_CONSOLE_OUTPUT, getConsoleOutput, type ConsoleOutput } from '../console-api';
import { invalidateConsoleOutput } from '../console-queries';

// The section "Console output" of an instance's page (issue 563). The instance's own reads are answered by the case.
// `getConsoleOutput` is the real one, over an engine the case answers for, unless a case holds its answers itself.

vi.mock('../api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api')>()),
  getInstance: vi.fn(),
  getTerminationProtection: vi.fn(),
}));

vi.mock('../console-api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../console-api')>()),
  getConsoleOutput: vi.fn(),
}));

const { getConsoleOutput: realConsoleOutput } =
  await vi.importActual<typeof import('../console-api')>('../console-api');

const ENGINE = 'http://127.0.0.1:8309';
const ID = 'i-0one';
const OTHER = 'i-0two';
const FIRST = new Date('2026-12-26T06:04:30.000Z');
const SECOND = new Date('2026-12-26T06:05:31.000Z');
const PAGE = createWrapper(document.body);

const connection: AreaConnection = {
  result: {
    kind: 'connected',
    checkedAt: 0,
    emulator: { port: 9309, endpoint: 'https://127.0.0.1:9309' },
  },
  engineOrigin: ENGINE,
};

const pathOf = (id: string) => `/aws/ec2/instances/instance/${id}`;

function instance(id: string, state = 'running'): api.Instance {
  return { id, state, type: 't3.micro', groups: [], volumes: [], tags: [{ key: 'env', value: `tag-of-${id}` }] };
}

/** The `<output>` of the engine's answer, as sent: base64 text, or nothing. */
let sent: string | undefined;
/** The parameters of each `GetConsoleOutput` the engine was sent. */
const requests: Record<string, string>[] = [];

const base64 = (value: string | Uint8Array) => Buffer.from(value).toString('base64');

beforeEach(() => {
  vi.resetAllMocks();
  requests.length = 0;
  sent = undefined;
  vi.stubGlobal(
    'matchMedia',
    (media: string) =>
      ({
        media,
        matches: false,
        onchange: null,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
      }) as unknown as MediaQueryList,
  );
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = input instanceof Request ? input : new Request(String(input), init);
    if (new URL(request.url).pathname === '/__emuforge/session') {
      return Response.json({ token: 'test-console-output' });
    }
    const fields = Object.fromEntries(new URLSearchParams(await request.text()));
    requests.push(fields);
    const output = sent === undefined ? '' : `<output>${sent}</output>`;
    return new Response(
      `<GetConsoleOutputResponse xmlns="http://ec2.amazonaws.com/doc/2016-11-15/"><instanceId>${fields['InstanceId'] ?? ''}</instanceId><timestamp>${FIRST.toISOString()}</timestamp>${output}</GetConsoleOutputResponse>`,
      { headers: { 'content-type': 'text/xml' } },
    );
  });
  vi.mocked(api.getInstance).mockImplementation((_, id) => Promise.resolve({ found: true, instance: instance(id) }));
  vi.mocked(api.getTerminationProtection).mockResolvedValue(false);
  vi.mocked(getConsoleOutput).mockImplementation(realConsoleOutput);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function open(id = ID) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter(
    [
      {
        path: '/aws/*',
        element: (
          <AwsArea
            headerSelector="#top-bar"
            onPageTitle={() => undefined}
            onContentTarget={() => undefined}
            routeChanges={0}
            connection={connection}
            targetGeneration={0}
          />
        ),
      },
    ],
    { initialEntries: [pathOf(id)] },
  );
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { client, router };
}

const textOf = (found: { getElement(): HTMLElement } | null | undefined) => found?.getElement().textContent ?? '';

/** The page's containers under the heading `heading`. */
const containers = (heading: string) =>
  PAGE.findAllContainers().filter(
    (container) => textOf(container.findHeader()?.findHeader()?.findHeadingText()) === heading,
  );

/** The section "Console output" as the page shows it now. */
function shownSection() {
  const [found, ...others] = containers('Console output');
  if (found === undefined || others.length > 0) throw new Error('Not one section "Console output"');
  return found;
}

/** The section, once the page shows it. */
const section = () => waitFor(shownSection);

/** What the section shows under its heading. */
const content = () => shownSection().findContent();

/** The text of each status in the section. */
const statuses = () => content().findAllStatusIndicators().map(textOf);

/** The text of each box in the section. */
const boxes = () => content().findAllBoxes().map(textOf);

const updates = () => boxes().filter((text) => text.startsWith('Last updated'));

const logs = () => screen.queryAllByTestId('console-output').map((element) => element.textContent);

/** The section's button `name`; `undefined` while it offers none. */
const button = (name: string) =>
  createWrapper(shownSection().getElement())
    .findAllButtons()
    .find((each) => textOf(each.findTextRegion()) === name);

function press(name: string) {
  const found = button(name);
  if (found === undefined) throw new Error(`No button "${name}"`);
  act(() => {
    found.click();
  });
}

/** What the page shows for termination protection. */
const protection = () =>
  textOf(
    containers('Instance details')[0]
      ?.findContent()
      .findKeyValuePairs()
      ?.findItems()
      .find((item) => textOf(item.findLabel()) === 'Termination protection')
      ?.findValue(),
  );

/** The rest of the page is there: the instance's details and its tag. */
function expectDetails() {
  expect(containers('Instance details')).toHaveLength(1);
  const tags = PAGE.findAllTables().find(
    (table) => textOf(table.findHeaderSlot()?.findHeader()?.findHeadingText()) === 'Tags',
  );
  expect(tags?.findRows()).toHaveLength(1);
  expect(tags?.findBodyCell(1, 2)?.getElement()).toHaveTextContent(`tag-of-${ID}`);
}

const REFRESH = 'Refresh console output';
const RETRY = 'Retry console output';

const output = (text: string, timestamp = FIRST): ConsoleOutput => ({ timestamp, log: { kind: 'text', text } });

/** Answers each console read when the case says so, by the order the reads were made. */
function heldReads() {
  const reads: {
    id: string;
    signal: AbortSignal;
    answer: (value: ConsoleOutput) => void;
    refuse: (error: Error) => void;
  }[] = [];
  vi.mocked(getConsoleOutput).mockImplementation(
    (_, id, signal) =>
      new Promise((resolve, reject) => {
        reads.push({ id, signal, answer: resolve, refuse: reject });
      }),
  );
  const at = async (index: number) => {
    await waitFor(() => {
      expect(reads.length).toBeGreaterThan(index);
    });
    const read = reads[index];
    if (read === undefined) throw new Error(`No console read ${index}`);
    return read;
  };
  return { reads, at };
}

function detailReads(): number[] {
  return [vi.mocked(api.getInstance).mock.calls.length, vi.mocked(api.getTerminationProtection).mock.calls.length];
}

describe("an instance's console output", () => {
  it.each(['running', 'stopped', 'terminated'])(
    '%s → the output of this instance alone, asked by its ID',
    async (state) => {
      vi.mocked(api.getInstance).mockResolvedValue({ found: true, instance: instance(ID, state) });
      sent = base64('booted\n');
      open();
      await waitFor(() => {
        expect(logs()).toEqual(['booted\n']);
      });
      expect(updates()).toEqual([`Last updated ${creationDateText(FIRST)}`]);
      expect(vi.mocked(getConsoleOutput).mock.calls).toEqual([[ENGINE, ID, expect.any(AbortSignal)]]);
      expect(requests).toEqual([{ Action: 'GetConsoleOutput', Version: '2016-11-15', InstanceId: ID }]);
    },
  );

  it('decodes once and keeps Unicode, line breaks, base64-looking text and markup as they are', async () => {
    const log = `\uFEFF[ 0.0] 한글 — ✓ 🚀\r\n\n  ${base64('not decoded again')}\n<b>bold</b><img src=x onerror=alert(1)> &amp;\n`;
    sent = base64(log);
    open();
    await waitFor(() => {
      expect(logs()).toEqual([log]);
    });
    const shown = screen.getByTestId('console-output');
    expect(shown.querySelector('b, img')).toBeNull();
    expect(shown).toHaveStyle({ whiteSpace: 'pre-wrap' });
  });

  it('a whole log that is itself base64-looking → shown as it is', async () => {
    const log = base64('inner');
    sent = base64(log);
    open();
    await waitFor(() => {
      expect(logs()).toEqual([log]);
    });
  });

  it('Refresh console output → a new read in the place of the log and its time, and no read of the instance', async () => {
    const { reads, at } = heldReads();
    open();
    (await at(0)).answer(output('first boot'));
    await waitFor(() => {
      expect(logs()).toEqual(['first boot']);
    });
    await waitFor(() => {
      expect(protection()).toMatch(/^Off/);
    });
    const before = detailReads();

    press(REFRESH);
    const second = await at(1);
    expect(second.id).toBe(ID);
    // One read at a time, and the log stays until the new one is here.
    press(REFRESH);
    expect(reads).toHaveLength(2);
    expect(logs()).toEqual(['first boot']);
    second.answer(output('first boot\nsecond boot', SECOND));

    await waitFor(() => {
      expect(logs()).toEqual(['first boot\nsecond boot']);
    });
    expect(updates()).toEqual([`Last updated ${creationDateText(SECOND)}`]);
    await waitFor(() => {
      expect(content().getElement()).toHaveTextContent('Console output refreshed.');
    });
    expect(detailReads()).toEqual(before);
  });

  it('another instance opened while the output is pending → the late output is never under the new ID', async () => {
    const { at } = heldReads();
    const { router } = open();
    const old = await at(0);
    await section();
    expect(statuses()).toEqual(['Loading console output…']);
    await act(() => router.navigate(pathOf(OTHER)));
    const current = await at(1);
    expect([old.id, current.id]).toEqual([ID, OTHER]);
    expect(old.signal.aborted).toBe(true);
    await act(async () => {
      old.answer(output('of the old instance'));
      await Promise.resolve();
    });
    expect(logs()).toEqual([]);
    current.answer(output('of the new instance'));
    await waitFor(() => {
      expect(logs()).toEqual(['of the new instance']);
    });
  });

  it('opened again → read again', async () => {
    sent = base64('before');
    const { router } = open();
    await waitFor(() => {
      expect(logs()).toEqual(['before']);
    });
    await act(() => router.navigate(pathOf(OTHER)));
    await waitFor(() => {
      expect(requests).toHaveLength(2);
    });
    sent = base64('after');
    await act(() => router.navigate(pathOf(ID)));
    await waitFor(() => {
      expect(logs()).toEqual(['after']);
    });
    expect(requests.map((request) => request['InstanceId'])).toEqual([ID, OTHER, ID]);
  });

  it('invalidated while its first read is pending → the earlier answer is dropped for a newer one', async () => {
    const { at } = heldReads();
    const { client } = open();
    const early = await at(0);
    act(() => {
      void invalidateConsoleOutput(client, ID);
    });
    const late = await at(1);
    late.answer(output('after the change'));
    await waitFor(() => {
      expect(logs()).toEqual(['after the change']);
    });
    await act(async () => {
      early.answer(output('before the change'));
      await Promise.resolve();
    });
    expect(logs()).toEqual(['after the change']);
  });

  it('invalidated for another instance → not read again', async () => {
    sent = base64('kept');
    const { client } = open();
    await waitFor(() => {
      expect(logs()).toEqual(['kept']);
    });
    await act(() => invalidateConsoleOutput(client, OTHER));
    expect(requests).toHaveLength(1);
    await act(() => invalidateConsoleOutput(client, ID));
    expect(requests).toHaveLength(2);
  });

  it.each([
    ['no output', undefined, boxes, 'No console output was returned.'],
    ['data that is not base64', '%%%', statuses, 'Could not decode the console output.'],
    [
      'bytes that are not UTF-8',
      base64(Uint8Array.of(0xff, 0xfe, 0x41)),
      statuses,
      'Could not decode the console output.',
    ],
  ])(
    '%s → its own message, the rest of the page usable, and a refresh shows new output',
    async (_, first, texts, message) => {
      sent = first;
      open();
      await section();
      await waitFor(() => {
        expect(texts()).toContain(message);
      });
      expect(logs()).toEqual([]);
      expect(button(RETRY)).toBeUndefined();
      expectDetails();
      sent = base64('booted');
      press(REFRESH);
      await waitFor(() => {
        expect(logs()).toEqual(['booted']);
      });
      expect(content().getElement()).not.toHaveTextContent(message);
    },
  );

  const refusals: [string, RequestFailure, string, string?][] = [
    [
      'refused with a reason',
      { kind: 'other', operation: GET_CONSOLE_OUTPUT, code: 'InvalidInstanceID', message: 'bad <b>id</b>' },
      'Could not load console output.',
      'InvalidInstanceID: bad <b>id</b>',
    ],
    [
      'access denied',
      { kind: 'access-denied', operation: GET_CONSOLE_OUTPUT, message: 'no <i>policy</i>' },
      'Access denied',
      'GetConsoleOutput was refused: no <i>policy</i>',
    ],
    [
      'the emulator not answering',
      { kind: 'emulator-did-not-answer', operation: GET_CONSOLE_OUTPUT, message: 'timed out' },
      'The emulator did not answer',
      'timed out',
    ],
    [
      'the engine not answering',
      { kind: 'engine-did-not-answer', operation: GET_CONSOLE_OUTPUT },
      `The EmuForge engine at ${ENGINE} did not answer`,
    ],
  ];
  it.each(refusals)(
    '%s → its state in the section alone; Retry shows new output',
    async (_, failure, status, detail) => {
      vi.mocked(getConsoleOutput).mockRejectedValueOnce(new RequestError(failure));
      sent = base64('booted');
      open();
      await section();
      await waitFor(() => {
        expect(button(RETRY)).toBeDefined();
      });
      expect(statuses()).toEqual([status]);
      if (detail !== undefined) expect(boxes()).toContain(detail);
      expect(content().getElement()).not.toHaveTextContent(/No console output|Could not decode/);
      expectDetails();
      const before = detailReads();
      press(RETRY);
      await waitFor(() => {
        expect(logs()).toEqual(['booted']);
      });
      expect(button(RETRY)).toBeUndefined();
      expect(detailReads()).toEqual(before);
    },
  );

  it('a refresh refused → the failure in the place of the log', async () => {
    sent = base64('first boot');
    open();
    await waitFor(() => {
      expect(logs()).toEqual(['first boot']);
    });
    vi.mocked(getConsoleOutput).mockRejectedValueOnce(
      new RequestError({ kind: 'other', operation: GET_CONSOLE_OUTPUT, code: 'InternalError', message: 'broke' }),
    );
    press(REFRESH);
    await waitFor(() => {
      expect(button(RETRY)).toBeDefined();
    });
    expect(logs()).toEqual([]);
    expect(statuses()).toEqual(['Could not load console output.']);
    // Said once to assistive technology and shown once.
    await waitFor(() => {
      expect(PAGE.getElement().textContent?.split('Could not load console output.')).toHaveLength(3);
    });
  });

  it('not implemented → the operation named and the refresh unavailable, the details usable', async () => {
    vi.mocked(getConsoleOutput).mockRejectedValue(
      new RequestError({ kind: 'not-implemented', operation: GET_CONSOLE_OUTPUT }),
    );
    open();
    await section();
    await waitFor(() => {
      expect(statuses()).toEqual(['Not implemented by the emulator']);
    });
    expect(boxes().filter((text) => text.includes('501 Not Implemented for GetConsoleOutput'))).toHaveLength(1);
    expect(button(RETRY)).toBeUndefined();
    const refresh = button(REFRESH);
    expect(refresh?.getElement()).toHaveAttribute('aria-disabled', 'true');
    act(() => {
      refresh?.focus();
    });
    expect(refresh?.findDisabledReason()?.getElement()).toHaveTextContent(
      'The emulator does not implement GetConsoleOutput.',
    );
    press(REFRESH);
    expect(getConsoleOutput).toHaveBeenCalledTimes(1);
    expectDetails();
  });
});
