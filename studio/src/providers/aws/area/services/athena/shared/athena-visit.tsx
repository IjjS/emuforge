import { useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router';

import { targetOf } from '../../../../../../lib/engine/engine-client';
import type { AreaConnection } from '../../../components/emulator-line';
import { usePageFlash, type FlashResult } from '../../../components/page-flash';
import { newPath, QUERY_EXECUTIONS_PATH } from '../paths';
import { AthenaPageContext, type AthenaPage, type QueryDraft } from './visit';

// The area keeps a result for as long as the path stays, a change of the query included, and matches a result handed
// over by its path alone. An Athena page is another page under another query, so this owner takes each result back when
// its visit ends, and hands results and drafts on by itself, by the whole address.

interface Handed {
  /** The whole address it is for. */
  to: string;
  result: FlashResult;
  draft?: QueryDraft;
}

/**
 * What waits for the visit that comes next, for as long as it takes to get there. A visit that ends without the next
 * one taking it drops it, so no later visit to that address finds it, nor one to another target.
 */
let pending: Handed | undefined;

const EDITOR_RESULT: FlashResult = [{ type: 'info', content: 'Query loaded into editor.' }];

interface HeldVisit {
  id: number;
  address: string;
  endpoint: string | undefined;
  target: string | undefined;
  /** Another number for another target. It stays the same when only the address changes. */
  targetVisit: number;
  handed: Handed | undefined;
}

type Place = Pick<HeldVisit, 'address' | 'endpoint' | 'target'>;

let visits = 0;

function openVisit(place: Place, targetVisit?: number): HeldVisit {
  visits += 1;
  return {
    ...place,
    id: visits,
    targetVisit: targetVisit ?? visits,
    handed: pending?.to === place.address ? pending : undefined,
  };
}

/** Whether one is not known yet, or both are the same. Learning a value is no change of it. */
const agree = (one: string | undefined, other: string | undefined) =>
  one === undefined || other === undefined || one === other;

/** The visit `place` belongs to: `held`, or another one. */
function visitAt(held: HeldVisit, place: Place): HeldVisit {
  const endpoint = place.endpoint ?? held.endpoint;
  const target = place.target ?? held.target;
  const here = { address: place.address, endpoint, target };
  if (!agree(held.endpoint, endpoint) || !agree(held.target, target)) return openVisit(here);
  if (held.address !== place.address) return openVisit(here, held.targetVisit);
  return held.endpoint === endpoint && held.target === target ? held : { ...held, endpoint, target };
}

interface AthenaVisitProps {
  connection: AreaConnection;
  children: ReactNode;
}

/**
 * The outermost element of every Athena page, above its loading, error and content branches, so a result stays while
 * the page reads. It gives the page its visit (`useAthenaPage`).
 */
export function AthenaVisit({ connection, children }: AthenaVisitProps) {
  const { pathname, search } = useLocation();
  const flash = usePageFlash();
  const navigate = useNavigate();
  const place: Place = {
    address: `${pathname}${search}`,
    endpoint: connection.engineOrigin,
    target: connection.result === undefined ? undefined : targetOf(connection.result),
  };
  const [held, setHeld] = useState(() => openVisit(place));
  const current = visitAt(held, place);
  if (current !== held) setHeld(current);
  const { id, address, targetVisit, endpoint } = current;
  const draft = current.handed?.draft;

  /** The visit and the target on the screen now, `undefined` once the page is gone. */
  const live = useRef<number>(undefined);
  const liveTarget = useRef<number>(undefined);
  const retire = useRef<() => void>(undefined);

  const arrive = useEffectEvent(() => {
    if (current.handed === undefined) return;
    if (pending === current.handed) pending = undefined;
    flash.show(current.handed.result, (take) => {
      retire.current = take;
    });
  });
  // Before paint, so neither a result of the visit before nor one meant for another address is seen here.
  useLayoutEffect(() => {
    live.current = id;
    arrive();
    return () => {
      live.current = undefined;
      retire.current?.();
      retire.current = undefined;
      // The next visit arrives in the same commit, so what is still there afterwards was for another address.
      const left = pending;
      queueMicrotask(() => {
        if (pending === left) pending = undefined;
      });
    };
  }, [id]);
  useLayoutEffect(() => {
    liveTarget.current = targetVisit;
    return () => {
      liveTarget.current = undefined;
    };
  }, [targetVisit]);

  // The browser can keep a document it left and show it again as it was.
  useEffect(() => {
    const drop = () => {
      pending = undefined;
      setHeld((visit) => ({ ...visit, handed: undefined }));
    };
    window.addEventListener('pagehide', drop);
    return () => window.removeEventListener('pagehide', drop);
  }, []);

  const visit = useMemo(() => {
    const isCurrent = () => live.current === id;
    const show = (result: FlashResult) => {
      if (!isCurrent()) return;
      flash.show(result, (take) => {
        retire.current = take;
      });
    };
    const handOver = (handed: Handed) => {
      if (!isCurrent()) return;
      pending = handed;
      void navigate(handed.to);
    };
    return {
      id,
      endpoint,
      draft,
      isCurrent,
      reachesTarget: () => liveTarget.current === targetVisit,
      show,
      leave: (to: string, result: FlashResult) => (to === address ? show(result) : handOver({ to, result })),
      openInEditor: (query: QueryDraft) =>
        handOver({ to: newPath(QUERY_EXECUTIONS_PATH, query.workGroup), result: EDITOR_RESULT, draft: query }),
    };
  }, [id, address, targetVisit, endpoint, draft, flash, navigate]);
  const page = useMemo<AthenaPage>(() => ({ connection, visit }), [connection, visit]);

  return <AthenaPageContext value={page}>{children}</AthenaPageContext>;
}
