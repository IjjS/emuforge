import type { Message } from '@aws-sdk/client-sqs';
import type { Ctx } from '../../support/check';
import { expect, type StudioCode } from '../../support/request-check';
import { waitFor } from '../../support/wait';
import { api, direct, grant, refusal, refused, type Batch, type Direct, type Entry } from './requests';

const attributes = [
  { name: 'bin', type: 'Binary', value: new Uint8Array([0, 255, 16]) },
  { name: 'array', type: 'String.Array', value: '[ "one", 2 ]' },
  { name: 'broken', type: 'String.Array', value: 'not an array' },
  { name: 'label', type: 'String', value: 'sample' },
  { name: 'amount', type: 'Number', value: '17' },
];
function inputs(shape: string, batch: boolean): Entry[][] {
  const plain = { id: 'one', message: 'first' };
  const override = { id: 'two', structure: 'json', message: JSON.stringify({ default: 'unused', sqs: 'override' }) };
  const malformed = { id: 'broken', structure: 'json', message: '{' };
  const missing = { id: 'missing', structure: 'json', message: '{"sqs":"ignored"}' };
  switch (shape) {
    case 'json-refusal':
      return [[malformed], [missing]];
    case 'failed':
      return [[missing, malformed]];
    case 'mixed':
      return [[{ ...plain, subject: 'text' }, malformed, { ...override, attributes: attributes.slice(0, 2) }]];
    case 'invalid-id':
      return [[{ ...plain, id: 'invalid id' }]];
    case 'number':
      return [
        [
          ...(batch ? [plain] : []),
          { id: 'bad', message: 'bad', attributes: [{ name: 'n', type: 'Number', value: 'abc' }] },
        ],
      ];
    case 'empty': {
      const one = { ...override, id: 'one', message: '{"default":"unused","sqs":""}' };
      const two = { ...override, message: '{"default":""}' };
      return batch ? [[one, two]] : [[one], [two]];
    }
    case 'duplicate': {
      const one = { ...plain, groupId: 'group', deduplicationId: 'same' };
      const two = { ...one, id: 'two', message: 'second' };
      return batch ? [[one, two], [{ ...one, id: 'three', message: 'third' }]] : [[one], [two]];
    }
  }
  const items: Entry[] = shape.includes('json')
    ? [override, { id: 'fallback', structure: 'json', message: '{"default":"fallback"}' }]
    : batch
      ? [plain, { id: 'two', message: 'second' }]
      : [plain];
  for (const item of items) {
    if (shape.includes('subject')) item.subject = 'subject ' + item.id;
    if (shape.includes('attributes')) item.attributes = attributes;
    if (!shape.startsWith('standard')) item.groupId = 'group-' + item.id;
    if (shape.startsWith('explicit')) item.deduplicationId = 'unique-' + item.id;
  }
  return batch ? [items] : items.map((item) => [item]);
}
function fields(e: Entry) {
  return {
    Message: e.message,
    Subject: e.subject,
    MessageStructure: e.structure,
    MessageGroupId: e.groupId,
    MessageDeduplicationId: e.deduplicationId,
    MessageAttributes:
      e.attributes &&
      Object.fromEntries(
        e.attributes.map((a) => [
          a.name,
          { DataType: a.type, ...(typeof a.value === 'string' ? { StringValue: a.value } : { BinaryValue: a.value }) },
        ]),
      ),
  };
}
async function destination(g: Direct, fifo: boolean, content: boolean) {
  const topic = await g.topic(fifo, content);
  async function subscribe(raw: boolean) {
    const q = await g.queue(fifo);
    await q.policy(grant(q.arn, topic));
    await g.sub(topic, q.arn, 'sqs', raw ? { RawMessageDelivery: 'true' } : undefined);
    return q.url;
  }
  return { topic, envelope: await subscribe(false), raw: await subscribe(true) };
}
async function control(g: Direct, TopicArn: string, entries: Entry[], batch: boolean): Promise<Batch> {
  if (!batch) {
    const result = await g.sns.publish({ TopicArn, ...fields(entries[0]!) });
    return {
      successful: [{ id: entries[0]!.id, messageId: result.MessageId!, sequenceNumber: result.SequenceNumber }],
      failed: [],
    };
  }
  const result = await g.sns.publishBatch({
    TopicArn,
    PublishBatchRequestEntries: entries.map((e) => ({ Id: e.id, ...fields(e) })),
  });
  return {
    successful: (result.Successful ?? []).map((e) => ({
      id: e.Id!,
      messageId: e.MessageId!,
      sequenceNumber: e.SequenceNumber,
    })),
    failed: (result.Failed ?? []).map((e) => ({
      id: e.Id!,
      code: e.Code!,
      message: e.Message,
      senderFault: e.SenderFault,
    })),
  };
}
function body(e: Entry): string {
  if (!e.structure) return e.message;
  const json = JSON.parse(e.message);
  return json.sqs ?? json.default;
}
type Delivery = { entry: Entry; messageId: string };
// Retain every receipt, including any extras that arrived during a bounded positive wait.
async function collect(g: Direct, QueueUrl: string, raw: boolean, expected: Delivery[]) {
  const seen: Message[] = [];
  async function receive() {
    const page = await g.sqs.receiveMessage({
      QueueUrl,
      MaxNumberOfMessages: 10,
      MessageAttributeNames: ['All'],
      MessageSystemAttributeNames: ['All'],
    });
    for (const m of page.Messages ?? []) {
      seen.push(m);
      await g.sqs.deleteMessage({ QueueUrl, ReceiptHandle: m.ReceiptHandle });
    }
    return page.Messages?.length ?? 0;
  }
  for (let i = 0; i < expected.length; i++) {
    expect(
      await waitFor(15000, async () => {
        if (seen.length <= i) await receive();
        return seen.length > i ? true : undefined;
      }),
      raw ? 'raw receipt' : 'envelope receipt',
    ).toBe(true);
  }
  return async () => {
    while (await receive()) expect(seen.length).toBeLessThanOrEqual(expected.length);
    expect(seen).toHaveLength(expected.length);
    const remaining = [...expected];
    const observed = seen.map((m) => {
      const env = raw ? undefined : JSON.parse(m.Body!);
      const index = remaining.findIndex(({ entry, messageId }) =>
        raw ? body(entry) === m.Body : messageId === env.MessageId,
      );
      expect(index).toBeGreaterThanOrEqual(0);
      const { entry } = remaining.splice(index, 1)[0]!;
      const content = raw ? m.Body : env.Message;
      expect(content).toBe(body(entry));
      if (!raw) expect(env.Subject).toBe(entry.subject);
      const actual = raw
        ? Object.entries(m.MessageAttributes ?? {}).map(([name, a]) => ({
            name,
            type: a.DataType,
            value: a.BinaryValue ? Uint8Array.from(a.BinaryValue) : a.StringValue,
          }))
        : Object.entries(env.MessageAttributes ?? {}).map(([name, v]) => {
            const a = v as { Type: string; Value: string };
            return {
              name,
              type: a.Type,
              value: a.Type === 'Binary' ? Uint8Array.from(Buffer.from(a.Value, 'base64')) : a.Value,
            };
          });
      const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);
      expect(actual.sort(byName)).toEqual([...(entry.attributes ?? [])].sort(byName));
      const group = m.Attributes?.MessageGroupId,
        dedup = m.Attributes?.MessageDeduplicationId;
      if (entry.groupId) {
        expect(group).toBe(entry.groupId);
        expect(dedup).toBeTruthy();
        if (entry.deduplicationId) expect(dedup).toBe(entry.deduplicationId);
      }
      return { id: entry.id, content, group, dedup, attributes: actual };
    });
    return observed.sort((a, b) => a.id.localeCompare(b.id));
  };
}

// Compare the actual Query fields even when no receipt can expose them. Forward through
// the fixture's guarded fetch unchanged. Never retain headers or session requests.
async function onWire<T>(send: () => Promise<T>, expected: URLSearchParams, topic: string) {
  const forward = globalThis.fetch;
  const sent: URLSearchParams[] = [];
  globalThis.fetch = async (input, init) => {
    const copy = input instanceof Request ? input.clone() : new Request(input, init);
    if (copy.method === 'POST') {
      const fields = new URLSearchParams(await copy.text());
      if (fields.get('Action')?.startsWith('Publish')) sent.push(fields);
    }
    return forward(input, init);
  };
  try {
    return await send();
  } finally {
    globalThis.fetch = forward;
    expected.set('TopicArn', topic);
    expect(sent).toHaveLength(1);
    expect([...sent[0]!].sort()).toEqual([...expected].sort());
  }
}

export async function publish(ctx: Ctx, s: StudioCode, batch: boolean, shape: string) {
  const g = direct(ctx),
    a = await api(s);
  const fifo = /^(content|explicit|duplicate)/.test(shape);
  const operation = batch ? 'PublishBatch' : 'Publish';
  const send = async (topicArn: string, entries: Entry[]): Promise<Batch> => {
    if (batch) return a.publishBatch(s.endpoint, { topicArn, entries }, s.signal);
    const { id, ...entry } = entries[0]!;
    return { successful: [{ id, ...(await a.publish(s.endpoint, { topicArn, ...entry }, s.signal)) }], failed: [] };
  };
  if (shape === 'gone') {
    const topic = await g.topic(),
      entries = [{ id: 'one', message: 'message' }];
    await g.sns.deleteTopic({ TopicArn: topic });
    await refused(control(g, topic, entries, batch), operation, () => send(topic, entries));
    await refusal(g.counts(topic));
    return;
  }
  const d = await destination(g, fifo, shape.startsWith('content')),
    u = await destination(g, fifo, shape.startsWith('content'));
  let wire: URLSearchParams;
  g.sns.middlewareStack.add(
    (next) => async (args) => {
      wire = new URLSearchParams((args.request as { body: string }).body);
      return next(args);
    },
    { step: 'build', name: 'readPublishFields' },
  );
  let first: Batch | undefined, firstControl: Batch | undefined;
  for (const entries of inputs(shape, batch)) {
    const directExpected: Delivery[] = [],
      studioExpected: Delivery[] = [];
    if (['json-refusal', 'invalid-id', 'number'].includes(shape)) {
      const reason = await refusal(control(g, d.topic, entries, batch));
      await expect(onWire(() => send(u.topic, entries), wire!, u.topic)).rejects.toMatchObject({
        failure: { kind: 'other', operation, ...reason },
      });
    } else {
      const ref = await control(g, d.topic, entries, batch);
      const result = await onWire(() => send(u.topic, entries), wire!, u.topic);
      expect(result.failed).toEqual(ref.failed);
      const failures = entries
        .filter((e) => shape === 'failed' || (shape === 'mixed' && e.id === 'broken'))
        .map((e) => e.id);
      expect(result.failed.map((e) => e.id).sort()).toEqual(failures.sort());
      const good = entries.filter((e) => !failures.includes(e.id));
      for (const answer of [ref, result]) {
        expect(answer.successful.map((r) => r.id)).toEqual(good.map((e) => e.id));
        for (const success of answer.successful) {
          expect(success.messageId).toBeTruthy();
          if (fifo) expect(success.sequenceNumber).toBeTruthy();
          else expect(success.sequenceNumber).toBeUndefined();
        }
      }
      for (const [i, entry] of good.entries()) {
        const r = ref.successful[i]!,
          v = result.successful[i]!;
        if (shape === 'duplicate' && (i || first)) {
          for (const [now, original] of [
            [r, (firstControl ?? ref).successful[0]!],
            [v, (first ?? result).successful[0]!],
          ] as const) {
            expect(now.messageId).toBe(original.messageId);
            expect(now.sequenceNumber).toBe(original.sequenceNumber);
          }
          continue;
        }
        directExpected.push({ entry, messageId: r.messageId });
        studioExpected.push({ entry, messageId: v.messageId });
      }
      first ??= result;
      firstControl ??= ref;
    }
    const finish = await Promise.all([
      collect(g, d.envelope, false, directExpected),
      collect(g, u.envelope, false, studioExpected),
      collect(
        g,
        d.raw,
        true,
        directExpected.filter((x) => body(x.entry) !== ''),
      ),
      collect(
        g,
        u.raw,
        true,
        studioExpected.filter((x) => body(x.entry) !== ''),
      ),
    ]);
    const [env, studioEnv, raw, studioRaw] = await Promise.all(finish.map((f) => f()));
    expect(studioEnv).toEqual(env);
    expect(studioRaw).toEqual(raw);
  }
}
