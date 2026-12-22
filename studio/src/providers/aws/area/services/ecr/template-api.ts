import {
  CreateRepositoryCreationTemplateCommand,
  DeleteRepositoryCreationTemplateCommand,
  DescribeRepositoryCreationTemplatesCommand,
  UpdateRepositoryCreationTemplateCommand,
  type CreateRepositoryCreationTemplateCommandInput,
  type RepositoryCreationTemplate,
  type UpdateRepositoryCreationTemplateCommandInput,
} from '@aws-sdk/client-ecr';

import { RequestError, UNREADABLE_ANSWER, type RequestFailure } from '../../../../../lib/aws/request';
import type { TokenPage } from '../../components/use-token-listing';
import { sendEcr } from './client';

export const TEMPLATES_PAGE_SIZE = 25;
export const DESCRIBE_TEMPLATES = 'DescribeRepositoryCreationTemplates';
export const CREATE_TEMPLATE = 'CreateRepositoryCreationTemplate';
export const UPDATE_TEMPLATE = 'UpdateRepositoryCreationTemplate';
export const DELETE_TEMPLATE = 'DeleteRepositoryCreationTemplate';

export type CreateTemplateInput = CreateRepositoryCreationTemplateCommandInput;
export type UpdateTemplateInput = UpdateRepositoryCreationTemplateCommandInput;
export type StoredTemplate = RepositoryCreationTemplate & { prefix: string };
export type TemplateRead =
  { kind: 'found'; registryId: string | undefined; template: StoredTemplate } | { kind: 'missing' };
export type TemplateWrite =
  | { kind: 'success'; template: StoredTemplate }
  | { kind: 'missing'; failure: Extract<RequestFailure, { kind: 'other' }> };

export async function listTemplates(
  endpoint: string,
  token: string | undefined,
  signal: AbortSignal,
): Promise<TokenPage<RepositoryCreationTemplate>> {
  const output = await sendEcr(
    endpoint,
    DESCRIBE_TEMPLATES,
    (client, abortSignal) =>
      client.send(
        new DescribeRepositoryCreationTemplatesCommand({
          maxResults: TEMPLATES_PAGE_SIZE,
          ...(token === undefined ? {} : { nextToken: token }),
        }),
        { abortSignal },
      ),
    signal,
  );
  return {
    items: output.repositoryCreationTemplates ?? [],
    ...(output.nextToken === undefined ? {} : { next: output.nextToken }),
  };
}

export async function readTemplate(endpoint: string, prefix: string, signal: AbortSignal): Promise<TemplateRead> {
  const output = await sendEcr(
    endpoint,
    DESCRIBE_TEMPLATES,
    (client, abortSignal) =>
      client.send(new DescribeRepositoryCreationTemplatesCommand({ prefixes: [prefix] }), { abortSignal }),
    signal,
  );
  const template = output.repositoryCreationTemplates?.find((item): item is StoredTemplate => item.prefix === prefix);
  return template === undefined ? { kind: 'missing' } : { kind: 'found', registryId: output.registryId, template };
}

function storedTemplate(template: RepositoryCreationTemplate | undefined, operation: string): StoredTemplate {
  if (template?.prefix === undefined || template.prefix === '') {
    throw new RequestError({ kind: 'other', operation, code: UNREADABLE_ANSWER });
  }
  return { ...template, prefix: template.prefix };
}

export async function createTemplate(
  endpoint: string,
  input: CreateTemplateInput,
  signal: AbortSignal,
): Promise<StoredTemplate> {
  const output = await sendEcr(
    endpoint,
    CREATE_TEMPLATE,
    (client, abortSignal) => client.send(new CreateRepositoryCreationTemplateCommand(input), { abortSignal }),
    signal,
  );
  return storedTemplate(output.repositoryCreationTemplate, CREATE_TEMPLATE);
}

function missingWrite(error: unknown, signal: AbortSignal): TemplateWrite {
  if (!signal.aborted && error instanceof RequestError) {
    const { failure } = error;
    if (failure.kind === 'other' && failure.sessionRefused !== true && failure.code === 'TemplateNotFoundException') {
      return { kind: 'missing', failure };
    }
  }
  throw error;
}

export async function updateTemplate(
  endpoint: string,
  input: UpdateTemplateInput,
  signal: AbortSignal,
): Promise<TemplateWrite> {
  try {
    const output = await sendEcr(
      endpoint,
      UPDATE_TEMPLATE,
      (client, abortSignal) => client.send(new UpdateRepositoryCreationTemplateCommand(input), { abortSignal }),
      signal,
    );
    return { kind: 'success', template: storedTemplate(output.repositoryCreationTemplate, UPDATE_TEMPLATE) };
  } catch (error) {
    return missingWrite(error, signal);
  }
}

export async function deleteTemplate(endpoint: string, prefix: string, signal: AbortSignal): Promise<TemplateWrite> {
  try {
    const output = await sendEcr(
      endpoint,
      DELETE_TEMPLATE,
      (client, abortSignal) => client.send(new DeleteRepositoryCreationTemplateCommand({ prefix }), { abortSignal }),
      signal,
    );
    return { kind: 'success', template: storedTemplate(output.repositoryCreationTemplate, DELETE_TEMPLATE) };
  } catch (error) {
    return missingWrite(error, signal);
  }
}
