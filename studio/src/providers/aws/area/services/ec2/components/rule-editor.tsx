import Alert from '@cloudscape-design/components/alert';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import FormField from '@cloudscape-design/components/form-field';
import Input from '@cloudscape-design/components/input';
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';
import Link from '@cloudscape-design/components/link';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useId, useLayoutEffect, useRef, useState, type FormEvent } from 'react';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import { AreaModal } from '../../../components/area-modal';
import { DialogRefusal } from '../../../components/dialog-refusal';
import type { AreaConnection } from '../../../components/emulator-line';
import { readFailureState } from '../../../components/failure-states';
import type { FlashItem } from '../../../components/page-flash';
import { useFollow } from '../../../components/use-follow';
import { ValueText } from '../../../components/value-text';
import { groupChoices } from '../choices-queries';
import { GROUP_OPERATIONS, type RuleReplacement, type SecurityGroup, type StoredRulePeer } from '../group-api';
import { FIRST_PORT_RULE, RULE_DESCRIPTION_RULE } from '../group-form';
import { directionText, protocolText } from '../group-format';
import { prefixListChoices } from '../rule-choices';
import {
  boundsKind,
  EDIT_LAST_PORT_RULE,
  fieldMessages,
  fieldsOf,
  ICMP_RULE,
  MISSING_DETAILS,
  replacementOf,
  type EditableRule,
  type RuleFields,
} from '../rule-form';
import { unavailableRead } from './ec2-read-unavailable';
import { openedList, RulePeerSelect } from './rule-peer-select';

// "Edit rule" of S6 (issue 868, requirement R3): one rule of the group, replaced in place. It holds only what the
// developer changed, over the rule as last read, so a reading made while it is open keeps both.

export const EDIT_RULE_TITLE = 'Edit rule';

const SAVING = 'Saving changes';
const MISSING_RULE = 'This rule is no longer among the rules shown for the group, so changes to it cannot be saved.';
const CHANGED_EARLIER = 'This rule changed after you started this edit';
const DRAFT_LOST =
  'This form still shows your original draft, which can no longer be saved. Cancel discards the draft. Then edit the rule again to start from its current values.';
const OUTDATED = `${CHANGED_EARLIER}. ${DRAFT_LOST}`;

const PEER_KINDS: Record<StoredRulePeer['kind'], string> = {
  ipv4: 'IPv4 CIDR',
  ipv6: 'IPv6 CIDR',
  group: 'Security group',
  'prefix-list': 'Prefix list',
};

/** Why the page's latest reading gives no rule to edit. */
export type RuleBlock =
  | { kind: 'failed'; thing: 'security group' | 'rules'; failure: RequestFailure }
  | { kind: 'reading' }
  /** The rules were read, and this one is not among them. */
  | { kind: 'missing' }
  /** The rule was read without something an edit needs. */
  | { kind: 'incomplete' }
  /** The rule was once read with another direction, protocol or kind of source. `now` may have the first ones again. */
  | { kind: 'changed'; now: EditableRule };

const BLOCK_WORDS = { missing: MISSING_RULE, incomplete: MISSING_DETAILS };

export interface RuleEditorProps {
  group: Pick<SecurityGroup, 'id' | 'vpcId'>;
  /** The rule as last read with everything an edit needs, and with the fields the edit started with. */
  rule: EditableRule;
  /** Nothing can be saved while the rule is not as last read. */
  block: RuleBlock | undefined;
  /** The draft can never be saved: a reading made since it was started gave the rule fields of another meaning. */
  outdated: boolean;
  /** Reads the group and its rules again. */
  onRetry: () => void;
  connection: AreaConnection;
  pending: boolean;
  refusal: FlashItem | undefined;
  onSave: (replacement: RuleReplacement) => void;
  onCancel: () => void;
}

const sideOf = ({ egress }: EditableRule) => (egress ? 'Destination' : 'Source');

/** What an edit cannot change and the rule now has otherwise, and what becomes of the draft. */
function ChangedAlert({ rule, now }: { rule: EditableRule; now: EditableRule }) {
  const facts = [
    { label: 'Direction', was: directionText(rule), is: directionText(now) },
    { label: 'Protocol', was: protocolText(rule.protocol), is: protocolText(now.protocol) },
    { label: `${sideOf(now)} type`, was: PEER_KINDS[rule.peer.kind], is: PEER_KINDS[now.peer.kind] },
  ].filter(({ was, is }) => was !== is);
  const changedBack = facts.length === 0;
  return (
    <Alert
      type="warning"
      statusIconAriaLabel="Warning"
      header={changedBack ? CHANGED_EARLIER : 'This rule has changed since you started this edit'}
    >
      {changedBack && (
        <div>Its direction, protocol and {sideOf(now).toLowerCase()} type are now the same as when you started.</div>
      )}
      {facts.map(({ label, was, is }) => (
        <div key={label}>
          {label} is now {is}. It was {was}.
        </div>
      ))}
      <div>{DRAFT_LOST}</div>
    </Alert>
  );
}

function BlockAlert({
  rule,
  block,
  outdated,
  connection,
  onRetry,
}: {
  rule: EditableRule;
  block: RuleBlock;
  outdated: boolean;
  connection: AreaConnection;
  onRetry: () => void;
}) {
  if (block.kind === 'reading') {
    return (
      <Alert type="info" statusIconAriaLabel="Info">
        Reading the rule again. {outdated ? OUTDATED : 'Changes can be saved once it has been read.'}
      </Alert>
    );
  }
  if (block.kind === 'failed') {
    const state = readFailureState(block.failure, connection, block.thing);
    return (
      <Alert
        type="warning"
        statusIconAriaLabel="Warning"
        header={state.first}
        action={unavailableRead(block.failure) === undefined && <Button onClick={onRetry}>Retry</Button>}
      >
        {state.detail !== undefined && <div>{state.detail}</div>}
        <div>{outdated ? OUTDATED : `Changes can be saved once the ${block.thing} can be read.`}</div>
      </Alert>
    );
  }
  if (block.kind === 'changed') return <ChangedAlert rule={rule} now={block.now} />;
  return (
    <Alert type="warning" statusIconAriaLabel="Warning">
      {BLOCK_WORDS[block.kind]}
    </Alert>
  );
}

export function RuleEditor({
  group,
  rule,
  block,
  outdated,
  onRetry,
  connection,
  pending,
  refusal,
  onSave,
  onCancel,
}: RuleEditorProps) {
  const formId = useId();
  const handleFollow = useFollow();
  const [changes, setChanges] = useState<Partial<RuleFields>>({});
  const fields = { ...fieldsOf(rule), ...changes };
  const messages = fieldMessages(rule, fields);
  const replacement = Object.keys(messages).length > 0 ? undefined : replacementOf(rule, fields);
  const down = connection.result !== undefined && connection.result.kind !== 'connected';

  // Focus whose control went away or was disabled goes to the title, always there and with nothing to press by
  // mistake: from the page's body Esc would not reach the dialog. After the fields' own effects, which come first. An
  // opened list takes back the focus it loses, and would stay open behind the title.
  const title = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    if (openedList(title.current?.closest('[role="dialog"]')) !== undefined) return;
    const active = document.activeElement;
    if (active === null || active === document.body || active.matches('[role="dialog"] :disabled')) {
      title.current?.focus();
    }
  });

  const canSave =
    replacement !== undefined && block === undefined && !outdated && !down && connection.engineOrigin !== undefined;

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (canSave && !pending) onSave(replacement);
  };
  const handleCancel = () => {
    if (!pending) onCancel();
  };

  const side = rule.egress ? 'destination' : 'source';
  const sideLabel = sideOf(rule);
  const { kind } = rule.peer;
  const bounds = boundsKind(rule.protocol);

  const input = (name: keyof RuleFields, numeric = false) => (
    <Input
      value={fields[name]}
      // Not disabled: Enter saves from here, and focus stays while it does.
      readOnly={pending}
      invalid={messages[name] !== undefined}
      autoComplete={false}
      spellcheck={name === 'description'}
      {...(numeric ? { inputMode: 'numeric' as const } : {})}
      onChange={({ detail }) => setChanges((current) => ({ ...current, [name]: detail.value }))}
    />
  );
  const choice = {
    connection,
    current: rule.peer.value,
    value: fields.peer,
    held: pending ? SAVING : undefined,
    onChange: (peer: string) => setChanges((current) => ({ ...current, peer })),
  };

  return (
    <AreaModal
      visible
      header={
        <span ref={title} tabIndex={-1}>
          {EDIT_RULE_TITLE}
        </span>
      }
      closeAriaLabel="Close"
      onDismiss={handleCancel}
      footer={
        <Box float="right">
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" disabled={pending} onClick={handleCancel}>
              Cancel
            </Button>
            <Button
              variant="primary"
              form={formId}
              loading={pending}
              loadingText={SAVING}
              // While it saves, `loading` alone keeps it from being pressed, and keeps focus on it.
              disabled={!canSave && !pending}
            >
              Save changes
            </Button>
          </SpaceBetween>
        </Box>
      }
    >
      <form id={formId} noValidate onSubmit={handleSubmit}>
        <SpaceBetween size="m">
          {refusal !== undefined && (
            <DialogRefusal occurrence={refusal}>
              <Alert type="error" header={refusal.header} statusIconAriaLabel="Error">
                {refusal.content}
              </Alert>
            </DialogRefusal>
          )}
          {/* Always there, so what appears in it is announced. */}
          <div aria-live="polite">
            {down && (
              <Alert
                type="warning"
                statusIconAriaLabel="Warning"
                header={
                  readFailureState(
                    { kind: 'engine-did-not-answer', operation: GROUP_OPERATIONS.modifySecurityGroupRules },
                    connection,
                    'rule',
                  ).first
                }
              >
                {outdated ? OUTDATED : 'Connect to the emulator to save changes.'}{' '}
                <Link href="/" onFollow={handleFollow}>
                  Connection status
                </Link>
              </Alert>
            )}
            {block !== undefined && !down && (
              <BlockAlert rule={rule} block={block} outdated={outdated} connection={connection} onRetry={onRetry} />
            )}
          </div>
          <KeyValuePairs
            columns={2}
            minColumnWidth={220}
            ariaLabel="Rule"
            items={[
              { label: 'Group ID', value: <ValueText kind="name" value={group.id} /> },
              { label: 'Rule ID', value: <ValueText kind="name" value={rule.id} /> },
              { label: 'Direction', value: <ValueText kind="fixed" value={directionText(rule)} /> },
              { label: 'Protocol', value: <ValueText kind="fixed" value={protocolText(rule.protocol)} /> },
              { label: `${sideLabel} type`, value: <ValueText kind="fixed" value={PEER_KINDS[kind]} /> },
            ]}
          />
          {bounds === 'ports' && (
            <SpaceBetween size="m">
              <FormField label="First port" constraintText={FIRST_PORT_RULE} errorText={messages.first}>
                {input('first', true)}
              </FormField>
              <FormField label="Last port" constraintText={EDIT_LAST_PORT_RULE} errorText={messages.last}>
                {input('last', true)}
              </FormField>
            </SpaceBetween>
          )}
          {bounds === 'icmp' && (
            <SpaceBetween size="m">
              {/* No numeric keyboard: a phone's may have no minus sign. */}
              <FormField label="Type" constraintText={ICMP_RULE} errorText={messages.first}>
                {input('first')}
              </FormField>
              <FormField label="Code" constraintText={ICMP_RULE} errorText={messages.last}>
                {input('last')}
              </FormField>
            </SpaceBetween>
          )}
          <FormField
            label={kind === 'ipv4' || kind === 'ipv6' ? PEER_KINDS[kind] : sideLabel}
            description={`You can change the ${side} within its current type.`}
            errorText={messages.peer}
          >
            {kind === 'group' ? (
              <RulePeerSelect
                {...choice}
                source={groupChoices(connection.engineOrigin, group.vpcId)}
                things="security groups"
                placeholder="Choose a security group"
                none="No matching security groups"
              />
            ) : kind === 'prefix-list' ? (
              <RulePeerSelect
                {...choice}
                source={prefixListChoices(connection.engineOrigin)}
                things="prefix lists"
                placeholder="Choose a prefix list"
                none="No prefix lists"
              />
            ) : (
              input('peer')
            )}
          </FormField>
          <FormField
            label="Description - optional"
            constraintText={RULE_DESCRIPTION_RULE}
            errorText={messages.description}
          >
            {input('description')}
          </FormField>
        </SpaceBetween>
      </form>
    </AreaModal>
  );
}
