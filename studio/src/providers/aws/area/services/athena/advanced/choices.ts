import type { LogGroup } from '@aws-sdk/client-cloudwatch-logs';

import { roleChoices, type RoleChoice } from '../../../components/role-choices';
import type { ChoiceSource } from '../../../components/use-paged-choices';
import { DESCRIBE_LOG_GROUPS, listLogGroups } from '../../../lib/log-choices-api';
import {
  LIST_APPLICATION_DPU_SIZES,
  LIST_ENGINE_VERSIONS,
  LIST_INSTANCES,
  listApplicationDPUSizes,
  listEngineVersions,
  listInstances,
  sizesOf,
  type EnginePart,
  type ListedEngineVersion,
  type ListedInstance,
  type RuntimeSize,
} from './requests';

// What the advanced settings of a work group choose from, read again on every opening, a page at a time.

const choiceKey = (...parts: readonly string[]) => ['aws', 'athena', 'choices', ...parts];

const ON_OPENING = { filtering: 'local', readAgainOnOpen: true } as const;

export function engineChoices(endpoint: string | undefined): ChoiceSource<ListedEngineVersion> {
  return {
    ...ON_OPENING,
    key: choiceKey('engine-versions'),
    endpoint,
    operation: LIST_ENGINE_VERSIONS,
    read: (at, _text, token, signal) => listEngineVersions(at, { token }, signal),
    optionOf: ({ SelectedEngineVersion: selected, EffectiveEngineVersion: effective }) => ({
      value: selected,
      label: selected,
      ...(effective && { description: `Effective ${effective}` }),
    }),
  };
}

/** Every role, whichever service it trusts: the emulator takes any. */
export function executionRoleChoices(endpoint: string | undefined): ChoiceSource<RoleChoice> {
  return {
    ...roleChoices(endpoint, ({ arn, description }) => ({
      description: arn,
      ...(description !== undefined && { tags: [description] }),
    })),
    ...ON_OPENING,
  };
}

type NamedLogGroup = LogGroup & { logGroupName: string };

const isNamedLogGroup = (group: LogGroup): group is NamedLogGroup => Boolean(group.logGroupName);

export function logGroupChoices(endpoint: string | undefined): ChoiceSource<NamedLogGroup> {
  return {
    ...ON_OPENING,
    key: choiceKey('log-groups'),
    endpoint,
    operation: DESCRIBE_LOG_GROUPS,
    read: async (at, _text, token, signal) => {
      const page = await listLogGroups(at, '', token, signal);
      return { ...page, items: page.items.filter(isNamedLogGroup) };
    },
    optionOf: ({ logGroupName: name, arn: streamsArn, logGroupArn: arn = streamsArn, logGroupClass }) => ({
      value: name,
      label: name,
      ...(arn && { description: arn }),
      ...(logGroupClass && { tags: [logGroupClass] }),
    }),
  };
}

export function instanceChoices(endpoint: string | undefined): ChoiceSource<ListedInstance> {
  return {
    ...ON_OPENING,
    key: choiceKey('identity-center-instances'),
    endpoint,
    operation: LIST_INSTANCES,
    read: (at, _text, token, signal) => listInstances(at, { token }, signal),
    optionOf: ({ InstanceArn: arn, Name: name, Status: status }) => ({
      value: arn,
      label: arn,
      ...(name && { description: name }),
      ...(status && { tags: [status] }),
    }),
  };
}

/** The sizes of one part of an engine. A page that holds none of them is passed over. */
export function sizeChoices(endpoint: string | undefined, part: EnginePart): ChoiceSource<RuntimeSize> {
  return {
    ...ON_OPENING,
    key: choiceKey('dpu-sizes', part),
    endpoint,
    operation: LIST_APPLICATION_DPU_SIZES,
    read: async (at, _text, token, signal) => {
      let page = await listApplicationDPUSizes(at, { token }, signal);
      for (;;) {
        const items = sizesOf(part, page.items);
        const { next } = page;
        if (next === undefined || page.items.length === 0) return { items };
        if (items.length > 0) return { items, next };
        page = await listApplicationDPUSizes(at, { token: next }, signal);
      }
    },
    optionOf: ({ runtime, size }) => ({ value: String(size), label: String(size), description: runtime }),
  };
}
