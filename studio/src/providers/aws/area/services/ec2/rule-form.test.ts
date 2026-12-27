import { describe, expect, it } from 'vitest';

import type { SecurityGroupRule } from './group-api';
import { CIDR_EMPTY, PORT_BELOW_FIRST, PORT_EMPTY, PORT_INVALID } from './group-form';
import {
  CODE_FOR_ALL_TYPES,
  CODE_INVALID,
  fieldMessages,
  fieldsOf,
  isEditable,
  replacementOf,
  sharesFields,
  TYPE_INVALID,
  type EditableRule,
  type RuleFields,
} from './rule-form';

const TCP: EditableRule = {
  id: 'sgr-1',
  egress: false,
  protocol: 'tcp',
  fromPort: 80,
  toPort: 90,
  peer: { kind: 'ipv4', value: '10.0.0.0/8' },
};
const ICMP: EditableRule = { ...TCP, protocol: 'icmp', fromPort: 3, toPort: 4 };

const messages = (rule: EditableRule, changes: Partial<RuleFields>) =>
  fieldMessages(rule, { ...fieldsOf(rule), ...changes });
const replacement = (rule: EditableRule, changes: Partial<RuleFields>) =>
  replacementOf(rule, { ...fieldsOf(rule), ...changes });

function without(rule: SecurityGroupRule, ...names: (keyof SecurityGroupRule)[]): SecurityGroupRule {
  return Object.fromEntries(
    Object.entries(rule).filter(([name]) => !names.includes(name as keyof SecurityGroupRule)),
  ) as unknown as SecurityGroupRule;
}

describe('what a rule must hold to be edited', () => {
  it('an ID, a direction, a protocol, one peer', () => {
    expect(isEditable(TCP)).toBe(true);
    expect(isEditable({ ...TCP, id: '' })).toBe(false);
    expect(isEditable({ ...TCP, protocol: '' })).toBe(false);
    expect(isEditable(without(TCP, 'egress'))).toBe(false);
    expect(isEditable(without(TCP, 'peer'))).toBe(false);
  });

  it.each(['tcp', 'udp', 'icmp'])('%s: both numbers, zeroes included', (protocol) => {
    expect(isEditable({ ...TCP, protocol, fromPort: 0, toPort: 0 })).toBe(true);
    expect(isEditable({ ...without(TCP, 'fromPort'), protocol })).toBe(false);
    expect(isEditable({ ...without(TCP, 'toPort'), protocol })).toBe(false);
  });

  it.each(['-1', '50', 'icmpv6'])('%s: no numbers needed', (protocol) => {
    expect(isEditable({ ...without(TCP, 'fromPort', 'toPort'), protocol })).toBe(true);
  });
});

describe('whether a draft still applies to the rule as read again', () => {
  it('other ports, source and description → yes', () => {
    const read = { ...TCP, fromPort: 1, toPort: 2, peer: { ...TCP.peer, value: '10.9.0.0/16' }, description: 'new' };
    expect(sharesFields(TCP, read)).toBe(true);
  });

  it.each([
    ['protocol', { ...TCP, protocol: 'icmp' }],
    ['direction', { ...TCP, egress: !TCP.egress }],
    ['kind of source', { ...TCP, peer: { kind: 'prefix-list' as const, value: 'pl-1' } }],
  ])('another %s → no', (_, read) => {
    expect(sharesFields(TCP, read)).toBe(false);
  });

  it('a reading that lacks details → no only for a change among those it has', () => {
    expect(sharesFields(TCP, without({ ...TCP, protocol: '' }, 'egress', 'peer'))).toBe(true);
    expect(sharesFields(TCP, without({ ...TCP, protocol: 'icmp' }, 'peer', 'fromPort'))).toBe(false);
  });
});

describe('ports', () => {
  it.each([
    [{ first: '' }, { first: PORT_EMPTY }],
    [{ first: '80.5' }, { first: PORT_INVALID }],
    [{ first: 'http' }, { first: PORT_INVALID }],
    [{ first: '-1' }, { first: PORT_INVALID }],
    [{ last: '65536' }, { last: PORT_INVALID }],
    [{ last: '79' }, { last: PORT_BELOW_FIRST }],
    [{ first: '0', last: '65535' }, {}],
    [{ last: '' }, {}],
  ])('%o → %o', (changes, found) => {
    expect(messages(TCP, changes)).toEqual(found);
  });

  it('a cleared last port is the first', () => {
    expect(replacement(TCP, { last: '' })).toMatchObject({ fromPort: 80, toPort: 80 });
    expect(replacement({ ...TCP, toPort: 80 }, { last: '' })).toBeUndefined();
  });
});

describe('an ICMP type and code', () => {
  it.each([
    [{ first: '' }, { first: TYPE_INVALID }],
    [{ last: '' }, { last: CODE_INVALID }],
    [{ first: '1.5' }, { first: TYPE_INVALID }],
    [{ first: '256' }, { first: TYPE_INVALID }],
    [{ last: '-2' }, { last: CODE_INVALID }],
    [{ first: '-1', last: '0' }, { last: CODE_FOR_ALL_TYPES }],
  ])('%o → %o', (changes, found) => {
    expect(messages(ICMP, changes)).toEqual(found);
  });

  it.each([
    [-1, -1],
    [8, 0],
    [8, -1],
    [255, 255],
  ])('%i and %i are sent as entered', (type, code) => {
    const changes = { first: String(type), last: String(code) };
    expect(messages(ICMP, changes)).toEqual({});
    expect(replacement(ICMP, changes)).toMatchObject({ protocol: 'icmp', fromPort: type, toPort: code });
  });
});

describe('the whole replacement', () => {
  it('nothing for fields as they are, or changed and put back', () => {
    expect(replacement(TCP, {})).toBeUndefined();
    expect(replacement(TCP, { first: '080', peer: ' 10.0.0.0/8 ' })).toBeUndefined();
  });

  it('an absent description stays out; one is added, kept, and cleared with an empty text', () => {
    const described = { ...TCP, description: 'api' };
    expect(replacement(TCP, { first: '81' })).toEqual({
      protocol: 'tcp',
      fromPort: 81,
      toPort: 90,
      peer: TCP.peer,
    });
    expect(replacement(TCP, { description: 'new' })?.description).toBe('new');
    expect(replacement(described, { first: '81' })?.description).toBe('api');
    expect(replacement(described, { description: '' })?.description).toBe('');
    expect(replacement({ ...TCP, description: '' }, { first: '81' })?.description).toBe('');
  });

  it('other protocols keep their bounds, or their absence', () => {
    const all = { ...TCP, protocol: '-1', fromPort: -1, toPort: -1 };
    expect(replacement(all, { description: 'x' })).toMatchObject({ protocol: '-1', fromPort: -1, toPort: -1 });
    const esp = { ...without(TCP, 'fromPort', 'toPort'), protocol: '50' } as EditableRule;
    expect(messages(esp, {})).toEqual({});
    expect(replacement(esp, { description: 'x' })).toEqual({ protocol: '50', peer: TCP.peer, description: 'x' });
  });

  it('a peer is needed, and keeps its kind', () => {
    expect(messages(TCP, { peer: ' ' })).toEqual({ peer: CIDR_EMPTY });
    expect(replacement(TCP, { peer: ' 10.2.3.4/16 ' })?.peer).toEqual({ kind: 'ipv4', value: '10.2.3.4/16' });
  });
});
