import createWrapper, { CopyToClipboardWrapper } from '@cloudscape-design/components/test-utils/selectors';
import { CONTAINER } from './support/screen-rules';
import { expect, startStack, test } from './support';
import {
  clusterPath,
  valueLocator,
  instanceDirect,
  instancePath,
  open,
  rdsPrefix,
  RdsSeeded,
  runPassword,
} from './services/rds/rds';

test('studio.rds-compose-host-endpoints-match-describe', async ({ ctx, page }) => {
  test.setTimeout(180_000);
  const stack = await startStack(ctx);
  const prefix = rdsPrefix(ctx, 'hostsql');
  const seed = new RdsSeeded(ctx, stack.emulatorPort, prefix);
  const login = { masterUsername: 'dbadmin', password: runPassword() };
  const id = await seed.instance({
    id: prefix + '-instance',
    engine: 'postgres',
    instanceClass: 'db.t3.micro',
    dbName: 'instanceapp',
    storage: 20,
    ...login,
  });
  const instance = await instanceDirect(ctx, stack.emulatorPort, id);
  const clusters = [];
  for (const engine of ['aurora-postgresql', 'aurora-mysql']) {
    const cluster = await seed.cluster({
      id: prefix + '-' + engine,
      engine,
      databaseName: 'clusterapp',
      ...login,
    });
    expect(cluster.readerEndpoint).toBeTruthy();
    const writerPort = /:(\d+)$/.exec(cluster.endpoint ?? '')?.[1];
    expect(writerPort).toBeDefined();
    clusters.push({
      url: clusterPath(cluster.id),
      id: cluster.id,
      port: cluster.port,
      composePort: Number(writerPort),
      label: 'Writer endpoint',
      address: cluster.endpoint,
      reader: cluster.readerEndpoint,
    });
  }
  for (const row of [
    {
      url: instancePath(id),
      id,
      port: instance?.port,
      composePort: instance?.port,
      label: 'Endpoint address',
      address: instance?.address,
    },
    ...clusters,
  ]) {
    expect(row.port).toMatch(/^\d+$/);
    expect(row.address).toBeTruthy();
    await open(page, row.url, row.id);
    const connection = page.locator(CONTAINER).filter({
      has: page.getByRole('heading', { name: 'Connection', exact: true, level: 2 }),
    });
    await expect(connection.getByRole('heading', { name: 'Reported by the emulator' })).toBeVisible();
    await expect(valueLocator(connection, row.label)).toHaveText(row.address!);
    await expect(valueLocator(connection, 'Port')).toHaveText(row.port!);
    if ('reader' in row) {
      await expect(valueLocator(connection, 'Reader endpoint')).toHaveText(row.reader!);
    }
    const copy = page.getByRole('button', { name: 'Copy Compose host endpoint', exact: true });
    const compose = connection.locator(createWrapper(':scope').findCopyToClipboard().toSelector()).filter({ has: copy });
    await expect(copy).toBeVisible();
    await expect(copy).toBeEnabled();
    const displayed = compose.locator(new CopyToClipboardWrapper(':scope').findDisplayedText().toSelector());
    await expect(displayed).toBeVisible();
    await expect(displayed).toHaveText('127.0.0.1:' + row.composePort);
    await expect(connection.getByText(/database ports published.*SQL client on the machine running Compose/)).toBeVisible();
  }
});
