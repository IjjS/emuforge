import type { KmsKeyChoice } from '../../components/kms-key-choices';
import type { SecurityGroupChoice } from '../../components/security-group-choices';
import type { AvailabilityZone } from '../../lib/ec2-availability-zones';
import type { TagRow } from '../../lib/tag-rows';
import type {
  RestoreCertificate,
  RestoreOptionGroup,
  RestoreParameterGroup,
  RestoreSettings,
  RestoreSubnetGroup,
} from './db-restore-api';
import { identifierError } from './form';

// What "Restore DB snapshot" holds while it is filled in (issue 579), apart from what draws it.

export const RESTORE_ID_LABEL = 'DB instance identifier';

/** An optional flag: `undefined` leaves it out of the request. */
export type Flag = boolean | undefined;

export interface RestoreForm {
  identifier: string;
  subnetGroup: RestoreSubnetGroup | undefined;
  securityGroups: readonly SecurityGroupChoice[];
  zone: AvailabilityZone | undefined;
  multiAz: Flag;
  networkType: string | undefined;
  publiclyAccessible: Flag;
  customerOwnedIp: Flag;
  parameterGroup: RestoreParameterGroup | undefined;
  optionGroup: RestoreOptionGroup | undefined;
  certificate: RestoreCertificate | undefined;
  iamAuthentication: Flag;
  deletionProtection: Flag;
  copyTagsToSnapshot: Flag;
  managePassword: Flag;
  secretKey: KmsKeyChoice | undefined;
  tags: readonly TagRow[];
}

export const RESTORE_START: RestoreForm = {
  identifier: '',
  subnetGroup: undefined,
  securityGroups: [],
  zone: undefined,
  multiAz: undefined,
  networkType: undefined,
  publiclyAccessible: undefined,
  customerOwnedIp: undefined,
  parameterGroup: undefined,
  optionGroup: undefined,
  certificate: undefined,
  iamAuthentication: undefined,
  deletionProtection: undefined,
  copyTagsToSnapshot: undefined,
  managePassword: undefined,
  secretKey: undefined,
  tags: [],
};

/** Whether the form differs from how it opened. */
export function restoreDiffers({ securityGroups, tags, ...single }: RestoreForm): boolean {
  return (
    securityGroups.length > 0 ||
    tags.length > 0 ||
    (Object.keys(single) as (keyof typeof single)[]).some((key) => single[key] !== RESTORE_START[key])
  );
}

export function restoreIdentifierError(value: string): string | undefined {
  return value === '' ? `Enter a value for ${RESTORE_ID_LABEL}.` : identifierError(value);
}

/** What the placement choices are narrowed to; `undefined` while it is still being read. */
export interface RestorePlacement {
  /** The VPC of the chosen DB subnet group or the default one, `null` when neither is known. */
  vpcId: string | null | undefined;
  zones: readonly string[] | undefined;
  networkTypes: readonly string[] | undefined;
  multiAz: boolean | undefined;
}

/** `form` without what `placement` rules out: the same object when it rules out nothing. */
export function fittingForm(form: RestoreForm, { vpcId, zones, networkTypes, multiAz }: RestorePlacement): RestoreForm {
  const next = { ...form };
  if (vpcId !== undefined && form.securityGroups.some((group) => group.vpcId !== vpcId)) {
    next.securityGroups = form.securityGroups.filter((group) => group.vpcId === vpcId);
  }
  if (form.multiAz === true && multiAz === false) next.multiAz = undefined;
  if (form.zone !== undefined && (next.multiAz === true || zones?.includes(form.zone.name) === false)) {
    next.zone = undefined;
  }
  if (form.networkType !== undefined && networkTypes?.includes(form.networkType) === false) {
    next.networkType = undefined;
  }
  if (form.managePassword !== true) next.secretKey = undefined;
  return (Object.keys(form) as (keyof RestoreForm)[]).every((key) => next[key] === form[key]) ? form : next;
}

/** The settings the form sends, each absent while it is left to the emulator. */
export function restoreSettings(form: RestoreForm, tags: readonly TagRow[]): RestoreSettings {
  return {
    subnetGroupName: form.subnetGroup?.name,
    securityGroupIds: form.securityGroups.map(({ id }) => id),
    availabilityZone: form.zone?.name,
    multiAz: form.multiAz,
    networkType: form.networkType,
    publiclyAccessible: form.publiclyAccessible,
    customerOwnedIp: form.customerOwnedIp,
    parameterGroupName: form.parameterGroup?.name,
    optionGroupName: form.optionGroup?.name,
    certificateId: form.certificate?.id,
    iamAuthentication: form.iamAuthentication,
    deletionProtection: form.deletionProtection,
    copyTagsToSnapshot: form.copyTagsToSnapshot,
    managePassword: form.managePassword,
    secretKeyArn: form.secretKey?.arn,
    tags,
  };
}
