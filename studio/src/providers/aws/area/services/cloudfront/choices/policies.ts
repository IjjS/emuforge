import {
  ListCachePoliciesCommand,
  ListOriginRequestPoliciesCommand,
  ListResponseHeadersPoliciesCommand,
  type CloudFrontClient,
} from '@aws-sdk/client-cloudfront';

import { sendRequest } from '../../../../../../lib/aws/request';
import { cloudFrontClient } from '../client';
import { heldSource, option, PAGE_SIZE, pageOf } from './source';

type PolicyType = 'managed' | 'custom';
type ListInput = { Type: PolicyType; Marker: string | undefined; MaxItems: number };
type Policy = {
  id?: string | undefined;
  name?: string | undefined;
  comment?: string | undefined;
  type?: PolicyType | undefined;
};

type ReadPolicies = (
  client: CloudFrontClient,
  input: ListInput,
  signal: AbortSignal,
) => Promise<{ policies?: Policy[] | undefined; next?: string | undefined }>;

function policyChoices(
  endpoint: string | undefined,
  operation: string,
  things: string,
  pageSize: number,
  type: PolicyType | undefined,
  read: ReadPolicies,
) {
  return heldSource(
    endpoint,
    operation,
    things,
    async (at, _text, token, signal) => {
      // A combined source carries the policy type with its cursor so the managed
      // marker is never sent on a custom request. An explicit type uses raw markers.
      const phase = type ?? (token?.startsWith('custom:') ? 'custom' : 'managed');
      const marker = type === undefined ? token?.slice(phase.length + 1) || undefined : token;
      const page = await sendRequest(
        operation,
        (abortSignal) => read(cloudFrontClient(at), { Type: phase, Marker: marker, MaxItems: pageSize }, abortSignal),
        signal,
      );
      let next = page.next;
      if (type === undefined) {
        next = next ? `${phase}:${next}` : phase === 'managed' ? 'custom:' : undefined;
      }
      return pageOf(page.policies, next, ({ id, name, comment, type: reportedType }) =>
        option(id, id, name, reportedType ?? phase, comment),
      );
    },
    { scope: [type, pageSize] },
  );
}

export function cachePolicyChoices(endpoint: string | undefined, pageSize = PAGE_SIZE, type?: PolicyType) {
  return policyChoices(
    endpoint,
    'ListCachePolicies',
    'cache policies',
    pageSize,
    type,
    async (client, input, abortSignal) => {
      const { CachePolicyList: list } = await client.send(new ListCachePoliciesCommand(input), { abortSignal });
      return {
        policies: list?.Items?.map(({ CachePolicy: policy, Type }) => ({
          id: policy?.Id,
          name: policy?.CachePolicyConfig?.Name,
          comment: policy?.CachePolicyConfig?.Comment,
          type: Type,
        })),
        next: list?.NextMarker,
      };
    },
  );
}

export function originRequestPolicyChoices(endpoint: string | undefined, pageSize = PAGE_SIZE, type?: PolicyType) {
  return policyChoices(
    endpoint,
    'ListOriginRequestPolicies',
    'origin request policies',
    pageSize,
    type,
    async (client, input, abortSignal) => {
      const { OriginRequestPolicyList: list } = await client.send(new ListOriginRequestPoliciesCommand(input), {
        abortSignal,
      });
      return {
        policies: list?.Items?.map(({ OriginRequestPolicy: policy, Type }) => ({
          id: policy?.Id,
          name: policy?.OriginRequestPolicyConfig?.Name,
          comment: policy?.OriginRequestPolicyConfig?.Comment,
          type: Type,
        })),
        next: list?.NextMarker,
      };
    },
  );
}

export function responseHeadersPolicyChoices(endpoint: string | undefined, pageSize = PAGE_SIZE, type?: PolicyType) {
  return policyChoices(
    endpoint,
    'ListResponseHeadersPolicies',
    'response headers policies',
    pageSize,
    type,
    async (client, input, abortSignal) => {
      const { ResponseHeadersPolicyList: list } = await client.send(new ListResponseHeadersPoliciesCommand(input), {
        abortSignal,
      });
      return {
        policies: list?.Items?.map(({ ResponseHeadersPolicy: policy, Type }) => ({
          id: policy?.Id,
          name: policy?.ResponseHeadersPolicyConfig?.Name,
          comment: policy?.ResponseHeadersPolicyConfig?.Comment,
          type: Type,
        })),
        next: list?.NextMarker,
      };
    },
  );
}
