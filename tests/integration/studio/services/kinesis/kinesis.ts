// What Kinesis's checks make and ask directly (issue 76, test-criteria.md, "Shared context of the integration
// scenarios"): the direct client with the emulator's own key, the makers of a Given, the direct reads a line compares
// with, and the cleanup. Nothing here takes a `page` or loads a module of `studio/src`; the browser checks' locators
// are in `screen.ts`, the request checks' loader in `kinesis-requests.ts`.
//
// - "Made outside": `stream` creates a stream directly and waits, by direct reads, until the emulator reports it
//   `ACTIVE` (the scenario's own word for the Given; the only status this file names).
// - "The emulator reports": `summary`, `held`, `shards`, `tags`, `records`. Whether the emulator holds a name is read
//   from a direct `ListStreams` over its pages, so no code of a refusal is held here.
// - The cleanup deletes, with their consumers, the streams of the check's names that a direct `ListStreams` still
//   gives, and waits until it gives none of them.
// - A stream's consumers (issue 766): `consumer` registers one directly and waits, by direct reads, until the emulator
//   reports it `ACTIVE`; `consumerAt`, `consumerNamed`, `consumersOf` and `consumerTags` are what the emulator reports.
//   Whether the emulator refuses a request, and with which code, is read by `codeOf` from a direct call in the run.

import { Agent } from 'node:https';
import { readFileSync } from 'node:fs';
import path from 'node:path';

import {
  Kinesis,
  type Consumer,
  type ConsumerDescription,
  type CreateStreamCommandInput,
  type GetShardIteratorCommandInput,
  type PutRecordCommandOutput,
  type Shard,
  type StreamDescriptionSummary,
  type StreamSummary,
  type Tag,
  type _Record,
} from '@aws-sdk/client-kinesis';
import { NodeHttpHandler } from '@smithy/node-http-handler';

import { EnvError, type Ctx } from '../../support/check';
import { emulatorDir, readEmulatorFiles } from '../../support/emulator';
import { checkPrefix } from '../../support/service-screens';
import { waitFor } from '../../support/wait';

/** How long a state the emulator reports is waited for; a guard, never a condition. */
export const STATE_BOUND_MS = 60_000;

/** The most pages a list, or reads a shard, is followed before the check gives up. */
const MOST_PAGES = 1000;

/** The status of a stream or a consumer "made outside" and awaited (test-criteria.md, shared context). */
const ACTIVE = 'ACTIVE';

export type Given = ReturnType<typeof given>;

/** A record as a direct `GetRecords` gives it. */
export type DirectRecord = _Record;

/** The bytes of `text` as UTF-8. */
export const utf8 = (text: string): Uint8Array => new TextEncoder().encode(text);

/** Four bytes that are no UTF-8 text. */
export const NOT_TEXT = Uint8Array.from([0xff, 0xfe, 0xfd, 0xfc]);

/** The base64 of `bytes`. */
export const base64 = (bytes: Uint8Array): string => Buffer.from(bytes).toString('base64');

/** The Given of one check on the emulator at `port`, and its cleanup (the head of this file). */
export function given(ctx: Ctx, port: number, tag: string) {
  const dir = emulatorDir(ctx.home, port);
  const credentials = readEmulatorFiles(dir);
  if (!credentials) throw new EnvError('the emulator wrote no credentials');
  const kinesis = new Kinesis({
    endpoint: `https://127.0.0.1:${String(port)}`,
    region: 'us-east-1',
    disableHostPrefix: true,
    credentials: { accessKeyId: credentials.accessKeyId, secretAccessKey: credentials.secretAccessKey },
    // The client's own handler speaks HTTP/2; the direct calls go as the other services' do.
    requestHandler: new NodeHttpHandler({ httpsAgent: new Agent({ ca: readFileSync(path.join(dir, 'ca.pem')) }) }),
    maxAttempts: 1,
  });
  const prefix = checkPrefix(ctx, `kin-${tag}`);
  const names = new Set<string>();

  /** Every stream a direct `ListStreams` gives, over its pages, in its order. */
  async function listed(): Promise<StreamSummary[]> {
    const found: StreamSummary[] = [];
    let token: string | undefined;
    for (let pages = 0; pages < MOST_PAGES; pages++) {
      const page = await kinesis.listStreams(token === undefined ? {} : { NextToken: token });
      found.push(...(page.StreamSummaries ?? []));
      if (!page.HasMoreStreams || !page.NextToken) return found;
      token = page.NextToken;
    }
    throw new EnvError(`a direct ListStreams did not end in ${String(MOST_PAGES)} pages`);
  }

  /** The streams named `name` a direct `ListStreams` gives: one, or none. */
  async function held(name: string): Promise<StreamSummary[]> {
    return (await listed()).filter((stream) => stream.StreamName === name);
  }

  /** The stream as a direct `DescribeStreamSummary` gives it. */
  async function summary(name: string): Promise<StreamDescriptionSummary> {
    const found = (await kinesis.describeStreamSummary({ StreamName: name })).StreamDescriptionSummary;
    if (!found) throw new EnvError(`a direct DescribeStreamSummary of ${name} gave no stream`);
    return found;
  }

  /** Waits, with a bound, until the emulator reports the stream `ACTIVE`; its summary then, or `undefined`. */
  async function active(name: string): Promise<StreamDescriptionSummary | undefined> {
    return waitFor(STATE_BOUND_MS, async () => {
      const found = await summary(name);
      return found.StreamStatus === ACTIVE ? found : undefined;
    });
  }

  /** As `active`, for a Given: an environment failure when the bound passes. */
  async function madeActive(name: string): Promise<StreamDescriptionSummary> {
    const found = await active(name);
    if (found === undefined) throw new EnvError(`the stream ${name} made directly was not ACTIVE within the bound`);
    return found;
  }

  /** Waits, with a bound, until a direct `ListStreams` gives no stream of any of `gone`; whether it came to. */
  async function goneAll(gone: readonly string[]): Promise<boolean> {
    const done = await waitFor(STATE_BOUND_MS, async () => {
      const left = new Set((await listed()).map((stream) => stream.StreamName));
      return gone.some((name) => left.has(name)) ? undefined : true;
    });
    return done === true;
  }

  ctx.own({
    dispose: async () => {
      try {
        const left = new Set((await listed()).map((stream) => stream.StreamName));
        const mine = [...names].filter((name) => left.has(name));
        for (const name of mine) {
          try {
            await kinesis.deleteStream({ StreamName: name, EnforceConsumerDeletion: true });
          } catch (error) {
            // A stream the check already deleted is still listed while the emulator removes it.
            ctx.log(`cleanup: DeleteStream of ${name}: ${(error as Error).message}`);
          }
        }
        if (!(await goneAll(mine))) ctx.log(`cleanup: the emulator still lists a stream of ${mine.join(', ')}`);
      } finally {
        kinesis.destroy();
      }
    },
  });

  return {
    port,
    prefix,
    kinesis,
    listed,
    held,
    summary,
    active,
    /** Names a stream (made directly or by Studio) for the cleanup and returns the name. */
    own(name: string): string {
      names.add(name);
      return name;
    },
    /** A stream created directly and not awaited. */
    async created(name: string, input: Omit<CreateStreamCommandInput, 'StreamName'> = { ShardCount: 1 }) {
      names.add(name);
      await kinesis.createStream({ StreamName: name, ...input });
    },
    /** A stream "made outside": created directly and awaited until the emulator reports it `ACTIVE`. */
    async stream(
      name: string,
      input: Omit<CreateStreamCommandInput, 'StreamName'> = { ShardCount: 1 },
    ): Promise<StreamDescriptionSummary> {
      names.add(name);
      await kinesis.createStream({ StreamName: name, ...input });
      return madeActive(name);
    },
    /** Several streams made outside, each of 1 shard: all created, then all awaited. */
    async streams(all: readonly string[]): Promise<void> {
      for (const name of all) {
        names.add(name);
        await kinesis.createStream({ StreamName: name, ShardCount: 1 });
      }
      for (const name of all) await madeActive(name);
    },
    /** The retention raised directly to `hours`. */
    async retention(name: string, hours: number): Promise<void> {
      await kinesis.increaseStreamRetentionPeriod({ StreamName: name, RetentionPeriodHours: hours });
    },
    /** The shard count changed directly to `count` and awaited until the emulator reports the stream `ACTIVE`. */
    async shardCount(name: string, count: number): Promise<void> {
      await kinesis.updateShardCount({ StreamName: name, TargetShardCount: count, ScalingType: 'UNIFORM_SCALING' });
      await madeActive(name);
    },
    /** Tags set directly. */
    async tagged(name: string, tags: Record<string, string>): Promise<void> {
      await kinesis.addTagsToStream({ StreamName: name, Tags: tags });
    },
    /**
     * `count` consumers registered directly on the stream, awaited until the emulator reports that many for it.
     */
    async consumers(name: string, count: number): Promise<void> {
      const arn = (await summary(name)).StreamARN;
      if (!arn) throw new EnvError(`a direct DescribeStreamSummary of ${name} gave no ARN`);
      for (let n = 0; n < count; n++) {
        await kinesis.registerStreamConsumer({ StreamARN: arn, ConsumerName: `${name}-consumer-${String(n)}` });
      }
      const counted = await waitFor(STATE_BOUND_MS, async () =>
        (await summary(name)).ConsumerCount === count ? true : undefined,
      );
      if (counted === undefined) throw new EnvError(`the emulator does not report ${String(count)} consumers of ${name}`);
    },
    /** The stream's ARN as a direct `DescribeStreamSummary` gives it. */
    async streamArn(name: string): Promise<string> {
      return reported((await summary(name)).StreamARN, `ARN of ${name}`);
    },
    /**
     * A consumer "made outside": registered directly on the stream, with `tags` when given, and awaited until the
     * emulator reports it `ACTIVE`; its description then.
     */
    async consumer(stream: string, consumerName: string, tags?: Record<string, string>): Promise<ConsumerDescription> {
      const arn = reported((await summary(stream)).StreamARN, `ARN of ${stream}`);
      await kinesis.registerStreamConsumer({
        StreamARN: arn,
        ConsumerName: consumerName,
        ...(tags === undefined ? {} : { Tags: tags }),
      });
      const described = await waitFor(STATE_BOUND_MS, async () => {
        const found = (await kinesis.describeStreamConsumer({ StreamARN: arn, ConsumerName: consumerName }))
          .ConsumerDescription;
        return found?.ConsumerStatus === ACTIVE ? found : undefined;
      });
      if (described === undefined) {
        throw new EnvError(`the consumer ${consumerName} registered directly on ${stream} was not ACTIVE within the bound`);
      }
      return described;
    },
    /** The consumer as a direct `DescribeStreamConsumer` of its ARN gives it. */
    async consumerAt(arn: string): Promise<ConsumerDescription> {
      return reported((await kinesis.describeStreamConsumer({ ConsumerARN: arn })).ConsumerDescription, 'consumer');
    },
    /** The consumer as a direct `DescribeStreamConsumer` of the stream's ARN and its name gives it. */
    async consumerNamed(streamArn: string, consumerName: string): Promise<ConsumerDescription> {
      const answer = await kinesis.describeStreamConsumer({ StreamARN: streamArn, ConsumerName: consumerName });
      return reported(answer.ConsumerDescription, `consumer ${consumerName}`);
    },
    /** Every consumer a direct `ListStreamConsumers` gives for the stream's ARN, over its pages, in its order. */
    async consumersOf(streamArn: string): Promise<Consumer[]> {
      const found: Consumer[] = [];
      let token: string | undefined;
      for (let pages = 0; pages < MOST_PAGES; pages++) {
        const page = await kinesis.listStreamConsumers({
          StreamARN: streamArn,
          ...(token === undefined ? {} : { NextToken: token }),
        });
        found.push(...(page.Consumers ?? []));
        if (!page.NextToken) return found;
        token = page.NextToken;
      }
      throw new EnvError(`a direct ListStreamConsumers of ${streamArn} did not end in ${String(MOST_PAGES)} pages`);
    },
    /** The tags a direct `ListTagsForResource` gives for the consumer's ARN, in its order. */
    async consumerTags(arn: string): Promise<Tag[]> {
      return (await kinesis.listTagsForResource({ ResourceARN: arn })).Tags ?? [];
    },
    /** "A record put outside": the check's own direct `PutRecord`; its answer. */
    async put(name: string, partitionKey: string, data: Uint8Array): Promise<PutRecordCommandOutput> {
      return kinesis.putRecord({ StreamName: name, PartitionKey: partitionKey, Data: data });
    },
    /** Every shard a direct `ListShards` gives for the stream, over its pages, in its order. */
    async shards(name: string): Promise<Shard[]> {
      const found: Shard[] = [];
      let token: string | undefined;
      for (let pages = 0; pages < MOST_PAGES; pages++) {
        const page = await kinesis.listShards(token === undefined ? { StreamName: name } : { NextToken: token });
        found.push(...(page.Shards ?? []));
        if (!page.NextToken) return found;
        token = page.NextToken;
      }
      throw new EnvError(`a direct ListShards of ${name} did not end in ${String(MOST_PAGES)} pages`);
    },
    /** The tags a direct `ListTagsForStream` gives, in its order; all of them come in one answer. */
    async tags(name: string): Promise<Tag[]> {
      const page = await kinesis.listTagsForStream({ StreamName: name });
      if (page.HasMoreTags) throw new EnvError(`a direct ListTagsForStream of ${name} did not give every tag at once`);
      return page.Tags ?? [];
    },
    /**
     * The records a direct read of the shard gives from `from` (its start when left out), read on until an answer
     * holds no record or no next iterator.
     */
    async records(
      name: string,
      shardId: string,
      from: Pick<GetShardIteratorCommandInput, 'ShardIteratorType' | 'Timestamp'> = {
        ShardIteratorType: 'TRIM_HORIZON',
      },
    ): Promise<DirectRecord[]> {
      const found: DirectRecord[] = [];
      let iterator = (await kinesis.getShardIterator({ StreamName: name, ShardId: shardId, ...from })).ShardIterator;
      for (let reads = 0; reads < MOST_PAGES; reads++) {
        if (!iterator) return found;
        const page = await kinesis.getRecords({ ShardIterator: iterator });
        const records = page.Records ?? [];
        found.push(...records);
        if (records.length === 0) return found;
        iterator = page.NextShardIterator;
      }
      throw new EnvError(`a direct read of ${shardId} of ${name} did not end in ${String(MOST_PAGES)} reads`);
    },
    /** Waits, with a bound, until a direct `ListStreams` gives no stream named `name`; whether it came to. */
    gone: (name: string) => goneAll([name]),
    /** The code the emulator refuses a request asked directly with; an environment failure when it takes it. */
    async codeOf(what: string, call: () => Promise<unknown>): Promise<string> {
      try {
        await call();
      } catch (error) {
        const code = (error as { name?: unknown } | null)?.name;
        if (typeof code === 'string' && code !== '' && code !== 'Error') return code;
        throw new EnvError(`${what}: the emulator's refusal has no code: ${String(error)}`);
      }
      throw new EnvError(`${what}: the emulator did not refuse it`);
    },
    /** The message the emulator refuses a request asked directly with; an environment failure when it takes it. */
    async refusalOf(what: string, call: () => Promise<unknown>): Promise<string> {
      try {
        await call();
      } catch (error) {
        const message = (error as { message?: unknown } | null)?.message;
        if (typeof message === 'string' && message !== '') return message;
        throw new EnvError(`${what}: the emulator's refusal has no message: ${String(error)}`);
      }
      throw new EnvError(`${what}: the emulator did not refuse it`);
    },
  };
}

/** The ID of a shard of a direct answer; an environment failure when it has none. */
export function idOf(shard: Shard | undefined): string {
  if (!shard?.ShardId) throw new EnvError('a direct ListShards gave a shard without an ID');
  return shard.ShardId;
}

/** A value a direct answer must hold; an environment failure when it does not. */
export function reported<T>(value: T | undefined, what: string): T {
  if (value === undefined) throw new EnvError(`the emulator reports no ${what}`);
  return value;
}
