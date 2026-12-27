import type { ButtonProps } from '@cloudscape-design/components/button';
import { useCallback, useLayoutEffect, useRef, type RefObject } from 'react';

import type { TagAction } from './resource-tag-queries';

/** What tells one tag action from every other: its kind, its resource's ID and its tag's key. */
export function tagActionKey(action: TagAction): string {
  return JSON.stringify([action.kind, action.target.id, action.kind === 'add' ? '' : action.tag.key]);
}

/** Takes the button that opens `action`, or null once that button goes. */
export type HoldTagButton = (action: TagAction, button: ButtonProps.Ref | null) => void;

/**
 * Where focus goes once a tag dialog closes. Cloudscape gives it back to the button that opened the dialog, which an
 * outage or a new reading may have taken away: focus then goes to the button now there for the same action on the same
 * tag of the same resource ID, or to the page's heading while there is none. Focus that is somewhere already stays.
 */
export function useResourceTagFocus(
  action: TagAction | undefined,
  heading: RefObject<HTMLElement | null>,
): HoldTagButton {
  const buttons = useRef(new Map<string, ButtonProps.Ref>());
  const open = useRef<TagAction>(undefined);

  // In the commit that takes the dialog away, after Cloudscape has given focus back where it could.
  useLayoutEffect(() => {
    const closed = open.current;
    open.current = action;
    if (closed === undefined || action !== undefined) return;
    const { activeElement, body } = document;
    if (activeElement !== null && activeElement !== body) return;
    (buttons.current.get(tagActionKey(closed)) ?? heading.current)?.focus();
  }, [action, heading]);

  return useCallback((held, button) => {
    if (button === null) buttons.current.delete(tagActionKey(held));
    else buttons.current.set(tagActionKey(held), button);
  }, []);
}
