import { useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';

import {
  DESCRIBE_SECURITY_GROUPS,
  listSecurityGroupChoices,
  type SecurityGroupChoice,
} from '../../components/security-group-choices';
import type { ChoiceSource } from '../../components/use-paged-choices';
import { noEndpoint, type TokenPage } from '../../components/use-token-listing';
import {
  DESCRIBE_AVAILABILITY_ZONES,
  listAvailabilityZoneDetails,
  type AvailabilityZone,
} from '../../lib/ec2-availability-zones';
import { NETWORK_CHOICE_OPERATIONS, type ChoicePage } from '../../lib/ec2-network-choices';
import { CHOICE_OPERATIONS, listInstanceTypeChoices, type InstanceTypeChoice } from './choices-api';
import { instanceTypeChoices } from './choices-queries';
import { instanceProfileChoices, type InstanceProfileChoice } from './instance-profile-choices';
import { KEY_PAIR_OPERATIONS, listKeyPairs, type KeyPair } from './key-pair-api';
import { EC2_KEYS } from './queries';
import {
  createLaunchTemplate,
  listTemplateVpcs,
  typeFitsTemplate,
  type CreatedLaunchTemplate,
  type NewLaunchTemplate,
  type TemplateVpc,
  type TypeLimits,
} from './template-create-api';
import { invalidateTemplates } from './template-list-queries';

function tokenPage<T>({ choices, nextToken }: ChoicePage<T>): TokenPage<T> {
  return nextToken === undefined ? { items: choices } : { items: choices, next: nextToken };
}

function described(...values: (string | undefined)[]) {
  const description = values.filter(Boolean).join(' · ');
  return description === '' ? {} : { description };
}

/** The types that fit `limits`. A page with none is passed over, so the list ends only where the emulator's does. */
export function templateTypeChoices(
  endpoint: string | undefined,
  zone: string | undefined,
  limits: TypeLimits,
): ChoiceSource<InstanceTypeChoice> {
  return {
    key: EC2_KEYS.choices('template-types', limits.architecture ?? null, zone ?? null),
    endpoint,
    operation: CHOICE_OPERATIONS.describeInstanceTypes,
    filtering: 'sent',
    readAgainOnOpen: true,
    ready: zone === undefined || limits.offerings !== undefined,
    read: async (at, text, token, signal) => {
      if (limits.offerings?.size === 0) return { items: [] };
      let page = await listInstanceTypeChoices(at, text, token, signal);
      while (true) {
        const choices = page.choices.filter((choice) => typeFitsTemplate(choice, limits));
        if (choices.length > 0 || page.nextToken === undefined) return tokenPage({ ...page, choices });
        page = await listInstanceTypeChoices(at, text, page.nextToken, signal);
      }
    },
    optionOf: instanceTypeChoices(endpoint).optionOf,
  };
}

export function templateKeyPairChoices(endpoint: string | undefined): ChoiceSource<KeyPair> {
  return {
    key: EC2_KEYS.choices('template-key-pairs'),
    endpoint,
    operation: KEY_PAIR_OPERATIONS.describeKeyPairs,
    filtering: 'local',
    readAgainOnOpen: true,
    read: async (at, _text, _token, signal) => ({ items: await listKeyPairs(at, signal) }),
    optionOf: ({ name, id, type }) => ({ value: name, label: name, ...described(id, type) }),
  };
}

export function templateProfileChoices(endpoint: string | undefined): ChoiceSource<InstanceProfileChoice> {
  return {
    ...instanceProfileChoices(endpoint),
    optionOf: ({ name, arn }) => ({ value: name, label: name, description: arn }),
  };
}

export function templateZoneChoices(endpoint: string | undefined): ChoiceSource<AvailabilityZone> {
  return {
    key: EC2_KEYS.choices('template-zones'),
    endpoint,
    operation: DESCRIBE_AVAILABILITY_ZONES,
    readAgainOnOpen: true,
    read: async (at, _text, _token, signal) => ({ items: await listAvailabilityZoneDetails(at, signal) }),
    optionOf: ({ name, id, state }) => ({ value: name, label: name, ...described(id, state) }),
  };
}

export function templateVpcChoices(endpoint: string | undefined): ChoiceSource<TemplateVpc> {
  return {
    key: EC2_KEYS.choices('template-vpcs'),
    endpoint,
    operation: NETWORK_CHOICE_OPERATIONS.describeVpcs,
    readAgainOnOpen: true,
    read: async (at, _text, token, signal) => tokenPage(await listTemplateVpcs(at, token, signal)),
    optionOf: ({ id, cidr, state }) => ({ value: id, label: id, ...described(cidr, state) }),
  };
}

/** The groups of the VPC `vpcId`; nothing is read without one, as that would list every VPC's. */
export function templateGroupChoices(
  endpoint: string | undefined,
  vpcId: string | undefined,
): ChoiceSource<SecurityGroupChoice> {
  return {
    key: EC2_KEYS.choices('template-security-groups', vpcId ?? null),
    endpoint,
    operation: DESCRIBE_SECURITY_GROUPS,
    filtering: 'sent',
    readAgainOnOpen: true,
    ready: vpcId !== undefined,
    read: async (at, text, token, signal) =>
      tokenPage(await listSecurityGroupChoices(at, { vpcId, ...(text === '' ? {} : { name: text }) }, token, signal)),
    optionOf: (group) => ({ value: group.id, label: group.name ?? group.id, ...described(group.id, group.vpcId) }),
  };
}

/** Creates a launch template; every view of launch templates reads again afterwards. */
export function useCreateTemplate(
  endpoint: string | undefined,
): (template: NewLaunchTemplate, signal: AbortSignal) => Promise<CreatedLaunchTemplate> {
  const client = useQueryClient();
  return useCallback(
    async (template, signal) => {
      const created = await createLaunchTemplate(endpoint ?? noEndpoint(), template, signal);
      await invalidateTemplates(client);
      return created;
    },
    [endpoint, client],
  );
}
