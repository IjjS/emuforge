import type { ResultConfiguration } from '@aws-sdk/client-athena';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { present } from '../../../../../../test/home-test-kit';
import { NOT_IN_LIST } from '../../../components/choice-select';
import { creationDateText } from '../../../components/format-date';
import { listPath, QUERY_EXECUTIONS_PATH } from '../paths';
import { choiceField, FakeAthena, refused, renderAthena, type Pages } from '../shared/athena-kit.test';
import { AthenaVisit } from '../shared/athena-visit';
import { KeyField } from './resource-fields';
import { resultConfiguration, resultDraft, resultErrors, resultUpdates } from './result';
import { ResultFields } from './result-fields';
import { removeSaved } from './settings';

const HISTORY = listPath(QUERY_EXECUTIONS_PATH, 'a');
const MADE = '2026-12-20T10:00:00.000Z';
const ACL = 'BUCKET_OWNER_FULL_CONTROL';

const BUCKET = 'Output bucket';
const PREFIX = 'Output prefix';
const OWNER = 'Expected bucket owner';
const OWNERSHIP = 'Object ownership';
const MODE = 'Encryption mode';
const KEY = 'KMS key';

const arnOf = (id: string) => `arn:aws:kms:us-east-1:000000000000:key/${id}`;
const bucketArn = (name: string) => `arn:aws:s3:::${name}`;

let athena: FakeAthena;
/** The query of each `ListBuckets` request, which the played emulator is not given. */
let bucketAsks: URLSearchParams[];

/** Answers `ListBuckets` in pages, each after the first by the token of the one before. */
function holdBuckets(...pages: string[][]) {
  athena.handlers.ListBuckets = () => {
    const token = bucketAsks.at(-1)?.get('continuation-token');
    const at = token ? Number(token.slice(1)) : 0;
    const buckets = present(pages[at], 'a page of buckets').map(
      (name) =>
        `<Bucket><Name>${name}</Name><CreationDate>${MADE}</CreationDate><BucketArn>${bucketArn(name)}</BucketArn></Bucket>`,
    );
    const next = at + 1 < pages.length ? `<ContinuationToken>b${String(at + 1)}</ContinuationToken>` : '';
    return new Response(
      `<ListAllMyBucketsResult><Buckets>${buckets.join('')}</Buckets>${next}</ListAllMyBucketsResult>`,
    );
  };
}

interface Key {
  id: string;
  state?: string;
  usage?: string;
}

function holdKeys(...pages: Key[][]) {
  const all = pages.flat();
  athena.handlers.ListAliases = () =>
    Response.json({ Aliases: all.map(({ id }) => ({ AliasName: `alias/${id}`, TargetKeyId: id })) });
  athena.handlers.ListKeys = ({ Marker }) => {
    const at = Marker === undefined ? 0 : Number(String(Marker).slice(1));
    const more = at + 1 < pages.length;
    return Response.json({
      Keys: pages[at]?.map(({ id }) => ({ KeyId: id, KeyArn: arnOf(id) })),
      Truncated: more,
      ...(more && { NextMarker: `k${String(at + 1)}` }),
    });
  };
  athena.handlers.DescribeKey = ({ KeyId }) => {
    const key = present(
      all.find(({ id }) => id === KeyId),
      'the key',
    );
    return Response.json({
      KeyMetadata: {
        KeyId,
        Arn: arnOf(key.id),
        KeyState: key.state ?? 'Enabled',
        KeyUsage: key.usage ?? 'ENCRYPT_DECRYPT',
      },
    });
  };
}

beforeEach(() => {
  athena = new FakeAthena().install();
  bucketAsks = [];
  const played = globalThis.fetch;
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
    if (input instanceof Request && !input.headers.has('x-amz-target'))
      bucketAsks.push(new URL(input.url).searchParams);
    return played(input, init);
  });
  holdBuckets(['first', 'second']);
  holdKeys([{ id: 'one' }, { id: 'two' }]);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const formField = (label: string) =>
  present(
    createWrapper()
      .findAllFormFields()
      .find((each) => each.findLabel()?.getElement().textContent === label),
    `field ${label}`,
  );
const input = (label: string) => present(formField(label).findControl()?.findInput() ?? null, `input of ${label}`);
const type = (label: string, text: string) => act(async () => input(label).setInputValue(text));
const press = (name: string) => act(async () => fireEvent.click(screen.getByRole('button', { name })));
const removeOwner = () => screen.queryByRole('checkbox', { name: /Remove expected bucket owner/ });

/** Choose the fixed first choice of a field, which has no value of its own to be found by. */
async function chooseFirst(label: string, name: string) {
  const { select } = choiceField(label);
  await act(async () => select.openDropdown());
  await waitFor(() => expect(select.findDropdown().findOption(1)?.getElement().textContent).toContain(name));
  await act(async () => select.selectOption(1));
}

/** A run or a create without `saved`, and an edit with it. "Send" gives what the form would send. */
function renderFields(saved?: ResultConfiguration) {
  const send = vi.fn<(payload: unknown) => void>();
  function Form() {
    const [draft, setDraft] = useState(() => resultDraft(saved));
    const errors = resultErrors(draft, saved);
    const handleSend = () => {
      if (Object.keys(errors).length > 0) return;
      send(saved === undefined ? resultConfiguration(draft) : resultUpdates(draft, saved));
    };
    return (
      <>
        <ResultFields saved={saved} draft={draft} onChange={setDraft} errors={errors} />
        <button onClick={handleSend}>Send</button>
      </>
    );
  }
  const pages: Pages = ({ connection }) => (
    <AthenaVisit connection={connection}>
      <Form />
    </AthenaVisit>
  );
  renderAthena(athena, HISTORY, pages);
  return {
    send,
    sends: async (payload: unknown) => {
      send.mockClear();
      await press('Send');
      expect(send.mock.calls).toStrictEqual([[payload]]);
    },
    refuses: async () => {
      send.mockClear();
      await press('Send');
      expect(send).not.toHaveBeenCalled();
    },
  };
}

describe('bucket and key choices', () => {
  it('lists the buckets of now on every opening, a page at a time, and narrows those read', async () => {
    holdBuckets(['first'], ['second']);
    renderFields();
    expect(bucketAsks).toEqual([]);
    const field = choiceField(BUCKET);
    await field.open();
    await waitFor(() => expect(field.list()).toContain('first'));
    expect(field.list()).toContain(bucketArn('first'));
    expect(field.list()).toContain(creationDateText(new Date(MADE)));
    expect(field.list()).not.toContain('second');
    await field.loadMore();
    await waitFor(() => expect(field.list()).toContain('second'));
    expect(bucketAsks.map((ask) => ask.get('continuation-token'))).toEqual([null, 'b1']);

    await act(async () => present(field.select.findFilteringInput(), 'the filter').setInputValue('sec'));
    await waitFor(() => expect(field.options()).toHaveLength(1));
    expect(field.options()[0]).toContain('second');
    expect(bucketAsks).toHaveLength(2);
    expect(bucketAsks.every((ask) => !ask.has('prefix'))).toBe(true);

    await field.close();
    holdBuckets(['third']);
    await field.open();
    await waitFor(() => expect(field.list()).toContain('third'));
    expect(field.list()).not.toContain('first');
  });

  it('lists keys of every state and usage by ARN, on further pages too', async () => {
    holdKeys([{ id: 'one', state: 'Disabled' }], [{ id: 'two', usage: 'SIGN_VERIFY' }]);
    renderFields();
    const field = choiceField(KEY);
    await field.open();
    await waitFor(() => expect(field.list()).toContain(arnOf('one')));
    await field.loadMore();
    await waitFor(() => expect(field.list()).toContain(arnOf('two')));
    const [, one, two] = field.options();
    expect(one).toMatch(/alias\/one.*one.*Disabled.*ENCRYPT_DECRYPT/);
    expect(two).toMatch(/alias\/two.*two.*Enabled.*SIGN_VERIFY/);
    expect(athena.asks('ListKeys')).toEqual([{}, { Marker: 'k1' }]);
  });

  it('offers no key while the details of one cannot be read, then reads them again', async () => {
    const describeKey = present(athena.handlers.DescribeKey, 'the answer');
    athena.handlers.DescribeKey = () => refused('KMSInternalException', 'Try later.');
    renderFields();
    const field = choiceField(KEY);
    await field.open();
    await waitFor(() => expect(field.list()).toContain('KMSInternalException: Try later.'));
    expect(field.list()).not.toContain(arnOf('one'));
    athena.handlers.DescribeKey = describeKey;
    await field.retry();
    await waitFor(() => expect(field.list()).toContain(arnOf('one')));
  });

  it('says that nothing is listed, and offers nothing in its place', async () => {
    holdBuckets([]);
    renderFields();
    const field = choiceField(BUCKET);
    await field.open();
    await waitFor(() => expect(field.list()).toContain('No buckets found.'));
    expect(field.options()).toHaveLength(1);
    expect(field.options()[0]).toContain('Not set');
  });
});

describe('saved references', () => {
  it('shows the date of a bucket in the list, not in the closed field', async () => {
    const form = renderFields({ OutputLocation: 's3://first/x' });
    const field = choiceField(BUCKET);
    await waitFor(() => expect(field.shown()).toBe(`first${bucketArn('first')}`));
    await field.open();
    const created = `Created ${creationDateText(new Date(MADE))}`;
    await waitFor(() => expect(field.options()).toHaveLength(3));
    expect(field.options().slice(1)).toEqual([
      `first${bucketArn('first')}${created}`,
      `second${bucketArn('second')}${created}`,
    ]);
    await field.close();
    await field.choose('second');
    expect(field.shown()).toBe(`second${bucketArn('second')}`);
    await form.sends({ OutputLocation: 's3://second/x' });
  });

  it.each([
    ['an alias', 'alias/two'],
    ['an ID', 'two'],
  ])('keeps %s that a later page names, and sends nothing for it', async (_what, KmsKey) => {
    holdKeys([{ id: 'one' }], [{ id: 'two', state: 'Disabled' }]);
    const form = renderFields({ EncryptionConfiguration: { EncryptionOption: 'SSE_KMS', KmsKey } });
    const field = choiceField(KEY);
    await waitFor(() => expect(field.shown()).toContain(arnOf('two')));
    expect(field.shown()).toContain(KmsKey);
    expect(field.shown()).toContain('Disabled');
    await form.sends(undefined);

    await field.choose(arnOf('one'));
    const changed = { EncryptionConfiguration: { EncryptionOption: 'SSE_KMS', KmsKey: arnOf('one') } };
    await form.sends(changed);
    // The saved reference comes back, not the ARN of the key it names.
    await field.open();
    await waitFor(() => expect(field.list()).toContain(arnOf('one')));
    await field.loadMore();
    await waitFor(() => expect(field.list()).toContain(arnOf('two')));
    await act(async () => field.select.selectOptionByValue(arnOf('two')));
    await form.sends(undefined);
  });

  it('keeps a bucket and a key that no page lists, and says so once every page was read', async () => {
    holdBuckets(['first'], ['second']);
    const form = renderFields({
      OutputLocation: 's3://gone/x',
      EncryptionConfiguration: { EncryptionOption: 'SSE_KMS', KmsKey: 'alias/gone' },
    });
    expect(choiceField(BUCKET).shown()).not.toContain(NOT_IN_LIST);
    await waitFor(() => expect(choiceField(BUCKET).shown()).toContain(`gone${NOT_IN_LIST}`));
    await waitFor(() => expect(choiceField(KEY).shown()).toContain(`alias/gone${NOT_IN_LIST}`));
    expect(bucketAsks).toHaveLength(2);
    await form.sends(undefined);
  });

  it('keeps a location that is no bucket URI whole until a bucket is chosen', async () => {
    const form = renderFields({ OutputLocation: 'https://x/' });
    expect(choiceField(BUCKET).shown()).toContain(`https://x/${NOT_IN_LIST}`);
    expect(bucketAsks).toEqual([]);
    expect(input(PREFIX).isDisabled()).toBe(true);
    await form.sends(undefined);
    await choiceField(BUCKET).choose('first');
    await form.sends({ OutputLocation: 's3://first/' });
  });

  it('keeps a reference whose list cannot be read, claims nothing of it, and reads again', async () => {
    athena.handlers.ListBuckets = () =>
      new Response('<Error><Code>SlowDown</Code><Message>Try later.</Message></Error>', { status: 400 });
    const form = renderFields({ OutputLocation: 's3://first/x' });
    await screen.findByText(/Try later\./);
    expect(choiceField(BUCKET).shown()).toContain('first');
    expect(choiceField(BUCKET).shown()).not.toContain(NOT_IN_LIST);
    await form.sends(undefined);
    holdBuckets(['first']);
    await press('Retry');
    await waitFor(() => expect(choiceField(BUCKET).shown()).toContain(bucketArn('first')));
  });

  it.each([
    ['s3://first', 's3://first/a  b//c/'],
    ['s3://first//x', 's3://first/a  b//c/'],
  ])('changes only the prefix of %s, slashes and spaces as typed', async (OutputLocation, changed) => {
    const form = renderFields({ OutputLocation });
    const start = input(PREFIX).getInputValue();
    await type(PREFIX, 'a  b//c/');
    await form.sends({ OutputLocation: changed });
    await type(PREFIX, start);
    await form.sends(undefined);
    await choiceField(BUCKET).choose('second');
    await form.sends({ OutputLocation: `s3://second/${start}` });
  });
});

describe('the result settings of a run and a create', () => {
  it('sends nothing for untouched fields, and offers no removal', async () => {
    const form = renderFields();
    for (const label of [BUCKET, OWNERSHIP, MODE, KEY]) {
      expect(choiceField(label).shown()).toContain('Not setLeave this setting out of the request.');
      await choiceField(label).open();
      expect(choiceField(label).options()[0]).toContain('Not set');
      expect(choiceField(label).list()).not.toContain('Remove');
      await choiceField(label).close();
    }
    expect(removeOwner()).toBeNull();
    expect(input(PREFIX).isDisabled()).toBe(true);
    await form.sends(undefined);
  });

  it('sends a location alone, and nothing once it is not set again', async () => {
    const form = renderFields();
    await choiceField(BUCKET).choose('second');
    await form.sends({ OutputLocation: 's3://second/' });
    await type(PREFIX, 'runs/');
    await form.sends({ OutputLocation: 's3://second/runs/' });
    await chooseFirst(BUCKET, 'Not set');
    await form.sends(undefined);
  });

  it('sends an owner alone, once it is an account number', async () => {
    const form = renderFields();
    expect(formField(OWNER).findConstraint()?.getElement().textContent).toBe('12 digits.');
    await type(OWNER, '1');
    expect(formField(OWNER).findError()?.getElement().textContent).toBe('Enter an account number of 12 digits.');
    await form.refuses();
    await type(OWNER, '000000000001');
    await form.sends({ ExpectedBucketOwner: '000000000001' });
  });

  it('sends the object ownership alone, under its description', async () => {
    const form = renderFields();
    await choiceField(OWNERSHIP).choose(ACL);
    expect(choiceField(OWNERSHIP).shown()).toBe(`${ACL}Request full control for the bucket owner.`);
    await form.sends({ AclConfiguration: { S3AclOption: ACL } });
  });

  it.each([
    ['SSE_S3', 'Request S3 server-side encryption.'],
    ['SSE_KMS', 'Request server-side encryption with KMS.'],
    ['CSE_KMS', 'Request client-side encryption with KMS.'],
  ])('sends %s without and with a key', async (mode, description) => {
    const form = renderFields();
    await choiceField(MODE).open();
    expect(choiceField(MODE).options()).toContain(`${mode}${description}`);
    await choiceField(MODE).close();
    await choiceField(MODE).choose(mode);
    await form.sends({ EncryptionConfiguration: { EncryptionOption: mode } });
    await choiceField(KEY).choose(arnOf('two'));
    await form.sends({ EncryptionConfiguration: { EncryptionOption: mode, KmsKey: arnOf('two') } });
  });

  it('does not send a key without a mode', async () => {
    const form = renderFields();
    await choiceField(KEY).choose(arnOf('one'));
    expect(choiceField(MODE).error()).toBe('Choose an encryption mode for the KMS key.');
    await form.refuses();
    await chooseFirst(KEY, 'Not set');
    await form.sends(undefined);
  });
});

describe('the result settings of an edit', () => {
  const SAVED: ResultConfiguration = {
    OutputLocation: 's3://first/x',
    ExpectedBucketOwner: '000000000000',
    AclConfiguration: { S3AclOption: ACL },
    EncryptionConfiguration: { EncryptionOption: 'SSE_KMS', KmsKey: 'alias/one' },
  };

  it('sends the owner alone, and nothing once it is as saved', async () => {
    const form = renderFields(SAVED);
    await form.sends(undefined);
    await type(OWNER, '000000000001');
    await form.sends({ ExpectedBucketOwner: '000000000001' });
    // Emptying the text is no removal.
    await type(OWNER, '');
    await form.refuses();
    await type(OWNER, '000000000000');
    await form.sends(undefined);
  });

  it('sends a changed mode with the saved key, and nothing once it is as saved', async () => {
    const form = renderFields(SAVED);
    await choiceField(MODE).choose('CSE_KMS');
    await form.sends({ EncryptionConfiguration: { EncryptionOption: 'CSE_KMS', KmsKey: 'alias/one' } });
    await choiceField(MODE).choose('SSE_KMS');
    await form.sends(undefined);
    await chooseFirst(KEY, 'Not set');
    await form.sends({ EncryptionConfiguration: { EncryptionOption: 'SSE_KMS' } });
  });

  it.each([
    [BUCKET, 'RemoveOutputLocation', 'Clear the saved output location.'],
    [OWNERSHIP, 'RemoveAclConfiguration', 'Clear the saved object ownership.'],
    [MODE, 'RemoveEncryptionConfiguration', 'Clear the saved encryption mode and KMS key.'],
  ])('clears %s with %s and no value', async (label, flag, description) => {
    const form = renderFields(SAVED);
    await chooseFirst(label, 'Remove');
    expect(choiceField(label).shown()).toBe(`Remove${description}`);
    await form.sends({ [flag]: true });
    expect(choiceField(KEY).isLocked()).toBe(label === MODE);
  });

  it('clears the owner with its flag and no value, and brings the text back', async () => {
    const form = renderFields(SAVED);
    await type(OWNER, '000000000001');
    await act(async () => fireEvent.click(present(removeOwner(), 'Remove')));
    expect(input(OWNER).isDisabled()).toBe(true);
    await form.sends({ RemoveExpectedBucketOwner: true });
    await act(async () => fireEvent.click(present(removeOwner(), 'Remove')));
    await form.sends({ ExpectedBucketOwner: '000000000001' });
  });

  it('adds settings to a group that has none, with no removal to offer', async () => {
    const form = renderFields({});
    expect(removeOwner()).toBeNull();
    await choiceField(OWNERSHIP).choose(ACL);
    await choiceField(MODE).choose('SSE_S3');
    await form.sends({
      AclConfiguration: { S3AclOption: ACL },
      EncryptionConfiguration: { EncryptionOption: 'SSE_S3' },
    });
  });
});

it('gives other settings the same key field, with a removal of their own', async () => {
  const change = vi.fn<(value: string | undefined) => void>();
  const pages: Pages = ({ connection }) => (
    <AthenaVisit connection={connection}>
      <KeyField
        label="Managed results key"
        saved="alias/one"
        value="alias/one"
        unset={removeSaved('managed results key')}
        onChange={change}
      />
    </AthenaVisit>
  );
  renderAthena(athena, HISTORY, pages);
  await choiceField('Managed results key').choose(arnOf('two'));
  await chooseFirst('Managed results key', 'RemoveClear the saved managed results key.');
  await choiceField('Managed results key').choose(arnOf('one'));
  expect(change.mock.calls).toEqual([[arnOf('two')], [undefined], ['alias/one']]);
});
