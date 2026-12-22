import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useRef } from 'react';
import { MemoryRouter } from 'react-router';
import { beforeEach, expect, it, onTestFinished, vi } from 'vitest';

import { RequestError } from '../../../../../../lib/aws/request';
import { AreaRootContext } from '../../../area-root';
import { AreaFlash } from '../../../components/area-flash';
import { PageFlashContext } from '../../../components/page-flash';
import { useAreaFlash } from '../../../components/use-area-flash';
import {
  LIST_LAYERS,
  LIST_LAYER_VERSIONS,
  PUBLISH_LAYER_VERSION,
  listLayers,
  listLayerVersionDetails,
  publishLayerVersion,
  type LayerPage,
  type LayerSummary,
  type LayerVersionDetail,
} from '../layer-api';
import { RUNTIMES } from '../runtimes';
import { storedZip } from '../zip';
import { LayersPage } from './layers-page';

vi.mock('../layer-api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../layer-api')>()),
  listLayers: vi.fn(),
  listLayerVersionDetails: vi.fn(),
  publishLayerVersion: vi.fn(),
}));

const list = vi.mocked(listLayers);
const versions = vi.mocked(listLayerVersionDetails);
const publish = vi.mocked(publishLayerVersion);
const engineOrigin = 'http://127.0.0.1:9565';
const layers: LayerPage<LayerSummary> = {
  items: [
    { name: 'alpha', latestVersion: 1 },
    { name: 'beta', latestVersion: 1 },
  ],
  nextMarker: undefined,
};

function arn(name: string, version: number) {
  return `arn:aws:lambda:us-east-1:000000000000:layer:${name}:${String(version)}`;
}

function versionsFor(name: string, version: number): LayerPage<LayerVersionDetail> {
  return { items: [{ arn: arn(name, version), version }], nextMarker: undefined };
}

function holdRead<T>() {
  let resolve!: (page: LayerPage<T>) => void;
  const promise = new Promise<LayerPage<T>>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function renderPage() {
  const client = new QueryClient();
  function Area() {
    const root = useRef<HTMLDivElement>(null);
    const flash = useAreaFlash('/aws/lambda/layers', 0, true);
    return (
      <AreaRootContext.Provider value={root}>
        <PageFlashContext.Provider value={flash.pageFlash}>
          <div ref={root}>
            {flash.shown && <AreaFlash result={flash.shown} onDismiss={flash.dismiss} onAnnounce={flash.announce} />}
            <LayersPage
              connection={{
                engineOrigin,
                result: {
                  kind: 'connected',
                  checkedAt: Date.now(),
                  emulator: { endpoint: 'https://127.0.0.1:9566', port: 9566 },
                },
              }}
            />
          </div>
        </PageFlashContext.Provider>
      </AreaRootContext.Provider>
    );
  }
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <Area />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const page = createWrapper(document.body);

function required<T>(value: T | null | undefined): T {
  if (value == null) throw new Error('The expected Cloudscape control did not render.');
  return value;
}

function table(label: 'Layers' | 'Versions') {
  return required(page.findAllTables().find((item) => item.find(`table[aria-label="${label}"]`) !== null));
}

function layerRow(name: string) {
  const catalogue = table('Layers');
  return (
    catalogue
      .findRows()
      .findIndex((_row, index) => catalogue.findBodyCell(index + 1, 2)?.getElement().textContent === name) + 1
  );
}

async function select(name: string) {
  const radio = await waitFor(() =>
    required(table('Layers').findRowSelectionArea(layerRow(name))?.find('input[type="radio"]')),
  );
  fireEvent.click(radio.getElement());
}

function publishControl() {
  return required(
    table('Layers')
      .findHeaderSlot()
      ?.findAllButtons()
      .find((button) => button.findTextRegion()?.getElement().textContent === 'Publish layer version'),
  );
}

async function openPublish() {
  fireEvent.click(publishControl().getElement());
  return waitFor(() => {
    const dialog = required(page.findModal());
    expect(dialog.findHeader().getElement()).toHaveTextContent('Publish layer version');
    return dialog;
  });
}

function nameInput(dialog: Awaited<ReturnType<typeof openPublish>>) {
  const field = dialog
    .findContent()
    .findAllFormFields()
    .find((item) => item.findLabel()?.getElement().textContent === 'Layer name');
  return required(field?.findControl()?.findInput()).findNativeInput().getElement();
}

function chooseZip(dialog: Awaited<ReturnType<typeof openPublish>>) {
  const bytes = new Uint8Array(storedZip('module.py', 'value = 2'));
  const file = new File([bytes], 'layer.zip', { type: 'application/zip' });
  const input = required(dialog.findContent().findFileUpload()).findNativeInput().getElement();
  fireEvent.change(input, { target: { files: [file] } });
}

function submitButton(dialog: Awaited<ReturnType<typeof openPublish>>) {
  return required(
    dialog
      .findFooter()
      ?.findAllButtons()
      .find((button) => button.findTextRegion()?.getElement().textContent === 'Publish layer version'),
  ).getElement();
}

async function submitPublication(name: string) {
  const dialog = await openPublish();
  fireEvent.change(nameInput(dialog), { target: { value: name } });
  chooseZip(dialog);
  fireEvent.click(submitButton(dialog));
  return dialog;
}

function expectVersion(version: number) {
  const versionsTable = table('Versions');
  expect(versionsTable.findRows()).toHaveLength(1);
  expect(versionsTable.findBodyCell(1, 1)?.getElement().textContent).toBe(String(version));
  expect(versionsTable.findBodyCell(1, 2)?.getElement().textContent).toBe(arn('beta', version));
}

function expectPublication() {
  const result = page.findFlashbar()?.findItemsByType('success')[0];
  expect(result?.findContent()?.getElement()).toHaveTextContent('Published beta version 2.');
}

const publishedLayers: LayerPage<LayerSummary> = {
  ...layers,
  items: [
    { name: 'alpha', latestVersion: 1 },
    { name: 'beta', latestVersion: 2 },
  ],
};

function expectLatestVersion() {
  expect(table('Layers').findBodyCell(layerRow('beta'), 3)?.getElement().textContent).toBe('2');
}

beforeEach(() => {
  list.mockReset().mockResolvedValue(layers);
  versions.mockReset().mockImplementation(async (_endpoint, name) => versionsFor(name, 1));
  publish.mockReset().mockResolvedValue({ name: 'beta', version: 2 });
});

it('shows loading before revealing the first publication action for an empty result', async () => {
  const read = holdRead<LayerSummary>();
  list.mockReturnValueOnce(read.promise);
  renderPage();

  expect(table('Layers').findLoadingText()?.getElement()).toHaveTextContent('Loading layers…');
  expect(table('Layers').findEmptySlot()?.getElement().textContent ?? '').not.toContain('No layers');
  await act(() => read.resolve({ items: [], nextMarker: undefined }));
  await waitFor(() => {
    const empty = table('Layers').findEmptySlot()?.getElement();
    expect(empty).toHaveTextContent('No layers');
    expect(empty).toHaveTextContent('Publish a ZIP file to create your first layer.');
  });
  expect(await openPublish()).toBeDefined();
});

it('shows only beta versions when an earlier alpha request answers after the selection changed', async () => {
  const alpha = holdRead<LayerVersionDetail>();
  versions.mockReturnValueOnce(alpha.promise);
  renderPage();

  await select('alpha');
  expect(table('Versions').findLoadingText()?.getElement()).toHaveTextContent('Loading layer versions…');
  await select('beta');
  await waitFor(() => expectVersion(1));
  await act(() => alpha.resolve(versionsFor('alpha', 1)));
  expectVersion(1);
});

it('requires both a layer name and a ZIP file', async () => {
  renderPage();
  const dialog = await openPublish();
  const name = nameInput(dialog);
  expect(name).toHaveAccessibleDescription('Reuse an existing layer name to publish a new version.');
  expect(submitButton(dialog)).toBeDisabled();
  fireEvent.change(name, { target: { value: 'beta' } });
  expect(submitButton(dialog)).toBeDisabled();
  fireEvent.change(name, { target: { value: '' } });
  chooseZip(dialog);
  expect(submitButton(dialog)).toBeDisabled();
  expect(publish).not.toHaveBeenCalled();
});

it('keeps the reported publication result after versions and then the listing refresh', async () => {
  const listing = holdRead<LayerSummary>();
  const refreshedVersions = holdRead<LayerVersionDetail>();
  list.mockResolvedValueOnce(layers).mockReturnValueOnce(listing.promise);
  versions.mockResolvedValueOnce(versionsFor('beta', 1)).mockReturnValueOnce(refreshedVersions.promise);
  renderPage();
  await select('beta');
  await waitFor(() => expectVersion(1));

  await submitPublication('beta');

  await waitFor(() => {
    expectPublication();
    expect(page.findModal()).toBeNull();
  });
  expect(list).toHaveBeenCalledTimes(2);
  expect(versions).toHaveBeenCalledTimes(2);
  await act(() => refreshedVersions.resolve(versionsFor('beta', 2)));
  await waitFor(() => expectVersion(2));
  await act(() => listing.resolve(publishedLayers));
  await waitFor(expectLatestVersion);
  expectVersion(2);
  expectPublication();
});

it('keeps the republished layer when the first catalogue response arrives last', async () => {
  const stale = holdRead<LayerSummary>();
  list.mockReturnValueOnce(stale.promise).mockResolvedValueOnce(publishedLayers);
  versions.mockResolvedValueOnce(versionsFor('beta', 2));
  renderPage();
  await waitFor(() => expect(list).toHaveBeenCalledTimes(1));

  await submitPublication('beta');
  await waitFor(() => {
    expect(list).toHaveBeenCalledTimes(2);
    expectLatestVersion();
    expectVersion(2);
    expectPublication();
  });

  expect(list.mock.calls[0]?.[2].aborted).toBe(true);
  await act(() => stale.resolve(layers));
  expectLatestVersion();
  expectVersion(2);
  expectPublication();
});

it('keeps the republished version when its first version response arrives last', async () => {
  const stale = holdRead<LayerVersionDetail>();
  list.mockResolvedValueOnce(layers).mockResolvedValueOnce(publishedLayers);
  versions.mockReturnValueOnce(stale.promise).mockResolvedValueOnce(versionsFor('beta', 2));
  renderPage();
  await select('beta');
  await waitFor(() => expect(versions).toHaveBeenCalledTimes(1));

  await submitPublication('beta');
  await waitFor(() => {
    expect(versions).toHaveBeenCalledTimes(2);
    expectLatestVersion();
    expectVersion(2);
    expectPublication();
  });

  expect(versions.mock.calls[0]?.[3].aborted).toBe(true);
  await act(() => stale.resolve(versionsFor('beta', 1)));
  expectLatestVersion();
  expectVersion(2);
  expectPublication();
});

it.each([
  { code: 'InvalidParameterValueException', message: 'Invalid layer name.' },
  { code: 'HTTP 413', message: 'ZIP request is too large.' },
])('shows a publication refusal ($code) and lets the user correct the submitted name', async ({ code, message }) => {
  publish.mockRejectedValueOnce(new RequestError({ kind: 'other', operation: PUBLISH_LAYER_VERSION, code, message }));
  renderPage();
  const dialog = await submitPublication('invalid.name');
  const name = nameInput(dialog);

  await waitFor(() => {
    const alert = dialog.findContent().findAlert();
    expect(alert?.findHeader()?.getElement()).toHaveTextContent('Could not publish layer version.');
    expect(alert?.findContent().getElement().textContent).toBe(`PublishLayerVersion returned ${code}. ${message}`);
  });
  expect(name).toHaveValue('invalid.name');
  fireEvent.change(name, { target: { value: 'valid-name' } });
  expect(name).toHaveValue('valid-name');
  expect(submitButton(dialog)).toBeEnabled();
  expect(page.findFlashbar()?.findItemsByType('success') ?? []).toHaveLength(0);
});

it('replaces an earlier publication success with a refusal while the draft remains editable', async () => {
  const user = userEvent.setup();
  publish.mockResolvedValueOnce({ name: 'beta', version: 2 }).mockRejectedValue(
    new RequestError({
      kind: 'other',
      operation: PUBLISH_LAYER_VERSION,
      code: 'InvalidParameterValueException',
      message: 'Invalid layer name.',
    }),
  );
  renderPage();
  await submitPublication('beta');
  await waitFor(() => {
    expectPublication();
    expect(page.findModal()).toBeNull();
  });

  const dialog = await openPublish();
  const name = nameInput(dialog);
  fireEvent.change(name, { target: { value: 'invalid.name' } });
  chooseZip(dialog);
  const submit = submitButton(dialog);
  const announcement = required(dialog.findContent().find('[role="alert"]')).getElement();
  expect(announcement).toBeEmptyDOMElement();
  expect(announcement.closest('[aria-hidden="true"], [inert]')).toBeNull();
  act(() => submit.focus());
  await user.keyboard('{Enter}');
  const refusal = 'PublishLayerVersion returned InvalidParameterValueException. Invalid layer name.';
  await waitFor(() => {
    const flash = required(page.findFlashbar());
    const error = flash.findItemsByType('error')[0];
    expect(error?.findHeader()?.getElement()).toHaveTextContent('Could not publish layer version.');
    expect(error?.findContent()?.getElement().textContent).toBe(refusal);
    expect(error?.getElement()).not.toHaveAttribute('role', 'alert');
    expect(flash.findItemsByType('success')).toHaveLength(0);
    const inline = required(dialog.findContent().findAlert());
    expect(inline.findHeader()?.getElement()).toHaveTextContent('Could not publish layer version.');
    expect(inline.findContent().getElement().textContent).toBe(refusal);
    expect(announcement).toHaveTextContent(refusal);
    expect(announcement).toHaveAttribute('aria-atomic', 'true');
  });
  expect(page.findModal()?.getElement()).toBe(dialog.getElement());
  expect(submit).toHaveFocus();
  await user.tab();
  expect(dialog.getElement()).toContainElement(document.activeElement as HTMLElement);
  await user.tab();
  expect(dialog.getElement()).toContainElement(document.activeElement as HTMLElement);
  await user.tab({ shift: true });
  expect(dialog.getElement()).toContainElement(document.activeElement as HTMLElement);
  expect(name).toHaveValue('invalid.name');
  fireEvent.change(name, { target: { value: 'valid-name' } });
  expect(name).toHaveValue('valid-name');
  const upload = required(dialog.findContent().findFileUpload());
  expect(upload.findFileTokens()[0]?.findFileName().getElement()).toHaveTextContent('layer.zip');
  expect(upload.findNativeInput().getElement()).toBeEnabled();
  expect(submitButton(dialog)).toBeEnabled();
  expect(publish).toHaveBeenCalledTimes(2);
  const firstRefusal = announcement.firstElementChild;
  expect(firstRefusal).not.toBeNull();
  fireEvent.change(name, { target: { value: 'invalid.name' } });
  expect(announcement.firstElementChild).toBe(firstRefusal);
  act(() => submit.focus());
  await user.keyboard('{Enter}');
  await waitFor(() => {
    expect(announcement.firstElementChild).not.toBe(firstRefusal);
    expect(announcement).toHaveTextContent(refusal);
  });
  expect(required(dialog.findContent().find('[role="alert"]')).getElement()).toBe(announcement);
  expect(publish).toHaveBeenCalledTimes(3);
});

it.each([
  { body: null, detail: 'PublishLayerVersion returned LayerError.' },
  { body: '{"message":"UnknownError"}', detail: 'PublishLayerVersion returned LayerError. UnknownError' },
])('renders the message supplied by the Lambda response ($body)', async ({ body, detail }) => {
  const api = await vi.importActual<typeof import('../layer-api')>('../layer-api');
  publish.mockImplementationOnce(api.publishLayerVersion);
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = input instanceof Request ? input : new Request(String(input), init);
    const path = new URL(request.url).pathname;
    if (path === '/__emuforge/session') return Response.json({ token: 'local-test-session' });
    expect(path).toBe('/2018-10-31/layers/beta/versions');
    return new Response(body, {
      status: 400,
      headers: { 'content-type': 'application/json', 'x-amzn-errortype': 'LayerError' },
    });
  });
  onTestFinished(() => {
    vi.unstubAllGlobals();
  });
  renderPage();
  const dialog = await submitPublication('beta');

  await waitFor(() => {
    const alert = required(dialog.findContent().findAlert());
    expect(alert.findContent().getElement().textContent).toBe(detail);
  });
});

it.each([
  { operation: LIST_LAYERS, resource: 'layers', label: 'Layers' },
  { operation: LIST_LAYER_VERSIONS, resource: 'layer versions', label: 'Versions' },
] as const)(
  'retries $operation without displaying the empty state for a refusal',
  async ({ operation, resource, label }) => {
    const reader = operation === LIST_LAYERS ? list : versions;
    reader.mockRejectedValueOnce(new RequestError({ kind: 'other', operation, code: 'LayerError' }));
    renderPage();
    if (operation === LIST_LAYER_VERSIONS) await select('beta');

    const alert = await waitFor(() => required(table(label).findEmptySlot()?.findAlert()));
    expect(alert.findHeader()?.getElement()).toHaveTextContent(`Could not load ${resource}.`);
    expect(alert.findContent().getElement()).toHaveTextContent(`${operation} returned LayerError.`);
    expect(table(label).findEmptySlot()?.getElement()).not.toHaveTextContent(/No layers|No versions/);
    fireEvent.click(required(alert.findActionSlot()?.findButton()).getElement());
    if (operation === LIST_LAYERS) {
      await waitFor(() => expect(layerRow('beta')).toBeGreaterThan(0));
      expect(versions).not.toHaveBeenCalled();
    } else {
      await waitFor(() => expectVersion(1));
      expect(list).toHaveBeenCalledTimes(1);
    }
    expect(reader).toHaveBeenCalledTimes(2);
  },
);

async function unavailableRead(label: 'Layers' | 'Versions', operation: string) {
  return waitFor(() => {
    const alert = required(table(label).findEmptySlot()?.findAlert());
    expect(alert.findHeader()?.getElement()).toHaveTextContent('Not implemented by the emulator');
    expect(alert.findContent().getElement()).toHaveTextContent(
      `The emulator answered 501 Not Implemented for ${operation}.`,
    );
    const retry = required(alert.findActionSlot()?.findButton()).getElement();
    expect(retry).toHaveTextContent('Retry');
    expect(retry).toBeDisabled();
    return retry;
  });
}

it.each([LIST_LAYERS, LIST_LAYER_VERSIONS, PUBLISH_LAYER_VERSION])(
  'keeps the unavailable %s control visible and disabled after a 501',
  async (operation) => {
    const reader = operation === LIST_LAYERS ? list : operation === LIST_LAYER_VERSIONS ? versions : publish;
    reader.mockRejectedValueOnce(new RequestError({ kind: 'not-implemented', operation }));
    renderPage();

    if (operation === PUBLISH_LAYER_VERSION) {
      await submitPublication('beta');
      await waitFor(() => {
        const result = page.findFlashbar()?.findItemsByType('info')[0];
        expect(result?.findHeader()?.getElement()).toHaveTextContent('Not implemented by the emulator');
        expect(result?.findContent()?.getElement()).toHaveTextContent(
          'The emulator answered 501 Not Implemented for PublishLayerVersion.',
        );
        expect(publishControl().getElement()).toBeDisabled();
      });
      fireEvent.click(publishControl().getElement());
    } else {
      if (operation === LIST_LAYER_VERSIONS) await select('beta');
      const retry = await unavailableRead(operation === LIST_LAYERS ? 'Layers' : 'Versions', operation);
      fireEvent.click(retry);
      expect(publishControl().getElement()).toBeEnabled();
    }
    expect(reader).toHaveBeenCalledTimes(1);
  },
);

it('remembers a version read 501 when returning to the layer within the same connection', async () => {
  versions.mockRejectedValueOnce(new RequestError({ kind: 'not-implemented', operation: LIST_LAYER_VERSIONS }));
  renderPage();
  await select('beta');
  await unavailableRead('Versions', LIST_LAYER_VERSIONS);

  await select('alpha');
  await waitFor(() => expect(table('Versions').findBodyCell(1, 2)?.getElement().textContent).toBe(arn('alpha', 1)));
  await select('beta');
  await unavailableRead('Versions', LIST_LAYER_VERSIONS);

  expect(versions.mock.calls.map(([, name]) => name)).toEqual(['beta', 'alpha']);
});

it('offers optional compatibility fields and submits the chosen metadata', async () => {
  renderPage();
  const dialog = await openPublish();
  const field = (label: string) =>
    required(
      dialog
        .findContent()
        .findAllFormFields()
        .find((entry) => entry.findLabel()?.getElement().textContent === label),
    );
  const description = required(field('Description').findControl()?.findInput()).findNativeInput().getElement();
  const runtimes = required(field('Compatible runtimes').findControl()?.findMultiselect());
  const architectures = required(field('Compatible architectures').findControl()?.findMultiselect());
  expect(description).toHaveValue('');
  expect(runtimes.findTokens()).toHaveLength(0);
  expect(architectures.findTokens()).toHaveLength(0);
  runtimes.openDropdown();
  const runtimeOptions = runtimes.findDropdown().findOptions();
  expect(runtimeOptions.map((option) => option.getElement().getAttribute('data-value'))).toEqual(
    RUNTIMES.map(({ value }) => value),
  );
  for (const { value, hasStarterCode } of RUNTIMES) {
    const description = required(runtimes.findDropdown().findOptionByValue(value)).findDescription();
    if (hasStarterCode) expect(description?.getElement().textContent).toBe(value);
    else expect(description).toBeNull();
  }
  const python = required(runtimes.findDropdown().findOptionByValue('python3.13'));
  expect(python.findLabel().getElement()).toHaveTextContent('Python 3.13');
  expect(python.findDescription()?.getElement()).toHaveTextContent('python3.13');
  const filter = required(runtimes.findFilteringInput());
  expect(filter.findNativeInput().getElement()).toHaveAccessibleName('Find runtimes');
  filter.setInputValue('Node.js 22.x');
  expect(runtimes.findDropdown().findOptions()).toHaveLength(1);
  expect(runtimes.findDropdown().findOptionByValue('nodejs22.x')).not.toBeNull();
  filter.setInputValue('unknown runtime');
  expect(runtimes.findDropdown().findOptions()).toHaveLength(0);
  expect(runtimes.findDropdown().findFooterRegion()?.getElement()).toHaveTextContent('No runtimes match');
  filter.setInputValue('python3.13');
  expect(runtimes.findDropdown().findOptions()).toHaveLength(1);
  runtimes.selectOptionByValue('python3.13');
  runtimes.closeDropdown();
  architectures.openDropdown();
  expect(architectures.findDropdown().findOptions()).toHaveLength(2);
  for (const architecture of ['arm64', 'x86_64']) {
    expect(architectures.findDropdown().findOptionByValue(architecture)?.getElement()).toHaveTextContent(
      `The function reports architecture ${architecture}.`,
    );
  }
  architectures.selectOptionByValue('arm64');
  fireEvent.change(description, { target: { value: 'Utilities' } });
  fireEvent.change(nameInput(dialog), { target: { value: 'beta' } });
  chooseZip(dialog);
  fireEvent.click(submitButton(dialog));

  await waitFor(() =>
    expect(publish).toHaveBeenCalledWith(engineOrigin, 'beta', expect.any(Uint8Array), expect.any(AbortSignal), {
      description: 'Utilities',
      runtimes: ['python3.13'],
      architectures: ['arm64'],
    }),
  );
});

it('publishes with empty compatibility metadata when the optional fields are untouched', async () => {
  renderPage();
  await submitPublication('beta');

  await waitFor(() =>
    expect(publish).toHaveBeenCalledWith(engineOrigin, 'beta', expect.any(Uint8Array), expect.any(AbortSignal), {
      description: '',
      runtimes: [],
      architectures: [],
    }),
  );
});

it('shows compatibility metadata and a dash for missing values in the versions list', async () => {
  versions.mockResolvedValue({
    items: [
      { version: 2, arn: arn('beta', 2), description: 'Utilities', runtimes: ['python3.13'], architectures: ['arm64'] },
      { version: 1, arn: arn('beta', 1) },
    ],
    nextMarker: undefined,
  });
  renderPage();
  await select('beta');
  await waitFor(() => {
    expect(table('Versions').findRows()[0]?.getElement()).toHaveTextContent(/Utilities.*python3.13.*arm64/);
    expect(table('Versions').findRows()[1]?.getElement()).toHaveTextContent(/---$/);
  });
});

it('keeps the version and compatibility together in a narrow row and copies the full ARN', async () => {
  const versionArn = arn('long_layer_name_for_compatibility_reading', 2);
  const writeText = vi.fn<(value: string) => Promise<void>>().mockResolvedValue(undefined);
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query === '(width < 688px)',
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
  onTestFinished(() => {
    vi.unstubAllGlobals();
  });
  versions.mockResolvedValue({
    items: [
      {
        version: 2,
        arn: versionArn,
        description: 'Utilities',
        runtimes: ['python3.13', 'nodejs22.x'],
        architectures: ['arm64', 'x86_64'],
      },
    ],
    nextMarker: undefined,
  });

  renderPage();
  await select('beta');
  const cell = await waitFor(() => required(table('Versions').findBodyCell(1, 1)));
  expect(table('Versions').findBodyCell(1, 2)).toBeNull();
  expect(cell.getElement()).toHaveTextContent(/^2/);
  const pairs = required(cell.findKeyValuePairs()).findItems();
  expect(
    pairs.map((pair) => [pair.findLabel()?.getElement().textContent, pair.findValue()?.getElement().textContent]),
  ).toEqual([
    ['Description', 'Utilities'],
    ['Compatible runtimes', 'python3.13, nodejs22.x'],
    ['Compatible architectures', 'arm64, x86_64'],
  ]);
  const copy = required(cell.findCopyToClipboard()).findCopyButton().getElement();
  expect(copy).toHaveAccessibleName('Copy version ARN');
  fireEvent.click(copy);
  await waitFor(() => expect(writeText).toHaveBeenCalledWith(versionArn));
});
