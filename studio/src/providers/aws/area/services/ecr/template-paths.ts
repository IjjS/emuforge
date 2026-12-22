import { ECR_PATH } from './paths';

export const TEMPLATES_PATH = `${ECR_PATH}/repository-creation-templates`;
export const CREATE_TEMPLATE_PATH = `${TEMPLATES_PATH}/create`;
export const TEMPLATE_DETAIL_PATH = `${TEMPLATES_PATH}/view/{prefix}`;
export const EDIT_TEMPLATE_PATH = `${TEMPLATES_PATH}/edit/{prefix}`;

export function templatePath(prefix: string): string {
  return TEMPLATE_DETAIL_PATH.replace('{prefix}', encodeURIComponent(prefix));
}

export function editTemplatePath(prefix: string): string {
  return EDIT_TEMPLATE_PATH.replace('{prefix}', encodeURIComponent(prefix));
}

const PREFIX_PART = String.raw`[a-z0-9]+(?:(?:\.|_{1,2}|-+)[a-z0-9]+)*`;
const ORDINARY_PREFIX = new RegExp(`^${PREFIX_PART}(?:/${PREFIX_PART})*/?$`);

export function isTemplatePrefix(prefix: string): boolean {
  return prefix === 'ROOT' || (prefix.length >= 1 && prefix.length <= 256 && ORDINARY_PREFIX.test(prefix));
}
