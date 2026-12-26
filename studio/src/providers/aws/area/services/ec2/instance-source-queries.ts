import type { ChoiceSource } from '../../components/use-paged-choices';
import { OPERATIONS } from './api';
import { listInstanceSources, type InstanceSource } from './instance-source-api';
import { EC2_KEYS } from './queries';

/** The start of every key of the instance choices, which a change of an instance's address or disks reads again. */
export const INSTANCE_SOURCES_KEY = EC2_KEYS.choices('instance-sources');

/** Every instance, read again on each opening, by ID with its name, state, type and IP addresses. */
export function instanceSourceChoices(endpoint: string | undefined): ChoiceSource<InstanceSource> {
  return {
    key: INSTANCE_SOURCES_KEY,
    endpoint,
    operation: OPERATIONS.describeInstances,
    readAgainOnOpen: true,
    read: (at, _text, token, signal) => listInstanceSources(at, token, signal),
    optionOf: ({ id, name, state, type, publicIp, privateIp }) => ({
      value: id,
      label: id,
      description: [
        name,
        state,
        type,
        publicIp === undefined ? undefined : `Public IP ${publicIp}`,
        privateIp === undefined ? undefined : `Private IP ${privateIp}`,
      ]
        .filter(Boolean)
        .join(' · '),
    }),
  };
}
