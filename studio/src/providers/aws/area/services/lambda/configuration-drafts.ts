import { useCallback, useLayoutEffect, useRef, useState } from 'react';

import type { CheckResult } from '../../../../../lib/engine/engine-client';
import type { FunctionRead, LambdaFailure, LambdaFunction } from './api';

// What the Configuration tab keeps while the engine does not answer (issues 850 and 851). An open editor holds its
// draft and refusal in its own state, so it lives as long as the tab is mounted under one scope.

interface ConfigurationDraftsOptions {
  /** The engine's origin and the function's name. */
  functionScope: string;
  result: CheckResult | undefined;
  /** The emulator a connected check reported; `undefined` while not connected. */
  emulatorIdentity: string | undefined;
  active: boolean;
  read: FunctionRead | undefined;
  failure: LambdaFailure | undefined;
}

/**
 * The scope the Configuration tab's editors belong to, and the function kept on screen for an open one. The scope
 * outlives an unanswered engine. It changes with the function, the engine's address, the emulator, or a check the
 * engine answered without a connection. The function is for display only: it verifies nothing.
 */
export function useConfigurationDrafts({
  functionScope,
  result,
  emulatorIdentity,
  active,
  read,
  failure,
}: ConfigurationDraftsOptions) {
  const interrupted = result !== undefined && result.kind !== 'connected' && result.kind !== 'engine-unreachable';
  const [seen, setSeen] = useState({ emulatorIdentity, interrupted, generation: 0 });
  const identity = emulatorIdentity ?? seen.emulatorIdentity;
  const changedEmulator = seen.emulatorIdentity !== undefined && identity !== seen.emulatorIdentity;
  const generation = seen.generation + Number(changedEmulator || (interrupted && !seen.interrupted));
  if (identity !== seen.emulatorIdentity || interrupted !== seen.interrupted || generation !== seen.generation) {
    setSeen({ emulatorIdentity: identity, interrupted, generation });
  }
  const scope = JSON.stringify([functionScope, generation]);

  const [editorOpen, setEditorOpen] = useState(false);
  const [last, setLast] = useState<{ scope: string; fn: LambdaFunction }>();
  const fn = read?.found === true ? read.function : undefined;
  if (fn !== undefined && (last?.fn !== fn || last.scope !== scope)) {
    setLast({ scope, fn });
  }
  const unanswered = read === undefined && (failure === undefined || failure.kind === 'engine-did-not-answer');
  const heldFunction = active && editorOpen && unanswered && last?.scope === scope ? last.fn : undefined;
  return { scope, editorOpen, setEditorOpen, heldFunction };
}

/**
 * For an editor that outlives an outage: called at a submission, gives a check to make right before a write is sent.
 * It holds while the action is available and the connection session that the submission was made in is still current.
 */
export function useSubmissionCheck(available: boolean, session: string | undefined): () => () => boolean {
  const current = useRef({ available, session });
  useLayoutEffect(() => {
    current.current = { available, session };
  }, [available, session]);
  return useCallback(() => {
    const submittedIn = current.current.session;
    return () => current.current.available && current.current.session === submittedIn;
  }, []);
}

/**
 * Called at a submission, gives a check of whether the engine has left a health check unanswered since then, whatever
 * a later one found. It tells an outage from the other reasons for which a submission is no longer current.
 */
export function useOutageCheck(result: CheckResult | undefined): () => () => boolean {
  const lastUnanswered = useRef<CheckResult>(undefined);
  useLayoutEffect(() => {
    if (result?.kind === 'engine-unreachable') lastUnanswered.current = result;
  }, [result]);
  return useCallback(() => {
    const known = lastUnanswered.current;
    return () => lastUnanswered.current !== known;
  }, []);
}

/** Tells the page while a section's editor is open, until it closes or its section goes. */
export function useReportEditor(open: boolean, onEditorChange: ((open: boolean) => void) | undefined): void {
  useLayoutEffect(() => {
    if (!open || onEditorChange === undefined) {
      return;
    }
    onEditorChange(true);
    return () => onEditorChange(false);
  }, [open, onEditorChange]);
}
