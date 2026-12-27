import path from 'node:path';

import FormField from '@cloudscape-design/components/form-field';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import Textarea from '@cloudscape-design/components/textarea';
import { fontFamilyMonospace } from '@cloudscape-design/design-tokens';
import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { compile } from 'sass';
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';

import { documentErrorText, documentTextForDisplay, NOT_JSON_TEXT } from '../document-text';
import { DocumentEditor } from './document-editor';
import styles from './document-editor.module.scss';

// Test criteria, "Unit s1 — providers/aws/area/services/iam/components/document-editor.test.tsx" (issue 535).

function Editor({
  onChange,
  disabled = false,
  source = '{}',
  checkOnChange = true,
}: {
  onChange: (text: string) => void;
  disabled?: boolean;
  source?: string;
  checkOnChange?: boolean;
}) {
  const [text, setText] = useState(() => documentTextForDisplay(source));
  return (
    <DocumentEditor
      label="Policy document"
      description="Saving creates a new version and makes it the default."
      submits={checkOnChange ? 1 : 0}
      value={text}
      onChange={(next) => {
        setText(next);
        onChange(next);
      }}
      disabled={disabled}
    />
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the document editor', () => {
  it('shows its label, description and error text, and reports each change of its text', () => {
    const changes = vi.fn();
    const { container } = render(<Editor onChange={changes} />);
    const wrapper = createWrapper(container);

    expect(screen.getByText('Policy document')).toBeTruthy();
    expect(screen.getByText('Saving creates a new version and makes it the default.')).toBeTruthy();
    const field = wrapper.findFormField();
    expect(field?.findError()).toBeNull();
    expect(screen.getByRole('textbox', { name: 'Policy document' })).toBeTruthy();

    const textarea = wrapper.findTextarea();
    textarea?.setTextareaValue('{"a": ');
    expect(changes).toHaveBeenLastCalledWith('{"a": ');
    expect(field?.findError()?.getElement().textContent).toBe(NOT_JSON_TEXT);

    textarea?.setTextareaValue('{"a": 1}');
    expect(changes).toHaveBeenLastCalledWith('{"a": 1}');
    expect(changes).toHaveBeenCalledTimes(2);
    expect(field?.findError()).toBeNull();
    expect(textarea?.findNativeTextarea().getElement().value).toBe('{"a": 1}');
  });

  it('cannot be changed while a save is in flight', () => {
    const { container } = render(<Editor onChange={vi.fn()} disabled />);
    expect(createWrapper(container).findTextarea()?.findNativeTextarea().getElement().disabled).toBe(true);
  });

  it('checks that a document is one JSON value', () => {
    expect(documentErrorText('{"Version": "2012-10-17"}')).toBeUndefined();
    expect(documentErrorText('')).toBe('Enter the policy as one JSON value.');
    expect(documentErrorText('{} {}')).toBe(`${NOT_JSON_TEXT} Line 1, column 4.`);
  });

  it.each([
    ['compact', '{"a":1}', '{\n  "a": 1\n}'],
    ['already indented', '{\n\t"a":  1 \n}', '{\n\t"a":  1 \n}'],
    ['invalid', '{"a": ', '{"a": '],
  ])('opens %s source with the expected text', (_kind, source, initial) => {
    const onChange = vi.fn();
    render(<Editor source={source} onChange={onChange} />);

    expect(screen.getByRole('textbox', { name: 'Policy document' })).toHaveValue(initial);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('reports invalid JSON only when asked to format, leaves it editable, and formats valid input on demand', () => {
    const changes = vi.fn();
    const submitted = vi.fn((event: React.FormEvent) => event.preventDefault());
    render(
      <form onSubmit={submitted}>
        <Editor onChange={changes} checkOnChange={false} />
      </form>,
    );
    const field = screen.getByRole('textbox', { name: 'Policy document' });
    const format = screen.getByRole('button', { name: 'Format JSON' });

    const invalid = '{"a": ';
    fireEvent.change(field, { target: { value: invalid } });
    expect(screen.queryByText(NOT_JSON_TEXT, { exact: false })).toBeNull();
    fireEvent.click(format);
    expect(screen.getByText(NOT_JSON_TEXT)).toBeInTheDocument();
    expect(field).toHaveValue(invalid);
    expect(changes).toHaveBeenCalledExactlyOnceWith(invalid);

    const compact = '{"a": [1,2]}';
    fireEvent.change(field, { target: { value: compact } });
    expect(field).toHaveValue(compact);
    fireEvent.click(format);
    const formatted = '{\n  "a": [\n    1,\n    2\n  ]\n}';
    expect(field).toHaveValue(formatted);
    expect(changes).toHaveBeenLastCalledWith(formatted);
    expect(screen.queryByText(NOT_JSON_TEXT, { exact: false })).toBeNull();
    expect(submitted).not.toHaveBeenCalled();
  });

  it('copies the typed text and then the formatted text, keeping the draft when copying fails', async () => {
    const writeText = vi.fn<(text: string) => Promise<void>>().mockResolvedValueOnce(undefined);
    writeText.mockRejectedValueOnce(new DOMException('denied', 'NotAllowedError'));
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    const changes = vi.fn();
    const submitted = vi.fn((event: React.FormEvent) => event.preventDefault());
    render(
      <form onSubmit={submitted}>
        <Editor onChange={changes} />
      </form>,
    );
    const field = screen.getByRole('textbox', { name: 'Policy document' });
    const copy = screen.getByRole('button', { name: 'Copy document' });
    const typed = ' { "a":1 } ';

    fireEvent.change(field, { target: { value: typed } });
    fireEvent.click(copy);
    expect(await screen.findByText('Document copied')).toBeInTheDocument();
    expect(writeText).toHaveBeenCalledExactlyOnceWith(typed);
    expect(changes).toHaveBeenCalledExactlyOnceWith(typed);
    expect(field).toHaveValue(typed);

    fireEvent.click(screen.getByRole('button', { name: 'Format JSON' }));
    fireEvent.click(copy);
    expect(await screen.findByText('Document could not be copied')).toBeInTheDocument();
    const formatted = '{\n  "a": 1\n}';
    expect(writeText).toHaveBeenNthCalledWith(2, formatted);
    expect(changes).toHaveBeenCalledTimes(2);
    expect(field).toHaveValue(formatted);
    expect(submitted).not.toHaveBeenCalled();
  });
});

// Test criteria, "Unit s2 — providers/aws/area/services/iam/components/document-editor.test.tsx" (issue 852).

/**
 * Puts the editor's compiled stylesheet in the document. Vitest loads no stylesheet, only the module's class names, so
 * the one class the file declares takes the name the module gives it. Returns the rules as the document reads them.
 */
function applyEditorStylesheet(): CSSStyleRule[] {
  const { css } = compile(path.join(import.meta.dirname, 'document-editor.module.scss'), {
    loadPaths: [path.join(import.meta.dirname, '../../../../../../../node_modules')],
  });
  const sheet = document.createElement('style');
  sheet.dataset['editorStylesheet'] = '';
  sheet.textContent = css.replaceAll('.document:', `.${styles.document ?? ''}:`);
  document.head.append(sheet);
  return [...(sheet.sheet?.cssRules ?? [])] as CSSStyleRule[];
}

/** The form field labelled "Policy document" in `container`. */
const documentFormField = (container: HTMLElement) =>
  createWrapper(container)
    .findAllFormFields()
    .find((formField) => formField.findLabel()?.getElement().textContent === 'Policy document');

const familyOf = (element: Element) => getComputedStyle(element).fontFamily.replaceAll('"', "'");

describe('the typography of the document editor', () => {
  afterEach(() => {
    document.querySelectorAll('style[data-editor-stylesheet]').forEach((sheet) => sheet.remove());
  });

  it('gives the published monospace family to the document alone', () => {
    const { container } = render(
      <>
        <Editor onChange={vi.fn()} />
        <FormField label="Notes">
          <Textarea value="iiii WWWW" onChange={vi.fn()} />
        </FormField>
      </>,
    );
    const field = screen.getByRole('textbox', { name: 'Policy document' });
    const description = documentFormField(container)?.findDescription()?.getElement();
    expect(description?.textContent).toBe('Saving creates a new version and makes it the default.');
    const others = [
      screen.getByRole('textbox', { name: 'Notes' }),
      ...createWrapper(container)
        .findAllFormFields()
        .map((formField) => formField.findLabel()?.getElement()),
      description,
      screen.getByRole('button', { name: 'Format JSON' }),
      screen.getByRole('button', { name: 'Copy document' }),
    ].filter((element) => element !== undefined);
    expect(others).toHaveLength(6);
    const original = others.map(familyOf);
    expect(familyOf(field)).not.toBe(fontFamilyMonospace);

    const rules = applyEditorStylesheet();

    expect(familyOf(field)).toBe(fontFamilyMonospace);
    expect(others.map(familyOf)).toEqual(original);
    expect(original).not.toContain(fontFamilyMonospace);
    expect(rules.flatMap((rule) => [...rule.style])).toEqual(['font-family']);
  });

  it('keeps the family and the draft in a field that is invalid and then disabled', () => {
    applyEditorStylesheet();
    const { container, rerender } = render(<Editor onChange={vi.fn()} checkOnChange={false} />);
    const field = screen.getByRole('textbox', { name: 'Policy document' });
    const formField = documentFormField(container);
    expect(formField).toBeDefined();

    const malformed = '{\n\t"iiii":  ';
    fireEvent.change(field, { target: { value: malformed } });
    fireEvent.click(screen.getByRole('button', { name: 'Format JSON' }));
    expect(formField?.findError()?.getElement().textContent).toBe('Enter the policy as one JSON value.');
    expect(screen.getByRole('textbox', { name: 'Policy document' })).toBe(field);
    expect(field).toBeInvalid();
    expect(field).toHaveValue(malformed);
    expect(familyOf(field)).toBe(fontFamilyMonospace);

    const corrected = `${malformed}1}`;
    fireEvent.change(field, { target: { value: corrected } });
    expect(formField?.findError()).toBeNull();
    rerender(<Editor onChange={vi.fn()} checkOnChange={false} disabled />);
    expect(screen.getByRole('textbox', { name: 'Policy document' })).toBe(field);
    expect(field).toBeDisabled();
    expect(field).toHaveValue(corrected);
    expect(familyOf(field)).toBe(fontFamilyMonospace);
    expect(screen.getByRole('button', { name: 'Format JSON' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Copy document' })).toBeDisabled();
  });
});

// Test criteria, "Unit s3 — providers/aws/area/services/iam/components/document-editor.test.tsx" (issue 852).
describe('the JSON error of the document editor', () => {
  function openEditor() {
    const { container } = render(<Editor onChange={vi.fn()} checkOnChange={false} />);
    const field = screen.getByRole('textbox', { name: 'Policy document' });
    return {
      field,
      type: (value: string) => fireEvent.change(field, { target: { value } }),
      format: () => fireEvent.click(screen.getByRole('button', { name: 'Format JSON' })),
      error: () => createWrapper(container).findFormField()?.findError()?.getElement().textContent,
    };
  }

  it('says where the text goes wrong on "Format JSON" alone; an edit keeps the sentence, a correction clears it', () => {
    const { field, type, format, error } = openEditor();
    const malformed = '{\n  "Statement": [],\n  }';
    type(malformed);
    format();
    expect(error()).toBe('Enter the policy as one JSON value. Line 3, column 3.');
    expect(field).toHaveAttribute('aria-invalid', 'true');
    expect(field).toHaveValue(malformed);

    type('{\n  "Statements": [],\n  }');
    expect(error()).toBe('Enter the policy as one JSON value.');
    expect(field).toHaveAttribute('aria-invalid', 'true');

    type('{\n  "Statements": []\n  }');
    expect(error()).toBeUndefined();
    expect(field).not.toHaveAttribute('aria-invalid', 'true');
    format();
    expect(field).toHaveValue('{\n  "Statements": []\n}');
    expect(error()).toBeUndefined();
    expect(field).not.toHaveAttribute('aria-invalid', 'true');
  });

  it('shows the sentence alone for an empty text', () => {
    const { type, format, error } = openEditor();
    type('');
    format();
    expect(error()).toBe('Enter the policy as one JSON value.');
  });

  it('accepts one scalar with white space around it and refuses two values', () => {
    const { field, type, format, error } = openEditor();
    type(' \n 42\t');
    format();
    expect(error()).toBeUndefined();
    expect(field).toHaveValue('42');

    type('1 2');
    format();
    expect(error()).toBe('Enter the policy as one JSON value. Line 1, column 3.');
    expect(field).toHaveValue('1 2');
  });

  it.each([
    ['a word that is no JSON value', '{"a": nope}', 1, 8],
    ['a word that begins none', '{"a": yes}', 1, 7],
    ['a word cut short', '{"a": tru}', 1, 10],
    ['a word that goes on', '[nullx]', 1, 6],
    ['a sign with no number', '[-]', 1, 3],
    ['a number that begins with zero', '[01]', 1, 3],
    ['a fraction with no digit', '[1.]', 1, 4],
    ['a second fraction', '[1.5.2]', 1, 5],
    ['an exponent with no digit', '[1e+]', 1, 5],
    ['a key without quotes', '{a: 1}', 1, 2],
    ['a missing comma', '{"a": 1\r\n "b": 2}', 2, 2],
    ['a missing colon', '{"a" 1}', 1, 6],
    ['the wrong closing sign', '[\n1}', 2, 2],
    ['a comma before the end of a list', '["}", 1, ]', 1, 10],
    ['an escape JSON does not have', '["\\"\\u00e9", "\\x"]', 1, 16],
    ['an escape with too few digits', '{"a":"\\u12"}', 1, 11],
    ['an escape with a digit it does not take', '["\\u12g4"]', 1, 7],
    ['a line break in a string', '["a\n"]', 1, 4],
    ['a space JSON does not take', '{\u00a0"a": 1}', 1, 2],
    ['a character of two code units before the fault', '["😀" 1]', 1, 6],
  ])('finds %s', (_fault, text, line, column) => {
    expect(documentErrorText(text)).toBe(`${NOT_JSON_TEXT} Line ${String(line)}, column ${String(column)}.`);
  });

  it.each([
    '{',
    '[1,',
    '{"a"',
    '{"a": "b',
    '[[]',
    't',
    '{"a": tru',
    '[fals',
    '[-',
    '[1.',
    '[1e',
    '[1e+',
    '["\\',
    '{"a":"\\u',
    '{"a":"\\u12',
  ])('names no position for %j, which only ends too early', (text) => {
    expect(documentErrorText(text)).toBe(NOT_JSON_TEXT);
  });
});

/** The draft of issue 885, whose fault is its last sign, and the whole error a submit gives it. */
const TRAILING_COMMA = '{"Statement": [],}';
const TRAILING_COMMA_ERROR = 'Enter the policy as one JSON value. Line 1, column 18.';

/**
 * Watches what is brought into view from here on. For each time: whether it is the error the field names as its own,
 * the error's text at that moment, where it is put, and what has the focus.
 */
function watchReveals(field: HTMLElement) {
  const reveals: { ownError: boolean; text: string | null; block: unknown; focused: Element | null }[] = [];
  const original = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollIntoView');
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
    configurable: true,
    value(this: HTMLElement, options?: ScrollIntoViewOptions) {
      const described = (field.getAttribute('aria-describedby') ?? '').split(' ');
      const error = described
        .map((id) => document.getElementById(id))
        .find((element) => element?.contains(this) === true);
      reveals.push({
        ownError: error !== undefined,
        text: this.textContent,
        block: options?.block,
        focused: document.activeElement,
      });
    },
  });
  onTestFinished(() => {
    if (original === undefined) {
      Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView');
    } else {
      Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', original);
    }
  });
  return {
    /** What was brought into view since the last call. */
    take: () => reveals.splice(0),
  };
}

// Beside the five callers' own cases (issue 881, R4).
describe('the error of the document editor in view', () => {
  function Submitted({ precededByError = false }: { precededByError?: boolean }) {
    const [text, setText] = useState(TRAILING_COMMA);
    const [submits, setSubmits] = useState(0);
    return (
      <>
        <DocumentEditor
          label="Policy document"
          submits={submits}
          precededByError={precededByError}
          value={text}
          onChange={setText}
        />
        <button onClick={() => setSubmits((count) => count + 1)}>Submit</button>
      </>
    );
  }
  const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

  it('is brought there by a submit, not by "Format JSON", an edit or a submit of a valid text', () => {
    const { container } = render(<Submitted />);
    const field = screen.getByRole('textbox', { name: 'Policy document' });
    const reveals = watchReveals(field);

    press('Format JSON');
    expect(documentFormField(container)?.findError()?.getElement().textContent).toBe(TRAILING_COMMA_ERROR);
    expect(reveals.take()).toEqual([]);
    press('Submit');
    expect(reveals.take().map(({ ownError, text }) => [ownError, text])).toEqual([[true, TRAILING_COMMA_ERROR]]);
    fireEvent.change(field, { target: { value: '{"Statement": ,}' } });
    fireEvent.change(field, { target: { value: '{"Statement": []}' } });
    press('Submit');
    expect(reveals.take()).toEqual([]);
  });

  it('is left where it is while a field above is corrected first, until the next submit', () => {
    const { container, rerender } = render(<Submitted precededByError />);
    const reveals = watchReveals(screen.getByRole('textbox', { name: 'Policy document' }));
    press('Submit');
    expect(documentFormField(container)?.findError()?.getElement().textContent).toBe(TRAILING_COMMA_ERROR);
    rerender(<Submitted />);
    expect(reveals.take()).toEqual([]);
    press('Submit');
    expect(reveals.take()).toHaveLength(1);
  });

  // The fixed layout of a dialog: a bar over the top 96 px of the view, a footer over its last 60, and a field of 330 px
  // whose error ends 400 px below the field's top.
  it.each([
    { fit: 'with the field’s top where both fit', height: 700, fieldTop: 100, errorBottom: 500 },
    { fit: 'with the field’s top where both just fit', height: 560, fieldTop: 100, errorBottom: 500 },
    { fit: 'alone, in the middle, where they do not', height: 540, fieldTop: -120, errorBottom: 280 },
    { fit: 'alone, in the middle, in a short view', height: 400, fieldTop: -190, errorBottom: 210 },
    { fit: 'alone, while the dialog is drawn scaled', height: 700, fieldTop: -40, errorBottom: 360, laidOut: 340 },
    // The field's last line, with what is below it, takes 28 px: a field that ends at 124 shows it under the bar.
    { fit: 'alone, where the field has no focus', height: 300, fieldTop: -240, errorBottom: 160 },
    { fit: 'with the focused field’s last line', height: 300, fieldTop: -206, errorBottom: 194, focused: true },
    { fit: 'with that line where both just fit', height: 254, fieldTop: -206, errorBottom: 194, focused: true },
    { fit: 'without that line where they do not', height: 252, fieldTop: -264, errorBottom: 136, focused: true },
    { fit: 'in the middle, that line in view there', height: 400, fieldTop: -190, errorBottom: 210, focused: true },
    { fit: 'with the focused field’s top where both fit', height: 560, fieldTop: 100, errorBottom: 500, focused: true },
  ])('is brought there $fit, on each submit ($height px)', (layout) => {
    const { height, fieldTop, errorBottom, laidOut = 330, focused = false } = layout;
    render(
      <>
        <div data-testid="bar" style={{ position: 'sticky' }}>
          <span data-testid="bar-text">Bar</span>
        </div>
        <div data-testid="dialog" style={{ overflowY: 'auto' }}>
          <Submitted />
          <div data-testid="footer" style={{ position: 'sticky' }} />
        </div>
      </>,
    );
    const [bar, barText, dialog, footer] = ['bar', 'bar-text', 'dialog', 'footer'].map((id) => screen.getByTestId(id));
    const field = screen.getByRole('textbox', { name: 'Policy document' });
    // Where the field's top is in the view; scrolling moves it.
    let top = 0;
    const box = (from: number, to: number) => new DOMRect(0, from, 300, to - from);
    vi.stubGlobal('innerHeight', height);
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      if (this === bar) return box(0, 96);
      if (this === footer) return box(height - 60, height);
      if (this.textContent === TRAILING_COMMA_ERROR) return box(top + 380, top + 400);
      return this.contains(field) ? box(top, top + 330) : box(0, 0);
    });
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(laidOut);
    const hit = (_x: number, y: number) => (y < 96 ? barText : y >= height - 60 ? footer : dialog) ?? null;
    Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: hit });
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
      configurable: true,
      value: () => (top = height / 2 - 390),
    });
    Object.defineProperty(dialog, 'scrollBy', { value: (by: ScrollToOptions) => (top -= by.top ?? 0) });
    onTestFinished(() => {
      vi.restoreAllMocks();
      Reflect.deleteProperty(document, 'elementFromPoint');
      Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView');
    });

    if (focused) field.focus();
    const focus = document.activeElement;
    for (const attempt of ['first', 'again, the error out of view and nothing edited']) {
      // Below the view, the error with it.
      top = height;
      press('Submit');
      expect({ fieldTop: top, errorBottom: top + 400 }, attempt).toEqual({ fieldTop, errorBottom });
      expect(document.activeElement, attempt).toBe(focus);
    }
  });
});
