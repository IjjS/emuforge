export const ECR_PATH = '/aws/ecr';
export const REPOSITORIES_PATH = `${ECR_PATH}/repositories`;
export const CREATE_REPOSITORY_PATH = `${REPOSITORIES_PATH}/create`;
export const REPOSITORY_DETAIL_PATH = `${REPOSITORIES_PATH}/detail`;
export const IMAGE_PATH = `${REPOSITORIES_PATH}/image`;
export const EDIT_REPOSITORY_PATH = `${REPOSITORIES_PATH}/edit`;

export const REPOSITORY_POLICY_PATH = `${REPOSITORIES_PATH}/policy`;
export const LIFECYCLE_POLICY_PATH = `${REPOSITORIES_PATH}/lifecycle-policy`;

export function repositoryPath(name: string): string {
  return `${REPOSITORY_DETAIL_PATH}?name=${encodeURIComponent(name)}`;
}

export function editRepositoryPath(name: string): string {
  return `${EDIT_REPOSITORY_PATH}?name=${encodeURIComponent(name)}`;
}

export function repositoryPolicyPath(name: string): string {
  return `${REPOSITORY_POLICY_PATH}?name=${encodeURIComponent(name)}`;
}

export function lifecyclePolicyPath(name: string): string {
  return `${LIFECYCLE_POLICY_PATH}?name=${encodeURIComponent(name)}`;
}

export function repositoryName(query: URLSearchParams): string {
  return query.get('name') ?? '';
}

const NAME_PART = String.raw`[a-z0-9]+(?:(?:\.|_{1,2}|-+)[a-z0-9]+)*`;
const REPOSITORY_NAME = new RegExp(`^${NAME_PART}(?:/${NAME_PART})*$`);

export function isRepositoryName(name: string): boolean {
  return name.length >= 2 && name.length <= 256 && REPOSITORY_NAME.test(name);
}

export function imagePath(name: string, digest: string): string {
  return `${IMAGE_PATH}?name=${encodeURIComponent(name)}&digest=${encodeURIComponent(digest)}`;
}

export function imageDigest(query: URLSearchParams): string {
  return query.get('digest') ?? '';
}

export function isImageDigest(text: string): boolean {
  return /^[a-zA-Z0-9_+.-]+:[a-fA-F0-9]+$/.test(text);
}
