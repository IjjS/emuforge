import { useEffectEvent, useLayoutEffect, type ReactNode } from 'react';

import { useHandOverNote, usePageFlash, type FlashResult } from '../../../../components/page-flash';
import { withParentEndpoint } from '../shared/parent-endpoint';

/** A kind of child of an ACME endpoint, whose results are shown on its list for the endpoint they belong to. */
export interface ScopedKind {
  listPath: string;
  /** What the list says of the resource of this ARN, by the operation that made or deleted it. */
  receipts: Readonly<Record<string, (arn: string) => ReactNode>>;
}

export interface ScopedResult {
  /** The endpoint the operation was submitted for, or `''` when it is not known. */
  endpointArn: string;
  operation: string;
  /** The returned or deleted resource. */
  arn: string;
}

/** `path` for the children of `endpointArn`, or for no chosen endpoint when that is `''`. */
export function scopedPath(path: string, endpointArn: string): string {
  return endpointArn === '' ? path : withParentEndpoint(path, endpointArn);
}

function receiptOf({ receipts }: ScopedKind, operation: unknown, arn: unknown): FlashResult | undefined {
  if (typeof operation !== 'string' || typeof arn !== 'string') return undefined;
  const receipt = receipts[operation];
  return receipt && [{ type: 'success', content: receipt(arn) }];
}

/** Leads to the list of the endpoint a result belongs to, which shows it with `useScopedReceipt`. */
export function useScopedHandOver(kind: ScopedKind): (result: ScopedResult) => void {
  const flash = usePageFlash();
  return ({ endpointArn, operation, arn }) => {
    const receipt = receiptOf(kind, operation, arn);
    if (receipt === undefined) return;
    flash.handOver(scopedPath(kind.listPath, endpointArn), receipt, { endpointArn, operation, arn });
  };
}

/**
 * Keeps a result handed to the list only while the list stays on that result's endpoint. The area drops it with a
 * change of path or target and keeps it through a change of the query, so it is removed here before another endpoint
 * is painted, and it does not come back with its own. The result is left as it was handed over: showing it again
 * would put a second one beside it while the first is animated away.
 */
export function useScopedReceipt(kind: ScopedKind, endpointArn: string): void {
  const flash = usePageFlash();
  const note = useHandOverNote();
  const receipt = receiptOf(kind, note?.operation, note?.arn);
  const stray = receipt !== undefined && note?.endpointArn !== endpointArn;
  const removeStray = useEffectEvent(() => {
    // Only a page's own result can be removed: this one takes the place of the one handed over and goes at once.
    if (receipt !== undefined) flash.show(receipt, (remove) => remove());
  });
  useLayoutEffect(() => {
    if (stray) removeStray();
  }, [stray]);
}
