import type { Origin, OriginGroup, OriginGroups, Origins } from '@aws-sdk/client-cloudfront';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { RequestError } from '../../../../../../../lib/aws/request';
import type { AreaConnection } from '../../../../components/emulator-line';
import type { ChoiceOption } from '../../../../components/use-paged-choices';
import type { HeldChoiceSource } from '../../choices/sources';
import { FAILOVER_CODES } from './groups-draft';
import {
  OriginGroupsEditor,
  OriginsEditor,
  createOriginGroupsDraft,
  createOriginsDraft,
  hasOriginErrors,
  originGroupsOutput,
  originTargetOptions,
  originsOutput,
  validateOriginGroups,
  validateOrigins,
} from './index';

const readChoices = vi.hoisted(() => vi.fn());

vi.mock(import('../../choices/sources'), async (importOriginal) => {
  const actual = await importOriginal();
  const fixture = (factory: (endpoint: string | undefined) => HeldChoiceSource) => (endpoint: string | undefined) => {
    const source = factory(endpoint);
    return {
      ...source,
      read: (_at: string, _text: string, token: string | undefined) => readChoices(source.operation, token),
    };
  };
  return {
    ...actual,
    bucketChoices: fixture(actual.bucketChoices),
    certificateChoices: fixture(actual.certificateChoices),
    originControlChoices: fixture(actual.originControlChoices),
    originIdentityChoices: fixture(actual.originIdentityChoices),
    vpcOriginChoices: fixture(actual.vpcOriginChoices),
  };
});

const connection: AreaConnection = { result: undefined, engineOrigin: 'http://127.0.0.1:9111' };
const CERTIFICATE = 'arn:aws:acm:us-east-1:000000000000:certificate/test';
const IDENTITY_PREFIX = 'origin-access-identity/cloudfront/';

function origin(id = 'primary', domain = 'example.test', rest: Partial<Origin> = {}): Origin {
  return { Id: id, DomainName: domain, ...rest };
}

function origins(...items: Origin[]): Origins {
  return { Quantity: items.length, Items: items };
}

function group(primary = 'primary', secondary = 'secondary'): OriginGroup {
  return {
    Id: 'failover',
    FailoverCriteria: { StatusCodes: { Quantity: 1, Items: [503] } },
    Members: { Quantity: 2, Items: [{ OriginId: primary }, { OriginId: secondary }] },
  };
}

function groups(...items: OriginGroup[]): OriginGroups {
  return { Quantity: items.length, Items: items };
}

const primary = origin();
const secondary = origin('secondary', 'spare.test');

function mount(starting?: Origins, startingGroups?: OriginGroups) {
  const saved = vi.fn<(value: { Origins: Origins; OriginGroups: OriginGroups | undefined }) => void>();
  function Edit() {
    const [draft, setDraft] = useState(() => createOriginsDraft(starting));
    const [groupDraft, setGroupDraft] = useState(() => createOriginGroupsDraft(startingGroups));
    const [attempted, setAttempted] = useState(false);
    const originErrors = validateOrigins(draft);
    const groupErrors = validateOriginGroups(groupDraft, draft);
    return (
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          setAttempted(true);
          if (!hasOriginErrors(originErrors) && !Object.keys(groupErrors).length) {
            saved({ Origins: originsOutput(draft), OriginGroups: originGroupsOutput(groupDraft) });
          }
        }}
      >
        <OriginsEditor
          draft={draft}
          connection={connection}
          {...(attempted ? { errors: originErrors } : {})}
          onChange={setDraft}
        />
        <OriginGroupsEditor
          draft={groupDraft}
          origins={draft}
          {...(attempted ? { errors: groupErrors } : {})}
          onChange={setGroupDraft}
        />
        <button type="submit">Save changes</button>
      </form>
    );
  }
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Edit />
    </QueryClientProvider>,
  );
  return saved;
}

// Each Cloudscape component looks for a theme class in the whole document every time it renders, which makes a second
// render of a large form quadratic in jsdom. The class collection gives the same first match and is kept between DOM
// changes.
function keepClassLookups() {
  const query = document.querySelector.bind(document);
  vi.spyOn(document, 'querySelector').mockImplementation((selector: string) => {
    const name = /^\.([\w-]+)$/.exec(selector)?.[1];
    return name === undefined ? query(selector) : (document.getElementsByClassName(name)[0] ?? null);
  });
}

function click(name: string) {
  fireEvent.click(screen.getByRole('button', { name }));
}

function submit() {
  click('Save changes');
}

function field(label: string, index = 0) {
  const fields = createWrapper(document.body)
    .findAllFormFields()
    .filter((item) => item.findLabel()?.getElement().textContent?.trim() === label);
  const result = fields[index];
  if (!result) throw new Error(`Missing field ${label} (${index})`);
  return result;
}

function inputControl(label: string, index = 0) {
  return createWrapper(field(label, index).getElement()).findInput();
}

function multiselect(label: string, index = 0) {
  return createWrapper(field(label, index).getElement()).findMultiselect();
}

function enter(label: string, value: string, index = 0) {
  const input = inputControl(label, index)?.findNativeInput().getElement();
  if (!input) throw new Error(`Missing input for ${label}`);
  fireEvent.change(input, { target: { value } });
}

function select(label: string, index = 0) {
  const result = createWrapper(field(label, index).getElement()).findSelect();
  if (!result) throw new Error(`Missing select for ${label}`);
  return result;
}

function toggle(name: string, index = 0) {
  const input = screen.getAllByRole('checkbox', { name })[index];
  if (!input) throw new Error(`Missing switch ${name}`);
  fireEvent.click(input);
}

function openSection(name: string, index = 0) {
  const section = screen.getAllByRole('button', { name })[index];
  if (!section) throw new Error(`Missing section ${name}`);
  fireEvent.click(section);
}

function choose(label: string, value: string, index = 0) {
  const picker = select(label, index);
  picker.openDropdown();
  picker.selectOptionByValue(value);
}

async function chooseHeld(label: string, value: string, index = 0) {
  const picker = select(label, index);
  await act(async () => picker.openDropdown());
  await waitFor(() => expect(picker.findDropdown().findOptionByValue(value)).not.toBeNull());
  await act(async () => picker.selectOptionByValue(value));
}

function chooseMany(label: string, values: readonly string[], index = 0) {
  const picker = multiselect(label, index);
  if (!picker) throw new Error(`Missing multiselect for ${label}`);
  picker.openDropdown();
  for (const value of values) {
    picker.selectOptionByValue(value);
  }
  picker.closeDropdown();
}

function expectOptions(label: string, values: readonly string[], multi = false) {
  const control = multi ? multiselect(label) : select(label);
  if (!control) throw new Error(`Missing choices for ${label}`);
  control.openDropdown();
  const dropdown = control.findDropdown();
  expect(dropdown.findOptions()).toHaveLength(values.length);
  for (const value of values) {
    expect(dropdown.findOptionByValue(value)?.findDescription()?.getElement()).toHaveTextContent(/\.$/);
  }
  control.closeDropdown();
}

function item(value: string, description = 'Held resource'): ChoiceOption {
  return { value, label: value, description };
}

beforeEach(() => {
  readChoices.mockReset();
  readChoices.mockResolvedValue({ items: [] });
});

describe('origins', () => {
  it('shows the origin requirement and optional groups before submit', () => {
    mount();

    expect(screen.getByText('At least one origin is required.')).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Origin groups - optional' })).toBeVisible();
  });

  it('retains duplicate IDs and exact external domains and structures when another setting changes', () => {
    const before = origins(
      origin('duplicate', 'https://UPPER/local?one', {
        CustomOriginConfig: { HTTPPort: 80, HTTPSPort: 443, OriginProtocolPolicy: 'http-only' },
        S3OriginConfig: { OriginAccessIdentity: '' },
      }),
      origin('duplicate', 'host_name:8080'),
      origin('', ''),
    );
    const saved = mount(before);
    enter('Origin path', '/assets', 1);
    submit();
    expect(saved).toHaveBeenCalledWith({
      Origins: {
        Quantity: 3,
        Items: [before.Items?.[0], { ...before.Items?.[1], OriginPath: '/assets' }, before.Items?.[2]],
      },
      OriginGroups: undefined,
    });
  });

  it('restores empty and absent paths from their original rows after reordering', () => {
    const empty = origin('duplicate', 'empty.test', { OriginPath: '' });
    const absent = origin('duplicate', 'absent.test');
    const configured = origin('configured', 'configured.test', { OriginPath: '/original' });
    const saved = mount(origins(empty, absent, configured));

    click('Move origin 2 up');
    for (const index of [0, 1]) {
      enter('Origin path', '/temporary', index);
      enter('Origin path', '', index);
    }
    enter('Origin path', '', 2);
    submit();

    expect(saved.mock.lastCall?.[0]?.Origins).toStrictEqual(
      origins(absent, empty, origin('configured', 'configured.test')),
    );
  });

  it('creates a custom origin with the R6 settings and the selected certificate', async () => {
    readChoices.mockResolvedValue({ items: [item(CERTIFICATE, 'example.test')] });
    const saved = mount();
    click('Add origin');
    enter('Origin ID', 'origin ID');
    enter('Origin domain', 'https://outside.test/path');
    enter('Origin path', '/static');
    choose('Origin kind', 'custom');
    enter('HTTP port', '8080');
    enter('HTTPS port', '8443');
    choose('Origin protocol policy', 'match-viewer');
    toggle('Set origin SSL protocols');
    chooseMany('Origin SSL protocols', ['TLSv1.2', 'TLSv1.1']);
    choose('IP address type', 'dualstack');
    enter('Origin read timeout (seconds)', '60');
    enter('Origin keepalive timeout (seconds)', '7');
    await chooseHeld('Client certificate', CERTIFICATE);
    submit();
    expect(saved).toHaveBeenCalledExactlyOnceWith({
      Origins: origins(
        origin('origin ID', 'https://outside.test/path', {
          OriginPath: '/static',
          CustomOriginConfig: {
            HTTPPort: 8080,
            HTTPSPort: 8443,
            OriginProtocolPolicy: 'match-viewer',
            OriginSslProtocols: { Quantity: 2, Items: ['TLSv1.2', 'TLSv1.1'] },
            IpAddressType: 'dualstack',
            OriginReadTimeout: 60,
            OriginKeepaliveTimeout: 7,
            OriginMtlsConfig: { ClientCertificateArn: CERTIFICATE },
          },
        }),
      ),
      OriginGroups: undefined,
    });
  });

  it('counts newly supplied lists, including empty lists, and omits unset settings', () => {
    const config = { HTTPPort: 80, HTTPSPort: 443, OriginProtocolPolicy: 'https-only' } as const;
    const saved = mount(
      origins(
        origin('primary', 'example.test', { CustomOriginConfig: config }),
        origin('secondary', 'spare.test', { CustomOriginConfig: config }),
      ),
    );
    for (const index of [0, 1]) {
      toggle('Set origin SSL protocols', index);
      openSection('Custom headers', index);
      toggle('Set custom headers', index);
    }
    chooseMany('Origin SSL protocols', ['TLSv1', 'TLSv1.2']);
    const add = screen.getAllByRole('button', { name: 'Add header' })[0];
    if (!add) throw new Error('Missing first origin header editor');
    fireEvent.click(add);
    fireEvent.click(add);
    enter('Header name', 'X-First', 0);
    enter('Header value', 'one', 0);
    enter('Header name', 'X-Second', 1);
    submit();
    expect(saved).toHaveBeenCalledExactlyOnceWith({
      Origins: origins(
        origin('primary', 'example.test', {
          CustomOriginConfig: { ...config, OriginSslProtocols: { Quantity: 2, Items: ['TLSv1', 'TLSv1.2'] } },
          CustomHeaders: {
            Quantity: 2,
            Items: [
              { HeaderName: 'X-First', HeaderValue: 'one' },
              { HeaderName: 'X-Second', HeaderValue: '' },
            ],
          },
        }),
        origin('secondary', 'spare.test', {
          CustomOriginConfig: { ...config, OriginSslProtocols: { Quantity: 0, Items: [] } },
          CustomHeaders: { Quantity: 0, Items: [] },
        }),
      ),
      OriginGroups: undefined,
    });
  });

  it('derives the S3 domain from the selected bucket and sends the read timeout', async () => {
    readChoices.mockResolvedValue({ items: [item('assets.bucket', 'Dec 23, 2026')] });
    const saved = mount(origins(primary));
    choose('Origin kind', 's3');
    await chooseHeld('S3 bucket', 'assets.bucket');
    enter('Origin read timeout (seconds)', '30');
    submit();
    expect(saved).toHaveBeenCalledExactlyOnceWith({
      Origins: origins(
        origin('primary', 'assets.bucket.s3.amazonaws.com', {
          S3OriginConfig: { OriginAccessIdentity: '', OriginReadTimeout: 30 },
        }),
      ),
      OriginGroups: undefined,
    });
  });

  it.each([
    {
      access: 'identity',
      label: 'Origin access identity',
      value: 'identity-2',
      identity: IDENTITY_PREFIX + 'identity-2',
      control: undefined,
    },
    { access: 'control', label: 'S3 origin access control', value: 'control-2', identity: '', control: 'control-2' },
    { access: 'none', label: undefined, value: undefined, identity: '', control: undefined },
  ])('sends only the chosen S3 association ($access)', async ({ access, label, value, identity, control }) => {
    if (value !== undefined) readChoices.mockResolvedValue({ items: [item(value)] });
    const previous =
      access === 'control' ? { OriginAccessIdentity: IDENTITY_PREFIX + 'identity-1' } : { OriginAccessIdentity: '' };
    const saved = mount(
      origins(
        origin('primary', 'assets.s3.us-east-1.amazonaws.com', {
          S3OriginConfig: previous,
          ...(access === 'control' ? {} : { OriginAccessControlId: 'control-1' }),
        }),
      ),
    );
    choose('S3 origin access', access);
    if (label && value) await chooseHeld(label, value);
    submit();
    expect(saved).toHaveBeenCalledExactlyOnceWith({
      Origins: origins(
        origin('primary', 'assets.s3.us-east-1.amazonaws.com', {
          S3OriginConfig: { OriginAccessIdentity: identity },
          ...(control ? { OriginAccessControlId: control } : {}),
        }),
      ),
      OriginGroups: undefined,
    });
  });

  it.each(['none', 'identity'] as const)(
    'restores empty and absent S3 controls after reordering and returning to %s',
    async (access) => {
      readChoices.mockResolvedValue({ items: [item('control-1')] });
      const config = { OriginAccessIdentity: access === 'identity' ? IDENTITY_PREFIX + 'identity-1' : '' };
      const empty = origin('duplicate', 'empty.s3.amazonaws.com', {
        S3OriginConfig: config,
        OriginAccessControlId: '',
      });
      const absent = origin('duplicate', 'absent.s3.amazonaws.com', { S3OriginConfig: config });
      const saved = mount(origins(empty, absent));

      click('Move origin 2 up');
      choose('S3 origin access', 'control', 0);
      choose('S3 origin access', 'control', 1);
      await chooseHeld('S3 origin access control', 'control-1', 0);
      await chooseHeld('S3 origin access control', 'control-1', 1);
      choose('S3 origin access', access, 0);
      choose('S3 origin access', access, 1);
      submit();

      expect(saved.mock.lastCall?.[0]?.Origins).toStrictEqual(origins(absent, empty));
    },
  );

  it('preserves an empty S3 control when replacing the access identity', async () => {
    readChoices.mockResolvedValue({ items: [item('identity-2')] });
    const original = origin('primary', 'assets.s3.amazonaws.com', {
      S3OriginConfig: { OriginAccessIdentity: IDENTITY_PREFIX + 'identity-1' },
      OriginAccessControlId: '',
    });
    const saved = mount(origins(original));

    await chooseHeld('Origin access identity', 'identity-2');
    submit();

    expect(saved.mock.lastCall?.[0]?.Origins).toStrictEqual(
      origins({ ...original, S3OriginConfig: { OriginAccessIdentity: IDENTITY_PREFIX + 'identity-2' } }),
    );
  });

  it('omits a reverted origin path and access control on create', async () => {
    readChoices.mockImplementation(async (operation: string) => ({
      items: [item(operation === 'ListBuckets' ? 'assets' : 'control-1')],
    }));
    const saved = mount();

    click('Add origin');
    enter('Origin ID', 'primary');
    choose('Origin kind', 's3');
    await chooseHeld('S3 bucket', 'assets');
    enter('Origin path', '/temporary');
    enter('Origin path', '');
    choose('S3 origin access', 'control');
    await chooseHeld('S3 origin access control', 'control-1');
    choose('S3 origin access', 'none');
    submit();

    expect(saved.mock.lastCall?.[0]?.Origins).toStrictEqual(
      origins(origin('primary', 'assets.s3.amazonaws.com', { S3OriginConfig: { OriginAccessIdentity: '' } })),
    );
  });

  it('takes a VPC choice and keeps its domain independent of the chosen ID', async () => {
    readChoices.mockResolvedValue({ items: [item('vo-held', 'Ingress · Deployed · 000000000000')] });
    const saved = mount(origins(primary));
    choose('Origin kind', 'vpc');
    await chooseHeld('VPC origin', 'vo-held');
    enter('Owner account ID', '000000000000');
    enter('Origin read timeout (seconds)', '30');
    enter('Origin keepalive timeout (seconds)', '5');
    submit();
    expect(saved).toHaveBeenCalledExactlyOnceWith({
      Origins: origins(
        origin('primary', 'example.test', {
          VpcOriginConfig: {
            VpcOriginId: 'vo-held',
            OwnerAccountId: '000000000000',
            OriginReadTimeout: 30,
            OriginKeepaliveTimeout: 5,
          },
        }),
      ),
      OriginGroups: undefined,
    });
  });

  it('keeps both timeouts, attempts, a shield region, false and zero', () => {
    const saved = mount(origins(primary));
    openSection('Connection and Origin Shield');
    enter('Connection attempts', '3');
    enter('Connection timeout (seconds)', '8');
    enter('Response completion timeout (seconds)', '0');
    choose('Origin Shield', 'false');
    enter('Origin Shield Region', 'eu-west-1');
    submit();
    expect(saved).toHaveBeenCalledExactlyOnceWith({
      Origins: origins(
        origin('primary', 'example.test', {
          ConnectionAttempts: 3,
          ConnectionTimeout: 8,
          ResponseCompletionTimeout: 0,
          OriginShield: { Enabled: false, OriginShieldRegion: 'eu-west-1' },
        }),
      ),
      OriginGroups: undefined,
    });
  });

  const headers = {
    Quantity: 2,
    Items: [
      { HeaderName: 'X-First', HeaderValue: 'first value' },
      { HeaderName: 'X-Second', HeaderValue: 'second value' },
    ],
  };

  it('reveals only the requested header and saves both original values', () => {
    const before = origins(origin('primary', 'example.test', { CustomHeaders: headers }));
    const saved = mount(before);
    openSection('Custom headers');
    const inputs = [0, 1].map((index) => inputControl('Header value', index)?.findNativeInput().getElement());
    inputs.forEach((input) => expect(input).toHaveAttribute('type', 'password'));
    click('Show value for header 1');
    expect(inputs[0]).toHaveAttribute('type', 'text');
    expect(inputs[0]).toHaveValue('first value');
    expect(inputs[1]).toHaveAttribute('type', 'password');
    click('Hide value for header 1');
    expect(inputs[0]).toHaveAttribute('type', 'password');
    submit();
    expect(saved).toHaveBeenCalledExactlyOnceWith({ Origins: before, OriginGroups: undefined });
  });

  it('moves origins with their own headers and their disclosure state', () => {
    const withHeaders = origin('primary', 'example.test', { CustomHeaders: headers });
    const saved = mount(origins(withHeaders, secondary));
    openSection('Custom headers');
    click('Show value for header 1');
    click('Move origin 1 down');
    expect(inputControl('Origin ID', 0)?.getInputValue()).toBe('secondary');
    expect(inputControl('Header value')?.findNativeInput().getElement()).toHaveAttribute('type', 'text');
    expect(screen.getByRole('button', { name: 'Hide value for header 1' })).toHaveAccessibleDescription('Origin 2');
    submit();
    expect(saved).toHaveBeenCalledExactlyOnceWith({
      Origins: origins(secondary, withHeaders),
      OriginGroups: undefined,
    });
  });

  it('identifies repeated header actions by origin while keeping values masked independently', () => {
    const first = origin('primary', 'example.test', { CustomHeaders: headers });
    const second = origin('secondary', 'spare.test', {
      CustomHeaders: { Quantity: 1, Items: [{ HeaderName: 'X-Spare', HeaderValue: 'spare value' }] },
    });
    const saved = mount(origins(first, second));
    openSection('Custom headers', 0);
    openSection('Custom headers', 1);
    const firstValue = screen.getByDisplayValue('first value');
    const spareValue = screen.getByDisplayValue('spare value');
    expect(firstValue).toHaveAttribute('type', 'password');
    expect(spareValue).toHaveAttribute('type', 'password');
    expect(screen.getByRole('button', { name: 'Show value for header 1', description: 'Origin 1' })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Show value for header 1', description: 'Origin 2' }));
    expect(firstValue).toHaveAttribute('type', 'password');
    expect(spareValue).toHaveAttribute('type', 'text');
    fireEvent.click(screen.getByRole('button', { name: 'Hide value for header 1', description: 'Origin 2' }));
    expect(spareValue).toHaveAttribute('type', 'password');
    expect(screen.getByRole('button', { name: 'Remove header 1', description: 'Origin 1' })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Remove header 1', description: 'Origin 2' }));
    expect(firstValue).toBeInTheDocument();
    expect(spareValue).not.toBeInTheDocument();
    submit();
    expect(saved).toHaveBeenCalledExactlyOnceWith({
      Origins: origins(first, { ...second, CustomHeaders: { Quantity: 0, Items: [] } }),
      OriginGroups: undefined,
    });
  });

  it('names both header inputs by origin and header position as the rows change', () => {
    const first = origin('primary', 'example.test', { CustomHeaders: headers });
    const second = origin('secondary', 'spare.test', {
      CustomHeaders: { Quantity: 1, Items: [{ HeaderName: 'X-Spare', HeaderValue: 'spare value' }] },
    });
    mount(origins(first, second));
    openSection('Custom headers', 0);
    openSection('Custom headers', 1);

    const expectHeader = (position: string, name: string, value: string) => {
      const nameInput = screen.getByRole('textbox', { name: `Header name ${position}` });
      const valueInput = screen.getByLabelText(`Header value ${position}`);
      expect(nameInput).toHaveValue(name);
      expect(valueInput).toHaveAccessibleName(`Header value ${position}`);
      expect(valueInput).not.toHaveAccessibleDescription();
      expect(valueInput).toHaveAttribute('type', 'password');
      expect(valueInput).toHaveAttribute('autocomplete', 'off');
      expect(valueInput).toHaveValue(value);
      expect(screen.queryByText(value, { exact: true })).not.toBeInTheDocument();
    };

    expectHeader('Origin 1 Header 1', 'X-First', 'first value');
    expectHeader('Origin 1 Header 2', 'X-Second', 'second value');
    expectHeader('Origin 2 Header 1', 'X-Spare', 'spare value');

    click('Move origin 1 down');
    expectHeader('Origin 1 Header 1', 'X-Spare', 'spare value');
    expectHeader('Origin 2 Header 1', 'X-First', 'first value');
    expectHeader('Origin 2 Header 2', 'X-Second', 'second value');

    fireEvent.click(screen.getByRole('button', { name: 'Remove header 1', description: 'Origin 2' }));
    expectHeader('Origin 2 Header 1', 'X-Second', 'second value');
    expect(screen.queryByLabelText('Header value Origin 2 Header 2')).not.toBeInTheDocument();
  });

  it('keeps a revealed origin and its connection section open after repair while valid rows stay collapsed', () => {
    const saved = mount(origins(primary, secondary));
    const first = screen.getByRole('button', { name: 'Origin 1' });
    const second = screen.getByRole('button', { name: 'Origin 2' });
    const options = screen.getAllByRole('button', { name: 'Connection and Origin Shield' })[0];
    openSection('Connection and Origin Shield');
    enter('Connection attempts', '0');
    openSection('Connection and Origin Shield');
    click('Origin 1');
    click('Origin 2');
    expect(first).toHaveAttribute('aria-expanded', 'false');
    expect(second).toHaveAttribute('aria-expanded', 'false');

    submit();

    expect(first).toHaveAttribute('aria-expanded', 'true');
    expect(options).toHaveAttribute('aria-expanded', 'true');
    expect(second).toHaveAttribute('aria-expanded', 'false');
    expect(field('Connection attempts').findError()?.getElement()).toBeVisible();
    expect(inputControl('Connection attempts')?.findNativeInput().getElement()).toHaveAttribute('aria-invalid', 'true');
    expect(saved).not.toHaveBeenCalled();

    enter('Connection attempts', '2');
    expect(first).toHaveAttribute('aria-expanded', 'true');
    expect(options).toHaveAttribute('aria-expanded', 'true');
    expect(second).toHaveAttribute('aria-expanded', 'false');
    expect(field('Connection attempts').findError()).toBeNull();

    openSection('Connection and Origin Shield');
    expect(options).toHaveAttribute('aria-expanded', 'false');
    click('Origin 1');
    expect(first).toHaveAttribute('aria-expanded', 'false');
    submit();
    expect(saved).toHaveBeenCalledOnce();
  });

  it('keeps focus and accepts continued domain typing in a collapsed origin revealed on submit', async () => {
    const saved = mount(origins(primary, secondary));
    enter('Origin domain', '', 1);
    const section = screen.getByRole('button', { name: 'Origin 2' });
    click('Origin 2');
    expect(section).toHaveAttribute('aria-expanded', 'false');

    submit();
    expect(section).toHaveAttribute('aria-expanded', 'true');
    expect(field('Origin domain', 1).findError()?.getElement()).toHaveTextContent('Enter an origin domain.');
    expect(saved).not.toHaveBeenCalled();

    const domain = within(screen.getByRole('group', { name: 'Origin 2' })).getByRole('textbox', {
      name: 'Origin domain',
    });
    domain.focus();
    const user = userEvent.setup();
    await user.keyboard('x');
    expect(field('Origin domain', 1).findError()).toBeNull();
    expect(section).toHaveAttribute('aria-expanded', 'true');
    expect(domain).toHaveFocus();
    await user.keyboard('.example.test');
    expect(domain).toHaveValue('x.example.test');
    expect(domain).toHaveFocus();

    click('Origin 2');
    expect(section).toHaveAttribute('aria-expanded', 'false');
    submit();
    expect(saved).toHaveBeenCalledExactlyOnceWith({
      Origins: origins(primary, origin('secondary', 'x.example.test')),
      OriginGroups: undefined,
    });
  });

  it('keeps the revealed custom headers section open after repairing a header name', async () => {
    const saved = mount(origins(primary));
    click('Custom headers');
    toggle('Set custom headers');
    click('Add header');
    const section = screen.getByRole('button', { name: 'Custom headers' });
    click('Custom headers');
    expect(section).toHaveAttribute('aria-expanded', 'false');

    submit();
    expect(section).toHaveAttribute('aria-expanded', 'true');
    expect(field('Header name').findError()?.getElement()).toHaveTextContent('Enter a header name.');
    expect(saved).not.toHaveBeenCalled();

    const name = screen.getByRole('textbox', { name: 'Header name Origin 1 Header 1' });
    expect(name).toHaveAccessibleDescription('Enter a header name.');
    name.focus();
    await userEvent.keyboard('X-Example');
    expect(field('Header name').findError()).toBeNull();
    expect(section).toHaveAttribute('aria-expanded', 'true');
    expect(name).toHaveFocus();

    click('Custom headers');
    expect(section).toHaveAttribute('aria-expanded', 'false');
    submit();
    expect(saved).toHaveBeenCalledExactlyOnceWith({
      Origins: origins({
        ...primary,
        CustomHeaders: { Quantity: 1, Items: [{ HeaderName: 'X-Example', HeaderValue: '' }] },
      }),
      OriginGroups: undefined,
    });
  });

  it.each([
    { count: 0, canAdd: true, canSave: false },
    { count: 1, canAdd: true, canSave: true },
    { count: 100, canAdd: false, canSave: true },
    { count: 101, canAdd: false, canSave: false },
  ])('checks the Add and submit boundaries with $count origins', ({ count, canAdd, canSave }) => {
    const before = origins(...Array.from({ length: count }, (_, index) => origin(String(index + 1))));
    if (count >= 100) keepClassLookups();
    const saved = mount(before);
    const add = screen.getByRole('button', { name: 'Add origin' });
    if (canAdd) expect(add).toBeEnabled();
    else expect(add).toBeDisabled();

    submit();
    if (canSave) {
      expect(screen.queryByText('Use 1 to 100 origins.')).not.toBeInTheDocument();
      expect(saved).toHaveBeenCalledExactlyOnceWith({ Origins: before, OriginGroups: undefined });
    } else {
      expect(screen.getByText('Use 1 to 100 origins.')).toBeVisible();
      expect(saved).not.toHaveBeenCalled();
    }
  });

  it.each([10, 11])('enforces the 10-header limit with %i headers', (count) => {
    const before = origin('primary', 'example.test', {
      CustomHeaders: {
        Quantity: count,
        Items: Array.from({ length: count }, (_, index) => ({ HeaderName: `X-${index}`, HeaderValue: '' })),
      },
    });
    const saved = mount(origins(before));
    openSection('Custom headers');
    expect(screen.getByRole('button', { name: 'Add header' })).toBeDisabled();
    submit();
    if (count === 10) expect(saved).toHaveBeenCalledOnce();
    else {
      expect(inputControl('Header name')?.getInputValue()).toBe('X-0');
      expect(screen.getByText('Use up to 10 custom headers.')).toBeVisible();
      expect(saved).not.toHaveBeenCalled();
    }
  });

  it.each([
    ['Connection attempts', 1, 3, 'Connection and Origin Shield'],
    ['Connection timeout (seconds)', 1, 10, 'Connection and Origin Shield'],
    ['HTTP port', 1, 65535, undefined],
    ['HTTPS port', 1, 65535, undefined],
  ] as const)(
    'uses the inclusive bounds for %s and shows them before and after validation',
    (label, min, max, section) => {
      const saved = mount(
        origins(
          origin('primary', 'example.test', {
            CustomOriginConfig: { HTTPPort: 80, HTTPSPort: 443, OriginProtocolPolicy: 'https-only' },
          }),
        ),
      );
      if (section) openSection(section);
      const message = `Enter a whole number from ${min} to ${max}.`;
      expect(field(label).findConstraint()?.getElement()).toHaveTextContent(message);
      for (const value of [min - 1, max + 1]) {
        enter(label, String(value));
        submit();
        expect(field(label).findError()?.getElement()).toHaveTextContent(message);
        expect(field(label).findConstraint()?.getElement()).toHaveTextContent(message);
        expect(saved).not.toHaveBeenCalled();
      }
      for (const value of [min, max]) {
        enter(label, String(value));
        submit();
        expect(field(label).findError()).toBeNull();
      }
      expect(saved).toHaveBeenCalledTimes(2);
    },
  );

  it.each([
    { kind: 's3', label: 'S3 bucket' },
    { kind: 'vpc', label: 'VPC origin' },
  ])('preserves acronym casing in the $label placeholder', ({ kind, label }) => {
    mount();
    click('Add origin');
    choose('Origin kind', kind);

    expect(select(label).findTrigger().getElement()).toHaveTextContent(`Choose ${label}`);
  });

  describe.each(['create', 'edit'] as const)('%s origin fields', (mode) => {
    it.each([
      {
        kind: 'custom',
        config: { CustomOriginConfig: { HTTPPort: 80, HTTPSPort: 443, OriginProtocolPolicy: 'https-only' } },
        labels: [
          'Origin domain',
          'HTTP port',
          'HTTPS port',
          'Origin protocol policy',
          'Origin SSL protocols',
          'IP address type',
          'Origin keepalive timeout (seconds)',
          'Client certificate',
        ],
      },
      {
        kind: 's3',
        config: { S3OriginConfig: { OriginAccessIdentity: '' } },
        labels: ['S3 bucket', 'S3 origin access'],
      },
      {
        kind: 'vpc',
        config: { VpcOriginConfig: { VpcOriginId: 'vo-starting' } },
        labels: ['Origin domain', 'VPC origin', 'Owner account ID', 'Origin keepalive timeout (seconds)'],
      },
    ] as const)('offers only the R6 fields for a $kind origin', ({ kind, config, labels }) => {
      mount(mode === 'edit' ? origins({ ...primary, ...config }) : undefined);
      if (mode === 'create') {
        click('Add origin');
        choose('Origin kind', kind);
      }
      if (kind === 'custom') toggle('Set origin SSL protocols');
      openSection('Connection and Origin Shield');
      choose('Origin Shield', 'true');
      openSection('Custom headers');
      toggle('Set custom headers');
      click('Add header');

      const expected = [
        'Origin ID',
        'Origin kind',
        'Origin path',
        'Origin read timeout (seconds)',
        'Connection attempts',
        'Connection timeout (seconds)',
        'Response completion timeout (seconds)',
        'Origin Shield',
        'Origin Shield Region',
        'Header name',
        'Header value',
        ...labels,
      ];
      const expectFields = (...extra: string[]) => {
        const fieldLabels = createWrapper(document.body)
          .findAllFormFields()
          .flatMap((wrapper) => {
            const label = wrapper.findLabel()?.getElement();
            if (!label) return [];
            expect(label).toBeVisible();
            return [label.textContent?.trim()];
          });
        expect(fieldLabels.sort()).toEqual([...expected, ...extra].sort());
      };
      const sslToggle = screen.queryByRole('checkbox', { name: 'Set origin SSL protocols' });
      if (kind === 'custom') expect(sslToggle).toBeVisible();
      else expect(sslToggle).not.toBeInTheDocument();
      expectFields();
      if (kind === 's3') {
        choose('S3 origin access', 'identity');
        expectFields('Origin access identity');
        choose('S3 origin access', 'control');
        expectFields('S3 origin access control');
      }
    });
  });

  it('offers only the R6 fixed values and describes selection and omission', () => {
    mount(
      origins(
        origin('primary', 'example.test', {
          CustomOriginConfig: { HTTPPort: 80, HTTPSPort: 443, OriginProtocolPolicy: 'https-only' },
        }),
        origin('bucket', 'assets.s3.amazonaws.com', { S3OriginConfig: { OriginAccessIdentity: '' } }),
      ),
    );
    expectOptions('Origin kind', ['', 'custom', 's3', 'vpc']);
    expectOptions('Origin protocol policy', ['http-only', 'match-viewer', 'https-only']);
    expect(select('Origin protocol policy').findTrigger().getElement()).toHaveTextContent(
      'Sends https-only as the origin protocol policy.',
    );
    expectOptions('IP address type', ['', 'ipv4', 'ipv6', 'dualstack']);
    const ipTypeTrigger = select('IP address type').findTrigger().getElement();
    expect(ipTypeTrigger).toHaveTextContent('Not set');
    expect(ipTypeTrigger).toHaveTextContent('Leaves this setting out of the request.');
    choose('IP address type', 'dualstack');
    expect(ipTypeTrigger).toHaveTextContent('Sends dualstack as the origin IP address type.');
    toggle('Set origin SSL protocols');
    expect(screen.getByText('Choose origin SSL protocols')).toBeVisible();
    expectOptions('Origin SSL protocols', ['SSLv3', 'TLSv1', 'TLSv1.1', 'TLSv1.2'], true);
    openSection('Connection and Origin Shield');
    expectOptions('Origin Shield', ['', 'true', 'false']);
    expectOptions('S3 origin access', ['none', 'identity', 'control']);
  });

  it('blocks a custom origin with missing required fields and reveals their inline errors', () => {
    const saved = mount();
    click('Add origin');
    choose('Origin kind', 'custom');
    submit();
    expect(field('Origin ID').findError()?.getElement()).toHaveTextContent('Enter an origin ID.');
    expect(field('Origin domain').findError()?.getElement()).toHaveTextContent('Enter an origin domain.');
    for (const label of ['HTTP port', 'HTTPS port', 'Origin protocol policy'])
      expect(field(label).findError()).not.toBeNull();
    expect(saved).not.toHaveBeenCalled();
  });

  it('omits optional origin structures when left unset on create', () => {
    const saved = mount();
    click('Add origin');
    enter('Origin ID', 'primary');
    enter('Origin domain', 'example.test');
    submit();
    expect(saved).toHaveBeenCalledExactlyOnceWith({ Origins: origins(primary), OriginGroups: undefined });
  });

  it('clears optional structures with their old children', async () => {
    const saved = mount(
      origins(
        origin('primary', 'example.test', {
          CustomHeaders: headers,
          OriginShield: { Enabled: false, OriginShieldRegion: 'us-east-1' },
          CustomOriginConfig: {
            HTTPPort: 80,
            HTTPSPort: 443,
            OriginProtocolPolicy: 'https-only',
            OriginSslProtocols: { Quantity: 1, Items: ['TLSv1.2'] },
            OriginMtlsConfig: { ClientCertificateArn: CERTIFICATE },
          },
        }),
      ),
    );
    openSection('Custom headers');
    toggle('Set custom headers');
    toggle('Set origin SSL protocols');
    openSection('Connection and Origin Shield');
    choose('Origin Shield', '');
    await chooseHeld('Client certificate', '');
    submit();
    expect(saved).toHaveBeenCalledExactlyOnceWith({
      Origins: origins(
        origin('primary', 'example.test', {
          CustomOriginConfig: { HTTPPort: 80, HTTPSPort: 443, OriginProtocolPolicy: 'https-only' },
        }),
      ),
      OriginGroups: undefined,
    });
  });

  it.each([
    { S3OriginConfig: { OriginAccessIdentity: IDENTITY_PREFIX + 'identity-1' } },
    { S3OriginConfig: { OriginAccessIdentity: '' }, OriginAccessControlId: '' },
    { S3OriginConfig: { OriginAccessIdentity: '' }, OriginAccessControlId: 'control-1' },
  ])('switches away from S3 and restores its original choices on return ($OriginAccessControlId)', (access) => {
    const before = origin('primary', 'assets.s3.us-east-1.amazonaws.com', {
      ...access,
      OriginPath: '/assets',
      ConnectionAttempts: 2,
      ResponseCompletionTimeout: 0,
      CustomHeaders: headers,
    });
    const saved = mount(origins(before));
    choose('Origin kind', 'custom');
    enter('HTTP port', '80');
    enter('HTTPS port', '443');
    choose('Origin protocol policy', 'https-only');
    submit();
    expect(saved).toHaveBeenLastCalledWith({
      Origins: origins(
        origin('primary', 'assets.s3.us-east-1.amazonaws.com', {
          OriginPath: '/assets',
          ConnectionAttempts: 2,
          ResponseCompletionTimeout: 0,
          CustomHeaders: headers,
          CustomOriginConfig: { HTTPPort: 80, HTTPSPort: 443, OriginProtocolPolicy: 'https-only' },
        }),
      ),
      OriginGroups: undefined,
    });
    choose('Origin kind', 's3');
    submit();
    expect(saved).toHaveBeenLastCalledWith({ Origins: origins(before), OriginGroups: undefined });
  });

  it.each([
    {
      kind: 'custom',
      config: {
        CustomOriginConfig: { HTTPPort: 80, HTTPSPort: 443, OriginProtocolPolicy: 'https-only', OriginReadTimeout: 30 },
      },
    },
    {
      kind: 'vpc',
      config: {
        VpcOriginConfig: { VpcOriginId: 'vo-starting', OwnerAccountId: '000000000000', OriginKeepaliveTimeout: 5 },
      },
    },
  ] as const)(
    'restores the opening $kind domain and config after a round trip through S3',
    async ({ kind, config }) => {
      readChoices.mockResolvedValue({ items: [item('replacement-bucket')] });
      const before = origin('primary', 'Exact-Origin.example.test.', { ...config, OriginPath: '/assets' });
      const saved = mount(origins(before));

      choose('Origin kind', 's3');
      await chooseHeld('S3 bucket', 'replacement-bucket');
      submit();
      expect(saved).toHaveBeenCalledExactlyOnceWith({
        Origins: origins(
          origin('primary', 'replacement-bucket.s3.amazonaws.com', {
            OriginPath: '/assets',
            S3OriginConfig: { OriginAccessIdentity: '' },
          }),
        ),
        OriginGroups: undefined,
      });

      choose('Origin kind', kind);
      expect(inputControl('Origin domain')?.getInputValue()).toBe(before.DomainName);
      submit();
      expect(saved).toHaveBeenCalledTimes(2);
      expect(saved.mock.lastCall?.[0]).toStrictEqual({ Origins: origins(before), OriginGroups: undefined });
    },
  );
});

describe('origin groups', () => {
  it('locks both members until the draft contains an origin ID', () => {
    mount();
    click('Add origin group');
    for (const label of ['Primary origin', 'Secondary origin']) {
      expect(select(label).isDisabled()).toBe(true);
      expect(field(label).findConstraint()?.getElement()).toHaveTextContent('Choose an origin ID first.');
    }
    click('Add origin');
    enter('Origin ID', 'available');
    expect(select('Primary origin').isDisabled()).toBe(false);
    expect(readChoices).not.toHaveBeenCalled();
  });

  it('offers current IDs with domains, sends both members in slot order, and exposes group targets', () => {
    const saved = mount(origins(primary, secondary));
    click('Add origin group');
    enter('Origin group ID', 'failover');
    const picker = select('Primary origin');
    picker.openDropdown();
    expect(picker.findDropdown().findOptionByValue('secondary')?.findDescription()?.getElement()).toHaveTextContent(
      'spare.test',
    );
    picker.selectOptionByValue('secondary');
    choose('Secondary origin', 'primary');
    chooseMany('Failover status codes', ['503']);
    submit();
    const expected = groups(group('secondary', 'primary'));
    expect(saved).toHaveBeenCalledExactlyOnceWith({ Origins: origins(primary, secondary), OriginGroups: expected });
    expect(
      originTargetOptions(createOriginsDraft(origins(primary, secondary)), createOriginGroupsDraft(expected)),
    ).toEqual([
      { value: 'primary', label: 'primary', description: 'example.test' },
      { value: 'secondary', label: 'secondary', description: 'spare.test' },
      { value: 'failover', label: 'failover', description: 'secondary → primary' },
    ]);
  });

  it('reveals a collapsed group with missing members on submit and gives a specific error for each empty slot', () => {
    const saved = mount(origins(primary, secondary));
    click('Add origin group');
    enter('Origin group ID', 'failover');
    chooseMany('Failover status codes', ['503']);
    const section = screen.getByRole('button', { name: 'Origin group 1' });
    click('Origin group 1');
    expect(section).toHaveAttribute('aria-expanded', 'false');
    submit();
    expect(section).toHaveAttribute('aria-expanded', 'true');
    expect(select('Primary origin').findTrigger().getElement()).toHaveAttribute('aria-invalid', 'true');
    expect(field('Primary origin').findError()?.getElement()).toHaveTextContent('Choose a primary origin.');
    expect(field('Secondary origin').findError()?.getElement()).toHaveTextContent('Choose a secondary origin.');
    expect(saved).not.toHaveBeenCalled();
  });

  it('offers the R6 failover codes and selection criteria and counts the chosen codes', () => {
    const saved = mount(origins(primary, secondary), groups(group()));
    expectOptions('Failover status codes', FAILOVER_CODES.map(String), true);
    expectOptions('Selection criterion', ['', 'default', 'media-quality-based']);
    chooseMany('Failover status codes', ['400', '416', '429']);
    choose('Selection criterion', 'media-quality-based');
    submit();
    expect(saved).toHaveBeenCalledExactlyOnceWith({
      Origins: origins(primary, secondary),
      OriginGroups: groups({
        ...group(),
        FailoverCriteria: { StatusCodes: { Quantity: 4, Items: [503, 400, 416, 429] } },
        SelectionCriteria: 'media-quality-based',
      }),
    });
  });

  it('reveals the required failover status codes error in a collapsed group on submit', () => {
    const saved = mount(origins(primary, secondary), groups(group()));
    chooseMany('Failover status codes', ['503']);
    const section = screen.getByRole('button', { name: 'Origin group 1' });
    click('Origin group 1');
    expect(section).toHaveAttribute('aria-expanded', 'false');
    submit();
    expect(section).toHaveAttribute('aria-expanded', 'true');
    expect(field('Failover status codes').findError()?.getElement()).toHaveTextContent(
      'Choose at least one failover status code.',
    );
    expect(saved).not.toHaveBeenCalled();
  });

  it('restores the selection in a revealed group when the original ID returns and allows manual collapse', () => {
    const saved = mount(origins(primary, secondary), groups(group()));
    const section = screen.getByRole('button', { name: 'Origin group 1' });
    click('Origin group 1');
    expect(section).toHaveAttribute('aria-expanded', 'false');
    enter('Origin ID', 'renamed');
    expect(section).toHaveAttribute('aria-expanded', 'true');
    const trigger = select('Primary origin').findTrigger().getElement();
    expect(trigger).toHaveTextContent(/^Choose primary origin$/);
    expect(field('Primary origin').findError()?.getElement()).toHaveTextContent(
      'Choose a replacement origin for this group.',
    );
    expect(select('Secondary origin').findTrigger().getElement()).toHaveTextContent(/secondary.*spare\.test/);
    expect(field('Secondary origin').findError()).toBeNull();
    submit();
    expect(saved).not.toHaveBeenCalled();
    expect(readChoices).not.toHaveBeenCalled();

    click('Move origin 1 down');
    enter('Origin ID', 'primary', 1);
    expect(section).toHaveAttribute('aria-expanded', 'true');
    expect(field('Primary origin').findError()).toBeNull();
    expect(select('Primary origin').findTrigger().getElement()).toHaveTextContent(/primary.*example\.test/);
    click('Origin group 1');
    expect(section).toHaveAttribute('aria-expanded', 'false');
    submit();
    expect(saved).toHaveBeenCalledExactlyOnceWith({
      Origins: origins(secondary, primary),
      OriginGroups: groups(group()),
    });
  });

  it('keeps the chosen replacement when the original origin ID returns', () => {
    const replacement = origin('replacement', 'replacement.test');
    const saved = mount(origins(primary, secondary, replacement), groups(group()));
    enter('Origin ID', 'renamed');
    expect(select('Primary origin').findTrigger().getElement()).toHaveTextContent(/^Choose primary origin$/);
    choose('Primary origin', 'replacement');
    enter('Origin ID', 'primary');
    expect(field('Primary origin').findError()).toBeNull();
    expect(select('Primary origin').findTrigger().getElement()).toHaveTextContent(/replacement.*replacement\.test/);
    submit();
    expect(saved).toHaveBeenCalledExactlyOnceWith({
      Origins: origins(primary, secondary, replacement),
      OriginGroups: groups(group('replacement')),
    });
  });

  it('keeps a revealed group open and focused after keyboard repair of a removed member', () => {
    const stored = { ...group('unlisted'), Id: 'stored-group' };
    const saved = mount(origins(primary, secondary), groups(group(), stored));
    const section = screen.getByRole('button', { name: 'Origin group 1' });
    click('Origin group 1');
    expect(section).toHaveAttribute('aria-expanded', 'false');
    click('Move origin 1 down');
    expect(section).toHaveAttribute('aria-expanded', 'false');
    click('Remove origin 2');
    expect(section).toHaveAttribute('aria-expanded', 'true');
    const trigger = select('Primary origin').findTrigger().getElement();
    expect(trigger).toHaveTextContent(/primary.*No longer an origin of this distribution/);
    expect(field('Primary origin').findError()?.getElement()).toHaveTextContent(
      'Choose a replacement origin for this group.',
    );
    expect(select('Secondary origin').findTrigger().getElement()).toHaveTextContent(/secondary.*spare\.test/);
    expect(field('Secondary origin').findError()).toBeNull();
    expect(select('Primary origin', 1).findTrigger().getElement()).toHaveTextContent(
      /unlisted.*Not in the emulator's list/,
    );
    expect(field('Primary origin', 1).findError()).toBeNull();
    submit();
    expect(saved).not.toHaveBeenCalled();
    expect(readChoices).not.toHaveBeenCalled();

    act(() => trigger.focus());
    fireEvent.keyDown(trigger, { key: 'ArrowDown', code: 'ArrowDown', keyCode: 40 });
    const choices = screen.getByRole('listbox');
    expect(choices).toHaveFocus();
    fireEvent.keyDown(choices, { key: 'ArrowDown', code: 'ArrowDown', keyCode: 40 });
    fireEvent.keyDown(choices, { key: 'Enter', code: 'Enter', keyCode: 13 });
    expect(section).toHaveAttribute('aria-expanded', 'true');
    expect(trigger).toHaveFocus();
    expect(trigger).toHaveTextContent(/secondary.*spare\.test/);
    expect(field('Primary origin').findError()).toBeNull();
    click('Origin group 1');
    expect(section).toHaveAttribute('aria-expanded', 'false');
    submit();
    expect(saved).toHaveBeenCalledExactlyOnceWith({
      Origins: origins(secondary),
      OriginGroups: groups(group('secondary'), stored),
    });
  });

  it('preserves both chosen members when their origins stay on the form', () => {
    const saved = mount(origins(primary, secondary), groups(group()));
    enter('Origin domain', 'different.example');
    click('Move origin 1 down');
    expect(select('Primary origin').findTrigger().getElement()).toHaveTextContent('different.example');
    expect(select('Secondary origin').findTrigger().getElement()).toHaveTextContent('spare.test');
    submit();
    expect(saved).toHaveBeenCalledExactlyOnceWith({
      Origins: origins(secondary, origin('primary', 'different.example')),
      OriginGroups: groups(group()),
    });
  });

  it('shows offered group fields on create and edit without quantity, wrappers or a third member', () => {
    const saved = mount(origins(primary, secondary), groups(group()));
    click('Add origin group');
    for (const label of [
      'Origin group ID',
      'Primary origin',
      'Secondary origin',
      'Failover status codes',
      'Selection criterion',
    ]) {
      expect(field(label, 0)).toBeDefined();
      expect(field(label, 1)).toBeDefined();
    }
    expect(screen.queryByText('Third origin', { exact: true })).toBeNull();
    expect(screen.queryByText('Quantity', { exact: true })).toBeNull();
    submit();
    expect(field('Origin group ID', 1).findError()?.getElement()).toHaveTextContent('Enter an origin group ID.');
    expect(saved).not.toHaveBeenCalled();
  });

  it('omits unconfigured groups and drops the optional structure after removing its final group', () => {
    expect(originGroupsOutput(createOriginGroupsDraft())).toBeUndefined();
    const saved = mount(origins(primary, secondary), groups(group()));
    click('Remove origin group 1');
    submit();
    expect(saved).toHaveBeenCalledExactlyOnceWith({ Origins: origins(primary, secondary), OriginGroups: undefined });
  });

  it('shows the stored member with its description when it is in the origin list', () => {
    mount(origins(primary, secondary), groups(group()));
    const picker = select('Primary origin');
    expect(picker.findTrigger().getElement()).toHaveTextContent('example.test');
    picker.openDropdown();
    expect(picker.findDropdown().findOptionByValue('primary')?.findDescription()?.getElement()).toHaveTextContent(
      'example.test',
    );
    expect(picker.findDropdown().findSelectedOptions()).toHaveLength(1);
  });

  it('preserves a stored missing member on an unrelated edit until replaced', () => {
    const saved = mount(origins(primary, secondary), groups(group('unlisted')));
    const picker = select('Primary origin');
    expect(picker.findTrigger().getElement()).toHaveTextContent('unlisted');
    expect(picker.findTrigger().getElement()).toHaveTextContent("Not in the emulator's list");
    picker.openDropdown();
    expect(picker.findDropdown().findOptionByValue('unlisted')).toBeNull();
    picker.closeDropdown();
    enter('Origin path', '/edit');
    submit();
    expect(saved).toHaveBeenLastCalledWith({
      Origins: origins(origin('primary', 'example.test', { OriginPath: '/edit' }), secondary),
      OriginGroups: groups(group('unlisted')),
    });
    choose('Primary origin', 'primary');
    submit();
    expect(saved).toHaveBeenLastCalledWith({
      Origins: origins(origin('primary', 'example.test', { OriginPath: '/edit' }), secondary),
      OriginGroups: groups(group()),
    });
  });
});

const heldFixtures = [
  {
    label: 'S3 bucket',
    operation: 'ListBuckets',
    value: 'assets',
    description: 'Dec 23, 2026',
    rest: { DomainName: 'assets.s3.us-east-1.amazonaws.com', S3OriginConfig: { OriginAccessIdentity: '' } },
    replacement: 'other-bucket',
    edited: { DomainName: 'other-bucket.s3.amazonaws.com' },
  },
  {
    label: 'Origin access identity',
    operation: 'ListCloudFrontOriginAccessIdentities',
    value: 'identity-1',
    description: 'Read-only access',
    rest: {
      DomainName: 'assets.s3.amazonaws.com',
      S3OriginConfig: { OriginAccessIdentity: IDENTITY_PREFIX + 'identity-1' },
    },
    replacement: 'identity-2',
    edited: { S3OriginConfig: { OriginAccessIdentity: IDENTITY_PREFIX + 'identity-2' } },
  },
  {
    label: 'S3 origin access control',
    operation: 'ListOriginAccessControls',
    value: 'control-1',
    description: 'Site access · s3 · always',
    rest: {
      DomainName: 'assets.s3.amazonaws.com',
      S3OriginConfig: { OriginAccessIdentity: '' },
      OriginAccessControlId: 'control-1',
    },
    replacement: 'control-2',
    edited: { OriginAccessControlId: 'control-2' },
  },
  {
    label: 'VPC origin',
    operation: 'ListVpcOrigins',
    value: 'vo-held',
    description: 'Private origin · Deployed · 000000000000',
    rest: { VpcOriginConfig: { VpcOriginId: 'vo-held' } },
    replacement: 'vo-other',
    edited: { VpcOriginConfig: { VpcOriginId: 'vo-other' } },
  },
  {
    label: 'Client certificate',
    operation: 'ListCertificates',
    value: CERTIFICATE,
    description: 'origin.example.test',
    rest: {
      CustomOriginConfig: {
        HTTPPort: 80,
        HTTPSPort: 443,
        OriginProtocolPolicy: 'https-only',
        OriginMtlsConfig: { ClientCertificateArn: CERTIFICATE },
      },
    },
    replacement: CERTIFICATE + '-other',
    edited: {
      CustomOriginConfig: {
        HTTPPort: 80,
        HTTPSPort: 443,
        OriginProtocolPolicy: 'https-only',
        OriginMtlsConfig: { ClientCertificateArn: CERTIFICATE + '-other' },
      },
    },
  },
] satisfies {
  label: string;
  operation: string;
  value: string;
  description: string;
  rest: Partial<Origin>;
  replacement: string;
  edited: Partial<Origin>;
}[];

describe.each(heldFixtures)('$label', ({ label, operation, value, description, rest, replacement, edited }) => {
  const original = origin('primary', 'example.test', rest);

  it('opens with the stored choice selected and reads its real option description', async () => {
    readChoices.mockResolvedValue({ items: [item(value, description)] });
    mount(origins(original));
    const picker = select(label);
    expect(picker.findTrigger().getElement()).toHaveTextContent(value);
    expect(readChoices).not.toHaveBeenCalled();
    picker.openDropdown();
    await waitFor(() => expect(picker.findTrigger().getElement()).toHaveTextContent(description));
    const options = picker.findDropdown();
    expect(options.findOptionByValue(value)?.findDescription()?.getElement()).toHaveTextContent(description);
    expect(options.findSelectedOptions()).toHaveLength(1);
    expect(readChoices).toHaveBeenCalledExactlyOnceWith(operation, undefined);
  });

  it('keeps the stored choice until pagination proves it missing and the developer replaces it', async () => {
    readChoices.mockImplementation(async (_operation: string, token: string | undefined) =>
      token === undefined ? { items: [item('alternate-first')], next: 'next' } : { items: [item('alternate-last')] },
    );
    const saved = mount(origins(original));
    const picker = select(label);
    const trigger = picker.findTrigger().getElement();
    picker.openDropdown();
    await waitFor(() => expect(picker.findDropdown().findOptionByValue('alternate-first')).not.toBeNull());
    expect(trigger).not.toHaveTextContent("Not in the emulator's list");
    click('Load more');
    await waitFor(() => expect(trigger).toHaveTextContent("Not in the emulator's list"));
    expect(trigger).toHaveTextContent(value);
    expect(readChoices).toHaveBeenLastCalledWith(operation, 'next');
    picker.closeDropdown();
    enter('Origin path', '/kept');
    submit();
    expect(saved).toHaveBeenLastCalledWith({
      Origins: origins({ ...original, OriginPath: '/kept' }),
      OriginGroups: undefined,
    });
    readChoices.mockResolvedValue({ items: [item(replacement)] });
    await chooseHeld(label, replacement);
    submit();
    expect(saved).toHaveBeenCalledTimes(2);
    expect(saved).toHaveBeenLastCalledWith({
      Origins: origins({ ...original, ...edited, OriginPath: '/kept' }),
      OriginGroups: undefined,
    });
  });

  it('retains the stored value when lookup fails and retries on request', async () => {
    readChoices.mockRejectedValueOnce(
      new RequestError({ kind: 'other', operation, code: 'LookupFailed', message: 'Read refused' }),
    );
    readChoices.mockResolvedValue({ items: [item(value, description)] });
    mount(origins(original));
    const picker = select(label);
    const trigger = picker.findTrigger().getElement();
    picker.openDropdown();
    await waitFor(() =>
      expect(picker.findDropdown().findFooterRegion()?.getElement()).toHaveTextContent('LookupFailed'),
    );
    expect(trigger).toHaveTextContent(value);
    expect(trigger).not.toHaveTextContent("Not in the emulator's list");
    expect(picker.findErrorRecoveryButton()?.getElement()).toBeVisible();
    picker.findErrorRecoveryButton()?.click();
    await waitFor(() => expect(trigger).toHaveTextContent(description));
  });
});
