import { checkTagRows, type TagRow } from '../../lib/tag-rows';
import type { ApiRow } from './apis-api';
import { REST_API_NAME_LIMIT, V2_API_NAME_LIMIT } from './format';

export type CreateApiKind = 'REST' | 'HTTP';
export type RestEndpointType = 'EDGE' | 'REGIONAL' | 'PRIVATE';
export type DefaultStageChoice = 'create' | 'skip';

export interface ApiForm {
  kind: CreateApiKind | '';
  name: string;
  description: string;
  endpointType: RestEndpointType;
  defaultStage: DefaultStageChoice;
  source: ApiRow | undefined;
  tags: TagRow[];
}

export const initialApiForm: Readonly<ApiForm> = {
  kind: '',
  name: '',
  description: '',
  endpointType: 'EDGE',
  defaultStage: 'create',
  source: undefined,
  tags: [],
};

export function apiFormChanged(form: ApiForm): boolean {
  return (
    form.kind !== initialApiForm.kind ||
    form.name !== initialApiForm.name ||
    form.description !== initialApiForm.description ||
    form.endpointType !== initialApiForm.endpointType ||
    form.defaultStage !== initialApiForm.defaultStage ||
    form.source !== undefined ||
    form.tags.length > 0
  );
}

export function apiNameRule(kind: CreateApiKind): string {
  const limit = kind === 'REST' ? REST_API_NAME_LIMIT : V2_API_NAME_LIMIT;
  return `1 to ${limit} characters.`;
}

export function apiNameError(name: string, kind: CreateApiKind): string | undefined {
  const limit = kind === 'REST' ? REST_API_NAME_LIMIT : V2_API_NAME_LIMIT;
  const length = Array.from(name).length;
  return length < 1 || length > limit ? apiNameRule(kind) : undefined;
}

export type NewApi = Pick<ApiForm, 'name' | 'description'> & { tags?: Record<string, string> } & (
    | { kind: 'REST'; endpointType: RestEndpointType; cloneFrom?: string }
    | { kind: 'HTTP'; defaultStage: DefaultStageChoice }
  );

export function checkApiTags(rows: readonly TagRow[]) {
  return checkTagRows(rows, undefined, { awsPrefix: true, blankRows: true, lengths: true });
}

export function newApi(form: ApiForm, kind: CreateApiKind, tags: Record<string, string>): NewApi {
  const details = { name: form.name, description: form.description, ...(Object.keys(tags).length > 0 && { tags }) };
  return kind === 'REST'
    ? { ...details, kind, endpointType: form.endpointType, ...(form.source && { cloneFrom: form.source.id }) }
    : { ...details, kind, defaultStage: form.defaultStage };
}
