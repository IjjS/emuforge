import type { IAMClientResolvedConfig } from '@aws-sdk/client-iam';
import { S3Client } from '@aws-sdk/client-s3';
import { SFNClient } from '@aws-sdk/client-sfn';
import { FetchHttpHandler } from '@smithy/fetch-http-handler';
import { acceptedChannel, ENGINE_HOST } from '../engine/engine-base';
import { SESSION_HEADER } from '../engine/engine-client';
import { EngineCommandSessionRefusal, engineSession, type EngineSession } from './engine-session';
import { assertAwsRequestAuthorized, recordJsonResponseMessage } from './request';

export { EngineSessionError, type EngineSessionFailure } from './engine-session';

// The only place Studio creates AWS SDK clients. Every client talks to the engine, never to an AWS host: on loopback,
// or through Studio's own port at `<page origin><engine path>` when the page's configuration names that channel
// (issue 503). It holds no AWS key: the engine identifies the browser by its session and signs upstream itself. Each
// request carries the session token of its engine, obtained and renewed here, and is held against the engine's
// address at the last step before it is sent (issue 386, requirement R6.4).

const ENGINE_ENDPOINT = /^http:\/\/127\.0\.0\.1:([1-9][0-9]{0,4})$/;
const MAX_PORT = 65535;

// The emulator's region (infra/aws-emulator/env.sh), which a client signs for when it is given no other. Set here so
// the SDK never looks it up in the environment.
const DEFAULT_SIGNING_REGION = 'us-east-1';

// Requests are signed SigV4 with this fixed placeholder credential (requirement R1, R2 of issue 13). It is not an AWS
// key and not a secret: it ships in the public bundle and the engine, which re-signs upstream with the emulator's key,
// never checks it. Being fixed, no credential provider is consulted, so no key from the environment, a file or
// browser storage can reach a request.
const PLACEHOLDER_CREDENTIAL = {
  accessKeyId: 'emuforge-studio',
  secretAccessKey: 'emuforge-studio-not-a-secret',
};

// The engine's refusals of a missing or stale session token; answered by one new session and one resend.
const SESSION_REFUSALS: ReadonlySet<string> = new Set(['SessionInvalid', 'SessionRequired']);
const SESSION_CHALLENGE = 'emuforge-session';

// Where the engine may be reached, as the refusals name it.
const ENGINE_PLACES = `the engine at http://${ENGINE_HOST}:<port> or through Studio's own origin`;

export interface AwsClientOptions {
  /**
   * The engine's address: exactly `http://127.0.0.1:<port>` (build it with `engineEndpoint`), or exactly the page's
   * origin and the channel path its configuration named (`engineBase`).
   */
  endpoint: string;
  /**
   * The Region every request of the client is signed for, `us-east-1` when not given. It decides the signature's
   * scope alone: the address, the credential and the transport stay the factory's.
   */
  signingRegion?: string | undefined;
}

/**
 * A request whose scheme, host or port is not the engine's, or whose path is not under the channel's path, was refused
 * before it was sent.
 */
export class RequestRefusedError extends Error {
  /** The refused request's host name. */
  readonly host: string;
  /** The refused request's origin: scheme, host and port. */
  readonly origin: string;

  constructor(origin: string, host: string, path = '') {
    super(`Refused an AWS request to "${origin}${path}": Studio sends AWS requests only to ${ENGINE_PLACES}.`);
    this.name = 'RequestRefusedError';
    this.host = host;
    this.origin = origin;
  }
}

/** A client's own settings named a setting the factory sets; no client was made. */
export class SettingRefusedError extends Error {
  readonly setting: string;

  constructor(setting: string) {
    super(`Refused the client setting "${setting}": the factory sets it for every AWS client, and it cannot be given.`);
    this.name = 'SettingRefusedError';
    this.setting = setting;
  }
}

export class EndpointRefusedError extends Error {
  readonly endpoint: string;

  constructor(endpoint: string) {
    super(`Refused AWS endpoint "${endpoint}": Studio sends AWS requests only to ${ENGINE_PLACES}.`);
    this.name = 'EndpointRefusedError';
    this.endpoint = endpoint;
  }
}

/** Where an accepted endpoint sends: its scheme, host name, port and, for the channel, its path. */
interface EngineAddress {
  endpoint: string;
  /** `http:` or `https:`. */
  scheme: string;
  hostname: string;
  /** The port, the scheme's default when the endpoint names none. */
  port: number;
  /** The channel's path (`/__engine`); `''` for the engine on loopback. */
  path: string;
}

const DEFAULT_PORTS: Readonly<Record<string, number>> = { 'http:': 80, 'https:': 443 };

/**
 * The address of `endpoint` when it is exactly the engine on loopback, `http://127.0.0.1:<port>`, or exactly the
 * channel the page's configuration named, `<page origin><engine path>`; refuses every other with
 * `EndpointRefusedError`.
 */
function checkedEndpoint(endpoint: string): EngineAddress {
  const port = ENGINE_ENDPOINT.exec(endpoint)?.[1];
  if (port !== undefined && Number(port) <= MAX_PORT) {
    return { endpoint, scheme: 'http:', hostname: ENGINE_HOST, port: Number(port), path: '' };
  }
  const channel = acceptedChannel();
  if (channel !== undefined && endpoint === channel) {
    const url = new URL(channel);
    const scheme = url.protocol;
    const defaultPort = DEFAULT_PORTS[scheme];
    if (defaultPort !== undefined) {
      const named = url.port === '' ? defaultPort : Number(url.port);
      return { endpoint, scheme, hostname: url.hostname, port: named, path: url.pathname };
    }
  }
  throw new EndpointRefusedError(endpoint);
}

/** The engine's address for an engine port; refuses a port that is not an integer from 1 to 65535. */
export function engineEndpoint(enginePort: number): string {
  return checkedEndpoint(`http://${ENGINE_HOST}:${String(enginePort)}`).endpoint;
}

// Reads whose answers the browser must neither keep nor reuse (issue 26). An S3 object's body is emulator content,
// which can change between two reads through Studio or around it, and the engine's answers carry nothing that keeps
// the HTTP cache from storing them. Every other method is sent with no cache mode, as the browser never answers one
// from its cache: a `no-store` request also gets `Cache-Control: no-cache` from the browser, which the engine relays
// and which `PutObject` would store as the object's metadata.
const UNCACHED_METHODS: ReadonlySet<string> = new Set(['GET', 'HEAD']);
const REDIRECT_STATUSES: ReadonlySet<number> = new Set([301, 302, 303, 307, 308]);

// The methods whose redirect Fetch refuses, by the kind of client. A client that sends each write once refuses the
// redirect of its writes: S3's are `PUT`, those of a JSON service are `POST`.
const NO_METHODS: ReadonlySet<string> = new Set();
const S3_WRITES: ReadonlySet<string> = new Set(['PUT']);
const JSON_WRITES: ReadonlySet<string> = new Set(['POST']);

type HttpRequest = Parameters<FetchHttpHandler['handle']>[0];

// Every request goes through the page's `fetch`, in every environment: the SDK would otherwise pick its Node handler
// under Node, the unit tests included. The handler is the last step before the request is sent, after every
// middleware of the SDK and of the client, so it is where a request that is not for the engine is refused: the
// endpoint is fixed, and no path of the SDK is known to send elsewhere, but what keeps a request on the engine is
// otherwise each SDK package's own behavior (issue 386, requirement R6.4). For the channel, the path the page's
// `fetch` will send, after the URL parser has resolved every dot segment, must also be under the channel's path, so
// no request leaves the channel for another path of Studio's origin (issue 503).
class EngineRequestHandler extends FetchHttpHandler {
  private readonly address: EngineAddress;
  private readonly attemptSignals: WeakMap<object, AbortSignal>;
  recordJsonErrorMessages = false;

  constructor(address: EngineAddress, rejectedRedirects: ReadonlySet<string>) {
    const attemptSignals = new WeakMap<object, AbortSignal>();
    super({
      requestInit: (request): RequestInit => {
        // Smithy calls this synchronously before constructing the browser request on each attempt.
        const signal = attemptSignals.get(request);
        const authorizedMutation = signal !== undefined && assertAwsRequestAuthorized(signal);
        return {
          ...(UNCACHED_METHODS.has(request.method) && { cache: 'no-store' }),
          ...(authorizedMutation && { redirect: 'manual' }),
          // Fetch follows redirects below the handler's destination guard and Smithy's retry policy.
          ...(rejectedRedirects.has(request.method) && { redirect: 'error' }),
        };
      },
      customFetch: async (input) => {
        const response = await fetch(input);
        // A refused redirect is not a network error that Smithy should retry.
        if (
          input instanceof Request &&
          input.redirect === 'manual' &&
          (response.type === 'opaqueredirect' || REDIRECT_STATUSES.has(response.status))
        ) {
          throw new Error('The engine redirected an authorized AWS mutation.');
        }
        return response;
      },
    });
    this.address = address;
    this.attemptSignals = attemptSignals;
  }

  override handle(request: HttpRequest, options?: Parameters<FetchHttpHandler['handle']>[1]) {
    const { scheme: expected, hostname, port: engine, path } = this.address;
    const scheme = request.protocol.endsWith(':') ? request.protocol : `${request.protocol}:`;
    const named = request.port === undefined ? '' : `:${String(request.port)}`;
    const origin = `${scheme}//${request.hostname}${named}`;
    const port = request.port ?? DEFAULT_PORTS[scheme];
    if (scheme !== expected || request.hostname !== hostname || port !== engine) {
      return Promise.reject(new RequestRefusedError(origin, request.hostname));
    }
    if (path !== '' && !underPath(origin, request.path, path)) {
      return Promise.reject(new RequestRefusedError(origin, request.hostname, request.path));
    }
    const signal = options?.abortSignal;
    if (signal instanceof AbortSignal) {
      this.attemptSignals.set(request, signal);
    } else {
      this.attemptSignals.delete(request);
    }
    const handled = super.handle(request, options);
    if (!this.recordJsonErrorMessages) return handled;
    return handled.then(async (result) => {
      if (result.response.statusCode >= 300) await recordJsonResponseMessage(result.response);
      return result;
    });
  }
}

/** The request's path, as the URL parser resolves it at `origin`, is under `path/` and still at `origin`. */
function underPath(origin: string, requestPath: string, path: string): boolean {
  let url: URL;
  try {
    url = new URL(`${origin}${requestPath}`);
  } catch {
    return false;
  }
  return url.origin === new URL(origin).origin && url.pathname.startsWith(`${path}/`);
}

// The settings the factory gives every client. A client's own settings may name none of them (requirement R6.3):
// each decides where a request goes or how it is authenticated. `endpointProvider` would decide the address in the
// endpoint's place, and `extensions` run after the constructor has read the settings and can set the request handler,
// the region and the credential (`setHttpHandler`, `setRegion`, `setCredentials`). A service that needs an extension
// is a decision of its own issue.
const FACTORY_SETTINGS = [
  'endpoint',
  'endpointProvider',
  'region',
  'disableHostPrefix',
  'useDualstackEndpoint',
  'useFipsEndpoint',
  'credentials',
  'requestHandler',
  'extensions',
] as const;

type FactorySetting = (typeof FACTORY_SETTINGS)[number];

// Options every client shares. Each one that the SDK would otherwise resolve from the environment or a shared
// config file, and that decides where a request goes or how it is authenticated, is set here.
function commonConfig(
  { endpoint, signingRegion = DEFAULT_SIGNING_REGION }: AwsClientOptions,
  rejectedRedirects = NO_METHODS,
) {
  const checked = checkedEndpoint(endpoint);
  return {
    endpoint: checked.endpoint,
    region: signingRegion,
    disableHostPrefix: true,
    useDualstackEndpoint: false,
    useFipsEndpoint: false,
    credentials: PLACEHOLDER_CREDENTIAL,
    requestHandler: new EngineRequestHandler(checked, rejectedRedirects),
  } satisfies Record<Exclude<FactorySetting, 'endpointProvider' | 'extensions'>, unknown>;
}

/** What the factory reaches of any SDK client: its middleware stack. */
interface SdkClient {
  middlewareStack: { add: unknown };
}

interface RefusedAnswer {
  name?: unknown;
  $metadata?: { httpStatusCode?: unknown };
  $response?: { headers?: Record<string, unknown> };
}

// A `401` the engine marks as a session refusal: by its code, or by its challenge header for a `HEAD` answer, which
// has no body to carry the code.
function isSessionRefusal(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) {
    return false;
  }
  const answer = error as RefusedAnswer;
  if (answer.$metadata?.httpStatusCode !== 401) {
    return false;
  }
  if (typeof answer.name === 'string' && SESSION_REFUSALS.has(answer.name)) {
    return true;
  }
  return Object.entries(answer.$response?.headers ?? {}).some(
    ([name, value]) =>
      name.toLowerCase() === 'www-authenticate' &&
      typeof value === 'string' &&
      value.trim().split(/[\s,]/)[0]?.toLowerCase() === SESSION_CHALLENGE,
  );
}

function isHttpRequest(request: unknown): request is { headers: Record<string, string> } {
  return (
    typeof request === 'object' &&
    request !== null &&
    typeof (request as { headers?: unknown }).headers === 'object' &&
    (request as { headers?: unknown }).headers !== null
  );
}

// Puts the session token on each request before it is signed, and answers a session refusal with one new session
// and one resend, signed again with the new token (requirement R3-R7), unless this client sends single-attempt writes.
function carrySession<C extends SdkClient>(client: C, session: EngineSession, singleAttempt = false): C {
  (client as unknown as SFNClient).middlewareStack.add(
    (next, context) => async (args) => {
      if (!isHttpRequest(args.request)) {
        return next(args);
      }
      const headers = args.request.headers;
      const given = context.__smithy_context?.abortSignal;
      const signal = given instanceof AbortSignal ? given : undefined;
      let token = await session.token(signal);
      headers[SESSION_HEADER] = token;
      try {
        return await next(args);
      } catch (error) {
        if (!isSessionRefusal(error)) {
          throw error;
        }
        if (singleAttempt) {
          session.forget(token);
          throw new EngineCommandSessionRefusal(error);
        }
      }
      token = await session.renew(token, signal);
      headers[SESSION_HEADER] = token;
      try {
        return await next(args);
      } catch (error) {
        if (isSessionRefusal(error)) {
          session.forget(token);
        }
        throw error;
      }
    },
    { step: 'build', priority: 'low', name: 'emuforgeSession', override: true },
  );
  return client;
}

export function createS3Client(options: AwsClientOptions & { singleAttempt?: boolean }): S3Client {
  const config = commonConfig(options, options.singleAttempt ? S3_WRITES : NO_METHODS);
  const client = new S3Client({
    ...config,
    forcePathStyle: true,
    useArnRegion: false,
    disableS3ExpressSessionAuth: true,
    ...(options.singleAttempt && { maxAttempts: 1 }),
  });
  return carrySession(client, engineSession(config.endpoint), options.singleAttempt);
}

export function createSfnClient(options: AwsClientOptions): SFNClient {
  const config = commonConfig(options);
  return carrySession(new SFNClient(config), engineSession(config.endpoint));
}

function stopIamQuotaRetries(config: Partial<Pick<IAMClientResolvedConfig, 'retryStrategy'>>): void {
  const getStrategy = config.retryStrategy;
  if (getStrategy === undefined) return;
  config.retryStrategy = async () => {
    const strategy = await getStrategy();
    if (!('refreshRetryTokenForRetry' in strategy)) return strategy;

    return {
      mode: 'mode' in strategy ? strategy.mode : undefined,
      acquireInitialRetryToken: strategy.acquireInitialRetryToken.bind(strategy),
      recordSuccess: strategy.recordSuccess.bind(strategy),
      async refreshRetryTokenForRetry(token, info) {
        const error: (RefusedAnswer & { Code?: unknown }) | undefined = info.error;
        // Smithy classifies IAM's LimitExceededException as throttling. The 409 quota refusal is final.
        if (error?.$metadata?.httpStatusCode === 409 && error.Code === 'LimitExceeded') throw error;
        return strategy.refreshRetryTokenForRetry(token, info);
      },
    };
  };
}

/** The configuration an SDK client class takes, from its constructor's parameters. */
type ClientConfig<A extends unknown[]> = NonNullable<A[0]>;

/** A client's own settings (requirement R6.3): its configuration without the settings the factory gives. */
export type AwsClientSettings<A extends unknown[]> = Omit<ClientConfig<A>, FactorySetting>;

/**
 * A client of `ClientClass`, an SDK client class or aggregated class from an `@aws-sdk/client-*` package, for the
 * engine at `options.endpoint`, with every setting of the factory and the engine's session (issue 386, requirement
 * R6.1, R6.2). `settings` are the service's own (SQS: `useQueueUrlAsEndpoint: false`); one that names a setting of the
 * factory is refused with `SettingRefusedError` and no client is made. Refuses an endpoint that is not the engine's
 * with `EndpointRefusedError`.
 *
 * `singleAttempt` is for a JSON service's writes that must reach the engine at most once: the SDK does not retry, a
 * session refusal ends the request instead of renewing the session and sending again, and Fetch refuses a redirect.
 */
export function createAwsClient<C extends SdkClient, A extends unknown[]>(
  ClientClass: new (...configuration: A) => C,
  options: AwsClientOptions & { singleAttempt?: boolean },
  settings?: AwsClientSettings<A>,
): C {
  const config = commonConfig(options, options.singleAttempt ? JSON_WRITES : NO_METHODS);
  const own: Record<string, unknown> = { ...settings, ...(options.singleAttempt && { maxAttempts: 1 }) };
  const refused = FACTORY_SETTINGS.find((setting) => Object.hasOwn(own, setting));
  if (refused !== undefined) {
    throw new SettingRefusedError(refused);
  }
  const client = new ClientClass(...([{ ...own, ...config }] as unknown as A));
  const resolved = (client as C & { config?: Partial<Pick<IAMClientResolvedConfig, 'serviceId' | 'retryStrategy'>> })
    .config;
  config.requestHandler.recordJsonErrorMessages = resolved?.serviceId === 'Lambda';
  if (resolved?.serviceId === 'IAM') stopIamQuotaRetries(resolved);
  return carrySession(client, engineSession(config.endpoint), options.singleAttempt);
}
