// An object's page and the delete dialog (issue 480, tasks 2 and 4) for the checks: their words, the page's values
// as shown, the dialog's parts, and the direct calls that put an object with its type, metadata and tags and read
// it back (`HeadObject`, `GetObject`, `GetObjectTagging`). The Objects tab's parts: `s3-objects.ts`.

import type { Locator, Page } from '@playwright/test';
import fs from 'node:fs';

import { expect } from '../../support/check';
import { ACTION } from '../../support/frame';
import { bucketPath } from './s3-bucket-page';
import {
  type Direct,
  type DirectEnv,
  objectPath as directObjectPath,
  s3Direct,
  shownDirect,
} from './s3';

/** The page's address for `key` of bucket `name`: `/aws/s3/buckets/<name>/object?key=<key>`. */
export function objectAddress(name: string, key: string): string {
  return `${bucketPath(name)}/object?${new URLSearchParams({ key }).toString()}`;
}

/** The page's and the dialog's words (requirement, "EmuForge's own text"). */
export const OVERVIEW = 'Object overview';
export const USER_METADATA = 'User-defined metadata';
export const PREVIEW = 'Preview';
export const CONFIRM_FIELD = 'To confirm, type "delete"';
export const CONFIRM_WORD = 'delete';
export function goTo(name: string): string {
  return `Go to ${name}`;
}

/** "Deleted `{n}` objects." ("Deleted 1 object."). */
export function deletedText(n: number): string {
  return `Deleted ${String(n)} object${n === 1 ? '' : 's'}.`;
}

/** The page's parts a check acts on or reads. */
export function objectPage(page: Page) {
  const main = page.getByRole('main');
  return {
    refresh: main.getByRole('button', { name: 'Refresh', exact: true }),
    delete: main.getByRole('button', { name: 'Delete', exact: true }),
    download: main.getByRole('button', { name: 'Download', exact: true }),
    preview: main.getByRole('region', { name: 'Object preview', exact: true }),
    section: (title: string) => main.getByRole('heading', { level: 2, name: new RegExp(`^${title}(\\s|$)`) }),
  };
}

/** "Download", then the file the browser saved: its suggested name and its bytes. */
export async function download(page: Page): Promise<{ name: string; bytes: Buffer }> {
  const saved = page.waitForEvent('download', ACTION);
  await objectPage(page).download.click(ACTION);
  const file = await saved;
  const where = await file.path();
  return { name: file.suggestedFilename(), bytes: fs.readFileSync(where) };
}

// ---------------------------------------------------------------------------------------------------------------
// The delete dialog.
// ---------------------------------------------------------------------------------------------------------------

/** The delete dialog's parts. */
export function deleteDialog(page: Page) {
  const dialog = page.getByRole('dialog');
  return {
    dialog,
    confirm: dialog.getByRole('textbox', { name: CONFIRM_FIELD, exact: true }),
    delete: dialog.getByRole('button', { name: 'Delete', exact: true }),
    cancel: dialog.getByRole('button', { name: 'Cancel', exact: true }),
  };
}

/** A row's selection box on the Objects tab, by the key the row shows (`a.txt`, `tmp/`). */
export function rowCheckbox(page: Page, shown: string): Locator {
  return page.getByRole('main').getByRole('checkbox', { name: `Select ${shown}`, exact: true });
}

// ---------------------------------------------------------------------------------------------------------------
// The emulator, directly.
// ---------------------------------------------------------------------------------------------------------------

function given(answer: Direct, what: string, status = 200): Exclude<Direct, { error: string }> {
  expect('error' in answer ? answer.error : answer.status, `${what}: ${shownDirect(answer)}`).toBe(status);
  return answer as Exclude<Direct, { error: string }>;
}

/** What `putObjectWith` puts besides the body. */
export interface PutOptions {
  contentType?: string;
  metadata?: Record<string, string>;
  tags?: Record<string, string>;
}

/** A direct `PutObject bucket/key` of `body` (text as UTF-8, or bytes), with its type, user metadata and tags. */
export async function putObjectWith(
  env: DirectEnv,
  port: number,
  bucket: string,
  key: string,
  body: string | Buffer,
  options: PutOptions = {},
): Promise<void> {
  const headers: Record<string, string> = {};
  if (options.contentType !== undefined) headers['content-type'] = options.contentType;
  for (const [k, v] of Object.entries(options.metadata ?? {})) headers[`x-amz-meta-${k}`] = v;
  if (options.tags !== undefined) headers['x-amz-tagging'] = new URLSearchParams(options.tags).toString();
  given(
    await s3Direct(env, port, { method: 'PUT', pathname: directObjectPath(bucket, key), body, headers }),
    `direct PutObject ${bucket}/${key}`,
  );
}

/** A direct `HeadObject`: the headers the overview is read from. */
export async function headObjectDirect(
  env: DirectEnv,
  port: number,
  bucket: string,
  key: string,
): Promise<Record<string, string>> {
  return given(
    await s3Direct(env, port, { method: 'HEAD', pathname: directObjectPath(bucket, key) }),
    `direct HeadObject ${bucket}/${key}`,
  ).headers;
}

/** A direct `GetObject`: the body's bytes. */
export async function getObjectDirect(env: DirectEnv, port: number, bucket: string, key: string): Promise<Buffer> {
  return given(
    await s3Direct(env, port, { method: 'GET', pathname: directObjectPath(bucket, key) }),
    `direct GetObject ${bucket}/${key}`,
  ).bytes;
}
