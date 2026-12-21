import type { DescribeRuleResponse, Target } from '@aws-sdk/client-eventbridge';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import ContentLayout from '@cloudscape-design/components/content-layout';
import Header from '@cloudscape-design/components/header';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';

import { actionFailureItem, readFailureState, ReadFailure, useAnnouncer } from '../../../components/failure-states';
import { useHandOverNote, usePageFlash } from '../../../components/page-flash';
import { useShowsResources } from '../../../components/page-resources';
import { useFollow } from '../../../components/use-follow';
import { failureOf, usePageSignal } from '../../../components/use-token-listing';
import { ValueText } from '../../../components/value-text';
import type { ScreenPageProps } from '../../../screens';
import type { TagWriteOperation } from '../bus-settings-api';
import { AddTargetDialog } from '../components/add-target-dialog';
import { DeleteRuleDialog } from '../components/delete-rule-dialog';
import { EditTargetDialog } from '../components/edit-target-dialog';
import { ManageTagsDialog } from '../components/manage-tags-dialog';
import { PatternTester } from '../components/pattern-tester';
import { RemoveTargetDialog } from '../components/remove-target-dialog';
import { RuleDetails } from '../components/rule-details';
import { TagsTable } from '../components/tags-table';
import { TargetAccessDialog, type TargetAccessVerdict } from '../components/target-access-dialog';
import { TargetsTable } from '../components/targets-table';
import { busFromParams, editRulePath, ruleFromParams, rulesPath, RULES_PATH } from '../format';
import { useResourceTags, useRule, useRuleTargets } from '../queries';
import { RULE_CHANGE_OPERATIONS, setRuleEnabled } from '../rule-change-api';
import type { SavedTargetAccess } from '../target-access-api';
import { PUT_TARGETS } from '../target-api';
import { MAX_TARGETS, TARGET_LIMIT_TEXT } from '../target-form';

type RuleDialog =
  | { kind: 'add' }
  | { kind: 'edit'; target: Target }
  | { kind: 'remove'; id: string }
  | { kind: 'access'; target: SavedTargetAccess; changed?: boolean }
  | { kind: 'delete'; rule: DescribeRuleResponse; targets: Target[] }
  | { kind: 'tags'; arn: string; initial: Record<string, string> };

const COMPACT_VIEWPORT = '(max-width: 688px)';

function subscribeToCompactViewport(onChange: () => void) {
  const query = window.matchMedia?.(COMPACT_VIEWPORT);
  query?.addEventListener('change', onChange);
  return () => query?.removeEventListener('change', onChange);
}

function isCompactViewport() {
  return window.matchMedia?.(COMPACT_VIEWPORT).matches ?? false;
}

function accessKey(endpoint: string | undefined, { bus, ruleName, ruleArn, targetId, targetArn }: SavedTargetAccess) {
  return JSON.stringify([endpoint, bus, ruleName, ruleArn, targetId, targetArn]);
}

function unavailableReason(operation: string) {
  return `Not implemented by the emulator (${operation}).`;
}

function AccessConfirmation({ targetId }: { targetId: string }) {
  const message = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    // Cloudscape returns focus to the opener during unmount. The area flash positions itself for the sticky header.
    const frame = requestAnimationFrame(() => message.current?.focus({ preventScroll: true }));
    return () => cancelAnimationFrame(frame);
  }, [targetId]);

  return (
    <span ref={message} tabIndex={-1}>
      EventBridge access confirmed for <ValueText kind="name" value={targetId} />.
    </span>
  );
}

export function RulePage({ connection, params }: ScreenPageProps) {
  const bus = busFromParams(params);
  const name = ruleFromParams(params);
  return (
    <RuleView
      key={JSON.stringify([connection.engineOrigin, bus, name])}
      connection={connection}
      bus={bus}
      name={name}
    />
  );
}

function RuleView({ connection, bus, name }: { connection: ScreenPageProps['connection']; bus: string; name: string }) {
  useShowsResources('targets');
  const handleFollow = useFollow();
  const [announcement, announce] = useAnnouncer();
  const { engineOrigin } = connection;
  const compact = useSyncExternalStore(subscribeToCompactViewport, isCompactViewport);
  const flash = usePageFlash();
  const note = useHandOverNote();
  const pageSignal = usePageSignal();
  const [dialog, setDialog] = useState<RuleDialog>();
  const [accessResults, setAccessResults] = useState<ReadonlyMap<string, TargetAccessVerdict>>(() => new Map());
  const [leaving, setLeaving] = useState(false);
  const [addBlockedByHandOver] = useState(
    () => note?.notImplemented === PUT_TARGETS && note.bus === bus && note.rule === name,
  );
  const [unavailable, setUnavailable] = useState<ReadonlySet<string>>(() => new Set());
  const [unavailableTagWrite, setUnavailableTagWrite] = useState<TagWriteOperation>();
  const [switchPending, setSwitchPending] = useState(false);
  const switchBusy = useRef(false);

  const read = useRule(engineOrigin, bus, name, !leaving);
  const currentRule = read.value?.kind === 'found' ? read.value.rule : undefined;
  const [lastRule, setLastRule] = useState<DescribeRuleResponse>();
  if (currentRule !== undefined && currentRule !== lastRule) setLastRule(currentRule);
  const deleteDialog = dialog?.kind === 'delete' ? dialog : undefined;

  // Keep the dialog and the rule it names mounted through any outstanding read and the hand-over.
  const rule = deleteDialog?.rule ?? currentRule ?? (read.loading ? lastRule : undefined);
  const targets = useRuleTargets(engineOrigin, bus, name, rule !== undefined && !leaving);
  const arn = rule?.Arn;
  const tags = useResourceTags(engineOrigin, arn ?? '', Boolean(arn) && !leaving);
  if (deleteDialog && targets.value !== undefined && targets.value !== deleteDialog.targets) {
    setDialog({ ...deleteDialog, targets: targets.value });
  }
  const shownTargets =
    deleteDialog && (targets.failure || leaving)
      ? { ...targets, value: deleteDialog.targets, failure: undefined, loading: false }
      : targets;
  const failure = read.failure && readFailureState(read.failure, connection, 'rule');
  const missing = read.value?.kind === 'not-found' ? read.value : undefined;
  const message = deleteDialog ? '' : (failure?.firstText ?? (missing ? 'Rule not found' : ''));
  const accessDialog = dialog?.kind === 'access' ? dialog : undefined;
  const accessTarget = accessDialog?.target;
  const matchingTarget =
    accessTarget &&
    targets.value?.some(({ Id, Arn }) => Id === accessTarget.targetId && Arn === accessTarget.targetArn);
  const accessChanged =
    accessTarget !== undefined &&
    ((read.value !== undefined && currentRule?.Arn !== accessTarget.ruleArn) ||
      (targets.value !== undefined && !matchingTarget));
  if (accessDialog && accessChanged && !accessDialog.changed) setDialog({ ...accessDialog, changed: true });

  const recordAccess = useCallback(
    (target: SavedTargetAccess, verdict: TargetAccessVerdict) => {
      const key = accessKey(engineOrigin, target);
      setAccessResults((current) => (current.get(key) === verdict ? current : new Map(current).set(key, verdict)));
    },
    [engineOrigin],
  );

  function observedTarget(ruleArn: string, targetId: string, targetArn: string): SavedTargetAccess {
    return { bus, ruleName: name, ruleArn, targetId, targetArn };
  }

  const currentRuleArn = currentRule?.Arn;
  if (
    accessResults.size > 0 &&
    read.value !== undefined &&
    (currentRuleArn === undefined || targets.value !== undefined)
  ) {
    const currentKeys = new Set(
      targets.value?.flatMap(({ Id, Arn }) =>
        currentRuleArn !== undefined && Id !== undefined && Arn !== undefined
          ? [accessKey(engineOrigin, observedTarget(currentRuleArn, Id, Arn))]
          : [],
      ),
    );
    const currentResults = new Map([...accessResults].filter(([key]) => currentKeys.has(key)));
    if (currentResults.size !== accessResults.size) setAccessResults(currentResults);
  }

  useEffect(() => {
    announce(message);
  }, [announce, message]);

  const markUnavailable = (operation: string) => setUnavailable((current) => new Set([...current, operation]));
  const dismiss = () => setDialog(undefined);
  const enabling = rule?.State === 'DISABLED';
  const switchOperation = enabling ? RULE_CHANGE_OPERATIONS.enable : RULE_CHANGE_OPERATIONS.disable;
  const switchUnavailable = unavailable.has(switchOperation);
  const targetLimitReached = (targets.value?.length ?? 0) >= MAX_TARGETS;
  const removeUnavailable = unavailable.has(RULE_CHANGE_OPERATIONS.removeTargets);
  const deleteUnavailable = unavailable.has(RULE_CHANGE_OPERATIONS.delete)
    ? RULE_CHANGE_OPERATIONS.delete
    : removeUnavailable && (deleteDialog?.targets.length ?? 0) > 0
      ? RULE_CHANGE_OPERATIONS.removeTargets
      : undefined;
  const anotherAction = dialog !== undefined || leaving || engineOrigin === undefined;
  const actionBlocked = anotherAction || switchPending;
  const targetActionDisabledReason = actionBlocked ? 'Another action is in progress.' : undefined;
  const canManageTags = !actionBlocked && Boolean(currentRule?.Arn) && tags.value !== undefined;

  async function handleSwitch() {
    if (
      engineOrigin === undefined ||
      currentRule === undefined ||
      switchBusy.current ||
      actionBlocked ||
      switchUnavailable
    )
      return;
    const signal = pageSignal();
    switchBusy.current = true;
    setSwitchPending(true);
    try {
      await setRuleEnabled(engineOrigin, bus, name, enabling, signal);
      if (signal.aborted) return;
      flash.show([
        {
          type: 'success',
          content: (
            <>
              Rule <ValueText kind="name" value={name} /> {enabling ? 'enabled' : 'disabled'}.
            </>
          ),
        },
      ]);
      read.refresh();
    } catch (error) {
      if (signal.aborted) return;
      const refusal = failureOf(error, switchOperation);
      if (refusal.kind === 'not-implemented') markUnavailable(switchOperation);
      const item = actionFailureItem(refusal, switchOperation, engineOrigin);
      flash.show([
        refusal.kind === 'engine-did-not-answer' || refusal.kind === 'emulator-did-not-answer'
          ? {
              ...item,
              content: (
                <>
                  {switchOperation} failed. {item.content}
                </>
              ),
            }
          : item,
      ]);
    } finally {
      switchBusy.current = false;
      if (!signal.aborted) setSwitchPending(false);
    }
  }

  return (
    <ContentLayout
      header={
        <Header
          variant="h1"
          actions={
            rule && (
              <SpaceBetween direction="horizontal" size="xs">
                <Button
                  disabled={anotherAction || switchUnavailable}
                  disabledReason={switchUnavailable ? unavailableReason(switchOperation) : undefined}
                  loading={switchPending || read.loading}
                  loadingText={read.loading ? 'Reading rule state' : enabling ? 'Enabling rule' : 'Disabling rule'}
                  onClick={() => void handleSwitch()}
                >
                  {enabling ? 'Enable' : 'Disable'}
                </Button>
                <Button
                  href={editRulePath(bus, name)}
                  onFollow={handleFollow}
                  disabled={actionBlocked || currentRule === undefined}
                >
                  Edit rule
                </Button>
                <Button
                  disabled={
                    (actionBlocked && dialog?.kind !== 'add') ||
                    targets.value === undefined ||
                    targetLimitReached ||
                    addBlockedByHandOver
                  }
                  disabledReason={
                    addBlockedByHandOver
                      ? unavailableReason(PUT_TARGETS)
                      : targetLimitReached
                        ? TARGET_LIMIT_TEXT
                        : undefined
                  }
                  onClick={() => setDialog({ kind: 'add' })}
                >
                  Add target
                </Button>
                <Button
                  disabled={actionBlocked || currentRule === undefined || targets.value === undefined}
                  onClick={() => {
                    if (currentRule && targets.value)
                      setDialog({ kind: 'delete', rule: currentRule, targets: targets.value });
                  }}
                >
                  Delete rule
                </Button>
              </SpaceBetween>
            )
          }
        >
          <ValueText kind="name" value={name} />
        </Header>
      }
    >
      {rule === undefined ? (
        <Container>
          {failure ? (
            <ReadFailure state={failure} onRetry={read.refresh} />
          ) : (
            <Box textAlign="center" color="inherit">
              {missing ? (
                <SpaceBetween size="xs">
                  <Box variant="strong">Rule not found</Box>
                  {missing.message && (
                    <Box variant="p">
                      <ValueText kind="text" value={missing.message} />
                    </Box>
                  )}
                  <Button href={RULES_PATH} onFollow={handleFollow}>
                    Go to Rules
                  </Button>
                </SpaceBetween>
              ) : (
                <StatusIndicator type="loading">Loading rule</StatusIndicator>
              )}
            </Box>
          )}
        </Container>
      ) : (
        <SpaceBetween size="l">
          <RuleDetails rule={rule} bus={bus} />
          <TargetsTable
            connection={connection}
            targets={shownTargets}
            compact={compact}
            removeDisabledReason={targetActionDisabledReason}
            onEdit={(id) => {
              const target = targets.value?.find(({ Id }) => Id === id);
              if (target) setDialog({ kind: 'edit', target });
            }}
            onRemove={(id) => setDialog({ kind: 'remove', id })}
            access={{
              ruleArn: arn,
              disabled: (actionBlocked && dialog?.kind !== 'access') || currentRule?.Arn === undefined,
              verdict: (id, targetArn) =>
                arn === undefined
                  ? undefined
                  : accessResults.get(accessKey(engineOrigin, observedTarget(arn, id, targetArn))),
              onCheck: (targetId, targetArn) => {
                if (actionBlocked || currentRule?.Arn === undefined) return;
                setDialog({
                  kind: 'access',
                  target: observedTarget(currentRule.Arn, targetId, targetArn),
                });
              },
            }}
          />
          <TagsTable
            connection={connection}
            tags={tags}
            things="rule tags"
            disabled={!canManageTags && dialog?.kind !== 'tags'}
            onManage={() => {
              if (canManageTags && arn && tags.value !== undefined) {
                setDialog({ kind: 'tags', arn, initial: tags.value });
              }
            }}
          />
          <PatternTester connection={connection} ruleArn={arn} pattern={rule.EventPattern ?? ''} ownPatternField />
        </SpaceBetween>
      )}
      {engineOrigin !== undefined && dialog?.kind === 'add' && (
        <AddTargetDialog
          connection={{ ...connection, engineOrigin }}
          bus={bus}
          name={name}
          operationUnavailable={unavailable.has(PUT_TARGETS)}
          onDismiss={dismiss}
          onUnavailable={() => markUnavailable(PUT_TARGETS)}
          onAdded={(id) => {
            dismiss();
            flash.show([
              {
                type: 'success',
                content: (
                  <>
                    Target <ValueText kind="name" value={id} /> added to <ValueText kind="name" value={name} />.
                  </>
                ),
              },
            ]);
            targets.refresh();
          }}
        />
      )}
      {engineOrigin !== undefined && dialog?.kind === 'edit' && (
        <EditTargetDialog
          connection={{ ...connection, engineOrigin }}
          bus={bus}
          rule={name}
          target={dialog.target}
          operationUnavailable={addBlockedByHandOver || unavailable.has(PUT_TARGETS)}
          onDismiss={dismiss}
          onUnavailable={() => markUnavailable(PUT_TARGETS)}
          onSaved={(id) => {
            flash.show([
              {
                type: 'success',
                content: (
                  <>
                    Target <ValueText kind="name" value={id} /> saved.
                  </>
                ),
              },
            ]);
            dismiss();
            targets.refresh();
          }}
        />
      )}
      {engineOrigin !== undefined && dialog?.kind === 'remove' && (
        <RemoveTargetDialog
          endpoint={engineOrigin}
          bus={bus}
          name={name}
          id={dialog.id}
          operationUnavailable={removeUnavailable}
          onDismiss={dismiss}
          onUnavailable={() => markUnavailable(RULE_CHANGE_OPERATIONS.removeTargets)}
          onRemoved={() => {
            flash.show([
              {
                type: 'success',
                content: (
                  <>
                    Target <ValueText kind="name" value={dialog.id} /> removed from{' '}
                    <ValueText kind="name" value={name} />.
                  </>
                ),
              },
            ]);
            dismiss();
            targets.refresh();
          }}
        />
      )}
      {engineOrigin !== undefined && accessDialog && (
        <TargetAccessDialog
          connection={{ ...connection, engineOrigin }}
          target={accessDialog.target}
          compact={compact}
          changed={accessDialog.changed || accessChanged}
          canGrant={currentRule?.Arn === accessDialog.target.ruleArn && matchingTarget === true}
          onResult={recordAccess}
          onDismiss={dismiss}
          onRefreshRule={() => {
            dismiss();
            read.refresh();
            targets.refresh();
          }}
          onConfirmed={() => {
            recordAccess(accessDialog.target, 'allowed');
            flash.show([{ type: 'success', content: <AccessConfirmation targetId={accessDialog.target.targetId} /> }]);
            dismiss();
            read.refresh();
            targets.refresh();
          }}
        />
      )}
      {engineOrigin !== undefined && deleteDialog && (
        <DeleteRuleDialog
          endpoint={engineOrigin}
          bus={bus}
          name={name}
          targetCount={deleteDialog.targets.length}
          unavailableOperation={deleteUnavailable}
          onDismiss={dismiss}
          onUnavailable={markUnavailable}
          onTargetsChanged={targets.refresh}
          onDeleted={() => {
            setLeaving(true);
            flash.handOver(rulesPath(bus), [
              {
                type: 'success',
                content: (
                  <>
                    Rule <ValueText kind="name" value={name} /> deleted.
                  </>
                ),
              },
            ]);
          }}
        />
      )}
      {engineOrigin !== undefined && dialog?.kind === 'tags' && (
        <ManageTagsDialog
          header={`Manage tags of ${name}`}
          things="rule tags"
          connection={connection}
          endpoint={engineOrigin}
          arn={dialog.arn}
          initialTags={dialog.initial}
          tags={tags}
          unavailable={unavailableTagWrite}
          onUnavailable={setUnavailableTagWrite}
          onDismiss={dismiss}
          onSaved={() => {
            flash.show([
              {
                type: 'success',
                content: (
                  <>
                    Tags of <ValueText kind="name" value={name} /> saved.
                  </>
                ),
              },
            ]);
            dismiss();
            tags.refresh();
          }}
        />
      )}
      {announcement}
    </ContentLayout>
  );
}
