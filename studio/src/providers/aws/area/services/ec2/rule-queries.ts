import { useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';

import type { RequestFailure } from '../../../../../lib/aws/request';
import { actionFailureItem } from '../../components/failure-states';
import { usePageFlash, type FlashItem } from '../../components/page-flash';
import { failureOf } from '../../components/use-token-listing';
import { GROUP_OPERATIONS, modifySecurityGroupRule, type RuleReplacement } from './group-api';
import { EC2_KEYS } from './queries';

/** The emulator's code for a rule the group no longer holds. */
const RULE_NOT_FOUND = 'InvalidSecurityGroupRuleId.NotFound';

/**
 * "Edit rule" of the group `groupId`, one save at a time, for as long as its page is open. The result is said in the
 * area's flash; a refusal the developer can act on is kept for the open editor too. Once a save succeeds, or finds the
 * rule gone, the group and its rules are read again. `onDone` runs when the editor has nothing more to do.
 */
export function useRuleEdit(
  endpoint: string | undefined,
  groupId: string,
  pageSignal: () => AbortSignal,
  onDone: () => void,
) {
  const client = useQueryClient();
  const flash = usePageFlash();
  const active = useRef(false);
  const [pending, setPending] = useState(false);
  const [refusal, setRefusal] = useState<FlashItem>();
  const [unsupported, setUnsupported] = useState<RequestFailure>();

  const readAgain = async (signal: AbortSignal) => {
    const keys = [{ queryKey: EC2_KEYS.securityGroup(groupId) }, { queryKey: EC2_KEYS.rules(groupId) }];
    // A read sent before the save would otherwise be shared with the invalidation.
    await Promise.all(keys.map((key) => client.cancelQueries(key)));
    if (signal.aborted) return;
    for (const key of keys) void client.invalidateQueries(key);
  };

  const submit = async (ruleId: string, replacement: RuleReplacement) => {
    if (active.current || endpoint === undefined) return;
    const signal = pageSignal();
    active.current = true;
    setPending(true);
    setRefusal(undefined);
    let failure: RequestFailure | undefined;
    try {
      await modifySecurityGroupRule(endpoint, groupId, ruleId, replacement, signal);
    } catch (error) {
      failure = failureOf(error, GROUP_OPERATIONS.modifySecurityGroupRules);
    }
    active.current = false;
    // The page was left, or another target took its place.
    if (signal.aborted) return;
    setPending(false);

    if (failure === undefined) {
      flash.show([{ type: 'success', content: `Rule ${ruleId} updated.` }]);
      onDone();
      await readAgain(signal);
      return;
    }
    const item = actionFailureItem(failure, `Updating rule ${ruleId}`, endpoint);
    const gone = failure.kind === 'other' && failure.code === RULE_NOT_FOUND;
    if (failure.kind === 'not-implemented') setUnsupported(failure);
    if (gone || failure.kind === 'not-implemented') {
      flash.show([item]);
      onDone();
      if (gone) await readAgain(signal);
      return;
    }
    setRefusal(item);
    flash.show([{ ...item, announcedInDialog: true }]);
  };

  return {
    pending,
    refusal,
    /** The 501 that made the operation unavailable. */
    unsupported,
    submit,
    clearRefusal: () => setRefusal(undefined),
    /** Lets the operation be asked for again, once a lost connection is back. */
    clearUnsupported: () => setUnsupported(undefined),
  };
}
