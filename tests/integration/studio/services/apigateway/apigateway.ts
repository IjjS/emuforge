// Support of the API Gateway browser checks (issue 69): the check's stack, the requests a check sends to a built API
// itself ("called from outside"), and the locators of the service's screens. The direct clients, what is made with
// them and their cleanup are in `apigateway-requests.ts` (issue 741), which this file gives on.

import createWrapper, { type ElementWrapper } from '@cloudscape-design/components/test-utils/selectors';
import type { Locator, Page } from '@playwright/test';
import https from 'node:https';
import path from 'node:path';

import { expect, type Ctx } from '../../support/check';
import { creationDateText, SEOUL } from '../../support/service-screens';
import { startStack } from '../../support/stack';

// ---------------------------------------------------------------------------------------------------------------
// The check's stack and its direct clients.
// ---------------------------------------------------------------------------------------------------------------

import { directClients, REGION } from './apigateway-requests';

export * from './apigateway-requests';

export type Fixture = Awaited<ReturnType<typeof fixture>>;

/**
 * Starts the check's stack on the run's emulator and gives its prefix `<p>` and the four direct clients
 * (`directClients`, with its cleanup), and the requests a check sends to a built API itself.
 */
export async function fixture(ctx: Ctx) {
  const stack = await startStack(ctx);
  const made = directClients(ctx, stack.emulatorPort);
  const { port, ca } = made;

  /** A request the check itself sends to the emulator on loopback, with the run's CA; redirects are not followed. */
  function callOutside(pathname: string, options: { host?: string; method?: string } = {}): Promise<Outside> {
    return requestAt('127.0.0.1', port, pathname, options);
  }

  /**
   * A request to the whole address `address` as it is written (its host, its port, its path and query), with the
   * run's CA and no redirect followed. Only a loopback IP address is requested; anything else is refused unsent.
   */
  function callAddress(address: URL): Promise<Outside> {
    if (address.protocol !== 'https:' || address.hostname !== '127.0.0.1') {
      throw new Error(`not requested: ${address.href} is not an https address on 127.0.0.1`);
    }
    return requestAt(address.hostname, Number(address.port), `${address.pathname}${address.search}`, {});
  }

  function requestAt(
    host: string,
    onPort: number,
    pathname: string,
    options: { host?: string; method?: string },
  ): Promise<Outside> {
    return new Promise((resolve, reject) => {
      const request = https.request(
        {
          host,
          port: onPort,
          path: pathname,
          method: options.method ?? 'GET',
          ca,
          // The certificate names `localhost` and the loopback addresses; without this Node would look for the
          // `Host` header's name in it.
          servername: 'localhost',
          headers: options.host === undefined ? {} : { Host: options.host },
        },
        (response) => {
          const chunks: Buffer[] = [];
          response.on('data', (chunk: Buffer) => chunks.push(chunk));
          response.on('end', () => {
            const answer = {
              status: response.statusCode ?? 0,
              body: Buffer.concat(chunks).toString('utf8'),
              location: response.headers.location,
            };
            ctx.log(`called from outside: ${options.method ?? 'GET'} ${options.host ?? ''}${pathname} -> ${String(answer.status)}`);
            resolve(answer);
          });
        },
      );
      request.setTimeout(30_000, () => request.destroy(new Error(`no answer to ${pathname} in 30s`)));
      request.on('error', reject);
      request.end();
    });
  }

  return {
    ...stack,
    ...made,
    callOutside,
    callAddress,
    /** A REST stage's path on the emulator: `/_aws/execute-api/<id>/<stage><resource path>`. */
    restStagePath: (apiId: string, stage: string, resourcePath: string) =>
      `/_aws/execute-api/${apiId}/${stage}${resourcePath}`,
    /** A REST stage's address on the emulator, as Studio shows and sends it. */
    restStageAddress: (apiId: string, stage: string) =>
      `https://127.0.0.1:${String(port)}/_aws/execute-api/${apiId}/${stage}`,
    /** An HTTP API called by its host name on the emulator's port. */
    callHttpApi: (apiId: string, pathname: string) => callOutside(pathname, { host: v2Host(apiId) }),
  };
}

export interface Outside {
  status: number;
  body: string;
  location: string | undefined;
}

/** The body a function made by `makeFunction` answers with. */
export function answerOf(functionName: string): string {
  return `answer of ${functionName}`;
}

/** The host name an HTTP API answers to on the emulator's port. */
export function v2Host(apiId: string): string {
  return `${apiId}.execute-api.${REGION}.amazonaws.com`;
}

// ---------------------------------------------------------------------------------------------------------------
// Paths.
// ---------------------------------------------------------------------------------------------------------------

export const SERVICE = '/aws/apigateway';
export const APIS = `${SERVICE}/apis`;
export const CREATE_API = `${APIS}/create`;
export const restApiPath = (id: string) => `${APIS}/rest/${id}`;
export const v2ApiPath = (id: string) => `${APIS}/v2/${id}`;
/** The pattern of a page's address: `pathname` with any query the scenario does not name. */
export function at(pathname: string): RegExp {
  return new RegExp(`${pathname.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`);
}

// ---------------------------------------------------------------------------------------------------------------
// Locators. What is inside a Cloudscape component is found with Cloudscape's selectors (`ui`); everything else by
// role and accessible name.
// ---------------------------------------------------------------------------------------------------------------

export const ui = createWrapper();

/** A Cloudscape wrapper's selector for use below a locator: without the wrapper root's `body`. */
export function sel(wrapper: ElementWrapper): string {
  return wrapper.toSelector().replace(/^body /, '');
}

/** `inner`'s selector below an element `outer` already found: the part of it after `outer`'s own. */
function below(outer: ElementWrapper, inner: ElementWrapper): string {
  return inner.toSelector().slice(outer.toSelector().length).trim();
}

export const button = (root: Page | Locator, name: string) => root.getByRole('button', { name, exact: true });
export const link = (root: Page | Locator, name: string) => root.getByRole('link', { name, exact: true });
export const textbox = (root: Page | Locator, name: string) => root.getByRole('textbox', { name, exact: true });

/** The "Creation time" text for a date of a direct answer, in the zone the checks' browser is set to. */
export const dateText = (date: Date) => creationDateText(date.toISOString(), SEOUL);

/** The page's `h1` text. */
export function pageHeading(page: Page): Locator {
  return page.locator('h1').locator(sel(ui.findHeader().findHeadingText()).replace(/^\S+ /, ''));
}

/** The success results the page shows, as Cloudscape's flash items. */
export const successes = (page: Page) => page.locator(sel(ui.findFlashbar().findItemsByType('success')));
/** The warnings the page shows, as Cloudscape's flash items. */
export const warnings = (page: Page) => page.locator(sel(ui.findFlashbar().findItemsByType('warning')));

/** The page shows exactly the success `message` (and no other success). */
export async function expectResult(page: Page, message: string): Promise<void> {
  await expect(successes(page)).toHaveText([message]);
}

// -- tables --------------------------------------------------------------------------------------------------------

const table = ui.findTable();

/** The Cloudscape table whose own header reads `title`; the page's only table when `title` is left out. */
export function tableOf(page: Page, title?: string): Locator {
  const tables = page.locator(sel(table));
  if (title === undefined) return tables;
  const heading = below(table, table.findHeaderSlot().findHeader().findHeadingText());
  return tables.filter({ has: page.locator(heading).filter({ hasText: new RegExp(`^${title}$`) }) });
}

/** The body rows of a table. */
export const rowsOf = (tableRoot: Locator) => tableRoot.locator(below(table, table.findRows()));
/** The table's loading text, gone once the list is read. */
export const loadingOf = (tableRoot: Locator) => tableRoot.locator(below(table, table.findLoadingText()));

/** Whether the table's rows begin with a selection control, which Cloudscape counts as the first column. */
async function selectionColumns(tableRoot: Locator): Promise<number> {
  return (await tableRoot.locator(below(table, table.findRowSelectionArea(1))).count()) > 0 ? 1 : 0;
}

/**
 * The body cell of the row `row` in the data column `column`, both counted from 1; a selection column is not a
 * data column, so column 1 is the row's name in every table of the service.
 */
async function cellAt(tableRoot: Locator, row: number, column: number): Promise<Locator> {
  return tableRoot.locator(below(table, table.findBodyCell(row, column + (await selectionColumns(tableRoot)))));
}

/** The text of the data column `column` in every row now, top to bottom. */
export async function columnTexts(tableRoot: Locator, column: number): Promise<string[]> {
  const offset = await selectionColumns(tableRoot);
  const count = await rowsOf(tableRoot).count();
  const texts: string[] = [];
  for (let row = 1; row <= count; row++) {
    const cell = tableRoot.locator(below(table, table.findBodyCell(row, column + offset)));
    texts.push(((await cell.textContent()) ?? '').trim());
  }
  return texts;
}

/** The place, from 1, of the one row whose name is exactly `name`; waits until the table shows it. */
async function rowIndexOf(tableRoot: Locator, name: string): Promise<number> {
  let places: number[] = [];
  await expect
    .poll(async () => {
      const names = await columnTexts(tableRoot, 1);
      places = names.flatMap((shown, at) => (shown === name ? [at + 1] : []));
      return places.length;
    }, `the rows named "${name}"`)
    .toBe(1);
  return places[0]!;
}

/** The table shows `count` rows whose name is exactly `name`. */
export async function expectNamed(tableRoot: Locator, name: string, count: number): Promise<void> {
  await expect
    .poll(async () => (await columnTexts(tableRoot, 1)).filter((shown) => shown === name).length, `rows named "${name}"`)
    .toBe(count);
}

/** The cell of the row named `name` in the data column `column` (1 is the name). */
export async function cellOf(tableRoot: Locator, name: string, column: number): Promise<Locator> {
  return cellAt(tableRoot, await rowIndexOf(tableRoot, name), column);
}

/** The text of every data cell of the row named `name`, in the columns' order; `null` for a cell left unread. */
export async function expectRow(tableRoot: Locator, name: string, cells: (string | RegExp | null)[]): Promise<void> {
  const row = await rowIndexOf(tableRoot, name);
  for (const [at, text] of cells.entries()) {
    if (text !== null) await expect(await cellAt(tableRoot, row, at + 1), `column ${String(at + 1)} of "${name}"`).toHaveText(text);
  }
  // The row has no further data cell.
  await expect(await cellAt(tableRoot, row, cells.length + 1)).toHaveCount(0);
}

/** Selects the row named `name` with the table's own selection control. */
export async function selectRow(tableRoot: Locator, name: string): Promise<void> {
  const row = await rowIndexOf(tableRoot, name);
  await tableRoot.locator(below(table, table.findRowSelectionArea(row))).click();
}

/** `text` as a pattern that matches it literally. */
export function escapeText(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// -- key and value pairs ---------------------------------------------------------------------------------------------

const pairs = ui.findKeyValuePairs().findItems();
const firstPair = pairs.get(1);

/** The labels of the key and value pairs drawn below `scope`, in order; a collapsed section's are left out. */
export const pairLabels = (scope: Locator) =>
  scope.locator(sel(pairs)).locator(below(firstPair, firstPair.findLabel())).filter({ visible: true });
/** The values of the key and value pairs drawn below `scope`, in order. */
export const pairValues = (scope: Locator) =>
  scope.locator(sel(pairs)).locator(below(firstPair, firstPair.findValue())).filter({ visible: true });

/** The pairs drawn below `scope` are exactly `expected`, label by label in order. */
export async function expectPairs(scope: Locator, expected: [string, string | RegExp][]): Promise<void> {
  await expect(pairLabels(scope)).toHaveText(expected.map(([label]) => label));
  await expect(pairValues(scope)).toHaveText(expected.map(([, value]) => value));
}

/** The value drawn beside the first label `label` below `scope`, read now; `null` when no such pair is drawn. */
export async function pairValue(scope: Locator, label: string): Promise<string | null> {
  const labels = (await pairLabels(scope).allTextContents()).map((text) => text.trim());
  const values = (await pairValues(scope).allTextContents()).map((text) => text.trim());
  const index = labels.indexOf(label);
  return index < 0 ? null : (values[index] ?? null);
}

// -- containers and dialogs ------------------------------------------------------------------------------------------

const container = ui.findContainer();

/** The Cloudscape container whose own header reads `title`. */
export function containerOf(scope: Page | Locator, title: string): Locator {
  const heading = below(container, container.findHeader().findHeader().findHeadingText());
  const page = 'page' in scope ? scope.page() : scope;
  return scope
    .locator(sel(container))
    .filter({ has: page.locator(heading).filter({ hasText: new RegExp(`^${escapeText(title)}$`) }) });
}

const modal = ui.findModal();
/** The open dialog. */
export const dialog = (page: Page) => page.locator(sel(modal));
export const dialogHeader = (page: Page) => page.locator(sel(modal.findHeader()));
export const dialogContent = (page: Page) => page.locator(sel(modal.findContent()));
export const dialogFooter = (page: Page) => page.locator(sel(modal.findFooter()));

// -- the APIs list -----------------------------------------------------------------------------------------------------

/** The APIs list's rows are read: its loading text is gone. */
export async function apisRead(page: Page): Promise<Locator> {
  const list = tableOf(page);
  await expect(loadingOf(list)).toHaveCount(0);
  return list;
}

/** Deletes the selected API through the confirmation, typing `name`. */
export async function confirmDeleteApi(page: Page, name: string): Promise<void> {
  await button(page, 'Delete').click();
  await expect(dialogHeader(page)).toHaveText(`Delete API ${name}?`);
  await dialogContent(page).getByRole('textbox').fill(name);
  await button(dialogFooter(page), 'Delete').click();
}

// -- form fields and choices -----------------------------------------------------------------------------------------

// ---------------------------------------------------------------------------------------------------------------
// The service's entries (`amendment-650.md` of issue 69): two groups, 33 entries. `screen` names the entries with a
// screen of their own; `inside` is the label of the entry a scoped kind is listed inside.
// ---------------------------------------------------------------------------------------------------------------

// -- a REST API's screen -----------------------------------------------------------------------------------------------

/** The "Resources" part of a REST API's screen. */
export const resourcesPart = (page: Page) => page.getByRole('region', { name: 'Resources', exact: true });

/** The resource at `resourcePath`: its container in the "Resources" part. */
export const resourceOf = (page: Page, resourcePath: string) => containerOf(resourcesPart(page), resourcePath);

/** The method `verb` of a resource: the part of the resource's container that holds its heading and its values. */
export function methodOf(resource: Locator, verb: string): Locator {
  const page = resource.page();
  return resource
    .locator('div')
    .filter({ has: page.getByRole('heading', { level: 4, name: verb, exact: true }) })
    .filter({ has: page.locator(sel(ui.findKeyValuePairs())) })
    .last();
}

/** A Cloudscape alert below `scope`. */
export const alertIn = (scope: Page | Locator) => scope.locator(sel(ui.findAlert()));

/** A control shown as unavailable says why: it is disabled for assistive technology and described by `reason`. */
export async function expectUnavailable(control: Locator, reason: string): Promise<void> {
  await expect(control).toHaveAttribute('aria-disabled', 'true');
  await expect(control).toHaveAccessibleDescription(reason);
}

/** Types `word` into the open confirmation and confirms with "Delete". */
export async function confirmDelete(page: Page, header: string, word: string): Promise<void> {
  await expect(dialogHeader(page)).toHaveText(header);
  await dialogContent(page).getByRole('textbox').fill(word);
  await button(dialogFooter(page), 'Delete').click();
}

// -- Create method and Create route --------------------------------------------------------------------------------------

// -- a choice's options, for what they offer and show (issue 664) --------------------------------------------------

