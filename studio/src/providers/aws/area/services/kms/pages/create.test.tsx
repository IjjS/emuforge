import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { createMemoryRouter, RouterProvider, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { AreaConnection } from '../../../components/emulator-line';
import AwsArea from '../../../index';
import { keyPath, KEY_LIST_PATH } from '../paths';
import { KEY_CREATE_PATH } from './create';

const KEY_ID = '0f1e2d3c-4b5a-6978-8796-a5b4c3d2e1f0';
const DESCRIPTION = 'Local payments key';
const ALIAS = 'alias/local-payments';
const PAGE = createWrapper(document.body);
let nextPort = 8760;

type Reply = { body: unknown; status?: number };
type Handler = (operation: string) => Reply | Promise<Reply> | undefined;

beforeEach(() => {
  vi.stubGlobal('matchMedia', (media: string) => ({
    media,
    matches: false,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
});

afterEach(() => vi.unstubAllGlobals());

const DEFAULT_REPLIES: Record<string, unknown> = {
  ListKeys: { Keys: [], Truncated: false },
  ListAliases: { Aliases: [], Truncated: false },
  ListResourceTags: { Tags: [], Truncated: false },
};

function metadata() {
  return {
    KeyMetadata: {
      KeyId: KEY_ID,
      Arn: `arn:aws:kms:us-east-1:000000000000:key/${KEY_ID}`,
      KeyManager: 'CUSTOMER',
      KeyState: 'Enabled',
      KeySpec: 'SYMMETRIC_DEFAULT',
      KeyUsage: 'ENCRYPT_DECRYPT',
      Origin: 'AWS_KMS',
      Description: '',
      CreationDate: 1_795_000_000,
    },
  };
}

function openCreate(handler?: Handler) {
  const connection: AreaConnection = {
    engineOrigin: `http://127.0.0.1:${String(nextPort++)}`,
    result: { kind: 'connected', checkedAt: Date.now(), emulator: { port: 9320, endpoint: 'https://127.0.0.1:9320' } },
  };
  const calls = vi.fn<(operation: string, body: unknown) => void>();
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = input instanceof Request ? input : new Request(input, init);
    const reply = (body: unknown, status = 200) =>
      new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/x-amz-json-1.1' } });
    if (new URL(request.url).pathname === '/__emuforge/session') return reply({ token: 'test-session' });
    const operation = request.headers.get('x-amz-target')?.split('.').at(-1) ?? '';
    calls(operation, await request.json());
    const answer = await handler?.(operation);
    if (answer) return reply(answer.body, answer.status);
    return reply(DEFAULT_REPLIES[operation] ?? {});
  });
  function Frame() {
    const { pathname } = useLocation();
    const [visit, setVisit] = useState({ pathname, count: 0 });
    const latest = pathname === visit.pathname ? visit : { pathname, count: visit.count + 1 };
    if (latest !== visit) setVisit(latest);
    return (
      <AwsArea
        headerSelector="#top-bar"
        connection={connection}
        targetGeneration={0}
        routeChanges={latest.count}
        onPageTitle={() => undefined}
        onContentTarget={() => undefined}
      />
    );
  }
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter([{ path: '/aws/*', Component: Frame }], { initialEntries: [KEY_CREATE_PATH] });
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return {
    calls,
    count: (operation: string) => calls.mock.calls.filter(([name]) => name === operation).length,
    router,
  };
}

function descriptionField() {
  const field = area()
    ?.findAllFormFields()
    .find((item) => item.findLabel()?.getElement().textContent === 'Description - optional');
  const control = field?.findControl()?.findTextarea()?.findNativeTextarea();
  if (!control) throw new Error('Missing description field');
  return control.getElement();
}

function enterDescription(value: string) {
  fireEvent.change(descriptionField(), { target: { value } });
}

async function click(name: string) {
  const control = await waitFor(() => {
    const scope = PAGE.findModal()?.findFooter() ?? area();
    if (!scope) throw new Error('Missing action area');
    return within(scope.getElement()).getByRole('button', { name });
  });
  fireEvent.click(control);
}

async function expectList(router: ReturnType<typeof openCreate>['router']) {
  await waitFor(() => expect(heading('Customer managed keys')).toBeVisible());
  expect(router.state.location.pathname).toBe(KEY_LIST_PATH);
}

function area() {
  return PAGE.findAppLayout()?.findContentRegion();
}

function successText() {
  return (
    area()
      ?.findFlashbar()
      ?.findItemsByType('success')
      .map((item) => item.findContent()?.getElement().textContent) ?? []
  );
}

function heading(label: string) {
  return area()
    ?.findAllHeaders()
    .map((header) => header.findHeadingText().getElement())
    .find((heading) => heading.textContent === label);
}

function expectField(label: string, value: string) {
  const field = area()
    ?.findTabs()
    ?.findTabContent()
    ?.findAllKeyValuePairs()
    .flatMap((pairs) => pairs.findItems())
    .find((item) => item.findLabel()?.getElement().textContent === label);
  expect(field?.findValue()?.getElement()).toHaveTextContent(value);
}

function selectTab(id: string) {
  const tab = area()?.findTabs()?.findTabLinkById(id);
  if (!tab) throw new Error(`Missing tab ${id}`);
  fireEvent.click(tab.getElement());
}

function deferredReply() {
  let resolve!: (reply: Reply) => void;
  const promise = new Promise<Reply>((done) => {
    resolve = done;
  });
  return { resolve, promise };
}

const SPEC_USAGES: Record<string, [string, string][]> = {
  SYMMETRIC_DEFAULT: [['ENCRYPT_DECRYPT', 'Encrypt and decrypt. Algorithms: SYMMETRIC_DEFAULT.']],
  ...Object.fromEntries(
    ['RSA_2048', 'RSA_3072', 'RSA_4096'].map((spec) => [
      spec,
      [
        ['ENCRYPT_DECRYPT', 'Encrypt and decrypt. Algorithms: RSAES_OAEP_SHA_1, RSAES_OAEP_SHA_256.'],
        [
          'SIGN_VERIFY',
          'Sign and verify. Algorithms: RSASSA_PKCS1_V1_5_SHA_256, RSASSA_PKCS1_V1_5_SHA_384, RSASSA_PKCS1_V1_5_SHA_512, RSASSA_PSS_SHA_256, RSASSA_PSS_SHA_384, RSASSA_PSS_SHA_512.',
        ],
      ],
    ]),
  ),
  ECC_NIST_P256: [
    ['SIGN_VERIFY', 'Sign and verify. Algorithms: ECDSA_SHA_256.'],
    ['KEY_AGREEMENT', 'Derive shared secrets. Algorithm: ECDH.'],
  ],
  ECC_NIST_P384: [
    ['SIGN_VERIFY', 'Sign and verify. Algorithms: ECDSA_SHA_384.'],
    ['KEY_AGREEMENT', 'Derive shared secrets. Algorithm: ECDH.'],
  ],
  ECC_NIST_P521: [
    ['SIGN_VERIFY', 'Sign and verify. Algorithms: ECDSA_SHA_512.'],
    ['KEY_AGREEMENT', 'Derive shared secrets. Algorithm: ECDH.'],
  ],
  ECC_SECG_P256K1: [['SIGN_VERIFY', 'Sign and verify. Algorithms: ECDSA_SHA_256.']],
  ECC_NIST_EDWARDS25519: [['SIGN_VERIFY', 'Sign and verify. Algorithms: ED25519_PH_SHA_512, ED25519_SHA_512.']],
  HMAC_224: [['GENERATE_VERIFY_MAC', 'Generate and verify MACs. Algorithms: HMAC_SHA_224.']],
  HMAC_256: [['GENERATE_VERIFY_MAC', 'Generate and verify MACs. Algorithms: HMAC_SHA_256.']],
  HMAC_384: [['GENERATE_VERIFY_MAC', 'Generate and verify MACs. Algorithms: HMAC_SHA_384.']],
  HMAC_512: [['GENERATE_VERIFY_MAC', 'Generate and verify MACs. Algorithms: HMAC_SHA_512.']],
  SM2: [
    ['ENCRYPT_DECRYPT', 'Encrypt and decrypt. Algorithms: SM2PKE.'],
    ['SIGN_VERIFY', 'Sign and verify. Algorithms: SM2DSA.'],
    ['KEY_AGREEMENT', 'Derive shared secrets. Algorithm: ECDH.'],
  ],
  ML_DSA_44: [['SIGN_VERIFY', 'Sign and verify. Algorithms: ML_DSA_SHAKE_256.']],
  ML_DSA_65: [['SIGN_VERIFY', 'Sign and verify. Algorithms: ML_DSA_SHAKE_256.']],
  ML_DSA_87: [['SIGN_VERIFY', 'Sign and verify. Algorithms: ML_DSA_SHAKE_256.']],
  ML_KEM_512: [['ENCAPSULATE_DECAPSULATE', 'Encapsulate and decapsulate shared secrets.']],
  ML_KEM_768: [['ENCAPSULATE_DECAPSULATE', 'Encapsulate and decapsulate shared secrets.']],
  ML_KEM_1024: [['ENCAPSULATE_DECAPSULATE', 'Encapsulate and decapsulate shared secrets.']],
};

const SPEC_SENTENCES: Record<string, string> = {
  SYMMETRIC_DEFAULT: 'Encrypt and decrypt.',
  RSA_2048: 'Encrypt and decrypt, or sign and verify.',
  ECC_NIST_P256: 'Sign and verify, or derive shared secrets.',
  ECC_SECG_P256K1: 'Sign and verify.',
  HMAC_256: 'Generate and verify MACs.',
  SM2: 'Encrypt and decrypt, sign and verify, or derive shared secrets.',
  ML_DSA_65: 'Sign and verify.',
  ML_KEM_768: 'Encapsulate and decapsulate shared secrets.',
};

function selectOf(label: string) {
  const select = area()
    ?.findAllFormFields()
    .find((item) => item.findLabel()?.getElement().textContent === label)
    ?.findControl()
    ?.findSelect();
  if (!select) throw new Error(`Missing ${label} field`);
  return select;
}

function chooseOption(label: string, value: string) {
  const select = selectOf(label);
  act(() => select.openDropdown());
  act(() => select.selectOptionByValue(value));
}

function optionsOf(label: string) {
  const select = selectOf(label);
  act(() => select.openDropdown());
  const options = select
    .findDropdown()
    .findOptions()
    .map((option): [string, string] => [
      option.findLabel().getElement().textContent ?? '',
      option.findDescription()?.getElement().textContent ?? '',
    ]);
  act(() => select.closeDropdown());
  return options;
}

const triggerOf = (label: string) => selectOf(label).findTrigger().getElement();

function createCalls(calls: ReturnType<typeof openCreate>['calls']) {
  return calls.mock.calls.filter(([operation]) => operation === 'CreateKey');
}

describe('Create key', () => {
  it('opens the returned key with Key created. when its alias read answers before its metadata', async () => {
    const detail = deferredReply();
    const { calls, count, router } = openCreate((operation) => {
      if (operation === 'CreateKey') return { body: metadata() };
      if (operation === 'DescribeKey') return detail.promise;
      if (operation === 'ListAliases') return { body: { Aliases: [{ AliasName: ALIAS, TargetKeyId: KEY_ID }] } };
    });
    await waitFor(() => expect(heading('Create key')).toBeVisible());

    await click('Create key');

    await waitFor(() => expect(router.state.location.pathname).toBe(keyPath(KEY_ID)));
    await waitFor(() => expect(calls).toHaveBeenCalledWith('DescribeKey', { KeyId: KEY_ID }));
    await waitFor(() => expect(successText()).toEqual(['Key created.']));
    expect(heading('Key metadata')).toBeUndefined();
    selectTab('labels');
    await waitFor(() => {
      const rows = area()?.findTabs()?.findTabContent()?.findTable()?.findRows();
      const aliasRow = rows?.find((row) => row.getElement().textContent?.includes(ALIAS));
      expect(aliasRow?.getElement()).toBeVisible();
    });

    await act(async () => {
      detail.resolve({
        body: { KeyMetadata: { ...metadata().KeyMetadata, Description: 'Description returned by DescribeKey' } },
      });
    });

    selectTab('details');
    await waitFor(() => expect(heading('Key metadata')).toBeVisible());
    expectField('Key ID', KEY_ID);
    expectField('Status', 'Enabled');
    expectField('Description', 'Description returned by DescribeKey');
    expect(successText()).toEqual(['Key created.']);
    expect(count('CreateKey')).toBe(1);
    expect(calls).toHaveBeenCalledWith('CreateKey', {
      KeySpec: 'SYMMETRIC_DEFAULT',
      KeyUsage: 'ENCRYPT_DECRYPT',
      Origin: 'AWS_KMS',
    });
    expect(calls).toHaveBeenCalledWith('DescribeKey', { KeyId: KEY_ID });
  });

  it('keeps the description and shows the reason when creation is refused', async () => {
    const reason = 'The description is not accepted by the local emulator.';
    const { router, count } = openCreate((operation) =>
      operation === 'CreateKey' ? { body: { __type: 'ValidationException', message: reason }, status: 400 } : undefined,
    );
    await waitFor(() => expect(heading('Create key')).toBeVisible());
    enterDescription(DESCRIPTION);

    await click('Create key');

    await waitFor(() => {
      const notice = area()?.findFlashbar()?.findItemsByType('error')[0];
      expect(notice?.findHeader()?.getElement()).toHaveTextContent('Key creation failed');
      expect(notice?.findContent()?.getElement()).toHaveTextContent('ValidationException');
      expect(notice?.findContent()?.getElement()).toHaveTextContent(reason);
    });
    expect(descriptionField()).toHaveValue(DESCRIPTION);
    expect(router.state.location.pathname).toBe(KEY_CREATE_PATH);
    expect(count('CreateKey')).toBe(1);
    expect(successText()).toEqual([]);
  });

  it('reports CreateKey returning 501 in the area flash and keeps the draft and disabled action', async () => {
    const { router, count } = openCreate((operation) =>
      operation === 'CreateKey' ? { body: { __type: 'NotImplemented' }, status: 501 } : undefined,
    );
    await waitFor(() => expect(heading('Create key')).toBeVisible());
    enterDescription(DESCRIPTION);

    await click('Create key');

    await waitFor(() => {
      const notice = area()?.findFlashbar()?.findItemsByType('info')[0];
      expect(notice?.findHeader()?.getElement()).toHaveTextContent('Not implemented by the emulator');
      expect(notice?.findContent()?.getElement()).toHaveTextContent('CreateKey');
    });
    const submit = area()
      ?.findAllButtons()
      .find((button) => button.findTextRegion()?.getElement().textContent === 'Create key');
    expect(submit?.getElement()).toBeVisible();
    expect(submit?.isDisabled()).toBe(true);
    expect(descriptionField()).toHaveValue(DESCRIPTION);
    await click('Create key');
    expect(count('CreateKey')).toBe(1);
    expect(router.state.location.pathname).toBe(KEY_CREATE_PATH);
    expect(successText()).toEqual([]);
  });

  it.each([false, true])(
    'keeps focus visible on failure when focus moved before the response: %s',
    async (moveFocus) => {
      const reply = deferredReply();
      const { count } = openCreate((operation) => (operation === 'CreateKey' ? reply.promise : undefined));
      await waitFor(() => expect(heading('Create key')).toBeVisible());
      const submit = area()
        ?.findAllButtons()
        .find((button) => button.findTextRegion()?.getElement().textContent === 'Create key')
        ?.getElement();
      if (!submit) throw new Error('Missing Create key button');
      const scroll = vi.fn();
      Object.defineProperty(submit, 'scrollIntoView', { value: scroll });
      submit.focus();
      fireEvent.click(submit);
      await waitFor(() => expect(count('CreateKey')).toBe(1));

      const breadcrumb = PAGE.findBreadcrumbGroup()?.findBreadcrumbLink(1)?.getElement();
      if (!breadcrumb) throw new Error('Missing breadcrumb link');
      if (moveFocus) breadcrumb.focus();
      const expectedFocus = moveFocus ? breadcrumb : submit;
      expect(expectedFocus).toHaveFocus();

      await act(async () => {
        reply.resolve({ body: { __type: 'ValidationException', message: 'Create refused' }, status: 400 });
      });

      await waitFor(() => expect(area()?.findFlashbar()?.findItemsByType('error')[0]?.getElement()).toBeVisible());
      expect(expectedFocus).toHaveFocus();
      expect(scroll).toHaveBeenCalledTimes(moveFocus ? 0 : 1);
    },
  );

  it('returns to the key list without creating a key when an untouched form is canceled', async () => {
    const { router, count } = openCreate();
    await waitFor(() => expect(heading('Create key')).toBeVisible());

    await click('Cancel');

    await expectList(router);
    expect(PAGE.findModal()).toBeNull();
    expect(count('CreateKey')).toBe(0);
  });

  it('asks before discarding an edited form, keeps it on Keep editing and leaves on Discard', async () => {
    const { router, count } = openCreate();
    await waitFor(() => expect(heading('Create key')).toBeVisible());
    enterDescription(DESCRIPTION);

    await click('Cancel');
    await waitFor(() => expect(PAGE.findModal()?.getElement()).toBeVisible());
    await click('Keep editing');
    await waitFor(() => expect(PAGE.findModal()).toBeNull());
    expect(descriptionField()).toHaveValue(DESCRIPTION);
    expect(router.state.location.pathname).toBe(KEY_CREATE_PATH);

    await click('Cancel');
    await waitFor(() => expect(PAGE.findModal()?.getElement()).toBeVisible());
    await click('Discard');

    await expectList(router);
    expect(count('CreateKey')).toBe(0);
  });

  describe('the kind of key', () => {
    it('starts on SYMMETRIC_DEFAULT and ENCRYPT_DECRYPT and offers the 20 specs, each with its usages', async () => {
      openCreate();
      await waitFor(() => expect(heading('Create key')).toBeVisible());

      expect(triggerOf('Key spec')).toHaveTextContent('SYMMETRIC_DEFAULT');
      expect(triggerOf('Key usage')).toHaveTextContent('ENCRYPT_DECRYPT');
      const specs = optionsOf('Key spec');
      expect(specs.map(([name]) => name)).toEqual(Object.keys(SPEC_USAGES));
      expect(specs).toHaveLength(20);
      for (const [name, sentence] of specs) {
        if (name in SPEC_SENTENCES) expect(sentence).toBe(SPEC_SENTENCES[name]);
        expect(sentence).not.toBe('');
      }
    });

    it.each(Object.entries(SPEC_USAGES))(
      'offers for %s exactly its usages with their algorithms',
      async (spec, usages) => {
        openCreate();
        await waitFor(() => expect(heading('Create key')).toBeVisible());

        chooseOption('Key spec', spec);

        expect(optionsOf('Key usage')).toEqual(usages);
      },
    );

    it('keeps a usage the new spec takes, sets a lone usage and clears one it does not take', async () => {
      const { calls } = openCreate();
      await waitFor(() => expect(heading('Create key')).toBeVisible());

      chooseOption('Key spec', 'RSA_2048');
      chooseOption('Key usage', 'SIGN_VERIFY');
      chooseOption('Key spec', 'ECC_NIST_P256');
      expect(triggerOf('Key usage')).toHaveTextContent('SIGN_VERIFY');
      chooseOption('Key spec', 'HMAC_256');
      expect(triggerOf('Key usage')).toHaveTextContent('GENERATE_VERIFY_MAC');

      chooseOption('Key spec', 'RSA_2048');
      chooseOption('Key usage', 'ENCRYPT_DECRYPT');
      chooseOption('Key spec', 'ECC_NIST_P256');
      expect(triggerOf('Key usage')).not.toHaveTextContent('ENCRYPT_DECRYPT');
      expect(triggerOf('Key usage')).toHaveTextContent('Choose a key usage for ECC_NIST_P256');

      await click('Create key');

      expect(await screen.findByText('Choose a key usage for ECC_NIST_P256.')).toBeVisible();
      expect(createCalls(calls)).toHaveLength(0);
    });

    it('sends the spec, the usage, multi-Region and the tags chosen, and leaves multi-Region out when it is off', async () => {
      const { calls } = openCreate((operation) => (operation === 'CreateKey' ? { body: metadata() } : undefined));
      await waitFor(() => expect(heading('Create key')).toBeVisible());

      chooseOption('Key spec', 'ECC_NIST_P384');
      chooseOption('Key usage', 'KEY_AGREEMENT');
      const multiRegion = screen.getByRole('checkbox', { name: /Multi-Region key/ });
      expect(multiRegion).toHaveAccessibleDescription('The emulator gives the key an id that starts with mrk-.');
      fireEvent.click(multiRegion);
      fireEvent.click(screen.getByRole('button', { name: 'Add tag' }));
      fireEvent.change(screen.getByRole('textbox', { name: 'Key' }), { target: { value: 'team' } });
      fireEvent.change(screen.getByRole('textbox', { name: 'Value - optional' }), { target: { value: 'payments' } });
      await click('Create key');

      await waitFor(() => expect(createCalls(calls)).toHaveLength(1));
      expect(createCalls(calls)[0]?.[1]).toEqual({
        KeySpec: 'ECC_NIST_P384',
        KeyUsage: 'KEY_AGREEMENT',
        Origin: 'AWS_KMS',
        MultiRegion: true,
        Tags: [{ TagKey: 'team', TagValue: 'payments' }],
      });
    });

    it('sends the description typed with the spec and the usage', async () => {
      const { calls } = openCreate((operation) => (operation === 'CreateKey' ? { body: metadata() } : undefined));
      await waitFor(() => expect(heading('Create key')).toBeVisible());

      chooseOption('Key spec', 'RSA_2048');
      chooseOption('Key usage', 'SIGN_VERIFY');
      enterDescription(DESCRIPTION);
      await click('Create key');

      await waitFor(() => expect(createCalls(calls)).toHaveLength(1));
      expect(createCalls(calls)[0]?.[1]).toEqual({
        KeySpec: 'RSA_2048',
        KeyUsage: 'SIGN_VERIFY',
        Origin: 'AWS_KMS',
        Description: DESCRIPTION,
      });
    });

    it('refuses a tag key that begins aws: and sends nothing', async () => {
      const { calls } = openCreate();
      await waitFor(() => expect(heading('Create key')).toBeVisible());

      fireEvent.click(screen.getByRole('button', { name: 'Add tag' }));
      fireEvent.change(screen.getByRole('textbox', { name: 'Key' }), { target: { value: 'aws:x' } });
      await click('Create key');

      expect(await screen.findByText('A key cannot begin with “aws:”.')).toBeVisible();
      expect(createCalls(calls)).toHaveLength(0);
    });
  });
});
