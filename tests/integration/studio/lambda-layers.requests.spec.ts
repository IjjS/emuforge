// Request checks of Lambda's layers (issue 730, test-criteria.md, "Request scenarios of Lambda", the file of
// `layer-api.ts`). A second page is arranged by publishing directly until the emulator, asked directly as Studio
// asks it (with no `MaxItems`), says there are more: the check holds no page size of the emulator's.

import { EnvError } from './support/check';
import { expect, test } from './support/request-check';
import { layerApi, layers, layerZip, seeded } from './services/lambda/lambda-requests';

/** The most a check publishes before it gives up on a second page. */
const MOST = 120;

test('studio.lambda-request-publish-layer', async ({ ctx, studio }) => {
  const { port, prefix } = seeded(ctx, 'rq-layer');
  const api = await layerApi(studio);
  const direct = layers(ctx, port);
  const name = direct.owned(`${prefix}-layer`);
  const asStudio = (versions: { Version: number; LayerVersionArn: string }[]) =>
    versions.map((version) => ({ version: version.Version, arn: version.LayerVersionArn }));

  const first = await api.publishLayerVersion(studio.endpoint, name, new Uint8Array(layerZip('one')), studio.signal);
  expect(first.name, "the result's name is the name given").toBe(name);
  const held = await direct.allVersions(name);
  expect(
    held.map((version) => version.Version),
    "the result's version is one the emulator reports",
  ).toEqual([first.version]);

  let listed: { name: string; latestVersion: number | undefined } | undefined;
  let marker: string | undefined;
  for (let pages = 0; pages < 100 && listed === undefined; pages++) {
    const page = await api.listLayers(studio.endpoint, marker, studio.signal);
    listed = page.items.find((layer) => layer.name === name);
    marker = page.nextMarker;
    if (marker === undefined) break;
  }
  expect(listed, 'listLayers holds the layer').toEqual({ name, latestVersion: first.version });
  expect(
    (await api.listLayerVersions(studio.endpoint, name, undefined, studio.signal)).items,
    'listLayerVersions gives its version',
  ).toEqual(asStudio(held));

  const second = await api.publishLayerVersion(studio.endpoint, name, new Uint8Array(layerZip('two')), studio.signal);
  expect(second, 'published again under the same name').toEqual({ name, version: expect.any(Number) });
  expect(second.version, 'another version').not.toBe(first.version);
  const both = await direct.versionsPage(name);
  expect(both.versions.length, 'the emulator reports both versions').toBe(2);
  expect(
    (await api.listLayerVersions(studio.endpoint, name, undefined, studio.signal)).items,
    'listLayerVersions gives both',
  ).toEqual(asStudio(both.versions));
});

test('studio.lambda-request-list-layers-pages', async ({ ctx, studio }) => {
  const { port, prefix } = seeded(ctx, 'rq-layers');
  const api = await layerApi(studio);
  const direct = layers(ctx, port);
  let directFirst = await direct.page();
  for (let made = 0; directFirst.nextMarker === null; made++) {
    if (made >= MOST)
      throw new EnvError(`a direct ListLayers gives no next marker after ${String(MOST)} layers were published`);
    await direct.publish(`${prefix}-layer-${String(made + 1).padStart(3, '0')}`, 'paged');
    directFirst = await direct.page();
  }

  const first = await api.listLayers(studio.endpoint, undefined, studio.signal);
  expect(first.items, 'the first page').toEqual(directFirst.layers);
  expect(first.nextMarker, 'the first page gives a next marker').toBeTruthy();
  const second = await api.listLayers(studio.endpoint, first.nextMarker, studio.signal);
  const directSecond = await direct.page(first.nextMarker);
  expect(second.items, 'the second page, with the marker the first gave').toEqual(directSecond.layers);
  expect(second.items.length, 'the second page holds a layer').toBeGreaterThan(0);
  const onFirst = new Set(first.items.map((layer) => layer.name));
  expect(
    second.items.filter((layer) => onFirst.has(layer.name)),
    'no layer is on both pages',
  ).toEqual([]);
});

test('studio.lambda-request-list-layer-versions-pages', async ({ ctx, studio }) => {
  const { port, prefix } = seeded(ctx, 'rq-versions');
  const api = await layerApi(studio);
  const direct = layers(ctx, port);
  const name = `${prefix}-layer`;
  await direct.publish(name, 'version 1');
  let directFirst = await direct.versionsPage(name);
  for (let made = 1; directFirst.nextMarker === null; made++) {
    if (made >= MOST)
      throw new EnvError(
        `a direct ListLayerVersions gives no next marker after ${String(MOST)} versions were published`,
      );
    await direct.publish(name, `version ${String(made + 1)}`);
    directFirst = await direct.versionsPage(name);
  }
  const asStudio = (versions: { Version: number; LayerVersionArn: string }[]) =>
    versions.map((version) => ({ version: version.Version, arn: version.LayerVersionArn }));

  const first = await api.listLayerVersions(studio.endpoint, name, undefined, studio.signal);
  expect(first.items, 'the first page').toEqual(asStudio(directFirst.versions));
  expect(first.nextMarker, 'the first page gives a next marker').toBeTruthy();
  const second = await api.listLayerVersions(studio.endpoint, name, first.nextMarker, studio.signal);
  const directSecond = await direct.versionsPage(name, first.nextMarker);
  expect(second.items, 'the second page, with the marker the first gave').toEqual(asStudio(directSecond.versions));
  expect(second.items.length, 'the second page holds a version').toBeGreaterThan(0);
  const onFirst = new Set(first.items.map((version) => version.version));
  expect(
    second.items.filter((version) => onFirst.has(version.version)),
    'no version is on both pages',
  ).toEqual([]);
});

// Issue 680 (test-criteria/lambda.md): what the publish form gives beside the file, and the two reads that show it.
test('studio.lambda-request-publish-layer-with-compatibility', async ({ ctx, studio }) => {
  const { port, prefix } = seeded(ctx, 'rq-compat');
  const api = await layerApi(studio);
  const direct = layers(ctx, port);
  const name = direct.owned(`${prefix}-layer`);
  const compatibility = {
    description: 'Published with compatibility',
    runtimes: ['python3.12', 'python3.13'],
    architectures: ['arm64'],
  };

  const published = await api.publishLayerVersion(
    studio.endpoint,
    name,
    new Uint8Array(layerZip('compatible')),
    studio.signal,
    compatibility,
  );
  expect(published, 'the result names the layer and its version').toEqual({ name, version: expect.any(Number) });

  // What the emulator reports of the version, asked directly.
  const reported = (await direct.allVersions(name)) as unknown as {
    Version: number;
    LayerVersionArn: string;
    Description?: string;
    CompatibleRuntimes?: string[];
    CompatibleArchitectures?: string[];
  }[];
  expect(
    reported.map((version) => ({
      version: version.Version,
      description: version.Description,
      runtimes: version.CompatibleRuntimes,
      architectures: version.CompatibleArchitectures,
    })),
    'the emulator reports the three values',
  ).toEqual([{ version: published.version, ...compatibility }]);

  expect(
    (await api.listLayerVersionDetails(studio.endpoint, name, undefined, studio.signal)).items,
    'the versions, as the versions list reads them',
  ).toEqual(
    reported.map((version) => ({
      version: version.Version,
      arn: version.LayerVersionArn,
      description: version.Description,
      runtimes: version.CompatibleRuntimes,
      architectures: version.CompatibleArchitectures,
    })),
  );

  let listed: { name: string; latestVersion: number | undefined; description?: string } | undefined;
  let marker: string | undefined;
  for (let pages = 0; pages < 100 && listed === undefined; pages++) {
    const page = await api.listLayerDetails(studio.endpoint, marker, studio.signal);
    listed = page.items.find((layer) => layer.name === name);
    marker = page.nextMarker;
    if (marker === undefined) break;
  }
  expect(
    listed && { name: listed.name, latestVersion: listed.latestVersion, description: listed.description },
    "the layers, as \"Add a layer\" reads them: the layer with its latest version's description",
  ).toEqual({ name, latestVersion: published.version, description: reported[0]?.Description });
});
