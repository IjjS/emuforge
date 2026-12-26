import type { TemplateSetting } from './components/template-create-setting';
import type { FixedSettings } from './template-create-form';

function leftOut(setting: string): TemplateSetting<never>['unset'] {
  return { label: 'Not set', description: `Leave ${setting} out of the request.` };
}

/** A setting that can be turned on, turned off with an explicit `false`, or left out. */
function toggle(label: string, setting: string): TemplateSetting<boolean> {
  return {
    label,
    unset: leftOut(setting),
    options: [
      { value: true, label: 'On', description: `Send true for ${setting}.` },
      { value: false, label: 'Off', description: `Send false for ${setting}.` },
    ],
  };
}

type Settings = {
  [K in keyof FixedSettings]: TemplateSetting<NonNullable<FixedSettings[K]>>;
};

export const TEMPLATE_SETTINGS: Settings = {
  tenancy: {
    label: 'Tenancy - optional',
    unset: leftOut('tenancy'),
    options: [
      { value: 'default', label: 'Default', description: 'Set tenancy to default.' },
      { value: 'dedicated', label: 'Dedicated', description: 'Set tenancy to dedicated.' },
    ],
  },
  terminationProtection: toggle('Termination protection', 'termination protection'),
  stopProtection: toggle('Stop protection', 'stop protection'),
  shutdownBehavior: {
    label: 'Shutdown behavior',
    unset: leftOut('shutdown behavior'),
    options: [
      { value: 'stop', label: 'Stop', description: 'Set shutdown behavior to stop.' },
      { value: 'terminate', label: 'Terminate', description: 'Set shutdown behavior to terminate.' },
    ],
  },
  monitoring: toggle('Detailed monitoring', 'detailed monitoring'),
  ebsOptimized: toggle('EBS optimization', 'EBS optimization'),
  cpuCredits: {
    label: 'CPU credits',
    unset: leftOut('CPU credits'),
    options: [
      { value: 'standard', label: 'Standard', description: 'Set CPU credits to standard.' },
      { value: 'unlimited', label: 'Unlimited', description: 'Set CPU credits to unlimited.' },
    ],
  },
  metadataTokens: {
    label: 'Metadata tokens',
    unset: leftOut('metadata tokens'),
    options: [
      { value: 'optional', label: 'Optional', description: 'Set metadata tokens to optional.' },
      { value: 'required', label: 'Required', description: 'Set metadata tokens to required.' },
    ],
  },
  metadataTags: {
    label: 'Tags in metadata',
    unset: leftOut('tags in metadata'),
    options: [
      { value: 'enabled', label: 'Enabled', description: 'Set tags in instance metadata to enabled.' },
      { value: 'disabled', label: 'Disabled', description: 'Set tags in instance metadata to disabled.' },
    ],
  },
  marketType: {
    label: 'Purchasing option',
    unset: leftOut('the market type'),
    options: [{ value: 'spot', label: 'Spot', description: 'Set the market type to spot.' }],
  },
  enclave: {
    label: 'Enclave',
    unset: leftOut('the enclave setting'),
    options: [{ value: true, label: 'Enabled', description: 'Send true for the enclave setting.' }],
  },
  autoRecovery: {
    label: 'Automatic recovery',
    unset: leftOut('automatic recovery'),
    options: [
      { value: 'default', label: 'Default', description: 'Set automatic recovery to default.' },
      { value: 'disabled', label: 'Disabled', description: 'Set automatic recovery to disabled.' },
    ],
  },
  hostnameType: {
    label: 'Hostname type',
    unset: leftOut('the hostname type'),
    options: [
      { value: 'ip-name', label: 'IP name', description: 'Build the private DNS name from the IPv4 address.' },
      {
        value: 'resource-name',
        label: 'Resource name',
        description: 'Build the private DNS name from the instance ID.',
      },
    ],
  },
  capacityReservationPreference: {
    label: 'Capacity reservation',
    unset: leftOut('the capacity reservation preference'),
    options: [{ value: 'none', label: 'None', description: 'Set the capacity reservation preference to none.' }],
  },
};

/** Whether the new interface asks for a public IP address. It is offered with a chosen subnet only. */
export const PUBLIC_IP_SETTING: TemplateSetting<false> = {
  label: 'Public IP address',
  unset: { label: 'Use subnet setting', description: 'Leave the public IP choice out of the request.' },
  options: [
    { value: false, label: 'Do not assign a public IP', description: 'Send false for assigning a public IP address.' },
  ],
};
