import { useQueryClient } from '@tanstack/react-query';
import { createElement, useRef, useState } from 'react';

import type { RequestFailure } from '../../../../../lib/aws/request';
import { actionFailureItem } from '../../components/failure-states';
import { usePageFlash, type FlashItem } from '../../components/page-flash';
import { failureOf } from '../../components/use-token-listing';
import type { Tag } from '../../lib/ec2-client';
import { ResourceTagResult } from './components/resource-tag-result';
import { deleteResourceTag, putResourceTag, TAG_OPERATIONS } from './resource-tag-api';

/** The resource whose tags change, as it was when the action opened. Its ID alone is sent. */
export interface TagTarget {
  id: string;
  name?: string | undefined;
}

export type TagAction = { target: TagTarget } & ({ kind: 'add' } | { kind: 'edit' | 'delete'; tag: Tag });

export type TagChange = { kind: 'put'; tag: Tag } | { kind: 'delete'; key: string };

/** The emulator's codes for a resource it no longer holds. */
const GONE: ReadonlySet<string> = new Set(['InvalidGroup.NotFound', 'InvalidKeyPair.NotFound']);

export type ResourceTagWrites = ReturnType<typeof useResourceTagWrites>;

/**
 * The tag actions of a page, one at a time and for as long as the page is open, so what is typed and a request in
 * flight outlast a new reading of the resource. The result is said in the area's flash, a refusal in the open dialog
 * too. Once a change succeeds, or finds the resource gone, the reads under `readKey` are made again. A page that shows
 * another resource in place of the action's ends it with `abandon`, and nothing of it is said or read after that.
 */
export function useResourceTagWrites(
  endpoint: string | undefined,
  readKey: readonly unknown[],
  pageSignal: () => AbortSignal,
) {
  const client = useQueryClient();
  const flash = usePageFlash();
  /** What ends the request in flight, while there is one. */
  const active = useRef<AbortController>(undefined);
  const [action, setAction] = useState<TagAction>();
  const [done, setDone] = useState<TagAction>();
  const [pending, setPending] = useState(false);
  const [refusal, setRefusal] = useState<FlashItem>();
  const [unsupported, setUnsupported] = useState<ReadonlySet<string>>(new Set());

  const readAgain = async (signal: AbortSignal) => {
    // A read sent before the change would otherwise be shared with the invalidation.
    await client.cancelQueries({ queryKey: readKey });
    if (!signal.aborted) void client.invalidateQueries({ queryKey: readKey });
  };

  const submit = async (change: TagChange) => {
    if (action === undefined || active.current !== undefined || endpoint === undefined) return;
    const { id } = action.target;
    const key = change.kind === 'put' ? change.tag.key : change.key;
    const submission = new AbortController();
    const { signal } = submission;
    pageSignal().addEventListener('abort', () => submission.abort(), { signal });
    active.current = submission;
    setPending(true);
    setRefusal(undefined);
    let failure: RequestFailure | undefined;
    try {
      if (change.kind === 'put') await putResourceTag(endpoint, id, change.tag, signal);
      else await deleteResourceTag(endpoint, id, key, signal);
    } catch (error) {
      failure = failureOf(error, TAG_OPERATIONS[change.kind]);
    }
    // The page was left, or shows another resource.
    if (signal.aborted) return;
    active.current = undefined;
    setPending(false);

    if (failure === undefined) {
      const content = createElement(ResourceTagResult, { kind: change.kind, tagKey: key, id });
      flash.show([{ type: 'success', content }]);
      setDone(action);
      setAction(undefined);
      await readAgain(signal);
      return;
    }

    const item = actionFailureItem(failure, `${change.kind === 'put' ? 'Saving' : 'Deleting'} tag ${key}`, endpoint);
    const gone = failure.kind === 'other' && GONE.has(failure.code);
    if (failure.kind === 'not-implemented') {
      const { operation } = failure;
      setUnsupported((current) => new Set([...current, operation]));
    }
    if (gone || failure.kind === 'not-implemented') {
      flash.show([item]);
      setAction(undefined);
      if (gone) await readAgain(signal);
      return;
    }
    setRefusal(item);
    flash.show([{ ...item, announcedInDialog: true }]);
  };

  return {
    /** The open action, if any. */
    action,
    /** The action whose change last succeeded, if any. */
    done,
    pending,
    refusal,
    /** Why the operation of `kind` cannot be asked for: the emulator answered it with 501. */
    unavailable: (kind: TagChange['kind']) =>
      unsupported.has(TAG_OPERATIONS[kind]) ? `Not implemented by the emulator (${TAG_OPERATIONS[kind]}).` : undefined,
    submit,
    open: (next: TagAction) => {
      if (active.current !== undefined) return;
      setRefusal(undefined);
      setAction(next);
    },
    close: () => {
      if (active.current === undefined) setAction(undefined);
    },
    /** Ends the action, its request included: its resource is no longer the one shown. */
    abandon: () => {
      active.current?.abort();
      active.current = undefined;
      setPending(false);
      setRefusal(undefined);
      setAction(undefined);
    },
    /** Lets the operations be asked for again, once a lost connection is back. */
    clearUnsupported: () => setUnsupported(new Set()),
  };
}
