import {
  ListLayersCommand,
  ListLayerVersionsCommand,
  PublishLayerVersionCommand,
  type PublishLayerVersionCommandInput,
} from '@aws-sdk/client-lambda';

import { RequestError, sendRequest, UNREADABLE_ANSWER } from '../../../../../lib/aws/request';
import { lambdaClient } from './api';

export const LIST_LAYERS = 'ListLayers';
export const LIST_LAYER_VERSIONS = 'ListLayerVersions';
export const PUBLISH_LAYER_VERSION = 'PublishLayerVersion';

export interface LayerSummary {
  name: string;
  latestVersion: number | undefined;
}

export interface LayerVersion {
  version: number;
  arn: string;
}

export interface LayerDetail extends LayerSummary {
  arn: string | undefined;
  description?: string | undefined;
}

export interface LayerVersionDetail extends LayerVersion {
  description?: string | undefined;
  runtimes?: readonly string[] | undefined;
  architectures?: readonly string[] | undefined;
}

export interface LayerPage<T> {
  items: T[];
  nextMarker: string | undefined;
}

export async function listLayers(
  endpoint: string,
  marker: string | undefined,
  signal: AbortSignal,
): Promise<LayerPage<LayerSummary>> {
  const page = await listLayerDetails(endpoint, marker, signal);
  return { ...page, items: page.items.map(({ name, latestVersion }) => ({ name, latestVersion })) };
}

export async function listLayerDetails(
  endpoint: string,
  marker: string | undefined,
  signal: AbortSignal,
): Promise<LayerPage<LayerDetail>> {
  const client = lambdaClient(endpoint);
  const command = new ListLayersCommand({ Marker: marker });
  const answer = await sendRequest(LIST_LAYERS, (abortSignal) => client.send(command, { abortSignal }), signal);
  return {
    items: (answer.Layers ?? []).flatMap(({ LayerName, LayerArn, LatestMatchingVersion }) =>
      LayerName
        ? [
            {
              name: LayerName,
              arn: LayerArn,
              latestVersion: LatestMatchingVersion?.Version,
              ...(LatestMatchingVersion?.Description ? { description: LatestMatchingVersion.Description } : {}),
            },
          ]
        : [],
    ),
    nextMarker: answer.NextMarker,
  };
}

export async function listLayerVersions(
  endpoint: string,
  name: string,
  marker: string | undefined,
  signal: AbortSignal,
): Promise<LayerPage<LayerVersion>> {
  const page = await listLayerVersionDetails(endpoint, name, marker, signal);
  return { ...page, items: page.items.map(({ version, arn }) => ({ version, arn })) };
}

export async function listLayerVersionDetails(
  endpoint: string,
  name: string,
  marker: string | undefined,
  signal: AbortSignal,
): Promise<LayerPage<LayerVersionDetail>> {
  const client = lambdaClient(endpoint);
  const command = new ListLayerVersionsCommand({ LayerName: name, Marker: marker });
  const answer = await sendRequest(LIST_LAYER_VERSIONS, (abortSignal) => client.send(command, { abortSignal }), signal);
  return {
    items: (answer.LayerVersions ?? []).flatMap(
      ({ Version, LayerVersionArn, Description, CompatibleRuntimes, CompatibleArchitectures }) =>
        Version !== undefined && LayerVersionArn
          ? [
              {
                version: Version,
                arn: LayerVersionArn,
                ...(Description ? { description: Description } : {}),
                ...(CompatibleRuntimes?.length ? { runtimes: CompatibleRuntimes } : {}),
                ...(CompatibleArchitectures?.length ? { architectures: CompatibleArchitectures } : {}),
              },
            ]
          : [],
    ),
    nextMarker: answer.NextMarker,
  };
}

export interface PublishedLayerVersion {
  name: string;
  version: number;
}

export interface LayerCompatibility {
  description: string;
  runtimes: NonNullable<PublishLayerVersionCommandInput['CompatibleRuntimes']>;
  architectures: NonNullable<PublishLayerVersionCommandInput['CompatibleArchitectures']>;
}

export async function publishLayerVersion(
  endpoint: string,
  name: string,
  zip: Uint8Array,
  signal: AbortSignal,
  compatibility?: LayerCompatibility,
): Promise<PublishedLayerVersion> {
  const client = lambdaClient(endpoint);
  const command = new PublishLayerVersionCommand({
    LayerName: name,
    Content: { ZipFile: zip },
    ...(compatibility?.description ? { Description: compatibility.description } : {}),
    ...(compatibility?.runtimes.length ? { CompatibleRuntimes: compatibility.runtimes } : {}),
    ...(compatibility?.architectures.length ? { CompatibleArchitectures: compatibility.architectures } : {}),
  });
  const answer = await sendRequest(
    PUBLISH_LAYER_VERSION,
    (abortSignal) => client.send(command, { abortSignal }),
    signal,
  );
  const publishedName = answer.LayerArn?.split(':').at(-1) ?? answer.LayerVersionArn?.split(':').at(-2);
  if (!publishedName || answer.Version === undefined) {
    throw new RequestError({ kind: 'other', operation: PUBLISH_LAYER_VERSION, code: UNREADABLE_ANSWER });
  }
  return { name: publishedName, version: answer.Version };
}
