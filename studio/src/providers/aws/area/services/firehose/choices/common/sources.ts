import type { LogGroup, LogStream } from '@aws-sdk/client-cloudwatch-logs';

import { LIST_BUCKETS, listBuckets, type Bucket } from '../../../../components/bucket-list';
import { kinesisStreamChoices } from '../../../../components/kinesis-stream-choices';
import { kmsKeyChoices, type KmsKeyChoice } from '../../../../components/kms-key-choices';
import { lambdaFunctionChoices, type LambdaFunctionChoice } from '../../../../components/lambda-function-choices';
import { LIST_SECRETS, listSecrets } from '../../../../components/list-secrets';
import { roleChoices, type RoleChoice } from '../../../../components/role-choices';
import type { ChoiceOption, ChoiceSource } from '../../../../components/use-paged-choices';
import type { TokenPage } from '../../../../components/use-token-listing';
import { DESCRIBE_REGIONS, listRoutingRegions, type RoutingRegion } from '../../../../lib/ec2-regions';
import {
  DESCRIBE_LOG_GROUPS,
  DESCRIBE_LOG_STREAMS,
  listLogGroups,
  listLogStreams,
} from '../../../../lib/log-choices-api';
import {
  DESCRIBE_ENDPOINT_SERVICES,
  describeVpcEndpointServiceConfigurations,
  type EndpointServiceChoice,
} from './endpoint-services';

// The held resources a delivery stream's forms name, other than the catalog, cluster, domain and collection choices.
// Each source reads a page at a time by its API's own token and again on every opening; an option's value is what
// the form sends, its description what else the emulator returned.

const choiceKey = (...parts: readonly unknown[]) => ['aws', 'firehose', 'choices', ...parts];

function described(...details: readonly (string | undefined)[]): Pick<ChoiceOption, 'description'> {
  const description = details.filter((detail) => detail !== undefined && detail !== '').join(' · ');
  return description === '' ? {} : { description };
}

export const FIREHOSE_PRINCIPAL = 'firehose.amazonaws.com';

/** The words beside every role field: the emulator refuses a role Firehose cannot assume. */
export const ROLE_GUIDANCE = `Choose a role that trusts ${FIREHOSE_PRINCIPAL}.`;

/** The roles whose trust policy names Firehose, by ARN. */
export function firehoseRoleChoices(endpoint: string | undefined): ChoiceSource<RoleChoice> {
  return roleChoices(endpoint, ({ arn, description }) => described(arn, description), FIREHOSE_PRINCIPAL);
}

/** How many buckets one page asks for. */
export const BUCKET_PAGE_SIZE = 100;

function bucketSource(
  endpoint: string | undefined,
  kind: 'arn' | 'name',
  optionOf: (bucket: Bucket) => ChoiceOption,
): ChoiceSource<Bucket> {
  return {
    key: choiceKey('buckets', kind),
    endpoint,
    operation: LIST_BUCKETS,
    filtering: 'sent',
    readAgainOnOpen: true,
    read: async (at, prefix, token, signal) => {
      const { buckets, nextToken } = await listBuckets(
        at,
        { pageSize: BUCKET_PAGE_SIZE, prefix, ...(token === undefined ? {} : { token }) },
        signal,
      );
      // A bucket without an ARN cannot be sent by a field that takes one.
      const items = kind === 'arn' ? buckets.filter(({ arn }) => arn !== undefined) : buckets;
      return nextToken === undefined ? { items } : { items, next: nextToken };
    },
    optionOf,
  };
}

/** The buckets of an S3 location, by ARN. */
export function bucketArnChoices(endpoint: string | undefined): ChoiceSource<Bucket> {
  return bucketSource(endpoint, 'arn', ({ name, arn = '', region }) => ({
    value: arn,
    label: name,
    ...described(arn, region),
  }));
}

/** The buckets of a warehouse location, by name: the form writes the name into the location's S3 URI. */
export function warehouseBucketChoices(endpoint: string | undefined): ChoiceSource<Bucket> {
  return bucketSource(endpoint, 'name', ({ name, arn, region }) => ({
    value: name,
    label: name,
    ...described(arn, region),
  }));
}

function keySource(endpoint: string | undefined, references: 'key' | 'key-or-alias'): ChoiceSource<KmsKeyChoice> {
  const source = kmsKeyChoices(endpoint, { references });
  return {
    ...source,
    optionOf: (key) => {
      const option = source.optionOf(key);
      // An alias's description leads with its own ARN.
      return key.aliasArn === undefined ? { ...option, ...described(key.arn, option.description) } : option;
    },
  };
}

/** The keys of a stream's own encryption, which takes a key's ARN and refuses an alias. */
export function streamKeyChoices(endpoint: string | undefined): ChoiceSource<KmsKeyChoice> {
  return keySource(endpoint, 'key');
}

/** The keys of S3 encryption, which takes a key's ARN or an alias's. */
export function s3KeyChoices(endpoint: string | undefined): ChoiceSource<KmsKeyChoice> {
  return keySource(endpoint, 'key-or-alias');
}

/** The Kinesis data streams a delivery stream reads from, by ARN. */
export function sourceStreamChoices(endpoint: string | undefined): ChoiceSource<ChoiceOption> {
  const source = kinesisStreamChoices(endpoint);
  return {
    ...source,
    optionOf: (stream) => ({ ...stream, ...described(stream.value, stream.description) }),
  };
}

/** The functions of a Lambda processor, by unqualified ARN. */
export function processorFunctionChoices(endpoint: string | undefined): ChoiceSource<LambdaFunctionChoice> {
  const source = lambdaFunctionChoices(endpoint);
  return {
    ...source,
    optionOf: (fn) => {
      const option = source.optionOf(fn);
      return { ...option, ...described(fn.arn, option.description) };
    },
  };
}

/** A log group or a log stream: its name, which the form sends, and the ARN the emulator returned. */
export interface LogChoice {
  name: string;
  arn?: string;
}

function logPage<T>(
  { items, next }: TokenPage<T>,
  choiceOf: (item: T) => [name: string | undefined, arn: string | undefined],
) {
  const choices = items.flatMap((item): LogChoice[] => {
    const [name, arn] = choiceOf(item);
    return name === undefined ? [] : [{ name, ...(arn === undefined ? {} : { arn }) }];
  });
  return next === undefined ? { items: choices } : { items: choices, next };
}

function logOption({ name, arn }: LogChoice): ChoiceOption {
  return { value: name, label: name, ...described(arn) };
}

export function deliveryLogGroupChoices(endpoint: string | undefined): ChoiceSource<LogChoice> {
  return {
    key: choiceKey('log-groups'),
    endpoint,
    operation: DESCRIBE_LOG_GROUPS,
    filtering: 'sent',
    readAgainOnOpen: true,
    read: async (at, pattern, token, signal) =>
      logPage<LogGroup>(
        await listLogGroups(at, pattern, token, signal, { namesOnly: true }),
        ({ logGroupName, logGroupArn, arn }) => [logGroupName, logGroupArn ?? arn],
      ),
    optionOf: logOption,
  };
}

/** The log streams of one log group. Nothing is read before the group is known. */
export function deliveryLogStreamChoices(
  endpoint: string | undefined,
  group: string | undefined,
): ChoiceSource<LogChoice> {
  return {
    key: choiceKey('log-streams', group),
    endpoint,
    operation: DESCRIBE_LOG_STREAMS,
    filtering: 'sent',
    ready: Boolean(group),
    readAgainOnOpen: true,
    read: async (at, prefix, token, signal) =>
      group === undefined || group === ''
        ? { items: [] }
        : logPage<LogStream>(await listLogStreams(at, group, prefix, token, signal), ({ logStreamName, arn }) => [
            logStreamName,
            arn,
          ]),
    optionOf: logOption,
  };
}

/** A secret by name and ARN. Its contents are never read. */
export interface SecretChoice {
  name: string;
  arn: string;
}

/** How many secrets one page asks for. */
export const SECRET_PAGE_SIZE = 50;

/** Every secret the emulator holds, by ARN. */
export function secretChoices(endpoint: string | undefined): ChoiceSource<SecretChoice> {
  return {
    key: choiceKey('secrets'),
    endpoint,
    operation: LIST_SECRETS,
    filtering: 'local',
    readAgainOnOpen: true,
    read: async (at, _text, token, signal) => {
      const { SecretList, NextToken } = await listSecrets(
        at,
        { MaxResults: SECRET_PAGE_SIZE, ...(token === undefined ? {} : { NextToken: token }) },
        signal,
      );
      const items = (SecretList ?? []).flatMap(({ Name, ARN }) =>
        Name === undefined || ARN === undefined ? [] : [{ name: Name, arn: ARN }],
      );
      return NextToken === undefined ? { items } : { items, next: NextToken };
    },
    optionOf: ({ name, arn }) => ({ value: arn, label: name, description: arn }),
  };
}

/** Every Region EC2 names, the ones not opted in included. A choice here never changes where Studio sends requests. */
export function schemaRegionChoices(endpoint: string | undefined): ChoiceSource<RoutingRegion> {
  return {
    key: choiceKey('regions'),
    endpoint,
    operation: DESCRIBE_REGIONS,
    filtering: 'local',
    readAgainOnOpen: true,
    read: async (at, _text, _token, signal) => ({ items: await listRoutingRegions(at, signal) }),
    optionOf: ({ name, optInStatus }) => ({ value: name, label: name, ...described(optInStatus) }),
  };
}

/** The account's own endpoint services, by service name. */
export function endpointServiceChoices(endpoint: string | undefined): ChoiceSource<EndpointServiceChoice> {
  return {
    key: choiceKey('endpoint-services'),
    endpoint,
    operation: DESCRIBE_ENDPOINT_SERVICES,
    filtering: 'local',
    readAgainOnOpen: true,
    read: (at, _text, token, signal) => describeVpcEndpointServiceConfigurations(at, token, signal),
    optionOf: ({ name, id, state }) => ({ value: name, label: name, ...described(id, state) }),
  };
}
