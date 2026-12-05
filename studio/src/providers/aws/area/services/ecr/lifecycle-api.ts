import {
  DeleteLifecyclePolicyCommand,
  GetLifecyclePolicyCommand,
  PutLifecyclePolicyCommand,
  StartLifecyclePolicyPreviewCommand,
} from '@aws-sdk/client-ecr';

import { sendEcr } from './client';
import { policyNotFound, type PolicyRead } from './policy-api';
import { previewStatus, type PreviewStatus } from './preview-api';

export const GET_LIFECYCLE_POLICY = 'GetLifecyclePolicy';
export const PUT_LIFECYCLE_POLICY = 'PutLifecyclePolicy';
export const DELETE_LIFECYCLE_POLICY = 'DeleteLifecyclePolicy';
export const START_LIFECYCLE_POLICY_PREVIEW = 'StartLifecyclePolicyPreview';

export async function readLifecyclePolicy(endpoint: string, name: string, signal: AbortSignal): Promise<PolicyRead> {
  const output = await sendEcr(
    endpoint,
    GET_LIFECYCLE_POLICY,
    (client, abortSignal) => client.send(new GetLifecyclePolicyCommand({ repositoryName: name }), { abortSignal }),
    signal,
  ).catch((error: unknown) => policyNotFound(error, signal, 'LifecyclePolicyNotFoundException'));
  if (output === undefined) return { kind: 'none' };
  return { kind: 'set', text: output.lifecyclePolicyText };
}

export async function putLifecyclePolicy(
  endpoint: string,
  name: string,
  text: string,
  signal: AbortSignal,
): Promise<string | undefined> {
  const output = await sendEcr(
    endpoint,
    PUT_LIFECYCLE_POLICY,
    (client, abortSignal) =>
      client.send(new PutLifecyclePolicyCommand({ repositoryName: name, lifecyclePolicyText: text }), { abortSignal }),
    signal,
  );
  return output.lifecyclePolicyText;
}

export async function deleteLifecyclePolicy(endpoint: string, name: string, signal: AbortSignal): Promise<void> {
  await sendEcr(
    endpoint,
    DELETE_LIFECYCLE_POLICY,
    (client, abortSignal) => client.send(new DeleteLifecyclePolicyCommand({ repositoryName: name }), { abortSignal }),
    signal,
  );
}

export async function startLifecyclePolicyPreview(
  endpoint: string,
  name: string,
  text: string | undefined,
  signal: AbortSignal,
): Promise<PreviewStatus> {
  const output = await sendEcr(
    endpoint,
    START_LIFECYCLE_POLICY_PREVIEW,
    (client, abortSignal) =>
      client.send(
        new StartLifecyclePolicyPreviewCommand({
          repositoryName: name,
          ...(text === undefined ? {} : { lifecyclePolicyText: text }),
        }),
        { abortSignal },
      ),
    signal,
  );
  return previewStatus(output.status);
}
