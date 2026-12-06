// What Route 53's request checks share (issue 77, test-criteria/route53.md, "Request checks"): Studio's own modules
// of the service, loaded from `studio/src` as they are on disk and typed by what the checks call of them, and the
// Given of a request check on the run's emulator. Nothing here takes a `page`.
//
// It never imports a module of `studio/src` statically (`support/request-check.ts`).

import type { ResourceRecordSet } from '@aws-sdk/client-route-53';

import type { Ctx } from '../../support/check';
import type { StudioCode } from '../../support/request-check';
import { given, type Given } from './route53';

const SOURCE = 'providers/aws/area/services/route53';

export interface TokenPage<T> {
  items: T[];
  next?: string;
}

export interface Failure {
  kind: string;
  code?: string;
  message?: string;
}

/** A zone as S1 reads it (`zones-api.ts`). */
export interface ZoneRow {
  id: string;
  name: string;
  private: boolean;
  recordCount: number | undefined;
  comment: string | undefined;
}

/** A zone as S3 reads it. */
export interface ZoneDetails extends ZoneRow {
  nameServers: string[];
  vpcs: { id: string | undefined; region: string | undefined }[];
}

export type ZoneRead = { found: true; zone: ZoneDetails } | { found: false };

/** The create form of S2 and the input it gives (`zone-form.ts`). */
export interface ZoneForm {
  name: string;
  comment: string;
  type: 'public' | 'private';
  vpcId: string | undefined;
}

export interface ZoneInput {
  name: string;
  comment: string;
  vpcId?: string;
}

export type CreateZoneResult =
  { kind: 'created'; id: string; name: string } | { kind: 'name-refused' | 'vpc-refused'; failure: Failure };

export type DeleteZoneResult = { kind: 'deleted' } | { kind: 'not-empty' | 'not-found'; failure: Failure };

export interface StudioTag {
  key: string;
  value: string;
}

/** A record set as S3 reads it (`records-api.ts`). */
export interface RecordRow {
  set: ResourceRecordSet;
  name: string;
  type: NonNullable<ResourceRecordSet['Type']>;
  ttl: number | undefined;
  values: string[];
  alias: { dnsName: string | undefined; hostedZoneId: string | undefined; evaluateTargetHealth: boolean } | undefined;
  routing: { kind?: string; value?: string; identifier?: string };
  healthCheckId: string | undefined;
}

/** The record dialog's form (`record-form.ts`). */
export interface RecordForm {
  name: string;
  type: NonNullable<ResourceRecordSet['Type']>;
  ttl: string;
  value: string;
}

export type ChangeRecordResult = { kind: 'changed' } | { kind: 'batch-refused'; failure: Failure };

/** A VPC as the area's choices read it (`lib/ec2-network-choices.ts`). */
export interface VpcChoice {
  id: string;
  name?: string;
  cidr?: string;
  isDefault: boolean;
}

/** The source of S2's "VPC" (`vpc-choices.ts`). */
export interface VpcSource {
  read(e: string, text: string, token: string | undefined, s: AbortSignal): Promise<TokenPage<VpcChoice>>;
  optionOf(vpc: VpcChoice): { value?: string; label?: string; description?: string; tags?: string[] };
}

/** The request functions of Route 53's screens and the functions of theirs that read an answer or build an input. */
export interface Api {
  // zones-api.ts, paths.ts
  listHostedZones(e: string, marker: string | undefined, s: AbortSignal): Promise<TokenPage<ZoneRow>>;
  readHostedZone(e: string, id: string, s: AbortSignal): Promise<ZoneRead>;
  deleteHostedZone(e: string, id: string, s: AbortSignal): Promise<DeleteZoneResult>;
  isHostedZoneId(id: string): boolean;
  // create-api.ts, zone-form.ts, vpc-choices.ts
  INITIAL_ZONE_FORM: ZoneForm;
  zoneFormInput(form: ZoneForm): ZoneInput;
  createHostedZone(e: string, input: ZoneInput, s: AbortSignal): Promise<CreateZoneResult>;
  vpcChoices(e: string | undefined): VpcSource;
  // zone-changes-api.ts, tags-api.ts
  updateZoneComment(e: string, id: string, comment: string, s: AbortSignal): Promise<void>;
  listZoneTags(e: string, id: string, s: AbortSignal): Promise<StudioTag[]>;
  changeZoneTags(e: string, id: string, add: readonly StudioTag[], remove: string[], s: AbortSignal): Promise<void>;
  // records-api.ts
  listRecords(e: string, id: string, start: string | undefined, s: AbortSignal): Promise<TokenPage<RecordRow>>;
  editBlock(row: RecordRow): 'alias' | 'routing' | 'traffic policy instance' | undefined;
  isZoneOwnRecord(row: RecordRow, zoneName: string): boolean;
  // record-changes-api.ts, record-form.ts
  initialRecordForm(row?: RecordRow): RecordForm;
  recordSet(form: RecordForm, zoneName: string, row?: RecordRow): ResourceRecordSet;
  changeRecord(
    e: string,
    id: string,
    action: 'CREATE' | 'UPSERT' | 'DELETE',
    set: ResourceRecordSet,
    s: AbortSignal,
  ): Promise<ChangeRecordResult>;
}

const MODULES = [
  'zones-api',
  'paths',
  'create-api',
  'zone-form',
  'vpc-choices',
  'zone-changes-api',
  'tags-api',
  'records-api',
  'record-changes-api',
  'record-form',
];

/** Studio's Route 53 modules, loaded and read as one. */
export async function route53Api(studio: StudioCode): Promise<Api> {
  const modules = await Promise.all(MODULES.map((name) => studio.load<object>(`${SOURCE}/${name}.ts`)));
  return Object.assign({}, ...modules) as Api;
}

/** The area's VPC choices, which S2's source reads (`lib/ec2-network-choices.ts`). */
export async function networkChoices(studio: StudioCode): Promise<{
  listVpcChoices(
    e: string,
    token: string | undefined,
    s: AbortSignal,
  ): Promise<{ choices: VpcChoice[]; nextToken?: string }>;
}> {
  return studio.load('providers/aws/area/lib/ec2-network-choices.ts');
}

/** The Given of a request check: on the run's emulator, under the check's own prefix. */
export function seeded(ctx: Ctx, tag: string): Given {
  return given(ctx, ctx.emulatorPort, tag);
}

/** A found zone of a `readHostedZone`; the check fails when it was not found. */
export function found(read: ZoneRead, id: string): ZoneDetails {
  if (!read.found) throw new Error(`readHostedZone of ${id}: not found`);
  return read.zone;
}

/** The zone's name as `readHostedZone` gives it, which S3 hands its record dialogs. */
export async function zoneNameRead(api: Api, studio: StudioCode, id: string): Promise<string> {
  return found(await api.readHostedZone(studio.endpoint, id, studio.signal), id).name;
}

/** Every row of `listRecords` of the zone, followed from its first page by the start each page gave. */
export async function everyRecord(api: Api, studio: StudioCode, id: string, most: number): Promise<RecordRow[]> {
  const rows: RecordRow[] = [];
  let start: string | undefined;
  for (let pages = 0; pages < most; pages++) {
    const page = await api.listRecords(studio.endpoint, id, start, studio.signal);
    rows.push(...page.items);
    if (page.next === undefined) return rows;
    start = page.next;
  }
  throw new Error(`listRecords of ${id} did not end in ${String(most)} pages`);
}

/** What a result that is no success says: its kind and its failure's message. */
export function refused(result: { kind: string; failure?: Failure }): { kind: string; message: string | undefined } {
  return { kind: result.kind, message: result.failure?.message };
}

/** Studio's tags of a direct answer's, in its order. */
export const pairs = (tags: readonly { Key?: string; Value?: string }[]): StudioTag[] =>
  tags.map((tag) => ({ key: tag.Key ?? '', value: tag.Value ?? '' }));

/** Tags in the order of their keys. */
export const byKey = (tags: readonly StudioTag[]) =>
  [...tags].sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
