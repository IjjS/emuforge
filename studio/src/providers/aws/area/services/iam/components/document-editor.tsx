import Button from '@cloudscape-design/components/button';
import FormField from '@cloudscape-design/components/form-field';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Textarea, { type TextareaProps } from '@cloudscape-design/components/textarea';
import { useLayoutEffect, useRef, useState, type Ref } from 'react';

import { documentErrorText, indentJson, isOneJsonValue, NOT_JSON_TEXT } from '../document-text';
import { CopyDocument } from './copy-document';
import styles from './document-editor.module.scss';

interface DocumentEditorProps {
  label: string;
  description?: string;
  /** How often the text was submitted. From the first time on, the field's error follows the text. */
  submits: number;
  /** A field above has an error, which is corrected first: a submit does not bring the document's error into view. */
  precededByError?: boolean;
  value: string;
  onChange: (text: string) => void;
  /** A save is in flight: the field cannot be changed. */
  disabled?: boolean;
  /** Rows of the field. */
  rows?: number;
  ref?: Ref<TextareaProps.Ref>;
}

/** The room kept above the field for its focus ring, in pixels. */
const FIELD_CLEARANCE = 4;

/** What a line of the text takes at the field's bottom edge, with the padding and the border below it, in pixels. */
const FIELD_LAST_LINE = 28;

/** The sticky or fixed box drawn over the page or the dialog that holds `content`, at a point of the viewport. */
function coverAt(content: HTMLElement, x: number, y: number): Element | undefined {
  let element = document.elementFromPoint?.(x, y) ?? null;
  while (element !== null && !element.contains(content)) {
    if (['sticky', 'fixed'].includes(getComputedStyle(element).position)) {
      return element;
    }
    element = element.parentElement;
  }
  return undefined;
}

/** What scrolls `content`: the dialog that holds it, or the page. */
function scrollerOf(content: HTMLElement): Element | Window {
  let element = content.parentElement;
  while (element !== null && element !== document.body) {
    if (['auto', 'scroll'].includes(getComputedStyle(element).overflowY)) {
      return element;
    }
    element = element.parentElement;
  }
  return window;
}

/**
 * Brings a field's error into view, and the top of the field with it where the view has room for both between what
 * sticks to its edges. Where it has not, the error is brought to the middle, clear of those edges, and a field that has
 * the focus keeps its last line in view with it where that fits.
 */
function revealError(error: HTMLElement, field: HTMLElement) {
  error.scrollIntoView?.({ block: 'center', inline: 'nearest', behavior: 'instant' });

  const { left, width, top, height } = field.getBoundingClientRect();
  if (Math.abs(height - field.offsetHeight) >= 1) {
    // An opening dialog is drawn scaled, so what is measured now is not where it comes to rest.
    return;
  }
  let clearTop = 0;
  let cover = coverAt(field, left + width / 2, clearTop);
  while (cover !== undefined && clearTop < window.innerHeight) {
    clearTop = Math.max(clearTop + 1, cover.getBoundingClientRect().bottom);
    cover = coverAt(field, left + width / 2, clearTop);
  }
  if (top >= clearTop) {
    return;
  }
  const scroller = scrollerOf(field);
  /** Scrolls by `distance`, and back where that takes the error out of view. Returns whether the error stayed in it. */
  const scrollWithError = (distance: number) => {
    const before = field.getBoundingClientRect().top;
    scroller.scrollBy({ top: distance, behavior: 'instant' });
    // Read after the move: a dialog's footer sticks to the bottom edge only while there is more of the dialog below.
    const moved = error.getBoundingClientRect();
    if (moved.bottom <= window.innerHeight && !coverAt(error, moved.left + moved.width / 2, moved.bottom - 1)) {
      return true;
    }
    scroller.scrollBy({ top: field.getBoundingClientRect().top - before, behavior: 'instant' });
    return false;
  };
  if (scrollWithError(top - clearTop - FIELD_CLEARANCE)) {
    return;
  }
  const hiddenOfLastLine = clearTop + FIELD_LAST_LINE - field.getBoundingClientRect().bottom;
  if (hiddenOfLastLine > 0 && field.contains(document.activeElement)) {
    scrollWithError(-hiddenOfLastLine);
  }
}

/**
 * A document's field, with its error. "Format JSON" and each submit say where the text goes wrong; from the next edit
 * on the error is its sentence alone, so that a screen reader is not told the whole error again at every key. The error
 * stands below a tall field, so each submit it stops brings it into view, one with the same text again too, with as much
 * of the field as `revealError` finds room for; the focus stays where the caller left it.
 */
export function DocumentEditor({
  label,
  description,
  submits,
  precededByError = false,
  value,
  onChange,
  disabled = false,
  rows = 16,
  ref,
}: DocumentEditorProps) {
  const [formatChecked, setFormatChecked] = useState(false);
  // The text is as it was when "Format JSON" was last pressed.
  const [formatCurrent, setFormatCurrent] = useState(false);
  // The submits made before the last edit; a later one was made with the text as it is.
  const [submitsBeforeEdit, setSubmitsBeforeEdit] = useState(0);
  const located = formatCurrent || submits > submitsBeforeEdit;
  let fieldError;
  if ((submits > 0 || formatChecked) && !isOneJsonValue(value)) {
    fieldError = located ? documentErrorText(value) : NOT_JSON_TEXT;
  }

  const errorRef = useRef<HTMLSpanElement>(null);
  const fieldRef = useRef<HTMLDivElement>(null);
  const submitsSeen = useRef(submits);
  useLayoutEffect(() => {
    if (submitsSeen.current === submits) {
      return;
    }
    submitsSeen.current = submits;
    if (!precededByError && errorRef.current !== null && fieldRef.current !== null) {
      revealError(errorRef.current, fieldRef.current);
    }
  }, [submits, precededByError]);

  const handleFormat = () => {
    const invalid = !isOneJsonValue(value);
    setFormatChecked(invalid);
    setFormatCurrent(true);
    if (!invalid) {
      onChange(indentJson(value));
    }
  };

  return (
    <FormField
      label={label}
      description={description}
      errorText={fieldError && <span ref={errorRef}>{fieldError}</span>}
      stretch
      secondaryControl={
        <SpaceBetween direction="horizontal" size="xs">
          <Button formAction="none" disabled={disabled} onClick={handleFormat}>
            Format JSON
          </Button>
          <CopyDocument text={value} disabled={disabled} />
        </SpaceBetween>
      }
    >
      <div ref={fieldRef}>
        <Textarea
          ref={ref}
          value={value}
          onChange={({ detail }) => {
            setFormatCurrent(false);
            setSubmitsBeforeEdit(submits);
            onChange(detail.value);
          }}
          disabled={disabled}
          rows={rows}
          resize="vertical"
          spellcheck={false}
          invalid={fieldError !== undefined}
          styleClassNames={{ textarea: styles.document ?? '' }}
        />
      </div>
    </FormField>
  );
}
