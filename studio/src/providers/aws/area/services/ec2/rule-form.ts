import type { RuleReplacement, SecurityGroupRule, StoredRulePeer } from './group-api';
import { CIDR_EMPTY, descriptionMessage, firstPortMessage, lastPortMessage, portOf } from './group-form';

// "Edit rule" (issue 868, requirement R3): what a rule must hold to be edited, what its fields check before anything
// is sent, and the whole rule it is replaced with. Direction, protocol and the kind of source stay as they are.

export const MISSING_DETAILS = 'This rule is missing details needed to edit it.';

export const EDIT_LAST_PORT_RULE = '0 to 65535, not below the first port. Leave the last port blank for a single port.';
export const ICMP_RULE = '-1 to 255. Use -1 for all types or codes. All types requires all codes.';
export const TYPE_INVALID = 'A type is a whole number from -1 to 255.';
export const CODE_INVALID = 'A code is a whole number from -1 to 255.';
export const CODE_FOR_ALL_TYPES = 'All types requires all codes. Enter -1.';

/** What the two numbers of a rule are: TCP's and UDP's ports, ICMP's type and code, or nothing a developer changes. */
export type BoundsKind = 'ports' | 'icmp' | 'kept';

export function boundsKind(protocol: string): BoundsKind {
  if (protocol === 'tcp' || protocol === 'udp') return 'ports';
  return protocol === 'icmp' ? 'icmp' : 'kept';
}

/** A rule with everything an edit starts from. */
export interface EditableRule extends SecurityGroupRule {
  egress: boolean;
  peer: StoredRulePeer;
}

/** Whether `rule` holds its ID, direction, protocol and one peer, and both numbers where its protocol has them. */
export function isEditable(rule: SecurityGroupRule): rule is EditableRule {
  return (
    rule.id !== '' &&
    rule.egress !== undefined &&
    rule.protocol !== '' &&
    rule.peer !== undefined &&
    (boundsKind(rule.protocol) === 'kept' || (rule.fromPort !== undefined && rule.toPort !== undefined))
  );
}

/**
 * Whether what is typed for `rule` means the same for `read`: one direction, protocol and kind of source. What `read`
 * lacks says nothing of a change.
 */
export function sharesFields(rule: EditableRule, read: SecurityGroupRule): boolean {
  return (
    (read.egress === undefined || read.egress === rule.egress) &&
    (read.protocol === '' || read.protocol === rule.protocol) &&
    (read.peer === undefined || read.peer.kind === rule.peer.kind)
  );
}

/** The editor's fields as typed. `first` and `last` are the ports, or ICMP's type and code. */
export interface RuleFields {
  first: string;
  last: string;
  /** The CIDR block, or the ID of the group or prefix list. */
  peer: string;
  description: string;
}

export type RuleFieldMessages = { [K in keyof RuleFields]?: string };

/** The fields as `rule` has them now. */
export function fieldsOf(rule: EditableRule): RuleFields {
  return {
    first: rule.fromPort === undefined ? '' : String(rule.fromPort),
    last: rule.toPort === undefined ? '' : String(rule.toPort),
    peer: rule.peer.value,
    description: rule.description ?? '',
  };
}

function icmpNumber(value: string): number | undefined {
  if (!/^(-1|\d+)$/.test(value)) return undefined;
  const number = Number(value);
  return number <= 255 ? number : undefined;
}

function boundsMessages(kind: BoundsKind, { first, last }: RuleFields): RuleFieldMessages {
  const messages: RuleFieldMessages = {};
  let firstMessage: string | undefined;
  let lastMessage: string | undefined;
  if (kind === 'ports') {
    firstMessage = firstPortMessage(first);
    lastMessage = lastPortMessage(last, first);
  } else if (kind === 'icmp') {
    const type = icmpNumber(first);
    const code = icmpNumber(last);
    if (type === undefined) firstMessage = TYPE_INVALID;
    if (code === undefined) lastMessage = CODE_INVALID;
    else if (type === -1 && code !== -1) lastMessage = CODE_FOR_ALL_TYPES;
  }
  if (firstMessage !== undefined) messages.first = firstMessage;
  if (lastMessage !== undefined) messages.last = lastMessage;
  return messages;
}

/** What is wrong with the fields of an edit of `rule`, field by field. */
export function fieldMessages(rule: EditableRule, fields: RuleFields): RuleFieldMessages {
  const messages = boundsMessages(boundsKind(rule.protocol), fields);
  if (fields.peer.trim() === '') messages.peer = CIDR_EMPTY;
  const description = descriptionMessage(fields.description, false);
  if (description !== undefined) messages.description = description;
  return messages;
}

function boundsOf(rule: EditableRule, { first, last }: RuleFields): Pick<RuleReplacement, 'fromPort' | 'toPort'> {
  const kind = boundsKind(rule.protocol);
  const read = kind === 'icmp' ? icmpNumber : portOf;
  const fromPort = kind === 'kept' ? rule.fromPort : read(first);
  const toPort = kind === 'kept' ? rule.toPort : read(kind === 'ports' && last === '' ? first : last);
  return { ...(fromPort === undefined ? {} : { fromPort }), ...(toPort === undefined ? {} : { toPort }) };
}

/**
 * The whole rule that fields without a message ask for, or `undefined` when it is the rule as it is. A description is
 * left out for a rule without one, and sent empty to clear one.
 */
export function replacementOf(rule: EditableRule, fields: RuleFields): RuleReplacement | undefined {
  const bounds = boundsOf(rule, fields);
  const peer = fields.peer.trim();
  const unchanged =
    bounds.fromPort === rule.fromPort &&
    bounds.toPort === rule.toPort &&
    peer === rule.peer.value &&
    fields.description === (rule.description ?? '');
  if (unchanged) return undefined;
  return {
    protocol: rule.protocol,
    ...bounds,
    peer: { kind: rule.peer.kind, value: peer },
    ...(fields.description === '' && rule.description === undefined ? {} : { description: fields.description }),
  };
}
