import type { ButtonProps } from '@cloudscape-design/components/button';
import { useCallback, useLayoutEffect, useRef, type RefObject } from 'react';

import type { ResourceTagWrites, TagAction } from './resource-tag-queries';

/** What tells one tag action from every other: its kind, its resource's ID and its tag's key. */
export function tagActionKey(action: TagAction): string {
  return JSON.stringify([action.kind, action.target.id, action.kind === 'add' ? '' : action.tag.key]);
}

/** Takes the button that opens `action`, or null once that button goes. */
export type HoldTagButton = (action: TagAction, button: ButtonProps.Ref | null) => void;

/**
 * Where focus goes once a tag dialog closes. Cloudscape gives it back to the button that opened the dialog, which an
 * outage or a new reading may have taken away: focus then goes to the button now there for the same action on the same
 * tag of the same resource ID, or to the page's heading while there is none. Once a tag is deleted its button is about to
 * go, with the reading that no longer returns the tag, so focus goes to the heading at once. Focus that is anywhere else
 * already stays.
 */
export function useResourceTagFocus(
  { action, done }: Pick<ResourceTagWrites, 'action' | 'done'>,
  heading: RefObject<HTMLElement | null>,
): HoldTagButton {
  const buttons = useRef(new Map<string, ButtonProps.Ref>());
  const open = useRef<TagAction>(undefined);
  /** What had focus when the dialog opened, which is what Cloudscape gives it back to. */
  const opener = useRef<Element>(null);

  // In the commit that takes the dialog away, after Cloudscape has given focus back where it could.
  useLayoutEffect(() => {
    const closed = open.current;
    open.current = action;
    const { activeElement, body } = document;
    if (action !== undefined) {
      // The dialog takes focus only after this commit.
      if (closed === undefined) opener.current = activeElement;
      return;
    }
    if (closed === undefined) return;
    const openedFrom = opener.current;
    opener.current = null;
    const nowhere = activeElement === null || activeElement === body;
    if (closed.kind === 'delete' && done === closed) {
      if (nowhere || activeElement === openedFrom) heading.current?.focus();
      return;
    }
    if (nowhere) (buttons.current.get(tagActionKey(closed)) ?? heading.current)?.focus();
  }, [action, done, heading]);

  return useCallback((held, button) => {
    if (button === null) buttons.current.delete(tagActionKey(held));
    else buttons.current.set(tagActionKey(held), button);
  }, []);
}
