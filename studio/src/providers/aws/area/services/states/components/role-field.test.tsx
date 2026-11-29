import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { RequestError, type RequestFailure } from '../../../../../../lib/aws/request';
import type { AreaConnection } from '../../../components/emulator-line';
import type { RoleChoice, RolePage } from '../../../components/role-choices';
import { RoleField } from './role-field';

// The area's role source reads through its own module's reader, which a mock of the module cannot reach from inside
// it; the field is given the area's own source, with its reader answered by the case.
const readRoles = vi.fn<(token: string | undefined) => Promise<RolePage>>();
vi.mock('../../../components/role-choices', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../components/role-choices')>();
  return {
    ...real,
    roleChoices: (...args: Parameters<typeof real.roleChoices>) => ({
      ...real.roleChoices(...args),
      read: async (_endpoint: string, _text: string, token: string | undefined) => {
        const page = await readRoles(token);
        return page.nextMarker === undefined ? { items: page.roles } : { items: page.roles, next: page.nextMarker };
      },
    }),
  };
});

const ENGINE = 'http://127.0.0.1:8486';
const EMULATOR = { port: 9486, endpoint: 'https://127.0.0.1:9486' };
const CONNECTED: AreaConnection = {
  result: { kind: 'connected', checkedAt: 1, emulator: EMULATOR },
  engineOrigin: ENGINE,
};

const trusts = (service: string) =>
  encodeURIComponent(
    JSON.stringify({ Statement: [{ Effect: 'Allow', Principal: { Service: service }, Action: 'sts:AssumeRole' }] }),
  );
const SFN: RoleChoice = {
  name: 'sfn',
  arn: 'arn:aws:iam::000000000000:role/sfn',
  path: '/',
  trustPolicy: trusts('states.amazonaws.com'),
};
const FN: RoleChoice = {
  name: 'fn',
  arn: 'arn:aws:iam::000000000000:role/fn',
  path: '/',
  trustPolicy: trusts('lambda.amazonaws.com'),
};

let changes: RoleChoice[];

function Field({ connection, start }: { connection: AreaConnection; start?: RoleChoice | undefined }) {
  const [value, setValue] = useState(start);
  return (
    <RoleField
      connection={connection}
      value={value}
      onChange={(role) => {
        changes.push(role);
        setValue(role);
      }}
    />
  );
}

function renderField(connection = CONNECTED, start?: RoleChoice) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <Field connection={connection} start={start} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return createWrapper(view.container);
}

const text = (element: Element | null | undefined) => (element?.textContent ?? '').replace(/\s+/g, ' ').trim();

function select(page: ReturnType<typeof renderField>) {
  const found = page.findSelect();
  if (found === null) throw new Error('no select');
  return found;
}

beforeEach(() => {
  readRoles.mockReset();
  changes = [];
});

describe('the role field', () => {
  it('names each role and describes it by its ARN, and Trusts Step Functions for a role whose trust allows it', async () => {
    readRoles.mockResolvedValue({ roles: [SFN, FN] });
    const page = renderField();

    const field = page.findFormField();
    expect(text(field?.findLabel()?.getElement())).toBe('Role');
    expect(text(field?.findDescription()?.getElement())).toBe(
      'Pass, Choice, Wait, Succeed and Fail states run with any role. A Task state runs only when the role trusts states.amazonaws.com and its policies allow the task’s action.',
    );
    select(page).openDropdown();
    await waitFor(() => {
      expect(select(page).findDropdown().findOptions()).toHaveLength(2);
    });
    const sfn = select(page).findDropdown().findOptionByValue(SFN.arn);
    expect(text(sfn?.findLabel().getElement())).toBe('sfn');
    expect(text(sfn?.findDescription()?.getElement())).toBe(SFN.arn);
    expect(text(sfn?.getElement())).toContain('Trusts Step Functions');
    const fn = select(page).findDropdown().findOptionByValue(FN.arn);
    expect(text(fn?.findDescription()?.getElement())).toBe(FN.arn);
    expect(text(fn?.getElement())).not.toContain('Trusts Step Functions');

    select(page).selectOptionByValue(SFN.arn);
    expect(changes).toEqual([SFN]);
  });

  it('reads the roles again on every opening', async () => {
    readRoles.mockResolvedValue({ roles: [SFN] });
    const page = renderField();
    await waitFor(() => {
      expect(readRoles).toHaveBeenCalledTimes(1);
    });
    select(page).openDropdown();
    await waitFor(() => {
      expect(readRoles).toHaveBeenCalledTimes(2);
    });
    select(page).closeDropdown();
    select(page).openDropdown();
    await waitFor(() => {
      expect(readRoles).toHaveBeenCalledTimes(3);
    });
  });

  it('with no role in the emulator says so', async () => {
    readRoles.mockResolvedValue({ roles: [] });
    const page = renderField();
    select(page).openDropdown();
    await waitFor(() => {
      expect(text(select(page).findDropdown().getElement())).toContain(
        "The emulator's IAM holds no roles. A state machine needs one.",
      );
    });
  });

  it('with no role says so under the field, before it is opened, with a link to Create role', async () => {
    readRoles.mockResolvedValue({ roles: [] });
    const page = renderField();
    await waitFor(() => {
      expect(text(page.findFormField()?.getElement())).toContain("The emulator's IAM holds no roles.");
    });
    const link = page.findFormField()?.find('a');
    expect(text(link?.getElement())).toBe('Create a role');
    expect(link?.getElement().getAttribute('href')).toBe('/aws/iam/roles/create');
  });

  it('opens Create role in a new tab, so the form keeps what was written', async () => {
    readRoles.mockResolvedValue({ roles: [] });
    const page = renderField();
    await waitFor(() => {
      expect(text(page.findFormField()?.getElement())).toContain("The emulator's IAM holds no roles.");
    });
    const link = page.findFormField()?.find('a');
    expect(link?.getElement().getAttribute('target')).toBe('_blank');
    expect(link?.getElement().querySelector('[aria-label="(opens in a new tab)"]')).not.toBeNull();
  });

  it('with roles but none trusting Step Functions says so under the field, with a link to Create role', async () => {
    readRoles.mockResolvedValue({ roles: [FN] });
    const page = renderField();
    await waitFor(() => {
      expect(text(page.findFormField()?.getElement())).toContain(
        'No role in the emulator trusts Step Functions. Pass, Choice, Wait, Succeed and Fail states run; a Task state does not.',
      );
    });
    expect(page.findFormField()?.find('a')?.getElement().getAttribute('href')).toBe('/aws/iam/roles/create');
  });

  it('says nothing under the field when a role trusts Step Functions', async () => {
    readRoles.mockResolvedValue({ roles: [FN, SFN] });
    const page = renderField();
    await waitFor(() => {
      expect(readRoles).toHaveBeenCalled();
    });
    expect(text(page.findFormField()?.getElement())).not.toContain('No role in the emulator');
    expect(page.findFormField()?.find('a')).toBeNull();
  });

  it('says nothing of an empty list when the emulator holds a role', async () => {
    readRoles.mockResolvedValue({ roles: [SFN] });
    const page = renderField();
    await waitFor(() => {
      expect(readRoles).toHaveBeenCalled();
    });
    expect(text(page.findFormField()?.getElement())).not.toContain('holds no roles');
  });

  const failures: [string, RequestFailure, AreaConnection, string][] = [
    [
      'answers 501',
      { kind: 'not-implemented', operation: 'ListRoles' },
      CONNECTED,
      'Not implemented by the emulator. The emulator answered 501 Not Implemented for ListRoles.',
    ],
    [
      'is refused for access',
      { kind: 'access-denied', operation: 'ListRoles', message: 'User is not allowed' },
      CONNECTED,
      'Access denied. ListRoles was refused: User is not allowed',
    ],
    [
      'finds the emulator not started',
      { kind: 'emulator-did-not-answer', operation: 'ListRoles', message: '' },
      {
        engineOrigin: ENGINE,
        result: { kind: 'emulator-unreachable', checkedAt: 1, emulator: EMULATOR, reason: 'not_started', message: '' },
      },
      'Not started on port 9486',
    ],
    [
      'finds the emulator not answering',
      { kind: 'emulator-did-not-answer', operation: 'ListRoles', message: 'timed out' },
      {
        engineOrigin: ENGINE,
        result: { kind: 'emulator-unreachable', checkedAt: 1, emulator: EMULATOR, reason: 'timeout', message: '' },
      },
      'Not answering at https://127.0.0.1:9486',
    ],
    [
      'finds the engine not answering',
      { kind: 'engine-did-not-answer', operation: 'ListRoles' },
      CONNECTED,
      'The EmuForge engine at http://127.0.0.1:8486 did not answer',
    ],
    [
      'is refused otherwise',
      { kind: 'other', operation: 'ListRoles', code: 'ServiceFailure', message: 'broken' },
      CONNECTED,
      'ServiceFailure: broken',
    ],
  ];

  it.each(failures)(
    'a read that %s is shown in the choice, with Retry, which reads again',
    async (_, failure, connection, words) => {
      readRoles
        .mockRejectedValueOnce(new RequestError(failure))
        .mockRejectedValueOnce(new RequestError(failure))
        .mockResolvedValue({ roles: [SFN] });
      const page = renderField(connection);
      select(page).openDropdown();
      await waitFor(() => {
        expect(text(select(page).findDropdown().getElement())).toContain(`The roles could not be loaded: ${words}`);
      });
      expect(changes).toEqual([]);

      select(page).findErrorRecoveryButton()?.click();
      await waitFor(() => {
        expect(select(page).findDropdown().findOptionByValue(SFN.arn)).not.toBeNull();
      });
      expect(readRoles).toHaveBeenCalledTimes(3);
    },
  );

  it('keeps a role chosen that a later answer lacks, described "Not in the emulator’s list"', async () => {
    const gone: RoleChoice = { name: 'gone', arn: 'arn:aws:iam::000000000000:role/gone' };
    readRoles.mockResolvedValue({ roles: [SFN] });
    const page = renderField(CONNECTED, gone);
    expect(text(select(page).findTrigger().getElement())).toContain('gone');

    select(page).openDropdown();
    await waitFor(() => {
      expect(text(select(page).findTrigger().getElement())).toContain("Not in the emulator's list");
    });
    expect(text(select(page).findTrigger().getElement())).toContain('gone');
    expect(changes).toEqual([]);

    select(page).selectOptionByValue(SFN.arn);
    expect(text(select(page).findTrigger().getElement())).not.toContain("Not in the emulator's list");
  });
});
