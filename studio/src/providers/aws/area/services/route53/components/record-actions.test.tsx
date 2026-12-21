import { ChangeResourceRecordSetsCommand, Route53Client } from '@aws-sdk/client-route-53';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useRef } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { AreaRootContext } from '../../../area-root';
import { PageFlashContext, type FlashResult } from '../../../components/page-flash';
import type { RecordRow } from '../records-api';
import type { HostedZoneDetails } from '../zones-api';
import { RecordActions } from './record-actions';

const connection = { engineOrigin: 'http://127.0.0.1:8322', result: undefined };
const zone: HostedZoneDetails = {
  id: 'Z0123456789ABCD',
  name: 'example.test.',
  private: false,
  recordCount: 3,
  comment: undefined,
  nameServers: [],
  vpcs: [],
};
const row: RecordRow = {
  name: 'www.example.test.',
  type: 'A',
  ttl: 60,
  values: ['192.0.2.1'],
  alias: undefined,
  routing: { kind: 'Simple' },
  healthCheckId: undefined,
  set: { Name: 'www.example.test.', Type: 'A', TTL: 60, ResourceRecords: [{ Value: '192.0.2.1' }] },
};

const sdk = Route53Client.prototype as {
  send: (command: ChangeResourceRecordSetsCommand, options: { abortSignal: AbortSignal }) => Promise<unknown>;
};

function mockSend() {
  return vi.spyOn(sdk, 'send').mockResolvedValue({});
}

let send: ReturnType<typeof mockSend>;
beforeEach(() => {
  send = mockSend();
});
afterEach(() => vi.restoreAllMocks());

function open(selected?: RecordRow, hostedZone: HostedZoneDetails | null = zone) {
  const onChanged = vi.fn();
  const show = vi.fn<(flash: FlashResult) => void>();
  function Area() {
    const root = useRef<HTMLDivElement>(null);
    return (
      <AreaRootContext.Provider value={root}>
        <PageFlashContext.Provider value={{ show, handOver: vi.fn() }}>
          <div ref={root}>
            <RecordActions
              zone={hostedZone ?? undefined}
              selected={selected}
              connection={connection}
              onChanged={onChanged}
            />
          </div>
        </PageFlashContext.Provider>
      </AreaRootContext.Provider>
    );
  }
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Area />
    </QueryClientProvider>,
  );
  return {
    onChanged,
    show,
    create: screen.getByRole('button', { name: 'Create record' }),
    edit: screen.getByRole('button', { name: 'Edit' }),
    remove: screen.getByRole('button', { name: 'Delete' }),
  };
}

it('offers only Create record if no row is selected', () => {
  const { create, edit, remove } = open();
  expect(create).toBeEnabled();
  expect(edit).toBeDisabled();
  expect(remove).toBeDisabled();
});

it.each([undefined, 'check-1'])('offers Edit and Delete for a simple row with health check %s', (healthCheckId) => {
  const { edit, remove } = open({ ...row, healthCheckId, set: { ...row.set, HealthCheckId: healthCheckId } });
  expect(edit).toBeEnabled();
  expect(remove).toBeEnabled();
});

it('offers Edit and Delete for an alias', () => {
  const { edit, remove } = open({
    ...row,
    set: {
      ...row.set,
      AliasTarget: { DNSName: 'target.example.test.', HostedZoneId: 'Z2', EvaluateTargetHealth: false },
    },
  });
  expect(edit).toBeEnabled();
  expect(edit).not.toHaveAttribute('aria-disabled', 'true');
  expect(remove).toBeEnabled();
  expect(remove).not.toHaveAttribute('aria-disabled', 'true');
});

it.each(['Weighted', 'Latency', 'Failover', 'Geolocation', 'Multivalue answer', 'Geoproximity', 'CIDR', undefined])(
  'offers Edit and Delete for routing kind %s',
  (kind) => {
    const { edit, remove } = open({
      ...row,
      routing: { identifier: 'blue', ...(kind === undefined ? {} : { kind }) },
      set: { ...row.set, SetIdentifier: 'blue' },
    });
    expect(edit).toBeEnabled();
    expect(edit).not.toHaveAttribute('aria-disabled', 'true');
    expect(remove).toBeEnabled();
    expect(remove).not.toHaveAttribute('aria-disabled', 'true');
  },
);

it('blocks Edit for a traffic policy instance and explains why', () => {
  const { edit } = open({ ...row, set: { ...row.set, TrafficPolicyInstanceId: 'instance-1' } });
  expect(edit).toHaveAttribute('aria-disabled', 'true');
  expect(edit).toHaveAccessibleDescription("Studio's record form does not edit a record of a traffic policy instance.");
});

it.each(['NS', 'SOA'] as const)('blocks Delete for the zone’s %s and leaves Edit available', (type) => {
  const { edit, remove } = open({ ...row, name: zone.name, type, set: { ...row.set, Name: zone.name, Type: type } });
  expect(edit).toBeEnabled();
  expect(remove).toHaveAttribute('aria-disabled', 'true');
  expect(remove).toHaveAccessibleDescription('A hosted zone keeps its own NS and SOA records.');
});

it('blocks all actions when the zone is unavailable', () => {
  const { create, edit, remove } = open(row, null);
  expect(create).toBeDisabled();
  expect(edit).toBeDisabled();
  expect(remove).toBeDisabled();
});

it.each([
  ['create', 'Create record', 'Create record', 'New.example.test.', 'created', 'CREATE', 300],
  ['edit', 'Edit record', 'Save', 'www.example.test.', 'saved', 'UPSERT', 90],
  ['remove', 'Delete record?', 'Delete', 'www.example.test.', 'deleted', 'DELETE', 60],
] as const)(
  'opens the %s dialog, then closes and reloads once after its success',
  async (action, title, submit, name, verb, apiAction, ttl) => {
    const actions = open(row);
    fireEvent.click(actions[action]);
    const element = await screen.findByRole('dialog', { name: title });
    const dialog = within(element);
    if (action === 'create') {
      fireEvent.change(dialog.getByRole('textbox', { name: 'Record name' }), { target: { value: 'New' } });
      fireEvent.change(dialog.getByRole('textbox', { name: 'Value' }), { target: { value: '192.0.2.1' } });
    } else if (action === 'remove') {
      expect(dialog.getByText(row.name)).toBeVisible();
      fireEvent.change(dialog.getByRole('textbox', { name: /To confirm/ }), { target: { value: 'delete' } });
    } else {
      expect(dialog.getByText(row.name)).toBeVisible();
      fireEvent.change(dialog.getByRole('spinbutton', { name: 'TTL (seconds)' }), { target: { value: '90' } });
    }
    fireEvent.click(dialog.getByRole('button', { name: submit }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: title })).toBeNull());
    expect(send).toHaveBeenCalledTimes(1);
    const [command, options] = send.mock.calls[0] ?? [];
    expect(command).toBeInstanceOf(ChangeResourceRecordSetsCommand);
    expect(command?.input).toStrictEqual({
      HostedZoneId: zone.id,
      ChangeBatch: { Changes: [{ Action: apiAction, ResourceRecordSet: { ...row.set, Name: name, TTL: ttl } }] },
    });
    expect(options).toEqual({ abortSignal: expect.any(AbortSignal) });
    expect(actions.onChanged).toHaveBeenCalledTimes(1);
    expect(actions.show).toHaveBeenCalledTimes(1);
    const flash = actions.show.mock.calls[0]?.[0];
    expect(flash?.map(({ type }) => type)).toEqual(['success']);
    const display = render(<div>{flash?.[0].content}</div>);
    expect(display.container).toHaveTextContent(`Record ${name} A ${verb}.`);
  },
);
