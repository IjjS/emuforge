import {
  ListCloudFrontOriginAccessIdentitiesCommand,
  ListConnectionFunctionsCommand,
  ListContinuousDeploymentPoliciesCommand,
  ListFieldLevelEncryptionConfigsCommand,
  ListFunctionsCommand,
  ListKeyGroupsCommand,
  ListOriginAccessControlsCommand,
  ListRealtimeLogConfigsCommand,
  ListTrustStoresCommand,
  ListVpcOriginsCommand,
  type CloudFrontClient,
} from '@aws-sdk/client-cloudfront';

import { sendRequest } from '../../../../../../lib/aws/request';
import type { ChoiceOption } from '../../../components/use-paged-choices';
import { cloudFrontClient } from '../client';
import { heldSource, option, PAGE_SIZE, pageOf } from './source';

type ListInput = { MaxItems: number; Marker: string | undefined };
type ReadList<T> = (
  client: CloudFrontClient,
  input: ListInput,
  signal: AbortSignal,
) => Promise<{ Items?: T[] | undefined; NextMarker?: string | undefined } | undefined>;

function resourceChoices<T>(
  endpoint: string | undefined,
  operation: string,
  things: string,
  pageSize: number,
  read: ReadList<T>,
  project: (item: T) => ChoiceOption[],
) {
  return heldSource(
    endpoint,
    operation,
    things,
    async (at, _text, marker, signal) => {
      const list = await sendRequest(
        operation,
        (abortSignal) => read(cloudFrontClient(at), { MaxItems: pageSize, Marker: marker }, abortSignal),
        signal,
      );
      return pageOf(list?.Items, list?.NextMarker, project);
    },
    { scope: [pageSize] },
  );
}

export function originIdentityChoices(endpoint: string | undefined, pageSize = PAGE_SIZE) {
  return resourceChoices(
    endpoint,
    'ListCloudFrontOriginAccessIdentities',
    'origin access identities',
    pageSize,
    async (client, input, abortSignal) =>
      (await client.send(new ListCloudFrontOriginAccessIdentitiesCommand(input), { abortSignal }))
        .CloudFrontOriginAccessIdentityList,
    ({ Id, Comment }) => option(Id, Id, Comment),
  );
}

export function originControlChoices(endpoint: string | undefined, pageSize = PAGE_SIZE) {
  return resourceChoices(
    endpoint,
    'ListOriginAccessControls',
    'S3 origin access controls',
    pageSize,
    async (client, input, abortSignal) =>
      (await client.send(new ListOriginAccessControlsCommand(input), { abortSignal })).OriginAccessControlList,
    ({ Id, Name, OriginAccessControlOriginType: type, SigningBehavior }) =>
      type === 's3' ? option(Id, Id, Name, type, SigningBehavior) : [],
  );
}

export function vpcOriginChoices(endpoint: string | undefined, pageSize = PAGE_SIZE) {
  return resourceChoices(
    endpoint,
    'ListVpcOrigins',
    'VPC origins',
    pageSize,
    async (client, input, abortSignal) =>
      (await client.send(new ListVpcOriginsCommand(input), { abortSignal })).VpcOriginList,
    ({ Id, Name, Status, AccountId }) => option(Id, Id, Name, Status, AccountId),
  );
}

export function keyGroupChoices(endpoint: string | undefined, pageSize = PAGE_SIZE) {
  return resourceChoices(
    endpoint,
    'ListKeyGroups',
    'key groups',
    pageSize,
    async (client, input, abortSignal) =>
      (await client.send(new ListKeyGroupsCommand(input), { abortSignal })).KeyGroupList,
    ({ KeyGroup }) =>
      option(KeyGroup?.Id, KeyGroup?.Id, KeyGroup?.KeyGroupConfig?.Name, KeyGroup?.KeyGroupConfig?.Comment),
  );
}

export function liveFunctionChoices(endpoint: string | undefined, pageSize = PAGE_SIZE) {
  return resourceChoices(
    endpoint,
    'ListFunctions',
    'published CloudFront functions',
    pageSize,
    async (client, input, abortSignal) =>
      (await client.send(new ListFunctionsCommand({ ...input, Stage: 'LIVE' }), { abortSignal })).FunctionList,
    ({ Name, FunctionMetadata, FunctionConfig }) =>
      FunctionMetadata?.Stage === 'LIVE'
        ? option(FunctionMetadata.FunctionARN, FunctionMetadata.FunctionARN, Name, FunctionConfig?.Runtime)
        : [],
  );
}

export function encryptionChoices(endpoint: string | undefined, pageSize = PAGE_SIZE) {
  return resourceChoices(
    endpoint,
    'ListFieldLevelEncryptionConfigs',
    'field-level encryption configs',
    pageSize,
    async (client, input, abortSignal) =>
      (await client.send(new ListFieldLevelEncryptionConfigsCommand(input), { abortSignal })).FieldLevelEncryptionList,
    ({ Id, Comment }) => option(Id, Id, Comment),
  );
}

export function realtimeLogChoices(endpoint: string | undefined, pageSize = PAGE_SIZE) {
  return resourceChoices(
    endpoint,
    'ListRealtimeLogConfigs',
    'realtime log configs',
    pageSize,
    async (client, input, abortSignal) =>
      (await client.send(new ListRealtimeLogConfigsCommand(input), { abortSignal })).RealtimeLogConfigs,
    ({ ARN, Name, SamplingRate }) =>
      option(ARN, ARN, Name, SamplingRate === undefined ? undefined : `${SamplingRate}%`),
  );
}

export function deploymentChoices(endpoint: string | undefined, pageSize = PAGE_SIZE) {
  return resourceChoices(
    endpoint,
    'ListContinuousDeploymentPolicies',
    'continuous deployment policies',
    pageSize,
    async (client, input, abortSignal) =>
      (await client.send(new ListContinuousDeploymentPoliciesCommand(input), { abortSignal }))
        .ContinuousDeploymentPolicyList,
    ({ ContinuousDeploymentPolicy: policy }) =>
      option(
        policy?.Id,
        policy?.Id,
        ...(policy?.ContinuousDeploymentPolicyConfig?.StagingDistributionDnsNames?.Items ?? []),
      ),
  );
}

export function connectionFunctionChoices(endpoint: string | undefined, pageSize = PAGE_SIZE) {
  return resourceChoices(
    endpoint,
    'ListConnectionFunctions',
    'connection functions',
    pageSize,
    async (client, input, abortSignal) => {
      const answer = await client.send(new ListConnectionFunctionsCommand(input), { abortSignal });
      return { Items: answer.ConnectionFunctions, NextMarker: answer.NextMarker };
    },
    ({ Id, Name, Stage }) => option(Id, Id, Name, Stage),
  );
}

export function trustStoreChoices(endpoint: string | undefined, pageSize = PAGE_SIZE) {
  return resourceChoices(
    endpoint,
    'ListTrustStores',
    'trust stores',
    pageSize,
    async (client, input, abortSignal) => {
      const answer = await client.send(new ListTrustStoresCommand(input), { abortSignal });
      return { Items: answer.TrustStoreList, NextMarker: answer.NextMarker };
    },
    ({ Id, Name, Status }) => option(Id, Id, Name, Status),
  );
}
