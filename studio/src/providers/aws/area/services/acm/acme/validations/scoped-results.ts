import { useEffectEvent, useLayoutEffect, useRef, type ReactNode } from 'react';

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
 * Shows a result handed to the list while the list stays on that result's endpoint. The area keeps a result through
 * a change of the query, and one a page shows through a change of target, so it is removed here before another
 * endpoint or target is painted, and it does not come back with its endpoint.
 */
export function useScopedReceipt(kind: ScopedKind, endpointArn: string): void {
  const flash = usePageFlash();
  const note = useHandOverNote();
  const retire = useRef<() => void>(undefined);

  const receive = useEffectEvent(() => {
    const receipt = receiptOf(kind, note?.operation, note?.arn);
    if (receipt === undefined) return;
    // Showing the result in place of the one handed over gives the means to remove it, and uses up its note.
    flash.show(receipt, (remove) => {
      if (note?.endpointArn === endpointArn) retire.current = remove;
      else remove();
    });
  });
  useLayoutEffect(() => {
    receive();
  }, [note]);

  useLayoutEffect(
    () => () => {
      retire.current?.();
      retire.current = undefined;
    },
    [endpointArn],
  );
}
