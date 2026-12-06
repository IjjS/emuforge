import type { CreateHostedZoneCommandInput, VPCRegion } from '@aws-sdk/client-route-53';

export const ZONE_NAME_RULE =
  '1 to 254 characters, not counting a dot at the end. Each label between dots has 1 to 63 characters.';
export const ZONE_COMMENT_RULE = 'Up to 256 characters.';

export interface ZoneInput {
  name: string;
  comment: string;
  vpcId?: string;
}

export interface ZoneForm {
  name: string;
  comment: string;
  type: 'public' | 'private';
  vpcId: string | undefined;
}

export const INITIAL_ZONE_FORM: ZoneForm = { name: '', comment: '', type: 'public', vpcId: undefined };

function nameError(name: string): string | undefined {
  if (name === '') return 'Enter a name.';
  const labels = name.endsWith('.') ? name.slice(0, -1) : name;
  if ([...labels].length > 254) return 'The name is longer than 254 characters.';
  if (labels.split('.').some((label) => label === '' || [...label].length > 63)) {
    return 'A label is empty or longer than 63 characters.';
  }
}

export function checkZoneForm(form: ZoneForm) {
  const errors = {
    name: nameError(form.name),
    comment: [...form.comment].length > 256 ? 'The comment is longer than 256 characters.' : undefined,
    vpcId: form.type === 'private' && !form.vpcId ? 'Choose a VPC.' : undefined,
  };
  const fields = ['name', 'comment', 'vpcId'] as const;
  return { errors, firstInvalid: fields.find((field) => errors[field] !== undefined) };
}

export function zoneFormInput({ name, comment, type, vpcId }: ZoneForm): ZoneInput {
  return { name, comment, ...(type === 'private' && vpcId ? { vpcId } : {}) };
}

export function createZoneRequest({ name, comment, vpcId }: ZoneInput, region: string): CreateHostedZoneCommandInput {
  return {
    Name: name,
    CallerReference: crypto.randomUUID(),
    ...(comment !== '' || vpcId !== undefined
      ? {
          HostedZoneConfig: {
            ...(comment === '' ? {} : { Comment: comment }),
            ...(vpcId === undefined ? {} : { PrivateZone: true }),
          },
        }
      : {}),
    ...(vpcId === undefined ? {} : { VPC: { VPCId: vpcId, VPCRegion: region as VPCRegion } }),
  };
}

export function zoneFormChanged(form: ZoneForm): boolean {
  return (
    form.name !== INITIAL_ZONE_FORM.name ||
    form.comment !== INITIAL_ZONE_FORM.comment ||
    form.type !== INITIAL_ZONE_FORM.type ||
    form.vpcId !== INITIAL_ZONE_FORM.vpcId
  );
}
