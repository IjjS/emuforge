import createWrapper from '@cloudscape-design/components/test-utils/dom';
import type { StateMachineType } from '@aws-sdk/client-sfn';
import { act, fireEvent, render, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { RequestError, type RequestFailure } from '../../../../../../lib/aws/request';
import { checkDefinition, type DefinitionCheck } from '../create-api';
import { DefinitionField } from './definition-field';

vi.mock('../create-api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../create-api')>()),
  checkDefinition: vi.fn(),
}));

const check = vi.mocked(checkDefinition);
const ENGINE = 'http://127.0.0.1:8488';
const COMPACT = '{"StartAt":"A","States":{"A":{"Type":"Pass","End":true}}}';

let latest: string;

function Field({ start, type }: { start: string; type: StateMachineType }) {
  const [value, setValue] = useState(start);
  return (
    <DefinitionField
      engineOrigin={ENGINE}
      value={value}
      onChange={(next) => {
        latest = next;
        setValue(next);
      }}
      type={type}
    />
  );
}

function renderField(start = COMPACT, type: StateMachineType = 'STANDARD') {
  latest = start;
  const view = render(<Field start={start} type={type} />);
  return {
    page: createWrapper(view.container),
    setType: (next: StateMachineType) => view.rerender(<Field start={start} type={next} />),
  };
}

type Page = ReturnType<typeof renderField>['page'];
const text = (element: Element | null | undefined) => (element?.textContent ?? '').replace(/\s+/g, ' ').trim();

function button(page: Page, label: string) {
  const found = page.findAllButtons().find((each) => text(each.getElement()) === label);
  if (found === undefined) throw new Error(`no ${label}`);
  return found;
}

function textarea(page: Page) {
  const found = page.findTextarea();
  if (found === null) throw new Error('Expected the definition textarea');
  return found.findNativeTextarea().getElement();
}

/** The alert's header and content, a space between. */
function alertText(page: Page): string {
  const alert = page.findAlert();
  return [text(alert?.findHeader()?.getElement()), text(alert?.findContent().getElement())].join(' ');
}

async function pressCheck(page: Page) {
  await act(async () => {
    button(page, 'Check definition').click();
    await Promise.resolve();
  });
}

const FAIL_TWO: DefinitionCheck = {
  result: 'invalid',
  diagnostics: [
    {
      severity: 'ERROR',
      code: 'MISSING_TRANSITION_TARGET',
      message: 'Missing transition target: B',
      location: '/States/A',
    },
    {
      severity: 'ERROR',
      code: 'SCHEMA_VALIDATION_FAILED',
      message: 'These fields are required: [StartAt]',
      location: '/',
    },
  ],
  truncated: false,
};

beforeEach(() => {
  check.mockReset();
});

describe('the definition field', () => {
  it('"Format" indents the text by two spaces', () => {
    const { page } = renderField();
    act(() => button(page, 'Format').click());
    expect(latest).toBe(JSON.stringify(JSON.parse(COMPACT), null, 2));
    expect(textarea(page)).toHaveValue(latest);
  });

  it('"Format" of a text that does not parse leaves it, and the field says it is not JSON until it changes', () => {
    const { page } = renderField('{"StartAt":');
    act(() => button(page, 'Format').click());
    expect(latest).toBe('{"StartAt":');
    expect(text(page.findFormField()?.findError()?.getElement())).toBe(
      'The text is not JSON, so it was not formatted.',
    );
    fireEvent.change(textarea(page), { target: { value: '{"StartAt":"A"' } });
    expect(page.findFormField()?.findError()).toBeNull();
  });

  it('"Check definition" sends the text and the type, and shows "The definition is valid." for OK', async () => {
    check.mockResolvedValueOnce({ result: 'valid' });
    const { page } = renderField(COMPACT, 'EXPRESS');
    await pressCheck(page);
    await waitFor(() => {
      expect(text(page.getElement())).toContain('The definition is valid.');
    });
    expect(check).toHaveBeenCalledWith(ENGINE, COMPACT, 'EXPRESS', expect.any(AbortSignal));
  });

  it('a FAIL of two shows "The emulator found 2 problems in the definition." with each code, message and location', async () => {
    check.mockResolvedValueOnce(FAIL_TWO);
    const { page } = renderField();
    await pressCheck(page);
    await waitFor(() => {
      expect(text(page.getElement())).toContain('The emulator found 2 problems in the definition.');
    });
    const items = [...page.getElement().querySelectorAll('li')].map((item) => text(item));
    expect(items).toEqual([
      'MISSING_TRANSITION_TARGET Missing transition target: B at /States/A',
      'SCHEMA_VALIDATION_FAILED These fields are required: [StartAt] at /',
    ]);
  });

  it('a FAIL of one says "1 problem"', async () => {
    check.mockResolvedValueOnce({ ...FAIL_TWO, diagnostics: FAIL_TWO.diagnostics.slice(0, 1) });
    const { page } = renderField();
    await pressCheck(page);
    await waitFor(() => {
      expect(text(page.getElement())).toContain('The emulator found 1 problem in the definition.');
    });
  });

  it('the text changed after a check takes the answer away', async () => {
    check.mockResolvedValueOnce(FAIL_TWO);
    const { page } = renderField();
    await pressCheck(page);
    await waitFor(() => {
      expect(text(page.getElement())).toContain('2 problems');
    });
    fireEvent.change(textarea(page), { target: { value: `${COMPACT} ` } });
    expect(text(page.getElement())).not.toContain('problems');
    expect(page.getElement().querySelectorAll('li')).toHaveLength(0);
  });

  it('the type changed after a check takes the answer away', async () => {
    check.mockResolvedValueOnce({ result: 'valid' });
    const { page, setType } = renderField();
    await pressCheck(page);
    await waitFor(() => {
      expect(text(page.getElement())).toContain('The definition is valid.');
    });
    setType('EXPRESS');
    expect(text(page.getElement())).not.toContain('The definition is valid.');
  });

  it.each<[string, RequestFailure, string]>([
    [
      'refused with a code',
      { kind: 'other', operation: 'ValidateStateMachineDefinition', code: 'ValidationException', message: 'Too long' },
      'ValidateStateMachineDefinition failed ValidationException: Too long',
    ],
    [
      'refused for access',
      { kind: 'access-denied', operation: 'ValidateStateMachineDefinition', message: 'not allowed' },
      'Access denied ValidateStateMachineDefinition was refused: not allowed',
    ],
    [
      'unanswered by the emulator',
      { kind: 'emulator-did-not-answer', operation: 'ValidateStateMachineDefinition', message: 'timed out' },
      'The emulator did not answer ValidateStateMachineDefinition failed. timed out',
    ],
    [
      'unanswered by the engine',
      { kind: 'engine-did-not-answer', operation: 'ValidateStateMachineDefinition' },
      'The EmuForge engine at http://127.0.0.1:8488 did not answer ValidateStateMachineDefinition failed.',
    ],
  ])(
    'a check %s shows its failure under the field, the text kept, and can be pressed again',
    async (_, failure, words) => {
      check.mockRejectedValueOnce(new RequestError(failure)).mockResolvedValueOnce({ result: 'valid' });
      const { page } = renderField();
      await pressCheck(page);
      await waitFor(() => {
        expect(alertText(page)).toBe(words);
      });
      expect(latest).toBe(COMPACT);
      expect(button(page, 'Check definition').getElement()).toBeEnabled();
      await pressCheck(page);
      await waitFor(() => {
        expect(text(page.getElement())).toContain('The definition is valid.');
      });
    },
  );

  it('(501) a check answering 501 shows "Not implemented by the emulator" and leaves the check unavailable', async () => {
    check.mockRejectedValueOnce(
      new RequestError({ kind: 'not-implemented', operation: 'ValidateStateMachineDefinition' }),
    );
    const { page } = renderField();
    await pressCheck(page);
    await waitFor(() => {
      expect(alertText(page)).toBe(
        'Not implemented by the emulator The emulator answered 501 Not Implemented for ValidateStateMachineDefinition.',
      );
    });
    expect(button(page, 'Check definition').getElement()).toBeDisabled();
    expect(text(page.getElement())).not.toContain('The definition is valid.');
    fireEvent.change(textarea(page), { target: { value: `${COMPACT} ` } });
    expect(alertText(page)).toContain('Not implemented by the emulator');
    expect(button(page, 'Check definition').getElement()).toBeDisabled();
    button(page, 'Check definition').click();
    expect(check).toHaveBeenCalledTimes(1);
    expect(latest).toBe(`${COMPACT} `);
  });
});
