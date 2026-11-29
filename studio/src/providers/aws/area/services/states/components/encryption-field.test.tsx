import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { RequestError, type RequestFailure } from '../../../../../../lib/aws/request';
import type { AreaConnection } from '../../../components/emulator-line';
import type { KmsKeyChoice } from '../../../components/kms-key-choices';
import type { TokenPage } from '../../../components/use-token-listing';
import { AWS_OWNED, type EncryptionValue } from '../encryption';
import { EncryptionField } from './encryption-field';

// The area's key source reads through its own module's reader; the field is given the area's own source, with its
// reader answered by the case.
const readKeys = vi.fn<() => Promise<TokenPage<KmsKeyChoice>>>();
vi.mock('../../../components/kms-key-choices', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../components/kms-key-choices')>();
  return {
    ...real,
    kmsKeyChoices: (endpoint: string | undefined) => ({ ...real.kmsKeyChoices(endpoint), read: () => readKeys() }),
  };
});

const ENGINE = 'http://127.0.0.1:8487';
const EMULATOR = { port: 9487, endpoint: 'https://127.0.0.1:9487' };
const CONNECTED: AreaConnection = {
  result: { kind: 'connected', checkedAt: 1, emulator: EMULATOR },
  engineOrigin: ENGINE,
};
const KEY: KmsKeyChoice = { id: 'key-1', arn: 'arn:aws:kms:us-east-1:000000000000:key/key-1', aliases: ['alias/sfn'] };

let latest: EncryptionValue;

function Field({ connection, start }: { connection: AreaConnection; start: EncryptionValue }) {
  const [value, setValue] = useState(start);
  return (
    <EncryptionField
      connection={connection}
      value={value}
      onChange={(next) => {
        latest = next;
        setValue(next);
      }}
      showErrors
    />
  );
}

function renderField(start: EncryptionValue = AWS_OWNED, connection = CONNECTED) {
  latest = start;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(
    <QueryClientProvider client={client}>
      <Field connection={connection} start={start} />
    </QueryClientProvider>,
  );
  return createWrapper(view.container);
}

type Page = ReturnType<typeof renderField>;
const text = (element: Element | null | undefined) => (element?.textContent ?? '').replace(/\s+/g, ' ').trim();
const CUSTOMER: EncryptionValue = { type: 'CUSTOMER_MANAGED_KMS_KEY', key: undefined, reusePeriod: '' };

function keySelect(page: Page) {
  const found = page.findSelect();
  if (found === null) throw new Error('no key choice');
  return found;
}

function reusePeriod(page: Page) {
  const input = page.findInput();
  if (input === null) throw new Error('no reuse period');
  return input;
}

function reuseField(page: Page) {
  return page
    .findAllFormFields()
    .find((field) => text(field.findLabel()?.getElement()).startsWith('Data key reuse period'));
}

beforeEach(() => {
  readKeys.mockReset();
});

describe('the encryption field', () => {
  it('chooses "AWS owned key" first, each option described; "Customer managed KMS key" adds the key and the reuse period', () => {
    const page = renderField();
    const tiles = page.findTiles();
    expect(tiles?.findInputByValue('AWS_OWNED_KEY')?.getElement()).toBeChecked();
    expect(text(tiles?.findItemByValue('AWS_OWNED_KEY')?.getElement())).toContain(
      "The emulator encrypts the state machine's data with a key of its own.",
    );
    expect(text(tiles?.findItemByValue('CUSTOMER_MANAGED_KMS_KEY')?.getElement())).toContain(
      "Encrypted with a key of your local emulator's KMS. An execution starts only when the state machine's role may use the key (kms:GenerateDataKey).",
    );
    expect(page.findSelect()).toBeNull();
    expect(page.findInput()).toBeNull();

    act(() => {
      tiles?.findInputByValue('CUSTOMER_MANAGED_KMS_KEY')?.click();
    });
    expect(latest.type).toBe('CUSTOMER_MANAGED_KMS_KEY');
    expect(keySelect(page)).not.toBeNull();
    expect(text(reuseField(page)?.findConstraint()?.getElement())).toBe(
      'A whole number of seconds, 60 to 900. Left empty, none is sent.',
    );
  });

  it('chooses the key from the area’s KMS reads, loading while the read is out', async () => {
    let answer: (page: TokenPage<KmsKeyChoice>) => void = () => undefined;
    readKeys.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    const page = renderField(CUSTOMER);
    keySelect(page).openDropdown();
    await waitFor(() => {
      expect(text(keySelect(page).findDropdown().getElement())).toContain('Loading KMS keys');
    });

    act(() => answer({ items: [KEY] }));
    await waitFor(() => {
      expect(keySelect(page).findDropdown().findOptionByValue(KEY.arn)).not.toBeNull();
    });
    keySelect(page).selectOptionByValue(KEY.arn);
    expect(latest.key).toEqual(KEY);
  });

  it('with no key in the emulator says so', async () => {
    readKeys.mockResolvedValue({ items: [] });
    const page = renderField(CUSTOMER);
    keySelect(page).openDropdown();
    await waitFor(() => {
      expect(text(keySelect(page).findDropdown().getElement())).toContain(
        "The emulator's KMS holds no enabled keys. Create one with any tool pointed at the emulator.",
      );
    });
  });

  const failures: [string, RequestFailure, AreaConnection, string][] = [
    [
      'answers 501',
      { kind: 'not-implemented', operation: 'ListKeys' },
      CONNECTED,
      'Not implemented by the emulator. The emulator answered 501 Not Implemented for ListKeys.',
    ],
    [
      'is refused for access',
      { kind: 'access-denied', operation: 'ListKeys', message: 'User is not allowed' },
      CONNECTED,
      'Access denied. ListKeys was refused: User is not allowed',
    ],
    [
      'finds the emulator not started',
      { kind: 'emulator-did-not-answer', operation: 'ListKeys', message: '' },
      {
        engineOrigin: ENGINE,
        result: { kind: 'emulator-unreachable', checkedAt: 1, emulator: EMULATOR, reason: 'not_started', message: '' },
      },
      'Not started on port 9487',
    ],
    [
      'finds the emulator not answering',
      { kind: 'emulator-did-not-answer', operation: 'ListKeys', message: 'timed out' },
      {
        engineOrigin: ENGINE,
        result: { kind: 'emulator-unreachable', checkedAt: 1, emulator: EMULATOR, reason: 'timeout', message: '' },
      },
      'Not answering at https://127.0.0.1:9487',
    ],
    [
      'finds the engine not answering',
      { kind: 'engine-did-not-answer', operation: 'ListKeys' },
      CONNECTED,
      'The EmuForge engine at http://127.0.0.1:8487 did not answer',
    ],
    [
      'is refused otherwise',
      { kind: 'other', operation: 'ListKeys', code: 'KMSInternalException', message: 'broken' },
      CONNECTED,
      'KMSInternalException: broken',
    ],
  ];

  it.each(failures)(
    'a key read that %s is shown in the choice, with Retry, which reads again',
    async (_, failure, connection, words) => {
      readKeys.mockRejectedValueOnce(new RequestError(failure)).mockResolvedValue({ items: [KEY] });
      const page = renderField(CUSTOMER, connection);
      keySelect(page).openDropdown();
      await waitFor(() => {
        expect(text(keySelect(page).findDropdown().getElement())).toContain(
          `The KMS keys could not be loaded: ${words}`,
        );
      });
      expect(latest.key).toBeUndefined();

      keySelect(page).findErrorRecoveryButton()?.click();
      await waitFor(() => {
        expect(keySelect(page).findDropdown().findOptionByValue(KEY.arn)).not.toBeNull();
      });
    },
  );

  it.each([
    ['59', true],
    ['901', true],
    ['300.5', true],
    ['3e2', true],
    ['sixty', true],
    ['60', false],
    ['900', false],
    ['', false],
  ])('a reuse period of "%s" has an error: %s', (typed, erred) => {
    const page = renderField({ ...CUSTOMER, key: KEY });
    fireEvent.change(reusePeriod(page).findNativeInput().getElement(), { target: { value: typed } });
    const error = text(reuseField(page)?.findError()?.getElement());
    expect(error).toBe(erred ? 'Enter a whole number of seconds from 60 to 900.' : '');
  });

  it('keeps a key chosen that a later answer lacks, described "Not in the emulator’s list"', async () => {
    const gone: KmsKeyChoice = { id: 'gone', arn: 'arn:aws:kms:us-east-1:000000000000:key/gone', aliases: [] };
    readKeys.mockResolvedValue({ items: [KEY] });
    const page = renderField({ ...CUSTOMER, key: gone });
    keySelect(page).openDropdown();
    await waitFor(() => {
      expect(text(keySelect(page).findTrigger().getElement())).toContain("Not in the emulator's list");
    });
    expect(text(keySelect(page).findTrigger().getElement())).toContain('gone');
    expect(latest.key).toEqual(gone);
  });
});
