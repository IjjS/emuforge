// A choice that follows another one, as a log stream follows its log group. The form calls `follow` when the parent
// changes and `DependentField` asks the emulator whether the new parent holds the value. For a chain (a catalog, its
// databases, their tables) call `follow` for each level in order, with `scopeOf` the levels above it, both when a level
// changes and when a check of a level settles: `scopeOf` is `undefined` while a level above is empty or being checked.

export interface Dependent {
  value?: string;
  /** The parents the value belongs to; `undefined` while one of them is not chosen. */
  scope?: string;
  /** The parent changed and its choices are being read for `value`. It cannot be submitted yet. */
  checking?: true;
  /** The value the present parent does not hold. The developer has to pick another. */
  lost?: string;
}

/** The parents of a choice as one text. Give `''` for one that may be left out. */
export function scopeOf(...parents: readonly (string | Dependent | undefined)[]): string | undefined {
  const values = parents.map((parent) => {
    if (typeof parent !== 'object') return parent;
    return parent.checking === true ? undefined : parent.value;
  });
  return values.includes(undefined) ? undefined : JSON.stringify(values);
}

export function dependent(value: string | undefined, scope: string | undefined): Dependent {
  return { ...(value !== undefined && { value }), ...(scope !== undefined && { scope }) };
}

/** The choice after its parent became `scope`. `start` is the choice the form opened with. */
export function follow(child: Dependent, scope: string | undefined, start: Dependent): Dependent {
  if (scope === child.scope) return child;
  const candidate = child.value ?? child.lost;
  // Back at the starting parent, what was cleared for another one is as it was.
  if (scope === start.scope && start.value !== undefined && (child.value === undefined || scope === undefined)) {
    return start;
  }
  if (candidate === undefined) return dependent(undefined, scope);
  if (scope === undefined) return { lost: candidate };
  if (scope === start.scope && candidate === start.value) return start;
  return { value: candidate, scope, checking: true };
}

/** The choice once its parent's choices were read in full, or up to the value. An answer to another check changes nothing. */
export function settle(child: Dependent, asked: Dependent, held: boolean, start: Dependent): Dependent {
  if (child.checking !== true || child.scope !== asked.scope || child.value !== asked.value) return child;
  if (held) return dependent(child.value, child.scope);
  if (child.scope === start.scope && start.value !== undefined) return start;
  return { ...dependent(undefined, child.scope), ...(child.value !== undefined && { lost: child.value }) };
}

/** Why the choice cannot be sent. `noun` is what is chosen with its article, `parent` the parent's value. */
export function dependentError(child: Dependent, noun: string, parent: string | undefined): string | undefined {
  if (child.scope === undefined || parent === undefined) return undefined;
  if (child.lost !== undefined) return `Choose ${noun} for ${parent}.`;
  return child.checking === true ? `Studio has not confirmed that ${parent} holds ${child.value ?? ''}.` : undefined;
}
