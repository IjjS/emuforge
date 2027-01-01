import { createContext, useContext } from 'react';

import type { AreaConnection } from '../../../components/emulator-line';
import type { FlashResult } from '../../../components/page-flash';

/** SQL handed to the query editor, unsent. It is in no address, history, flash or storage. */
export type QueryDraft =
  | {
      kind: 'named';
      workGroup: string;
      sql: string;
      /** The saved database, under the default catalog. The editor verifies the pair before it runs anything. */
      database: string;
    }
  | {
      kind: 'statement';
      workGroup: string;
      /** The `EXECUTE` command, which is what the editor edits and sends. */
      sql: string;
      /** The SQL the statement was saved with, to be read beside the command on request. It is never sent. */
      definition?: string | undefined;
    }
  | {
      /** A copy of a query that ran, with only what its read returned. What is absent here stays absent. */
      kind: 'execution';
      workGroup: string;
      sql: string;
      catalog?: string | undefined;
      /** It can come without a catalog. The editor then has it resolved or cleared, and takes no catalog for granted. */
      database?: string | undefined;
      /** In order, repeats included. */
      parameters?: readonly string[] | undefined;
    };

/**
 * One visit to an Athena page: one address, its query included, on one target. Another query, another target and a
 * return to the same address are each another visit. The functions belong to the visit they were taken from. Once it
 * is over they do nothing, so an answer that comes late can call them safely.
 */
export interface Visit {
  /** Another number for each visit. Give it as `key` to what must start again: a disclosure, a selection, a dialog. */
  id: number;
  /** The engine's address, or `undefined` until it is known. */
  endpoint: string | undefined;
  /** The draft handed to this visit. It goes when the document is left, so key the form by whether it is there. */
  draft: QueryDraft | undefined;
  isCurrent: () => boolean;
  /** Whether requests still go to the target of this visit, for a write that has not been sent yet. */
  reachesTarget: () => boolean;
  /** Show a result here. It goes with the visit. */
  show: (result: FlashResult) => void;
  /** Go to `to`, an address of `paths.ts`, and show the result on that one visit. */
  leave: (to: string, result: FlashResult) => void;
  /** Go to a new query in the draft's work group, with the draft. Nothing is sent. */
  openInEditor: (draft: QueryDraft) => void;
}

export interface AthenaPage {
  connection: AreaConnection;
  visit: Visit;
}

export const AthenaPageContext = createContext<AthenaPage | undefined>(undefined);

/** The page's connection and visit. The page's outermost element is an `AthenaVisit`. */
export function useAthenaPage(): AthenaPage {
  const page = useContext(AthenaPageContext);
  if (page === undefined) throw new Error('An Athena page is rendered inside AthenaVisit.');
  return page;
}
