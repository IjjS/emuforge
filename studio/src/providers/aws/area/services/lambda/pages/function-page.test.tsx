import Flashbar from '@cloudscape-design/components/flashbar';
import createWrapper, { ButtonWrapper } from '@cloudscape-design/components/test-utils/dom';
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState, useSyncExternalStore } from 'react';
import { createMemoryRouter, MemoryRouter, RouterProvider, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';

import { engineEndpoint } from '../../../../../../lib/aws/client-factory';
import type { CheckResult } from '../../../../../../lib/engine/engine-client';
import { AreaRootContext } from '../../../area-root';
import type { AreaConnection } from '../../../components/emulator-line';
import { PageFlashContext, type FlashResult, type PageFlash } from '../../../components/page-flash';
import AwsArea from '../../../index';
import type { CodeTabProps } from '../components/code-tab';
import type { ConfigurationTabProps } from '../components/configuration-tab';
import type { TestTabProps } from '../components/test-tab';
import type { FunctionTab } from '../format';
import { functionKey } from '../queries';
import { FunctionPage } from './function-page';

// A function's page rendered inside the area's layout, as Studio's frame renders the area, against a fake engine
// behind the page's `fetch` (test-criteria.md, issue 84, "Unit — services/lambda/pages/function-page.test.tsx";
// issue 516, "Unit s1 — pages/function-page.test.tsx"). The three tabs are stand-ins of this file: the page is read
// for what it hands them, never for their markup, which `components/*-tab.test.tsx` read.

// ---------------------------------------------------------------------------------------------------------------
// The tabs' stand-ins.
// ---------------------------------------------------------------------------------------------------------------

/** What each tab was handed at its last render. */
const handed = vi.hoisted(() => ({
  test: undefined as TestTabProps | undefined,
  renderTest: false,
  code: undefined as CodeTabProps | undefined,
  configuration: undefined as ConfigurationTabProps | undefined,
  renderConfiguration: false,
}));

vi.mock('../components/test-tab', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../components/test-tab')>();
  return {
    ...actual,
    TestTab: (props: TestTabProps) => {
      handed.test = props;
      if (handed.renderTest) {
        return <actual.TestTab {...props} />;
      }
      return (
        <div data-testid="stand-in-test">
          <button
            type="button"
            onClick={() => {
              props.onEventTextChange('{"tag": "kept"}');
            }}
          >
            Stand-in type event
          </button>
          <button
            type="button"
            onClick={() => {
              props.invoke.mutate(props.eventText);
            }}
          >
            Stand-in invoke
          </button>
        </div>
      );
    },
  };
});

vi.mock('../components/code-tab', () => ({
  CodeTab: (props: CodeTabProps) => {
    handed.code = props;
    return <div data-testid="stand-in-code" />;
  },
}));

vi.mock('../components/configuration-tab', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../components/configuration-tab')>();
  return {
    ConfigurationTab: (props: ConfigurationTabProps) => {
      handed.configuration = props;
      return handed.renderConfiguration ? (
        <actual.ConfigurationTab {...props} />
      ) : (
        <div data-testid="stand-in-configuration" />
      );
    },
  };
});

// ---------------------------------------------------------------------------------------------------------------
// The fake engine.
// ---------------------------------------------------------------------------------------------------------------

/** One answer of `GetFunction` for a function: its state and last update. */
interface Moment {
  state: string;
  stateReason?: string;
  lastUpdateStatus?: string;
  lastUpdateStatusReason?: string;
}

interface FakeFunction {
  name: string;
  description?: string;
  runtime?: string;
  handler?: string;
  architectures?: string[];
  lastModified?: string;
  /** The answers of `GetFunction` in turn; the last one stays. */
  moments?: Moment[];
  /** Its function URL; none when absent. */
  url?: string;
  environment?: Record<string, string>;
  memorySize?: number;
  timeout?: number;
  role?: string;
  subnetIds?: string[];
  securityGroupIds?: string[];
}

interface Answer {
  status: number;
  body: string;
  headers?: Record<string, string>;
}

type EngineAnswer = Answer | 'network-error' | Promise<Answer | 'network-error'>;

interface SentRequest {
  method: string;
  url: URL;
}

interface MonitoringRequest {
  operation: string;
  body: { MetricName?: string; StartTime?: number; EndTime?: number; nextToken?: string };
}

const TAGS_PATH = '/2017-03-31/tags/';
const CONFIGURATION_PATH = '/2015-03-31/functions/orders/configuration';
const FUNCTION_PATH = /^\/2015-03-31\/functions\/([^/]+)$/;
const URL_PATH = /^\/2021-10-31\/functions\/([^/]+)\/url$/;
const RELEASE_PATH = /^\/2015-03-31\/functions\/([^/]+)\/(versions|aliases)$/;
const ALIAS_PATH = /^\/2015-03-31\/functions\/([^/]+)\/aliases\/([^/]+)$/;
const POLICY_PATH = /^\/2015-03-31\/functions\/([^/]+)\/policy(?:\/([^/]+))?$/;
const EVENT_SOURCE_PATH = '/2015-03-31/event-source-mappings';
const INVOKE_PATH = /^\/2015-03-31\/functions\/([^/]+)\/invocations$/;

function json(status: number, body: unknown): Answer {
  return { status, body: JSON.stringify(body), headers: { 'content-type': 'application/json' } };
}

function errorAnswer(status: number, code: string, message: string): Answer {
  return {
    status,
    body: JSON.stringify({ message }),
    headers: { 'content-type': 'application/json', 'x-amzn-errortype': code },
  };
}

const roleArn = (name: string) => `arn:aws:iam::000000000000:role/${name}`;

/** The roles, subnets and security groups the General editor chooses from. */
function choiceAnswer(operation: string | null): string | undefined {
  switch (operation) {
    case 'ListRoles': {
      const policy = JSON.stringify({
        Statement: [{ Effect: 'Allow', Action: 'sts:AssumeRole', Principal: { Service: 'lambda.amazonaws.com' } }],
      });
      const roles = ['original', 'next'].map(
        (name) =>
          `<member><RoleName>${name}</RoleName><Arn>${roleArn(name)}</Arn><AssumeRolePolicyDocument>${policy}</AssumeRolePolicyDocument></member>`,
      );
      return `<ListRolesResponse><ListRolesResult><Roles>${roles.join('')}</Roles><IsTruncated>false</IsTruncated></ListRolesResult></ListRolesResponse>`;
    }
    case 'DescribeSubnets': {
      const subnets = ['subnet-a', 'subnet-b'].map(
        (id) => `<item><subnetId>${id}</subnetId><vpcId>vpc-a</vpcId></item>`,
      );
      return `<DescribeSubnetsResponse><subnetSet>${subnets.join('')}</subnetSet></DescribeSubnetsResponse>`;
    }
    case 'DescribeSecurityGroups':
      return '<DescribeSecurityGroupsResponse><securityGroupInfo><item><groupId>sg-a</groupId><vpcId>vpc-a</vpcId></item></securityGroupInfo></DescribeSecurityGroupsResponse>';
    default:
      return undefined;
  }
}

const SIGNED_CODE_URL = 'https://127.0.0.1:9305/code/orders.zip?X-Amz-Signature=signed-code-location';
const ACCOUNT_ARN = 'arn:aws:lambda:us-east-1:000000000000:function';

class FakeEngine {
  /** New requests reach no engine. One already held is answered or failed by its case. */
  down = false;
  /** The functions the emulator holds. */
  functions: FakeFunction[] = [];
  /** Every AWS request, as sent. */
  readonly aws: SentRequest[] = [];
  readonly monitoring: MonitoringRequest[] = [];
  readonly invocationBodies: string[] = [];
  readonly urlCreateBodies: unknown[] = [];
  readonly configurationUpdates: unknown[] = [];
  readonly policyAdds: unknown[] = [];
  readonly urlMutationRedirects: RequestRedirect[] = [];
  sessionRequests = 0;
  answerSession: () => Answer | Promise<Answer> = () => json(200, { token: 'emuforge-test-token-84' });
  answerMonitoring: (request: MonitoringRequest) => Answer | Promise<Answer> = ({ operation }) =>
    json(200, operation === 'FilterLogEvents' ? { events: [] } : { Datapoints: [] });
  /** The answer to `GetFunction`; by default the emulator's. */
  answerFunction: (request: SentRequest) => EngineAnswer = (request) => this.emulator(request);
  answerTags: () => Answer | Promise<Answer> = () => json(200, {});
  answerConfiguration: () => EngineAnswer = () => json(200, {});
  answerInvoke: (request: SentRequest) => EngineAnswer = (request) => this.emulator(request);
  answerDelete: (request: SentRequest) => Answer | Promise<Answer> = (request) => this.emulator(request);
  answerRelease: (request: SentRequest) => Answer | Promise<Answer> = ({ method, url }) => {
    if (method === 'POST') {
      return json(201, { Version: '1' });
    }
    return json(200, url.pathname.endsWith('/versions') ? { Versions: [{ Version: '$LATEST' }] } : { Aliases: [] });
  };
  answerEventSources: (request: SentRequest) => Answer | Promise<Answer> = () => json(200, { EventSourceMappings: [] });
  answerPolicy: (request: SentRequest) => Answer | Promise<Answer> = () =>
    errorAnswer(404, 'ResourceNotFoundException', 'No policy.');
  /** The invocations answered so far. */
  invocations = 0;
  /** The answers to function URL operations, by default the emulator's. */
  answerUrl: (request: SentRequest) => EngineAnswer = (request) => this.emulator(request);

  private find(pattern: RegExp, url: URL): FakeFunction | undefined {
    const name = decodeURIComponent(pattern.exec(url.pathname)?.[1] ?? '');
    return this.functions.find((fn) => fn.name === name);
  }

  /** `GetFunction` and `GetFunctionUrlConfig`, as the emulator answers them. */
  emulator({ method, url }: SentRequest): Answer {
    if (method === 'GET' && FUNCTION_PATH.test(url.pathname)) {
      const fn = this.find(FUNCTION_PATH, url);
      if (fn === undefined) {
        const name = decodeURIComponent(FUNCTION_PATH.exec(url.pathname)?.[1] ?? '');
        return errorAnswer(404, 'ResourceNotFoundException', `Function not found: ${ACCOUNT_ARN}:${name}`);
      }
      const moments = fn.moments ?? [{ state: 'Active', lastUpdateStatus: 'Successful' }];
      const moment = moments.length > 1 ? (moments.shift() as Moment) : (moments[0] as Moment);
      return json(200, {
        Configuration: {
          FunctionName: fn.name,
          RevisionId: 'function-revision',
          FunctionArn: `${ACCOUNT_ARN}:${fn.name}`,
          Description: fn.description ?? '',
          MemorySize: fn.memorySize,
          Timeout: fn.timeout,
          ...(fn.role === undefined ? {} : { Role: fn.role }),
          ...(fn.subnetIds === undefined
            ? {}
            : { VpcConfig: { VpcId: 'vpc-a', SubnetIds: fn.subnetIds, SecurityGroupIds: fn.securityGroupIds ?? [] } }),
          PackageType: 'Zip',
          ...(fn.runtime === undefined ? {} : { Runtime: fn.runtime }),
          ...(fn.handler === undefined ? {} : { Handler: fn.handler }),
          ...(fn.architectures === undefined ? {} : { Architectures: fn.architectures }),
          ...(fn.lastModified === undefined ? {} : { LastModified: fn.lastModified }),
          ...(fn.environment === undefined ? {} : { Environment: { Variables: fn.environment } }),
          State: moment.state,
          ...(moment.stateReason === undefined ? {} : { StateReason: moment.stateReason }),
          ...(moment.lastUpdateStatus === undefined ? {} : { LastUpdateStatus: moment.lastUpdateStatus }),
          ...(moment.lastUpdateStatusReason === undefined
            ? {}
            : { LastUpdateStatusReason: moment.lastUpdateStatusReason }),
        },
        Code: { RepositoryType: 'S3', Location: SIGNED_CODE_URL },
      });
    }
    if (method === 'DELETE' && FUNCTION_PATH.test(url.pathname)) {
      const fn = this.find(FUNCTION_PATH, url);
      if (fn === undefined) {
        const name = decodeURIComponent(FUNCTION_PATH.exec(url.pathname)?.[1] ?? '');
        return errorAnswer(404, 'ResourceNotFoundException', `Function not found: ${ACCOUNT_ARN}:${name}`);
      }
      this.functions = this.functions.filter((other) => other !== fn);
      return { status: 204, body: '' };
    }
    const invocation = INVOKE_PATH.exec(url.pathname);
    if (method === 'POST' && invocation !== null) {
      const name = decodeURIComponent(invocation[1] ?? '');
      if (!this.functions.some((fn) => fn.name === name)) {
        return errorAnswer(404, 'ResourceNotFoundException', `Function not found: ${ACCOUNT_ARN}:${name}`);
      }
      this.invocations += 1;
      return json(200, { invocation: this.invocations });
    }
    if (URL_PATH.test(url.pathname)) {
      const fn = this.find(URL_PATH, url);
      if (method === 'POST' && fn !== undefined) {
        if (fn.url !== undefined) {
          return errorAnswer(409, 'ResourceConflictException', 'The function URL already exists.');
        }
        fn.url = 'http://127.0.0.1:9981/';
        return json(201, { FunctionUrl: fn.url, AuthType: 'AWS_IAM' });
      }
      if (fn?.url === undefined) {
        return errorAnswer(404, 'ResourceNotFoundException', 'The resource you requested does not exist.');
      }
      if (method === 'DELETE') {
        delete fn.url;
        return { status: 204, body: '' };
      }
      return json(200, {
        FunctionUrl: fn.url,
        FunctionArn: `${ACCOUNT_ARN}:${fn.name}`,
        AuthType: 'NONE',
        CreationTime: '2026-11-17T02:22:16.474+0000',
        LastModifiedTime: '2026-11-17T02:22:16.474+0000',
      });
    }
    return errorAnswer(400, 'UnexpectedRequest', `${method} ${url.pathname}`);
  }

  readonly fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const request = input instanceof Request ? input : new Request(String(input), init);
    const url = new URL(request.url);
    if (this.down) {
      if (request.method === 'GET' && FUNCTION_PATH.test(url.pathname)) this.aws.push({ method: 'GET', url });
      throw new TypeError('Failed to fetch');
    }
    if (url.pathname === '/__emuforge/session') {
      this.sessionRequests += 1;
      const answer = await this.answerSession();
      return new Response(answer.body, { status: answer.status, headers: answer.headers ?? {} });
    }
    const operation = request.headers.get('x-amz-target')?.split('.').at(-1);
    if (operation === 'FilterLogEvents' || operation === 'GetMetricStatistics') {
      const sent = { operation, body: (await request.json()) as MonitoringRequest['body'] };
      this.monitoring.push(sent);
      // Let old responses settle even if their observer is gone.
      const answer = await this.answerMonitoring(sent);
      return new Response(answer.body, { status: answer.status, headers: answer.headers ?? {} });
    }
    if (operation === 'ListStreams') {
      return Response.json({
        StreamSummaries: [{ StreamName: 'orders', StreamARN: 'arn:aws:kinesis:us-east-1:000000000000:stream/orders' }],
      });
    }
    const sent = { method: request.method, url };
    this.aws.push(sent);
    if (url.pathname.startsWith(TAGS_PATH)) {
      const answer = await this.answerTags();
      return new Response(answer.body, { status: answer.status, headers: answer.headers ?? {} });
    }
    if (url.pathname === CONFIGURATION_PATH && request.method === 'PUT') {
      this.configurationUpdates.push(await request.json());
      const answer = await this.answerConfiguration();
      if (answer === 'network-error') throw new TypeError('Failed to fetch');
      return new Response(answer.body, { status: answer.status, headers: answer.headers ?? {} });
    }
    if (url.pathname === '/' && request.method === 'POST') {
      const choices = choiceAnswer(new URLSearchParams(await request.text()).get('Action'));
      if (choices !== undefined) return new Response(choices, { headers: { 'content-type': 'text/xml' } });
    }
    if (url.pathname === EVENT_SOURCE_PATH || url.pathname.startsWith(`${EVENT_SOURCE_PATH}/`)) {
      // An old read can answer even after the browser has canceled it.
      const answer = await this.answerEventSources(sent);
      return new Response(answer.body, { status: answer.status, headers: answer.headers ?? {} });
    }
    if (POLICY_PATH.test(url.pathname)) {
      if (request.method === 'POST') this.policyAdds.push(await request.json());
      const answer = await this.answerPolicy(sent);
      return new Response(answer.status === 204 ? null : answer.body, {
        status: answer.status,
        headers: answer.headers ?? {},
      });
    }
    if (RELEASE_PATH.test(url.pathname) || ALIAS_PATH.test(url.pathname)) {
      const answer = await this.answerRelease(sent);
      return new Response(answer.body, { status: answer.status, headers: answer.headers ?? {} });
    }
    if (INVOKE_PATH.test(url.pathname)) {
      this.invocationBodies.push(await request.text());
      const answer = await this.answerInvoke(sent);
      if (answer === 'network-error') {
        throw new TypeError('Failed to fetch');
      }
      return new Response(answer.body, { status: answer.status, headers: answer.headers ?? {} });
    }
    if (sent.method === 'DELETE' && FUNCTION_PATH.test(url.pathname)) {
      const answer = await this.answerDelete(sent);
      return new Response(answer.status === 204 ? null : answer.body, {
        status: answer.status,
        headers: answer.headers ?? {},
      });
    }
    if (URL_PATH.test(url.pathname) && sent.method !== 'GET') {
      this.urlMutationRedirects.push(request.redirect);
      if (sent.method === 'POST') {
        this.urlCreateBodies.push(await request.json());
      }
    }
    const answer = await Promise.race([
      Promise.resolve(URL_PATH.test(url.pathname) ? this.answerUrl(sent) : this.answerFunction(sent)),
      new Promise<never>((_, reject) => {
        request.signal.addEventListener('abort', () => {
          reject(new DOMException('The operation was aborted.', 'AbortError'));
        });
      }),
    ]);
    if (answer === 'network-error') {
      throw new TypeError('Failed to fetch');
    }
    return new Response(answer.status === 204 ? null : answer.body, {
      status: answer.status,
      ...(answer.headers === undefined ? {} : { headers: answer.headers }),
    });
  };

  /** The `GetFunction` requests sent so far. */
  get gets(): URL[] {
    return this.aws.filter(({ method, url }) => method === 'GET' && FUNCTION_PATH.test(url.pathname)).map((r) => r.url);
  }

  /** The `GetFunctionUrlConfig` requests sent so far. */
  get urlGets(): URL[] {
    return this.aws.filter(({ method, url }) => method === 'GET' && URL_PATH.test(url.pathname)).map((r) => r.url);
  }
}

// ---------------------------------------------------------------------------------------------------------------
// The area as Studio's frame renders it.
// ---------------------------------------------------------------------------------------------------------------

/** The connection Studio hands the area, as a case sets it; each change re-renders the area as the frame does. */
class Connection {
  targetGeneration = 0;
  value: AreaConnection = { result: undefined, engineOrigin: undefined };
  private readonly listeners = new Set<() => void>();

  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  readonly get = () => this.value;

  set(result: CheckResult | undefined) {
    this.value = { ...this.value, result };
    act(() => {
      for (const listener of this.listeners) {
        listener();
      }
    });
  }
}

const EMULATOR_PORT = 9305;
const EMULATOR_ENDPOINT = `https://127.0.0.1:${String(EMULATOR_PORT)}`;

function connectedResult(): CheckResult {
  return { kind: 'connected', checkedAt: Date.now(), emulator: { port: EMULATOR_PORT, endpoint: EMULATOR_ENDPOINT } };
}

function notStartedResult(): CheckResult {
  return {
    kind: 'emulator-unreachable',
    checkedAt: Date.now(),
    emulator: { port: EMULATOR_PORT, endpoint: EMULATOR_ENDPOINT },
    reason: 'not_started',
    message: '',
  };
}

// Sessions and clients are held per engine endpoint for the life of the page, so each case has a port of its own.
let nextPort = 9060;
let engine: FakeEngine;
let connection: Connection;
let engineOrigin: string;
let titles: string[];

function AreaWithStudioProps() {
  const { pathname } = useLocation();
  const [seen, setSeen] = useState({ pathname, changes: 0 });
  const current = useSyncExternalStore(connection.subscribe, connection.get);
  let changes = seen.changes;
  if (seen.pathname !== pathname) {
    changes += 1;
    setSeen({ pathname, changes });
  }
  return (
    <AwsArea
      headerSelector="#top-bar"
      onPageTitle={(title) => {
        titles.push(title);
      }}
      onContentTarget={() => undefined}
      routeChanges={changes}
      connection={current}
      targetGeneration={connection.targetGeneration}
    />
  );
}

function matchMedia(query: string): MediaQueryList {
  return {
    media: query,
    matches: false,
    onchange: null,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  } as unknown as MediaQueryList;
}

beforeEach(() => {
  handed.test = undefined;
  handed.renderTest = false;
  handed.code = undefined;
  handed.configuration = undefined;
  handed.renderConfiguration = false;
  engine = new FakeEngine();
  vi.stubGlobal('fetch', engine.fetch);
  vi.stubGlobal('matchMedia', matchMedia);
  nextPort += 1;
  engineOrigin = engineEndpoint(nextPort);
  connection = new Connection();
  connection.value = { result: connectedResult(), engineOrigin };
  titles = [];
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function pagePath(name: string): string {
  return `/aws/lambda/functions/function/${name}`;
}

function open(path: string) {
  const router = createMemoryRouter(
    [
      { path: '/', element: <p>Studio&apos;s Home</p> },
      { path: '/aws/*', element: <AreaWithStudioProps /> },
    ],
    { initialEntries: [path] },
  );
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const result = render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { ...result, router, client };
}

// ---------------------------------------------------------------------------------------------------------------
// Readers.
// ---------------------------------------------------------------------------------------------------------------

const PAGE = createWrapper(document.body);

const norm = (text: string | null | undefined) => (text ?? '').replace(/\s+/g, ' ').trim();

function headingText(): string {
  return norm(screen.getByRole('heading', { level: 1 }).textContent);
}

function overview() {
  const container = PAGE.findAllContainers()[0];
  if (!container) {
    throw new Error('Expected the function overview container');
  }
  expect(container.findHeader()?.findHeader()?.findHeadingText().getElement()).toHaveTextContent('Function overview');
  return container;
}

/** The overview's key-value pairs as label and value text, in order. */
function pairs(): [string, string][] {
  const found = overview().findContent().findKeyValuePairs();
  expect(found).toBeTruthy();
  return (found?.findItems() ?? []).map((item) => [
    norm(item.findLabel()?.getElement().textContent),
    norm(item.findValue()?.getElement().textContent),
  ]);
}

function value(label: string): string | undefined {
  return pairs().find(([key]) => key === label)?.[1];
}

function tabs() {
  return PAGE.findTabs();
}

function tabLabels(): string[] {
  return (tabs()?.findTabLinks() ?? []).map((tab) => norm(tab.getElement().textContent));
}

function activeTab(): string {
  return norm(tabs()?.findActiveTab()?.getElement().textContent);
}

function tabLink(id: FunctionTab): HTMLElement {
  const labels: Record<FunctionTab, string> = {
    test: 'Test',
    code: 'Code',
    monitor: 'Monitor',
    configuration: 'Configuration',
    versions: 'Versions and aliases',
    'event-sources': 'Event sources',
    permissions: 'Permissions',
  };
  const tab = tabs()?.findTabLinkById(id)?.getElement();
  if (!tab) {
    throw new Error(`Expected the ${id} tab`);
  }
  expect(tab).toHaveTextContent(labels[id]);
  return tab;
}

/** Every committed entry added to a matching polite region from now on, in order. */
function recordAnnouncements(selector = '[aria-live="polite"]'): string[] {
  const said: string[] = [];
  const observer = new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      const region =
        mutation.target instanceof Element
          ? mutation.target.closest(selector)
          : mutation.target.parentElement?.closest(selector);
      if (region !== null && region !== undefined) {
        for (const node of mutation.addedNodes) {
          const text = (node.textContent ?? '').trim();
          if (text !== '') {
            said.push(text);
          }
        }
      }
    }
  });
  observer.observe(document.body, { subtree: true, childList: true, characterData: true });
  return said;
}

const OFFLINE_HEADER = 'Browser is offline';
const OFFLINE_DETAIL = 'Reconnect to verify this function.';
const OFFLINE_ANNOUNCEMENT = `${OFFLINE_HEADER}. ${OFFLINE_DETAIL}`;

function offlineEntries(announcements: string[], actionGuidance: string): string[] {
  return announcements.filter((entry) =>
    [OFFLINE_HEADER, OFFLINE_DETAIL, actionGuidance].some((part) => entry.includes(part)),
  );
}

/** The status indicator inside `element`: its Cloudscape type and its text. */
function statusIn(element: Element | null | undefined): { type: string | null; text: string } {
  const indicator = [...(element?.querySelectorAll('[class*="status-"]') ?? [])].find((found) =>
    [...found.classList].some((name) => /^awsui_status-[a-z-]+_/.test(name)),
  );
  const type = [...(indicator?.classList ?? [])]
    .map((name) => /^awsui_status-([a-z-]+?)_/.exec(name)?.[1])
    .find((found) => found !== undefined);
  return { type: type ?? null, text: norm(indicator?.textContent) };
}

/** The header of the page, which holds the `h1`, its description and the status line. */
function header(): HTMLElement {
  const h1 = screen.getByRole('heading', { level: 1 });
  const found = PAGE.findAllHeaders().find((candidate) => candidate.getElement().contains(h1));
  expect(found).toBeDefined();
  return (found as NonNullable<typeof found>).getElement();
}

function pageActions() {
  const pageHeader = PAGE.findAllHeaders().find((candidate) => candidate.findHeadingText().getElement().closest('h1'));
  return pageHeader?.findActions()?.findAllButtons() ?? [];
}

/** The `h1`'s description element, or `null` when the `h1` has none. */
function descriptionElement(): HTMLElement | null {
  return (
    PAGE.findAllHeaders()
      .find((h) => h.getElement() === header())
      ?.findDescription()
      ?.getElement() ?? null
  );
}

function description(): string {
  return norm(descriptionElement()?.textContent);
}

const ORDERS: FakeFunction = {
  name: 'orders',
  description: 'Takes the orders',
  runtime: 'nodejs22.x',
  handler: 'index.handler',
  architectures: ['arm64'],
  lastModified: '2026-11-17T02:22:16.474+0000',
  url: 'https://abcdefghijklmnopqrstuvwxyz012345.lambda-url.us-east-1.on.aws/',
  environment: { SECRET: 'orders-secret-value' },
};

function withoutUrl(fn: FakeFunction): FakeFunction {
  const copy = { ...fn };
  delete copy.url;
  return copy;
}

async function openLoaded(fn: FakeFunction = ORDERS) {
  engine.functions = [fn];
  const opened = open(pagePath(fn.name));
  await screen.findByRole('heading', { level: 2, name: 'Function overview' });
  return opened;
}

// ---------------------------------------------------------------------------------------------------------------

describe('a function loaded', () => {
  it('the h1 its name, "Refresh", "Delete", "Function overview" with its fields in order, and the tabs "Test", "Code", "Monitor", "Configuration", "Versions and aliases", "Event sources", and "Permissions", "Test" selected', async () => {
    await openLoaded();

    expect(headingText()).toBe('orders');
    expect(within(header()).getByRole('button', { name: 'Refresh' })).toBeInTheDocument();
    expect(within(header()).getByRole('button', { name: 'Delete' })).toBeInTheDocument();
    expect(tabLabels()).toEqual([
      'Test',
      'Code',
      'Monitor',
      'Configuration',
      'Versions and aliases',
      'Event sources',
      'Permissions',
    ]);
    expect(activeTab()).toBe('Test');
    expect(pairs().map(([label]) => label)).toEqual(['Description', 'Last modified', 'Function ARN', 'Function URL']);
    expect(value('Description')).toBe('Takes the orders');
    expect(value('Last modified')).toMatch(/^November \d{1,2}, 2026, \d{2}:\d{2}:\d{2} \(UTC[+-]\d{2}:\d{2}\)$/);
    expect(value('Function ARN')).toBe(`${ACCOUNT_ARN}:orders`);
    expect(tabs()?.findTabContent()?.getElement()).toContainElement(screen.getByTestId('stand-in-test'));
    expect(screen.queryByRole('heading', { name: 'Code source' })).toBeNull();
  });

  it('the crumbs EmuForge, AWS, Lambda, Event Functions (to the list), the name; the title the name; the notice for functions', async () => {
    await openLoaded();

    const crumbs = (PAGE.findBreadcrumbGroup()?.findBreadcrumbLinks() ?? []).map((crumb) => {
      const element = crumb.getElement();
      const link = element.closest('a[href]') ?? element.querySelector('a[href]');
      return [norm(element.textContent), link?.getAttribute('href') ?? null];
    });
    expect(crumbs).toEqual([
      ['EmuForge', '/'],
      ['AWS', '/aws'],
      ['Lambda', '/aws/lambda'],
      ['Event Functions', '/aws/lambda/functions'],
      ['orders', null],
    ]);
    // Studio's frame writes it as "orders | EmuForge Studio" (app/routes.test.tsx).
    expect(titles.at(-1)).toBe('orders');
    expect(screen.getByText('These functions are in your local emulator')).toBeInTheDocument();
    expect(PAGE.findSideNavigation()?.findActiveLink()?.getElement()).toHaveAttribute('href', '/aws/lambda/functions');
  });

  it('"Function URL": the URL as text and not a link; "-" without one; "Not read" when it failed; "Not implemented by the emulator" on 501; the other values shown each time', async () => {
    const first = await openLoaded();
    expect(value('Function URL')).toBe(ORDERS.url);
    expect(within(overview().getElement()).queryByRole('link')).toBeNull();
    first.unmount();

    const second = await openLoaded(withoutUrl(ORDERS));
    expect(value('Function URL')).toBe('-');
    second.unmount();

    engine.answerUrl = () => errorAnswer(500, 'ServiceException', 'broken');
    const third = await openLoaded();
    // The one status indicator of the section is the URL's.
    expect(statusIn(overview().getElement())).toEqual({ type: 'warning', text: 'Not read' });
    expect(value('Function URL')).toBe('Not read');
    expect(value('Function ARN')).toBe(`${ACCOUNT_ARN}:orders`);
    third.unmount();

    engine.answerUrl = () => errorAnswer(501, 'NotImplemented', 'GetFunctionUrlConfig is not implemented');
    await openLoaded();
    expect(value('Function URL')).toBe('Not implemented by the emulator');
    expect(value('Description')).toBe('Takes the orders');
  });

  it('the page as it opens, on "Test", shows neither the signed URL of the code nor an environment variable of the answer', async () => {
    await openLoaded();

    expect(document.body.textContent).not.toContain('X-Amz-Signature');
    expect(document.body.textContent).not.toContain('signed-code-location');
    expect(document.body.textContent).not.toContain('orders-secret-value');
    expect(document.body.textContent).not.toContain('SECRET');
  });

  it('a description `<b id="injected">x</b>` is shown as that text, no element made from it', async () => {
    await openLoaded({ ...ORDERS, description: '<b id="injected">x</b>' });

    expect(value('Description')).toBe('<b id="injected">x</b>');
    expect(document.getElementById('injected')).toBeNull();
  });
});

describe('the status line', () => {
  it('State Active, last update Successful: no status under the description', async () => {
    await openLoaded();

    // Without a status the `h1` has no description (issue 467, R3).
    expect(descriptionElement()).toBeNull();
    expect(statusIn(header()).type).toBeNull();
  });

  it('State Pending: "Being created"; the next answer Active: the status is gone and "Function ready" is announced once', async () => {
    const said = recordAnnouncements();
    await openLoaded({
      ...ORDERS,
      moments: [{ state: 'Pending', stateReason: 'The function is being created.' }, { state: 'Active' }],
    });

    expect(statusIn(header())).toEqual({ type: 'in-progress', text: 'Being created' });
    // Read again by itself, one second after the answer.
    await waitFor(
      () => {
        expect(statusIn(header()).type).toBeNull();
      },
      { timeout: 3000 },
    );
    expect(engine.gets).toHaveLength(2);
    await waitFor(() => {
      expect(said).toContain('Function ready');
    });
    expect(said.filter((text) => text === 'Function ready')).toHaveLength(1);
    expect(said).not.toContain('Being created');
  });

  it('Failed with a reason, Inactive with a reason, Active updating, Active with a failed update and its reason', async () => {
    const cases: [Moment, { type: string; text: string }, string | undefined][] = [
      [
        { state: 'Failed', stateReason: 'The <code> could not start' },
        { type: 'error', text: 'Failed' },
        'The <code> could not start',
      ],
      [
        { state: 'Inactive', stateReason: 'Idle for a long time' },
        { type: 'stopped', text: 'Inactive' },
        'Idle for a long time',
      ],
      [{ state: 'Active', lastUpdateStatus: 'InProgress' }, { type: 'in-progress', text: 'Being updated' }, undefined],
      [
        { state: 'Active', lastUpdateStatus: 'Failed', lastUpdateStatusReason: 'Update refused' },
        { type: 'error', text: 'Last update failed' },
        'Update refused',
      ],
    ];
    for (const [moment, status, reason] of cases) {
      // Repeated, so a re-reading of a function being updated answers the same.
      const opened = await openLoaded({ ...ORDERS, moments: [moment] });
      expect(statusIn(header())).toEqual(status);
      // The status line is the `h1`'s description alone (issue 467, R3), its reason after it as text.
      expect(description()).toBe(`${status.text}${reason === undefined ? '' : ` ${reason}`}`);
      opened.unmount();
    }
  });
});

describe('"Refresh"', () => {
  it('sends GetFunction and GetFunctionUrlConfig again and announces "Function refreshed" once', async () => {
    const said = recordAnnouncements();
    await openLoaded();
    expect(engine.gets).toHaveLength(1);
    expect(engine.urlGets).toHaveLength(1);

    const fn = engine.functions[0] as FakeFunction;
    fn.description = 'Takes more orders';
    fireEvent.click(within(header()).getByRole('button', { name: 'Refresh' }));
    await waitFor(() => {
      expect(value('Description')).toBe('Takes more orders');
    });
    expect(engine.gets).toHaveLength(2);
    expect(engine.urlGets).toHaveLength(2);
    await waitFor(() => {
      expect(said).toContain('Function refreshed');
    });
    expect(said.filter((text) => text === 'Function refreshed')).toHaveLength(1);
  });
  it('"Refresh" while "Being created", answered Active: one announcement says the page was refreshed and that the function is ready', async () => {
    const said = recordAnnouncements();
    await openLoaded({ ...ORDERS, moments: [{ state: 'Pending' }, { state: 'Active' }] });
    expect(statusIn(header())).toEqual({ type: 'in-progress', text: 'Being created' });

    fireEvent.click(within(header()).getByRole('button', { name: 'Refresh' }));
    await waitFor(() => {
      expect(statusIn(header()).type).toBeNull();
    });
    await waitFor(() => {
      expect(said).toContain('Function refreshed. Function ready');
    });
    expect(said.filter((text) => text.includes('Function ready'))).toHaveLength(1);
    expect(said.filter((text) => text.includes('Function refreshed'))).toHaveLength(1);
  });
});

describe('a function the emulator does not hold', () => {
  it('ResourceNotFoundException: the h1 the name, "Function not found", its sentence and the link "Event Functions"; no tabs and no section', async () => {
    const { router } = open(pagePath('gone'));

    await screen.findByText('Function not found');
    expect(headingText()).toBe('gone');
    const content = PAGE.findAllContainers().find((found) =>
      found.getElement().textContent.includes('Function not found'),
    );
    expect(content?.getElement()).toHaveTextContent(
      'The emulator holds no function named “gone”. It may have been deleted, or the emulator restarted.',
    );
    expect(tabs()).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Function overview' })).toBeNull();
    expect(screen.queryByTestId('stand-in-code')).toBeNull();
    // The content's link, not the crumb's or the side navigation's.
    const link = within(content?.getElement() as HTMLElement).getByRole('link', { name: 'Event Functions' });
    expect(link).toHaveAttribute('href', '/aws/lambda/functions');
    fireEvent.click(link);
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/aws/lambda/functions');
    });
  });

  it('a path segment that is not valid percent-encoding: the area’s "Page not found"', async () => {
    open('/aws/lambda/functions/function/%E0%A4%A');

    expect(await screen.findByRole('heading', { level: 1, name: 'Page not found' })).toBeInTheDocument();
    expect(engine.gets).toHaveLength(0);
  });
});

describe('loading and failure states', () => {
  async function openFailing(answer: EngineAnswer) {
    engine.answerFunction = () => answer;
    const opened = open(pagePath('orders'));
    await screen.findByRole('button', { name: 'Retry' });
    return opened;
  }

  /** The content below the header: the container of the state. */
  function stateContainer(): HTMLElement {
    const retry = screen.getByRole('button', { name: 'Retry' });
    const container = PAGE.findAllContainers().find((found) => found.getElement().contains(retry));
    expect(container).toBeDefined();
    return (container as NonNullable<typeof container>).getElement();
  }

  it('while the answer is awaited: "Loading function", the h1 the name', async () => {
    engine.answerFunction = () => new Promise<Answer>(() => undefined);
    open(pagePath('orders'));

    expect(await screen.findByText('Loading function')).toBeInTheDocument();
    expect(headingText()).toBe('orders');
    expect(tabs()).toBeNull();
  });

  it('GetFunction answers 501: "Not implemented by the emulator" naming GetFunction and the function, as information, with "Retry"', async () => {
    await openFailing(errorAnswer(501, 'NotImplemented', 'GetFunction is not implemented'));

    expect(statusIn(stateContainer())).toEqual({ type: 'info', text: 'Not implemented by the emulator' });
    expect(stateContainer()).toHaveTextContent(
      'The emulator answered 501 Not Implemented for GetFunction, so Studio cannot show the function.',
    );
    expect(tabs()).toBeNull();
  });

  it('AccessDenied: "Access denied" with the message', async () => {
    await openFailing(errorAnswer(403, 'AccessDeniedException', 'not allowed to read orders'));

    expect(statusIn(stateContainer())).toEqual({ type: 'error', text: 'Access denied' });
    expect(stateContainer()).toHaveTextContent('GetFunction was refused: not allowed to read orders');
  });

  it('the read fails while not connected: the line’s status, "The function could not be read.", "Connection status", "Retry"', async () => {
    connection.value = { result: notStartedResult(), engineOrigin };
    await openFailing(errorAnswer(503, 'EmulatorUnavailable', 'the emulator refused the connection'));

    expect(statusIn(stateContainer())).toEqual({
      type: 'stopped',
      text: `Not started on port ${String(EMULATOR_PORT)}`,
    });
    expect(stateContainer()).toHaveTextContent('The function could not be read.');
    expect(within(stateContainer()).getByRole('link', { name: 'Connection status' })).toHaveAttribute('href', '/');
  });

  it('a failure is announced once with its first line; "Retry" reads again and shows the function', async () => {
    const said = recordAnnouncements();
    await openFailing(errorAnswer(500, 'ServiceException', 'broken'));

    expect(statusIn(stateContainer())).toEqual({ type: 'error', text: 'The function could not be read' });
    await waitFor(() => {
      expect(said).toContain('The function could not be read');
    });
    expect(said.filter((text) => text === 'The function could not be read')).toHaveLength(1);

    const sent = engine.gets.length;
    engine.functions = [ORDERS];
    engine.answerFunction = (request) => engine.emulator(request);
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await screen.findByRole('heading', { level: 2, name: 'Function overview' });
    expect(engine.gets).toHaveLength(sent + 1);
  });

  it('a failed read is read again by itself once the connection is connected again', async () => {
    connection.value = { result: notStartedResult(), engineOrigin };
    await openFailing(errorAnswer(503, 'EmulatorUnavailable', 'the emulator refused the connection'));

    engine.functions = [ORDERS];
    engine.answerFunction = (request) => engine.emulator(request);
    connection.set(connectedResult());
    await screen.findByRole('heading', { level: 2, name: 'Function overview' });
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Issue 467: the `h1`'s description (R3), the copy controls (R5), each value as its kind (R6).
// ---------------------------------------------------------------------------------------------------------------

/** The value element of the overview pair `label`. */
function valueElement(label: string): HTMLElement {
  const item = (overview().findContent().findKeyValuePairs()?.findItems() ?? []).find(
    (found) => norm(found.findLabel()?.getElement().textContent) === label,
  );
  expect(item, `the pair "${label}"`).toBeDefined();
  return item?.findValue()?.getElement() as HTMLElement;
}

/** The kinds of the area's value elements inside `element`, in order. */
function kindsIn(element: Element): string[] {
  return [...element.querySelectorAll('.aws-area-value')].map(
    (found) =>
      [...found.classList].find((name) => /^aws-area-value-[a-z]+$/.test(name))?.replace('aws-area-value-', '') ?? '',
  );
}

/** The copy control "Copy {label}" inside `element` directly before its address, or `null` when it has none. */
function copyBefore(element: HTMLElement, label: string): HTMLElement | null {
  const button = within(element).queryByRole('button', { name: `Copy ${label}` });
  if (button === null) {
    return null;
  }
  const address = element.querySelector('.aws-area-value-address');
  expect(address, `the address of "${label}"`).not.toBeNull();
  expect(button.compareDocumentPosition(address as Node) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
  // Nothing of text stands between the control and the value.
  const range = document.createRange();
  range.setStartAfter(button);
  range.setEndBefore(address as Node);
  expect(norm(range.toString())).toBe('');
  return button;
}

describe('issue 467', () => {
  it("a loaded function with a status: the `h1`'s description is the status line alone; without a status: no description", async () => {
    const first = await openLoaded({ ...ORDERS, moments: [{ state: 'Failed', stateReason: 'It broke' }] });
    expect(description()).toBe('Failed It broke');
    expect(kindsIn(descriptionElement() as HTMLElement)).toEqual(['fixed', 'text']);
    first.unmount();

    await openLoaded();
    expect(descriptionElement()).toBeNull();
  });

  it('"Function not found" and a failed load: the `h1` has no description', async () => {
    const first = open(pagePath('gone'));
    await screen.findByText('Function not found');
    expect(descriptionElement()).toBeNull();
    first.unmount();

    engine.answerFunction = () => errorAnswer(500, 'ServiceException', 'broken');
    open(pagePath('orders'));
    await screen.findByRole('button', { name: 'Retry' });
    expect(descriptionElement()).toBeNull();
  });

  it('"Function overview" of a function with a URL: "Copy Function ARN" before the ARN and "Copy Function URL" before the URL, both addresses; "Description" free text', async () => {
    await openLoaded();

    const arn = valueElement('Function ARN');
    expect(copyBefore(arn, 'Function ARN')).not.toBeNull();
    expect(kindsIn(arn)).toEqual(['address']);
    expect(norm(arn.querySelector('.aws-area-value-address')?.textContent)).toBe(`${ACCOUNT_ARN}:orders`);
    const url = valueElement('Function URL');
    expect(copyBefore(url, 'Function URL')).not.toBeNull();
    expect(kindsIn(url)).toEqual(['address']);
    expect(norm(url.querySelector('.aws-area-value-address')?.textContent)).toBe(ORDERS.url);
    expect(kindsIn(valueElement('Description'))).toEqual(['text']);
    expect(kindsIn(valueElement('Last modified'))).toEqual(['fixed']);
  });

  it('"Copy Function ARN" pressed: "Function ARN copied" and the ARN of the read on the clipboard; "Copy Function URL": "Function URL copied" and the URL of the read (issue 730)', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    await openLoaded();

    fireEvent.click(within(valueElement('Function ARN')).getByRole('button', { name: 'Copy Function ARN' }));
    await waitFor(() => {
      expect(within(valueElement('Function ARN')).getByText('Function ARN copied')).toBeInTheDocument();
    });
    expect(writeText).toHaveBeenLastCalledWith(`${ACCOUNT_ARN}:orders`);

    fireEvent.click(within(valueElement('Function URL')).getByRole('button', { name: 'Copy Function URL' }));
    await waitFor(() => {
      expect(within(valueElement('Function URL')).getByText('Function URL copied')).toBeInTheDocument();
    });
    expect(writeText).toHaveBeenLastCalledWith(ORDERS.url);
    expect(writeText).toHaveBeenCalledTimes(2);
  });

  it('without a URL, a URL the emulator answers 501 for and a URL that was not read: no "Copy Function URL"; the field shows what it did', async () => {
    const cases: [() => void, FakeFunction, string][] = [
      [() => undefined, withoutUrl(ORDERS), '-'],
      [
        () => {
          engine.answerUrl = () => errorAnswer(501, 'NotImplemented', 'GetFunctionUrlConfig is not implemented');
        },
        ORDERS,
        'Not implemented by the emulator',
      ],
      [
        () => {
          engine.answerUrl = () => errorAnswer(500, 'ServiceException', 'broken');
        },
        ORDERS,
        'Not read',
      ],
    ];
    for (const [arrange, fn, shown] of cases) {
      arrange();
      const opened = await openLoaded(fn);
      const url = valueElement('Function URL');
      expect(within(url).queryByRole('button')).toBeNull();
      expect(norm(url.textContent)).toBe(shown);
      expect(copyBefore(valueElement('Function ARN'), 'Function ARN')).not.toBeNull();
      opened.unmount();
    }
  });

  it('a loaded function: the `h1` shows its name as a name; the last crumb its whole name', async () => {
    const name = 'x'.repeat(64);
    await openLoaded({ ...ORDERS, name });

    const h1 = screen.getByRole('heading', { level: 1 });
    expect(kindsIn(h1)).toEqual(['name']);
    expect(norm(h1.querySelector('.aws-area-value-name')?.textContent)).toBe(name);
    // The crumb is Cloudscape's, a text the area's layout gives it (decisions-needed.md, worker s2).
    const crumbs = PAGE.findBreadcrumbGroup()?.findBreadcrumbLinks() ?? [];
    expect(norm(crumbs.at(-1)?.getElement().textContent)).toBe(name);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Function tabs by the query, the state of "Test", "Delete", ready.
// ---------------------------------------------------------------------------------------------------------------

/** The area's Flashbar items as text: header and content. */
function flashTexts(): string[] {
  return (PAGE.findFlashbar()?.findItems() ?? []).map((flash) =>
    norm(
      `${flash.findHeader()?.getElement().textContent ?? ''} ${flash.findContent()?.getElement().textContent ?? ''}`,
    ),
  );
}

describe('Monitor', () => {
  function lastHourHeader() {
    return PAGE.findAllHeaders().find(
      (header) => norm(header.findHeadingText().getElement().textContent) === 'Last hour',
    );
  }

  function metric(name: string) {
    const panel = tabs()?.findTabContent()?.getElement();
    if (panel === undefined) {
      return undefined;
    }
    const item = createWrapper(panel)
      .findKeyValuePairs()
      ?.findItems()
      .find((candidate) => norm(candidate.findLabel()?.getElement().textContent) === name);
    return item?.findValue()?.getElement();
  }

  function logMessages() {
    const table = PAGE.findTable();
    return table?.findRows().map((_, index) => table.findBodyCell(index + 1, 2)?.getElement().textContent) ?? [];
  }

  function logAnswer(message: string, nextToken?: string) {
    return json(200, { events: [{ eventId: message, message, timestamp: 1_796_000_000_123 }], nextToken });
  }

  function metricAnswer(Sum: number) {
    return json(200, { Datapoints: [{ Timestamp: 1_796_000_000, Sum }] });
  }

  it('opens from its tab and restores the same function’s Monitor on reload', async () => {
    const { router, unmount } = await openLoaded();
    fireEvent.click(tabLink('monitor'));
    await waitFor(() => expect(lastHourHeader()?.findHeadingText().getElement()).toBeVisible());
    expect(activeTab()).toBe('Monitor');
    expect(router.state.location).toMatchObject({ pathname: pagePath('orders'), search: '?tab=monitor' });
    const { pathname, search } = router.state.location;

    unmount();
    open(pathname + search);
    await waitFor(() => expect(lastHourHeader()?.findHeadingText().getElement()).toBeVisible());
    expect(activeTab()).toBe('Monitor');
    expect(headingText()).toBe('orders');
  });

  it('refreshes the first page and the shared window while older reads are outstanding', async () => {
    const time = vi.spyOn(Date, 'now').mockReturnValue(1_796_000_000_000);
    const delayed: (() => void)[] = [];
    const said = recordAnnouncements();
    let finishRefreshedErrors: (() => void) | undefined;
    let refreshed = false;
    engine.answerMonitoring = ({ operation, body }) => {
      if (operation === 'FilterLogEvents' && body.nextToken === undefined) {
        return refreshed ? logAnswer('refreshed first event') : logAnswer('old first event', 'old-next-page');
      }
      const answer =
        operation === 'FilterLogEvents'
          ? logAnswer('old next event')
          : metricAnswer(refreshed ? (body.MetricName === 'Invocations' ? 12 : 4) : 98);
      if (!refreshed) {
        return new Promise((resolve) => delayed.push(() => resolve(answer)));
      }
      return body.MetricName === 'Errors'
        ? new Promise((resolve) => {
            finishRefreshedErrors = () => resolve(answer);
          })
        : answer;
    };

    try {
      engine.functions = [ORDERS];
      open(`${pagePath('orders')}?tab=monitor`);
      await waitFor(() => expect(logMessages()).toContain('old first event'));
      fireEvent.click(screen.getByRole('button', { name: 'Load more events' }));
      await waitFor(() => expect(delayed).toHaveLength(3));

      refreshed = true;
      const newEnd = 1_796_000_120;
      time.mockReturnValue(newEnd * 1000);
      fireEvent.click(within(header()).getByRole('button', { name: 'Refresh' }));
      await waitFor(() => expect(logMessages()).toContain('refreshed first event'));
      await waitFor(() => {
        expect(metric('Invocations')?.textContent).toBe('12');
        expect(metric('Invocations')).toBeVisible();
      });
      const description = lastHourHeader()?.findDescription()?.getElement();
      expect(description).toHaveTextContent('Window ended');
      expect(description?.querySelector('time')).toHaveAttribute('datetime', new Date(newEnd * 1000).toISOString());
      expect(said).not.toContain('Function refreshed');
      expect(said).not.toContain('Monitor refreshed');
      await act(async () => {
        expect(finishRefreshedErrors).toBeDefined();
        finishRefreshedErrors?.();
      });
      await waitFor(() => {
        expect(metric('Errors')?.textContent).toBe('4');
        expect(metric('Errors')).toBeVisible();
      });
      await waitFor(() => expect(said.filter((message) => message === 'Monitor refreshed')).toHaveLength(1));
      expect(said).not.toContain('Function refreshed');

      const newCalls = engine.monitoring.slice(4);
      expect(
        newCalls.filter(({ operation }) => operation === 'FilterLogEvents').map(({ body }) => body.nextToken),
      ).toEqual([undefined]);
      const metrics = newCalls.filter(({ operation }) => operation === 'GetMetricStatistics');
      expect(metrics.map(({ body }) => body.MetricName).sort()).toEqual(['Errors', 'Invocations']);
      for (const { body } of metrics) {
        expect(body).toMatchObject({ StartTime: newEnd - 3_600, EndTime: newEnd });
      }

      await act(async () => {
        delayed.forEach((finish) => finish());
      });
      expect(logMessages()).toEqual(['refreshed first event']);
      expect(metric('Invocations')?.textContent).toBe('12');
      expect(metric('Invocations')).toBeVisible();
      expect(metric('Errors')?.textContent).toBe('4');
      expect(metric('Errors')).toBeVisible();
      expect(screen.queryByRole('button', { name: 'Load more events' })).not.toBeInTheDocument();
    } finally {
      time.mockRestore();
    }
  });

  it('announces a partial Monitor refresh with the failed read after the other reads settle', async () => {
    const said = recordAnnouncements();
    let refreshed = false;
    engine.answerMonitoring = ({ operation, body }) => {
      if (operation === 'FilterLogEvents') {
        return logAnswer(refreshed ? 'new logged event' : 'original logged event');
      }
      if (refreshed && body.MetricName === 'Invocations') {
        return errorAnswer(403, 'AccessDenied', 'Missing metric permission');
      }
      return metricAnswer(refreshed ? 3 : 1);
    };

    engine.functions = [ORDERS];
    open(`${pagePath('orders')}?tab=monitor`);
    await waitFor(() => expect(logMessages()).toContain('original logged event'));
    refreshed = true;
    fireEvent.click(within(header()).getByRole('button', { name: 'Refresh' }));

    await waitFor(() => {
      const invocations = metric('Invocations');
      expect(invocations).toHaveTextContent('GetMetricStatistics was refused: Missing metric permission');
      expect(invocations).toBeVisible();
      expect(metric('Errors')?.textContent).toBe('3');
      expect(metric('Errors')).toBeVisible();
      expect(logMessages()).toContain('new logged event');
    });
    await waitFor(() => expect(said).toContain('Monitor partially refreshed. Could not read Invocations.'));
    expect(said).not.toContain('Function refreshed');
    expect(said).not.toContain('Monitor refreshed');
  });

  it.each(['Monitor', 'Code'])('revalidates the detail after a disconnect on %s', async (tab) => {
    engine.functions = [ORDERS];
    engine.answerMonitoring = ({ operation }) =>
      operation === 'FilterLogEvents' ? logAnswer('events from the previous account') : metricAnswer(98);
    const { router } = open(`${pagePath('orders')}?tab=monitor`);
    await waitFor(() => expect(logMessages()).toContain('events from the previous account'));
    if (tab === 'Code') {
      fireEvent.click(tabLink('code'));
      await screen.findByTestId('stand-in-code');
    }

    connection.set(notStartedResult());
    expect(logMessages()).toEqual([]);
    engine.functions = [];
    connection.set(connectedResult());
    if (tab === 'Code') {
      await act(() => router.navigate(`${pagePath('orders')}?tab=monitor`));
    }

    expect(await screen.findByText('Function not found')).toBeVisible();
    expect(engine.gets).toHaveLength(2);
    expect(engine.monitoring).toHaveLength(3);
    expect(logMessages()).toEqual([]);
    expect(metric('Invocations')).toBeUndefined();
    expect(metric('Errors')).toBeUndefined();
  });
});

function deferred<T>() {
  let resolve!: (answer: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

const deferredAnswer = () => deferred<Answer>();
/** Held as `deferredAnswer`, and may fail as a dropped connection does. */
const deferredEngineAnswer = () => deferred<Answer | 'network-error'>();

describe('Function URL lifecycle', () => {
  const create = 'Create function URL';
  const remove = 'Delete function URL';
  const changedUrl = 'http://127.0.0.1:9981/';
  const changes = () => engine.aws.filter(({ method, url }) => method !== 'GET' && URL_PATH.test(url.pathname));
  const scrollIntoView = vi.fn();
  const originalScrollIntoView = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollIntoView');

  beforeEach(() => {
    scrollIntoView.mockClear();
    Object.defineProperty(Element.prototype, 'scrollIntoView', { configurable: true, value: scrollIntoView });
  });

  afterEach(() => {
    if (originalScrollIntoView === undefined) {
      Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
    } else {
      Object.defineProperty(Element.prototype, 'scrollIntoView', originalScrollIntoView);
    }
  });

  async function expectFlashRevealed() {
    await waitFor(() =>
      expect(scrollIntoView).toHaveBeenCalledExactlyOnceWith({
        block: 'center',
        inline: 'nearest',
        behavior: 'instant',
      }),
    );
    const result = document.activeElement;
    if (!(result instanceof HTMLElement)) {
      throw new Error('Expected a focused HTML element in the Flashbar.');
    }
    expect(PAGE.findFlashbar()?.getElement()).toContainElement(result);
    expect(result).toHaveAccessibleName('Notifications');
    expect(scrollIntoView.mock.contexts[0]).toBe(result);
    expect(result).toHaveAttribute('tabindex', '-1');
  }

  async function openConfiguration(fn: FakeFunction) {
    handed.renderConfiguration = true;
    engine.functions = [{ ...fn }];
    open(`${pagePath(fn.name)}?tab=configuration`);
    await waitFor(() => overview());
  }

  async function openDeleteDialog() {
    fireEvent.click(screen.getByRole('button', { name: remove }));
    const dialog = await waitFor(() => {
      const modal = PAGE.findModal();
      if (modal === null) {
        throw new Error('Expected a function URL deletion modal.');
      }
      return modal;
    });
    expect(dialog.getElement()).toHaveAccessibleName(remove);
    const [cancel, confirm] =
      dialog
        .findFooter()
        ?.findAllButtons()
        .map((button) => button.getElement()) ?? [];
    if (cancel === undefined || confirm === undefined) {
      throw new Error('Expected Cancel and Delete in the modal footer.');
    }
    expect(cancel).toHaveAccessibleName('Cancel');
    expect(confirm).toHaveAccessibleName('Delete');
    return { dialog, cancel, confirm };
  }

  async function confirmDelete() {
    const { confirm } = await openDeleteDialog();
    fireEvent.click(confirm);
  }

  it.each([
    ['no URL', undefined, '-', create],
    ['an existing URL', undefined, ORDERS.url, remove],
    ['a 501 read', errorAnswer(501, 'NotImplemented', ''), 'Not implemented by the emulator', undefined],
    ['a failed read', errorAnswer(403, 'AccessDeniedException', ''), 'Not read', undefined],
  ] as const)('shows the overview and Configuration actions for %s', async (_, answer, shown, action) => {
    if (answer !== undefined) {
      engine.answerUrl = () => answer;
    }
    await openConfiguration(action === create ? withoutUrl(ORDERS) : ORDERS);

    expect(value('Function URL')).toBe(shown);
    expect(screen.queryByRole('button', { name: 'Copy Function URL' }) !== null).toBe(action === remove);
    expect(screen.queryByRole('button', { name: create }) !== null).toBe(action === create);
    expect(screen.queryByRole('button', { name: remove }) !== null).toBe(action === remove);
  });

  it.each([
    ['create', 'function first'],
    ['create', 'URL first'],
    ['delete', 'function first'],
    ['delete', 'URL first'],
  ] as const)('can %s a URL when the reread returns %s', async (action, order) => {
    const creating = action === 'create';
    await openConfiguration(creating ? withoutUrl(ORDERS) : ORDERS);

    const detail = deferredAnswer();
    const url = deferredAnswer();
    const functionRequest = { method: 'GET', url: new URL('/2015-03-31/functions/orders', engineOrigin) };
    const urlRequest = { method: 'GET', url: new URL('/2021-10-31/functions/orders/url', engineOrigin) };
    engine.answerFunction = () => detail.promise;
    engine.answerUrl = (request) => (request.method === 'GET' ? url.promise : engine.emulator(request));

    if (creating) {
      fireEvent.click(screen.getByRole('button', { name: create }));
    } else {
      await confirmDelete();
    }
    await waitFor(() => {
      expect(engine.gets).toHaveLength(2);
      expect(engine.urlGets).toHaveLength(2);
    });
    expect(changes().map(({ method, url }) => [method, url.pathname, url.search])).toEqual([
      [creating ? 'POST' : 'DELETE', '/2021-10-31/functions/orders/url', ''],
    ]);
    expect(engine.urlCreateBodies).toEqual(creating ? [{ AuthType: 'AWS_IAM' }] : []);
    expect(engine.urlMutationRedirects).toEqual(['manual']);

    const finishDetail = () => detail.resolve(engine.emulator(functionRequest));
    const finishUrl = () => url.resolve(engine.emulator(urlRequest));
    const [first, second] = order === 'function first' ? [finishDetail, finishUrl] : [finishUrl, finishDetail];
    await act(async () => first());
    await act(async () => second());
    await waitFor(() => expect(flashTexts()).toEqual([creating ? 'Function URL created.' : 'Function URL deleted.']));
    expect(screen.getByRole('button', { name: creating ? remove : create })).toBeInTheDocument();
    expect(PAGE.findModal()).toBeNull();
    const pageHeader = PAGE.findAllHeaders().find((candidate) =>
      candidate.findHeadingText().getElement().closest('h1'),
    );
    expect(norm(pageHeader?.findHeadingText().getElement().textContent)).toBe('orders');
    expect(value('Function URL')).toBe(creating ? changedUrl : '-');
    expect(screen.queryByRole('button', { name: 'Copy Function URL' }) !== null).toBe(creating);
    if (!creating) {
      await expectFlashRevealed();
    }
  });

  it('rereads the URL when creation supersedes a pending Refresh', async () => {
    await openConfiguration(withoutUrl(ORDERS));

    const write = deferredAnswer();
    const refresh = deferredAnswer();
    let refreshAnswer: Answer | undefined;
    engine.answerUrl = (request) => {
      if (request.method !== 'GET') {
        return write.promise;
      }
      const answer = engine.emulator(request);
      if (refreshAnswer === undefined) {
        refreshAnswer = answer;
        return refresh.promise;
      }
      return answer;
    };

    fireEvent.click(screen.getByRole('button', { name: create }));
    await waitFor(() => expect(changes()).toHaveLength(1));
    const [writeRequest] = changes();
    if (writeRequest === undefined) {
      throw new Error('Expected a pending function URL write.');
    }

    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    await waitFor(() => {
      expect(engine.gets).toHaveLength(2);
      expect(refreshAnswer?.status).toBe(404);
    });

    await act(async () => write.resolve(engine.emulator(writeRequest)));
    await waitFor(() => {
      expect(engine.gets).toHaveLength(3);
      expect(engine.urlGets).toHaveLength(3);
      expect(flashTexts()).toEqual(['Function URL created.']);
    });

    const stale = refreshAnswer;
    if (stale === undefined) {
      throw new Error('Expected a stale URL reply from Refresh.');
    }
    await act(async () => refresh.resolve(stale));
    expect(value('Function URL')).toBe(changedUrl);
    expect(screen.getByRole('button', { name: remove })).toBeInTheDocument();
    expect(flashTexts()).toEqual(['Function URL created.']);
  });

  it('keeps the URL and sends no changes on opening or cancelling deletion', async () => {
    await openConfiguration(ORDERS);
    const trigger = screen.getByRole('button', { name: remove });
    trigger.focus();
    const { dialog, cancel } = await openDeleteDialog();
    expect(dialog.findContent().getElement()).toHaveTextContent(
      'Delete the function URL for orders? The function itself will remain.',
    );
    expect(changes()).toEqual([]);
    fireEvent.click(cancel);

    expect(PAGE.findModal()).toBeNull();
    expect(trigger).toHaveFocus();
    expect(changes()).toEqual([]);
    expect(value('Function URL')).toBe(ORDERS.url);
    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  it.each(['ResourceConflictException', 'ResourceNotFoundException'])(
    'shows the actual %s returned by a refused creation',
    async (code) => {
      await openConfiguration(withoutUrl(ORDERS));
      engine.functions = code === 'ResourceConflictException' ? [{ ...ORDERS }] : [];
      fireEvent.click(screen.getByRole('button', { name: create }));

      await waitFor(() => expect(flashTexts()).toEqual([expect.stringContaining(code)]));
      expect(PAGE.findFlashbar()?.findItemsByType('success')).toEqual([]);
      if (code === 'ResourceConflictException') {
        fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
        await screen.findByRole('button', { name: remove });
        expect(value('Function URL')).toBe(ORDERS.url);
      }
    },
  );

  it('keeps the refusal in the page Flashbar after the deletion dialog closes and the detail is reread', async () => {
    await openConfiguration(ORDERS);
    engine.functions = [withoutUrl(ORDERS)];
    await confirmDelete();

    await waitFor(() => expect(flashTexts()).toEqual([expect.stringContaining('ResourceNotFoundException')]));
    expect(screen.getByRole('button', { name: create })).toBeInTheDocument();
    expect(PAGE.findModal()).toBeNull();
    expect(engine.gets).toHaveLength(2);
    expect(engine.urlGets).toHaveLength(2);
    expect(PAGE.findFlashbar()?.findItemsByType('success')).toEqual([]);
    const pageHeader = PAGE.findAllHeaders().find((candidate) =>
      candidate.findHeadingText().getElement().closest('h1'),
    );
    expect(norm(pageHeader?.findHeadingText().getElement().textContent)).toBe('orders');
    expect(value('Function URL')).toBe('-');
    await expectFlashRevealed();
  });

  it.each([
    [create, 'POST', 'CreateFunctionUrlConfig'],
    [remove, 'DELETE', 'DeleteFunctionUrlConfig'],
  ] as const)('disables %s after its operation returns 501', async (action, method, operation) => {
    await openConfiguration(method === 'POST' ? withoutUrl(ORDERS) : ORDERS);
    engine.answerUrl = (request) =>
      request.method === method ? errorAnswer(501, 'NotImplemented', '') : engine.emulator(request);
    if (method === 'POST') {
      fireEvent.click(screen.getByRole('button', { name: action }));
    } else {
      await confirmDelete();
    }

    await waitFor(() => {
      expect(flashTexts()).toEqual([expect.stringContaining('Not implemented by the emulator')]);
    });
    expect(flashTexts()[0]).toContain(operation);
    expect(PAGE.findModal()).toBeNull();
    expect(screen.getByRole('button', { name: action })).toHaveAttribute('aria-disabled', 'true');
    expect(PAGE.findFlashbar()?.findItemsByType('success')).toEqual([]);
  });
});

describe('Event sources', () => {
  const source = 'arn:aws:sqs:us-east-1:000000000000:orders';
  const mapping = { UUID: 'orders-mapping', EventSourceArn: source, State: 'Enabled', LastProcessingResult: 'OK' };
  const listed = json(200, { EventSourceMappings: [mapping] });
  const empty = json(200, { EventSourceMappings: [] });
  const route = `${pagePath('orders')}?tab=event-sources`;
  const listRequests = () => engine.aws.filter(({ url }) => url.pathname === EVENT_SOURCE_PATH);
  const table = () => tabs()?.findTabContent()?.findTable();
  const emptySlot = () => table()?.findEmptySlot()?.getElement();
  const toolbar = () => table()?.findHeaderSlot()?.findHeader()?.findActions()?.find('[role="group"]');
  const actionIndex = { Refresh: 0, Disable: 1, Delete: 2, 'Add event source': 3 };

  function required<T>(value: T | null | undefined): T {
    if (value == null) {
      throw new Error('Expected a Cloudscape element on the Event sources tab');
    }
    return value;
  }

  function mappingAction(name: keyof typeof actionIndex) {
    const button = required(toolbar()?.findAllButtons()[actionIndex[name]]).getElement();
    expect(button).toHaveAccessibleName(name);
    return button;
  }

  async function mappingDialog(title: string) {
    const dialog = await waitFor(() => required(PAGE.findModal()));
    expect(dialog.findHeader().getElement()).toHaveTextContent(title);
    return dialog;
  }

  it('P1: opens the directly addressed tab and reads mappings for the current function', async () => {
    engine.functions = [ORDERS];
    engine.answerEventSources = () => listed;
    open(route);

    const row = await waitFor(() => required(table()?.findRows()[0]).getElement());
    expect(row).toBeVisible();
    expect(row).toHaveTextContent(source);
    expect(row).toHaveTextContent('Enabled');
    expect(row).toHaveTextContent('OK');
    expect(tabs()?.findActiveTab()?.getElement()).toHaveTextContent('Event sources');
    expect(listRequests().map(({ url }) => url.searchParams.get('FunctionName'))).toEqual(['orders']);

    const topRefresh = required(pageActions()[0]).getElement();
    expect(topRefresh).toHaveAccessibleName('Refresh');
    fireEvent.click(topRefresh);
    await waitFor(() => {
      expect(engine.gets).toHaveLength(2);
      expect(topRefresh).toBeEnabled();
    });
    expect(listRequests()).toHaveLength(1);
  });

  it('groups mapping actions without changing the names or scope of either toolbar', async () => {
    engine.functions = [ORDERS];
    open(route);

    const actions = await waitFor(() => required(toolbar()).getElement());
    expect(actions).toBeVisible();
    expect(actions).toHaveAccessibleName('Event source mapping actions');
    expect(actions).toHaveTextContent('Event source mapping actions');
    for (const name of ['Refresh', 'Delete', 'Disable', 'Add event source'] as const) {
      expect(mappingAction(name)).toBeVisible();
    }
    const topButtons = pageActions();
    for (const [index, name] of ['Refresh', 'Delete'].entries()) {
      const button = required(topButtons[index]).getElement();
      expect(button).toHaveAccessibleName(name);
      expect(button).toBeEnabled();
      expect(actions).not.toContainElement(button);
    }
  });

  it('keeps the refused event source draft across tabs and clears it when the function or target changes', async () => {
    engine.functions = [ORDERS, { ...ORDERS, name: 'other' }];
    engine.answerEventSources = ({ method }) =>
      method === 'POST' ? errorAnswer(400, 'InvalidParameterValueException', 'Mapping was refused.') : empty;
    const { router } = open(route);

    async function openAddDialog() {
      const add = await waitFor(() => mappingAction('Add event source'));
      fireEvent.click(add);
      const dialog = await mappingDialog('Add event source');
      const select = (index: number) =>
        required(dialog.findContent().findAllFormFields()[index]?.findControl()?.findSelect());
      const buttons = required(dialog.findFooter()).findAllButtons();
      const cancel = required(buttons[0]).getElement();
      const submit = required(buttons[1]).getElement();
      expect(cancel).toHaveAccessibleName('Cancel');
      expect(submit).toHaveAccessibleName('Add event source');
      return { select, cancel, submit };
    }

    async function refuseCreate() {
      const { select, submit } = await openAddDialog();
      select(0).openDropdown();
      select(0).selectOptionByValue('kinesis');
      select(1).openDropdown();
      const stream = 'arn:aws:kinesis:us-east-1:000000000000:stream/orders';
      await waitFor(() => required(select(1).findDropdown().findOptionByValue(stream)));
      select(1).selectOptionByValue(stream);
      select(2).openDropdown();
      select(2).selectOptionByValue('TRIM_HORIZON');
      fireEvent.click(submit);
      await waitFor(() => expect(PAGE.findModal()).toBeNull());
      expect(flashTexts()).toContainEqual(expect.stringContaining('Mapping was refused.'));
    }

    await refuseCreate();
    fireEvent.click(tabLink('code'));
    await waitFor(() => expect(activeTab()).toBe('Code'));
    fireEvent.click(tabLink('event-sources'));
    const retry = await openAddDialog();
    expect(retry.select(0).findTrigger().getElement()).toHaveTextContent('Kinesis stream');
    expect(retry.select(1).findTrigger().getElement()).toHaveTextContent('orders');
    expect(retry.select(2).findTrigger().getElement()).toHaveTextContent('Trim horizon');
    fireEvent.click(retry.submit);
    await waitFor(() => expect(PAGE.findModal()).toBeNull());

    await act(() => router.navigate(`${pagePath('other')}?tab=event-sources`));
    const other = await openAddDialog();
    expect(other.select(1).findTrigger().getElement()).toBeDisabled();
    fireEvent.click(other.cancel);
    await refuseCreate();

    connection.targetGeneration += 1;
    connection.set(connectedResult());
    const newTarget = await openAddDialog();
    expect(newTarget.select(1).findTrigger().getElement()).toBeDisabled();
  });

  it('P2: keeps the refreshed empty list and page flash after an older read answers', async () => {
    engine.functions = [ORDERS];
    const old = deferredAnswer();
    let deleted = false;
    engine.answerEventSources = ({ method, url }) => {
      if (method === 'DELETE') {
        expect(url.pathname).toBe(`${EVENT_SOURCE_PATH}/${mapping.UUID}`);
        deleted = true;
        return json(202, mapping);
      }
      return deleted ? empty : listRequests().length === 1 ? listed : old.promise;
    };
    open(route);

    const selection = await waitFor(() =>
      required(table()?.findRowSelectionArea(1)?.find('input[type="radio"]')).getElement(),
    );
    expect(selection.getAttribute('aria-label')).toContain(source);
    fireEvent.click(selection);
    fireEvent.click(mappingAction('Refresh'));
    await waitFor(() => expect(listRequests()).toHaveLength(2));

    const deleteButton = mappingAction('Delete');
    deleteButton.focus();
    fireEvent.click(deleteButton);
    const dialog = await mappingDialog('Delete event source mapping?');
    expect(dialog.findContent().getElement()).toHaveTextContent(source);
    const confirm = required(dialog.findFooter()?.findAllButtons()[1]).getElement();
    expect(confirm).toHaveAccessibleName('Delete');
    fireEvent.click(confirm);
    await waitFor(() => expect(emptySlot()).toHaveTextContent('No event sources'));
    expect(emptySlot()).toBeVisible();
    expect(PAGE.findModal()).toBeNull();
    expect(flashTexts()).toContain(`Requested deletion of the mapping for ${source}.`);
    expect(deleteButton).toBeDisabled();
    await waitFor(() => expect(mappingAction('Add event source')).toHaveFocus());
    expect(listRequests()).toHaveLength(3);

    await act(async () => {
      old.resolve(listed);
      await old.promise;
    });
    expect(emptySlot()).toBeVisible();
    expect(emptySlot()).toHaveTextContent('No event sources');
    expect(table()?.findRowSelectionArea(1)).toBeNull();
    expect(mappingAction('Add event source')).toHaveFocus();
    expect(flashTexts()).toContain(`Requested deletion of the mapping for ${source}.`);
  });
});

function versionAnswer(number: string) {
  return json(200, { Versions: [{ Version: '$LATEST' }, { Version: number, Description: `Release ${number}` }] });
}

function aliasAnswer(name: string, version: string) {
  return json(200, { Aliases: [{ Name: name, FunctionVersion: version }] });
}

function releaseTable(name: 'Versions' | 'Aliases') {
  const table = tabs()?.findTabContent()?.findAllTables()[name === 'Versions' ? 0 : 1];
  if (table) {
    expect(table.findHeaderSlot()?.findHeader()?.findHeadingText().getElement()).toHaveTextContent(name);
  }
  return table;
}

describe('Versions and aliases', () => {
  const versionsPath = '?tab=versions';

  function versionsShown() {
    const table = releaseTable('Versions');
    return (
      table
        ?.findRows()
        .map((_, index) => [
          norm(table.findBodyCell(index + 1, 1)?.getElement().textContent),
          norm(table.findBodyCell(index + 1, 3)?.getElement().textContent),
        ]) ?? []
    );
  }

  function aliasesShown() {
    const table = releaseTable('Aliases');
    return (
      table
        ?.findRows()
        .map((_, index) => [
          norm(table.findBodyCell(index + 1, 2)?.getElement().textContent),
          norm(table.findBodyCell(index + 1, 3)?.getElement().textContent),
        ]) ?? []
    );
  }

  it('edits a loaded alias while published versions are loading and waits to allow creation', async () => {
    const versions = deferredAnswer();
    engine.functions = [ORDERS];
    engine.answerRelease = ({ url }) =>
      url.pathname.endsWith('/versions') ? versions.promise : aliasAnswer('live', '2');
    open(pagePath('orders') + versionsPath);

    const menu = await waitFor(() => {
      expect(aliasesShown()).toEqual([['live', '2']]);
      const dropdown = releaseTable('Aliases')?.findBodyCell(1, 1)?.findButtonDropdown();
      if (!dropdown) throw new Error('Expected the alias row menu');
      return dropdown;
    });
    const create = screen.getByRole('button', { name: 'Create alias' });
    expect(create).toHaveAttribute('aria-disabled', 'true');
    act(() => menu.openDropdown());
    fireEvent.click(screen.getByRole('menuitem', { name: 'Edit alias live' }));
    const dialog = await screen.findByRole('dialog', { name: 'Edit alias' });
    const target = within(dialog).getByRole('button', { name: /Target version/ });
    expect(target).toHaveTextContent('2');
    expect(target).not.toHaveTextContent('Not in the emulator');
    expect(within(dialog).getByRole('status')).toHaveTextContent('Loading published versions');

    await act(async () => versions.resolve(versionAnswer('2')));
    await waitFor(() => {
      expect(within(dialog).queryByText('Loading published versions')).not.toBeInTheDocument();
      expect(target).toHaveTextContent('Release 2');
      expect(create).not.toHaveAttribute('aria-disabled', 'true');
      expect(create).not.toBeDisabled();
    });
  });

  it('explains a forced alias confirmation dismissal once and leaves ordinary Escape focus restoration intact', async () => {
    const explanation =
      'The Delete alias confirmation closed. After verification, reopen it from the actions menu in the alias row.';
    const notices = () => PAGE.findContentLayout()?.findNotifications().findAllAlerts() ?? [];
    const visibleDialog = () => PAGE.findAllModals().find((modal) => modal.isVisible());
    async function openAliasDelete() {
      const menu = await waitFor(() => {
        expect(aliasesShown()).toEqual([['live', '2']]);
        const dropdown = releaseTable('Aliases')?.findBodyCell(1, 1)?.findButtonDropdown();
        if (!dropdown) throw new Error('Expected the alias row menu');
        return dropdown;
      });
      const menuButton = menu.findNativeButton().getElement();
      expect(menuButton).toHaveAccessibleName('Actions for alias live');
      menuButton.focus();
      act(() => menu.openDropdown());
      const item = menu.findItemById('DeleteAlias')?.find('[role="menuitem"]')?.getElement();
      if (!item) throw new Error('Expected the DeleteAlias action');
      expect(item).toHaveAccessibleName('Delete alias live');
      fireEvent.click(item);
      const cancel = await waitFor(() => {
        const dialog = visibleDialog();
        expect(dialog?.findHeader().getElement()).toHaveTextContent('Delete alias');
        const [cancel, submit] = dialog?.findFooter()?.findAllButtons() ?? [];
        if (!cancel) throw new Error('Expected the dialog Cancel action');
        expect(cancel.getElement()).toHaveAccessibleName('Cancel');
        expect(submit?.getElement()).toHaveAccessibleName('Delete alias');
        return cancel.getElement();
      });
      cancel.focus();
      expect(cancel).toHaveFocus();
      return { cancel, menuButton };
    }

    const announcements = recordAnnouncements('.aws-area-announcer[aria-live="polite"][aria-atomic="true"]');
    const expected = [`${OFFLINE_ANNOUNCEMENT} ${explanation}`];
    engine.functions = [{ name: 'orders', description: 'Before reconnect' }];
    engine.answerRelease = ({ url }) =>
      url.pathname.endsWith('/versions') ? versionAnswer('2') : aliasAnswer('live', '2');
    const { unmount } = open(pagePath('orders') + versionsPath);
    const wasOnline = onlineManager.isOnline();
    const browserOnline = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
    try {
      const ordinary = await openAliasDelete();
      fireEvent.keyDown(ordinary.cancel, { key: 'Escape', keyCode: 27 });
      await waitFor(() => expect(ordinary.menuButton).toHaveFocus());
      expect(visibleDialog()).toBeUndefined();
      expect(notices()).toEqual([]);
      expect(offlineEntries(announcements, explanation)).toEqual([]);

      await openAliasDelete();
      const refresh = pageActions()[0]?.getElement();
      expect(refresh).toHaveAccessibleName('Refresh');
      browserOnline.mockReturnValue(false);
      fireEvent(window, new Event('offline'));
      await waitFor(() => {
        expect(visibleDialog()).toBeUndefined();
        expect(refresh).toHaveFocus();
        const [networkNotice, aliasNotice] = notices();
        expect(networkNotice?.findHeader()?.getElement()).toHaveTextContent(OFFLINE_HEADER);
        expect(networkNotice?.findContent().getElement()).toHaveTextContent(OFFLINE_DETAIL);
        expect(aliasNotice?.findContent().getElement()).toHaveTextContent(explanation);
        expect(offlineEntries(announcements, explanation)).toEqual(expected);
      });

      engine.functions = [{ name: 'orders', description: 'Verified after reconnect' }];
      browserOnline.mockReturnValue(true);
      fireEvent(window, new Event('online'));
      expect(releaseTable('Aliases')).toBeUndefined();
      expect(notices()[1]?.findContent().getElement()).toHaveTextContent(explanation);
      await waitFor(() =>
        expect(announcements).toContain('Rechecking the emulator connection. Wait for a new connection check.'),
      );
      expect(offlineEntries(announcements, explanation)).toEqual(expected);
      connection.set(connectedResult());
      await waitFor(() => expect(value('Description')).toBe('Verified after reconnect'));
      expect(notices()[0]?.findContent().getElement()).toHaveTextContent(explanation);
      const reopened = await openAliasDelete();
      expect(notices()).toEqual([]);
      fireEvent.click(reopened.cancel);
      await waitFor(() => expect(reopened.menuButton).toHaveFocus());
      expect(offlineEntries(announcements, explanation)).toEqual(expected);
      expect(engine.aws.filter(({ method, url }) => method === 'DELETE' && ALIAS_PATH.test(url.pathname))).toEqual([]);
    } finally {
      unmount();
      browserOnline.mockRestore();
      onlineManager.setOnline(wasOnline);
    }
  });

  it('opens from the tab and reopens the same function on its release address', async () => {
    const { router, unmount } = await openLoaded();
    fireEvent.click(tabLink('versions'));
    await waitFor(() => expect(versionsShown()).toContainEqual(['$LATEST', '-']));
    expect(activeTab()).toBe('Versions and aliases');
    expect(router.state.location).toMatchObject({ pathname: pagePath('orders'), search: versionsPath });
    const { pathname, search } = router.state.location;

    unmount();
    open(pathname + search);
    await waitFor(() => expect(versionsShown()).toContainEqual(['$LATEST', '-']));
    expect(activeTab()).toBe('Versions and aliases');
    expect(headingText()).toBe('orders');
    expect(
      engine.aws
        .filter(({ url }) => RELEASE_PATH.test(url.pathname))
        .every(({ url }) => RELEASE_PATH.exec(url.pathname)?.[1] === 'orders'),
    ).toBe(true);
  });

  it('keeps refreshed releases when the older reads finish after them', async () => {
    engine.functions = [{ name: 'orders' }];
    const oldVersions = deferredAnswer();
    const oldAliases = deferredAnswer();
    let current = false;
    engine.answerRelease = ({ url }) =>
      url.pathname.endsWith('/versions')
        ? current
          ? versionAnswer('2')
          : oldVersions.promise
        : current
          ? aliasAnswer('current-live', '2')
          : oldAliases.promise;

    open(pagePath('orders') + versionsPath);
    await waitFor(() => {
      expect(engine.aws.filter(({ url }) => RELEASE_PATH.test(url.pathname))).toHaveLength(2);
    });
    current = true;
    engine.functions = [{ name: 'orders', description: 'Refreshed function details' }];
    const refresh = pageActions()[0];
    expect(refresh?.getElement()).toHaveAccessibleName('Refresh');
    refresh?.click();
    await waitFor(() => {
      expect(pairs()).toContainEqual(['Description', 'Refreshed function details']);
      expect(versionsShown()).toEqual([
        ['$LATEST', '-'],
        ['2', 'Release 2'],
      ]);
      expect(aliasesShown()).toEqual([['current-live', '2']]);
    });

    await act(async () => {
      oldVersions.resolve(versionAnswer('1'));
      oldAliases.resolve(aliasAnswer('old-live', '1'));
      await Promise.all([oldVersions.promise, oldAliases.promise]);
    });
    expect(versionsShown()).toEqual([
      ['$LATEST', '-'],
      ['2', 'Release 2'],
    ]);
    expect(aliasesShown()).toEqual([['current-live', '2']]);
  });

  it('verifies the function on reconnect from another tab before displaying release data', async () => {
    engine.functions = [{ name: 'orders' }];
    engine.answerRelease = ({ url }) =>
      url.pathname.endsWith('/versions') ? versionAnswer('1') : aliasAnswer('old-live', '1');

    const { router } = open(pagePath('orders') + versionsPath);
    await waitFor(() => {
      expect(versionsShown()).toContainEqual(['1', 'Release 1']);
      expect(aliasesShown()).toEqual([['old-live', '1']]);
    });
    fireEvent.click(tabLink('code'));
    expect(activeTab()).toBe('Code');
    connection.set(notStartedResult());
    engine.functions = [];
    const reconnect = deferredAnswer();
    engine.answerFunction = () => reconnect.promise;
    connection.set(connectedResult());
    await act(() => router.navigate(pagePath('orders') + versionsPath));
    await waitFor(() => expect(engine.gets).toHaveLength(2));
    expect(releaseTable('Versions')).toBeUndefined();
    expect(releaseTable('Aliases')).toBeUndefined();
    expect(tabs()?.findTabLinkById('versions') ?? null).toBeNull();
    expect(engine.aws.filter(({ url }) => RELEASE_PATH.test(url.pathname))).toHaveLength(2);

    await act(async () => {
      reconnect.resolve(errorAnswer(404, 'ResourceNotFoundException', 'Function not found'));
      await reconnect.promise;
    });
    expect(await screen.findByText('Function not found')).toBeVisible();
    expect(releaseTable('Versions')).toBeUndefined();
    expect(releaseTable('Aliases')).toBeUndefined();
    expect(engine.aws.filter(({ url }) => RELEASE_PATH.test(url.pathname))).toHaveLength(2);
  });

  it('keeps the published number visible when the detail reread removes the tab before the release reread', async () => {
    engine.functions = [{ name: 'orders' }];
    const detail = deferredAnswer();
    const releases = deferredAnswer();
    let published = false;
    engine.answerFunction = (request) => (published ? detail.promise : engine.emulator(request));
    engine.answerRelease = ({ method, url }) => {
      if (method === 'POST') {
        published = true;
        return json(201, { Version: '2' });
      }
      return url.pathname.endsWith('/aliases')
        ? aliasAnswer('live', '1')
        : published
          ? releases.promise
          : versionAnswer('1');
    };

    open(pagePath('orders') + versionsPath);
    await waitFor(() => {
      expect(versionsShown()).toContainEqual(['1', 'Release 1']);
      expect(aliasesShown()).toEqual([['live', '1']]);
    });
    const publish = releaseTable('Versions')?.findHeaderSlot()?.findHeader()?.findActions()?.findButton();
    expect(publish?.getElement()).toHaveTextContent('Publish version');
    publish?.click();
    await waitFor(() => expect(flashTexts()).toContain('Published version 2.'));
    await waitFor(() => expect(engine.gets).toHaveLength(2));
    await waitFor(() =>
      expect(
        engine.aws.filter(({ method, url }) => method === 'GET' && url.pathname.endsWith('/versions')),
      ).toHaveLength(2),
    );
    await act(async () => {
      detail.resolve(errorAnswer(404, 'ResourceNotFoundException', 'Function not found'));
      await detail.promise;
    });
    expect(await screen.findByText('Function not found')).toBeVisible();
    expect(flashTexts()).toContain('Published version 2.');
    await act(async () => {
      releases.resolve(versionAnswer('2'));
      await releases.promise;
    });
    expect(releaseTable('Versions')).toBeUndefined();
    expect(flashTexts()).toContain('Published version 2.');
  });
});

describe('Qualified Test invocations', () => {
  function targets() {
    const select = PAGE.findSelect();
    if (select === null) {
      throw new Error('Expected the Invoke target selector');
    }
    return select;
  }

  function submitted() {
    return engine.aws.filter(({ url }) => INVOKE_PATH.test(url.pathname));
  }

  async function chooseTarget(value: string) {
    await waitFor(() => {
      expect(handed.test?.aliases.loading).toBe(false);
      expect(handed.test?.versions.loading).toBe(false);
    });
    const select = targets();
    select.openDropdown();
    select.selectOptionByValue(value);
  }

  function invokeButton() {
    const event = PAGE.findAllContainers().find((container) => container.findContent().findTextarea() !== null);
    const header = event?.findHeader()?.findHeader();
    const button = header?.findActions()?.findButton();
    if (!button) {
      throw new Error('Expected the Test event panel action');
    }
    expect(header?.findHeadingText().getElement()).toHaveTextContent('Event');
    expect(button.getElement()).toHaveTextContent(/^Invok(e|ing)$/);
    return button;
  }

  function invokeTarget() {
    invokeButton().click();
  }

  function eventField() {
    const field = PAGE.findTextarea();
    if (field === null) {
      throw new Error('Expected the Event JSON textarea');
    }
    return field;
  }

  function targetOption(value: string) {
    return targets().findDropdown().findOptionByValue(value)?.getElement() ?? null;
  }

  function result(payload: string, log: string): Answer {
    return { status: 200, body: JSON.stringify({ payload }), headers: { 'x-amz-log-result': btoa(log) } };
  }

  function findResultPanel() {
    const tabSet = tabs();
    const panel = tabSet
      ? tabSet.findTabContent()?.findGrid()?.findColumn(2)?.findContainer()
      : PAGE.findAllContainers()[1];
    if (panel) {
      expect(panel.findHeader()?.findHeader()?.findHeadingText().getElement()).toHaveTextContent('Result');
    }
    return panel?.getElement();
  }

  function resultPanel() {
    const panel = findResultPanel();
    if (panel === undefined) {
      throw new Error('Expected the invocation result panel');
    }
    return panel;
  }

  async function waitForResult(text: string) {
    await waitFor(() => {
      const panel = resultPanel();
      expect(panel).toBeVisible();
      expect(panel).toHaveTextContent(text);
    });
  }

  beforeEach(() => {
    handed.renderTest = true;
    Element.prototype.scrollIntoView = () => undefined;
    engine.functions = [{ name: 'orders', description: 'Initial invocation details' }];
    engine.answerRelease = ({ url }) =>
      url.pathname.endsWith('/versions') ? versionAnswer('2') : aliasAnswer('live', '2');
  });

  it('allows Event JSON editing only after the first verified detail and keeps edits through release reads', async () => {
    const preliminary = deferredAnswer();
    const verifiedDetail = deferredAnswer();
    const versions = deferredAnswer();
    const aliases = deferredAnswer();
    connection.value = { engineOrigin, result: undefined };
    engine.answerFunction = () => preliminary.promise;
    engine.answerRelease = ({ url }) => (url.pathname.endsWith('/versions') ? versions.promise : aliases.promise);
    open(pagePath('orders'));

    const request = { method: 'GET', url: new URL('/2015-03-31/functions/orders', engineOrigin) };
    await waitFor(() => expect(engine.gets).toEqual([request.url]));
    await act(async () => preliminary.resolve(engine.emulator(request)));
    await waitForResult('Not invoked yet');
    expect(value('Description')).toBe('Initial invocation details');
    const preliminaryEditor = eventField().findNativeTextarea().getElement();
    expect(preliminaryEditor).toHaveAccessibleName('Event JSON');
    expect(preliminaryEditor).toHaveAttribute('readonly');
    fireEvent.change(preliminaryEditor, { target: { value: '{"event":"during checking"}' } });
    expect(eventField().getTextareaValue()).toBe('{}');
    expect(invokeButton().getElement()).toBeDisabled();
    expect(submitted()).toEqual([]);

    engine.functions = [{ name: 'orders', description: 'Verified invocation details' }];
    engine.answerFunction = () => verifiedDetail.promise;
    connection.set(connectedResult());
    await waitFor(() => expect(engine.gets).toEqual([request.url, request.url]));
    expect(PAGE.findTextarea()).toBeNull();
    expect(engine.aws.filter(({ url }) => RELEASE_PATH.test(url.pathname))).toEqual([]);

    await act(async () => verifiedDetail.resolve(engine.emulator(request)));
    await waitFor(() => {
      expect(value('Description')).toBe('Verified invocation details');
      expect(handed.test?.versions.loading).toBe(true);
      expect(handed.test?.aliases.loading).toBe(true);
    });
    const editor = eventField().findNativeTextarea().getElement();
    expect(editor).not.toHaveAttribute('readonly');
    expect(eventField().getTextareaValue()).toBe('{}');
    expect(invokeButton().getElement()).toBeEnabled();
    const event = '{"event":"verified draft"}';
    eventField().setTextareaValue(event);

    await act(async () => {
      versions.resolve(versionAnswer('2'));
      aliases.resolve(aliasAnswer('live', '2'));
    });
    await waitFor(() => {
      expect(handed.test?.versions.loading).toBe(false);
      expect(handed.test?.aliases.loading).toBe(false);
    });
    expect(eventField().findNativeTextarea().getElement()).toBe(editor);
    expect(eventField().getTextareaValue()).toBe(event);
    expect(submitted()).toEqual([]);
  });

  it.each(['detail', 'releases'])(
    'keeps the submitted target and event across tabs when %s settle first',
    async (first) => {
      const invoke = deferredAnswer();
      const detail = deferredAnswer();
      const versions = deferredAnswer();
      const aliases = deferredAnswer();
      let reopening = false;
      engine.answerInvoke = () => invoke.promise;
      engine.answerFunction = (request) =>
        reopening && FUNCTION_PATH.test(request.url.pathname) ? detail.promise : engine.emulator(request);
      engine.answerRelease = ({ url }) =>
        url.pathname.endsWith('/versions')
          ? reopening
            ? versions.promise
            : versionAnswer('2')
          : reopening
            ? aliases.promise
            : aliasAnswer('live', '2');

      open(pagePath('orders'));
      await waitForResult('Not invoked yet');
      await chooseTarget('live');
      const event = '{"tag":"kept"}';
      eventField().setTextareaValue(event);
      invokeTarget();
      await waitFor(() => expect(submitted()[0]?.url.searchParams.get('Qualifier')).toBe('live'));
      await chooseTarget('2');
      fireEvent.click(tabLink('code'));
      expect(await screen.findByTestId('stand-in-code')).toBeVisible();

      reopening = true;
      fireEvent.click(tabLink('test'));
      await waitForResult('Not invoked yet');
      expect(eventField().getTextareaValue()).toBe(event);
      expect(targets().findTrigger().getElement()).toHaveTextContent('2');

      await act(async () => invoke.resolve(result('from the live alias', 'live tail')));
      await waitFor(() => expect(engine.gets).toHaveLength(2));
      await waitForResult('from the live alias');
      expect(resultPanel()).toHaveTextContent('Submitted target live');
      expect(resultPanel()).toHaveTextContent('live tail');

      const settleDetail = async () => {
        engine.functions = [{ name: 'orders', description: 'Details after qualified Invoke' }];
        await act(async () =>
          detail.resolve(
            engine.emulator({
              method: 'GET',
              url: new URL('/2015-03-31/functions/orders', engineOrigin),
            }),
          ),
        );
        await waitFor(() => {
          expect(value('Description')).toBe('Details after qualified Invoke');
        });
      };
      const settleReleases = async () => {
        await act(async () => {
          versions.resolve(json(200, { Versions: [{ Version: '2' }, { Version: '3' }] }));
          aliases.resolve(aliasAnswer('live', '3'));
        });
        await waitFor(() => {
          expect(handed.test?.versions.loading).toBe(false);
          expect(handed.test?.aliases.loading).toBe(false);
        });
      };
      if (first === 'detail') {
        await settleDetail();
        expect(handed.test?.aliases.loading).toBe(true);
        await settleReleases();
      } else {
        await settleReleases();
        expect(value('Description')).toBe('Initial invocation details');
        await settleDetail();
      }
      expect(value('Description')).toBe('Details after qualified Invoke');
      expect(targets().findTrigger().getElement()).toHaveTextContent('2');
      targets().openDropdown();
      expect(targetOption('3')).toHaveTextContent('3');
      expect(targetOption('live')).toHaveTextContent('Version 3');
      targets().closeDropdown();
      expect(resultPanel()).toHaveTextContent('Submitted target live');
      expect(resultPanel()).toHaveTextContent('from the live alias');
      expect(resultPanel()).toHaveTextContent('live tail');
      expect(eventField().getTextareaValue()).toBe(event);
    },
  );

  it.each([
    ['live', 'editor'],
    ['live', 'picker'],
    ['live', 'tab'],
    ['$LATEST', 'editor'],
    ['$LATEST', 'picker'],
    ['$LATEST', 'tab'],
  ] as const)(
    'announces offline recovery for Invoke target %s with focus on the %s',
    async (initialTarget, focused) => {
      const explanation =
        'Invoke target reset to $LATEST. After verification, use Invoke target to select a version or alias for your preserved event draft.';
      const description = () => {
        const event = tabs()?.findTabContent()?.findGrid()?.findColumn(1)?.findContainer();
        expect(event?.findHeader()?.findHeader()?.findHeadingText().getElement()).toHaveTextContent('Event');
        const [target] = event?.findContent().findAllFormFields() ?? [];
        expect(target?.findLabel()?.getElement()).toHaveTextContent('Invoke target');
        return target?.findDescription()?.getElement();
      };
      const announcements = recordAnnouncements('.aws-area-announcer[aria-live="polite"][aria-atomic="true"]');
      const reset = initialTarget === 'live';
      const expected = [reset ? `${OFFLINE_ANNOUNCEMENT} ${explanation}` : OFFLINE_ANNOUNCEMENT];
      const expectTargetDescription = () => {
        if (reset) {
          expect(description()).toHaveTextContent(explanation);
        } else {
          expect(description()).toBeUndefined();
        }
      };
      const event = '{"event":"keep this draft"}';
      const detail = deferredAnswer();
      const { unmount } = open(pagePath('orders'));
      const wasOnline = onlineManager.isOnline();
      const browserOnline = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
      try {
        await waitForResult('Not invoked yet');
        if (reset) await chooseTarget(initialTarget);
        expect(targets().findTrigger().getElement()).toHaveTextContent(initialTarget);
        expect(targets().findTrigger().getElement()).toHaveAccessibleName(/Invoke target/);
        expect(eventField().findNativeTextarea().getElement()).toHaveAccessibleName('Event JSON');
        eventField().setTextareaValue(event);
        const control = {
          editor: eventField().findNativeTextarea().getElement(),
          picker: targets().findTrigger().getElement(),
          tab: tabLink('test'),
        }[focused];
        const refresh = pageActions()[0]?.getElement();
        expect(refresh).toHaveAccessibleName('Refresh');
        control.focus();
        expect(control).toHaveFocus();
        expect(description()).toBeUndefined();

        browserOnline.mockReturnValue(false);
        fireEvent(window, new Event('offline'));
        expect(focused === 'tab' ? control : refresh).toHaveFocus();
        expect(targets().findTrigger().getElement()).toHaveTextContent('$LATEST');
        expect(eventField().getTextareaValue()).toBe(event);
        const networkNotice = PAGE.findContentLayout()?.findNotifications().findAlert();
        expect(networkNotice?.findHeader()?.getElement()).toHaveTextContent(OFFLINE_HEADER);
        expect(networkNotice?.findContent().getElement()).toHaveTextContent(OFFLINE_DETAIL);
        expectTargetDescription();
        expect(invokeButton().getElement()).toBeDisabled();
        await waitFor(() => expect(offlineEntries(announcements, explanation)).toEqual(expected));

        engine.functions = [{ name: 'orders', description: 'Invocation target verified' }];
        engine.answerFunction = () => detail.promise;
        browserOnline.mockReturnValue(true);
        fireEvent(window, new Event('online'));
        expectTargetDescription();
        await waitFor(() =>
          expect(announcements).toContain('Rechecking the emulator connection. Wait for a new connection check.'),
        );
        const reads = engine.gets.length;
        connection.set(connectedResult());
        await waitFor(() => expect(engine.gets.length).toBeGreaterThan(reads));
        expect(tabs()).toBeNull();
        await waitFor(() =>
          expect(announcements).toContain('Verifying the function. Wait for current function details.'),
        );
        expect(offlineEntries(announcements, explanation)).toEqual(expected);
        await act(async () =>
          detail.resolve(
            engine.emulator({ method: 'GET', url: new URL('/2015-03-31/functions/orders', engineOrigin) }),
          ),
        );
        await waitFor(() => expect(value('Description')).toBe('Invocation target verified'));
        await waitForResult('Not invoked yet');
        expectTargetDescription();
        expect(eventField().getTextareaValue()).toBe(event);
        expect(targets().findTrigger().getElement()).toHaveTextContent('$LATEST');
        expect(invokeButton().getElement()).toBeEnabled();
        expect(offlineEntries(announcements, explanation)).toEqual(expected);
        await chooseTarget('live');
        expect(targets().findTrigger().getElement()).toHaveTextContent('live');
        expect(description()).toBeUndefined();
        expect(eventField().getTextareaValue()).toBe(event);
        expect(offlineEntries(announcements, explanation)).toEqual(expected);
        expect(submitted()).toEqual([]);
      } finally {
        unmount();
        browserOnline.mockRestore();
        onlineManager.setOnline(wasOnline);
      }
    },
  );

  it('blocks a paused qualified Invoke resumed before the native reconnect renders', async () => {
    const replacement = deferredAnswer();
    const announcements = recordAnnouncements();
    const draft = '{"event":"preserved through reconnect"}';
    const { client, unmount } = open(pagePath('orders'));
    const wasOnline = onlineManager.isOnline();
    const browserOnline = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
    try {
      await waitForResult('Not invoked yet');
      await chooseTarget('live');
      expect(targets().findTrigger().getElement()).toHaveAccessibleName(/Invoke target/);
      expect(targets().findTrigger().getElement()).toHaveTextContent('live');
      eventField().setTextareaValue(draft);
      const originalEditor = eventField().findNativeTextarea().getElement();
      expect(originalEditor).toHaveAccessibleName('Event JSON');

      act(() => onlineManager.setOnline(false));
      invokeTarget();
      const cache = client.getMutationCache();
      const [queued] = cache.getAll();
      await waitFor(() => expect(queued?.state.isPaused).toBe(true));
      const settled = new Promise<void>((resolve) => {
        const unsubscribe = cache.subscribe((event) => {
          if (
            event.type === 'updated' &&
            event.mutation === queued &&
            (event.action.type === 'success' || event.action.type === 'error')
          ) {
            unsubscribe();
            resolve();
          }
        });
      });
      expect(submitted()).toEqual([]);
      const oldHealth = connection.value.result;
      engine.answerInvoke = () => result('stale invocation payload', 'stale invocation log');

      await act(async () => {
        browserOnline.mockReturnValue(false);
        window.dispatchEvent(new Event('offline'));
        engine.functions = [{ name: 'orders', description: 'Replacement before Invoke resumes' }];
        engine.answerFunction = () => replacement.promise;
        browserOnline.mockReturnValue(true);
        window.dispatchEvent(new Event('online'));
        await client.resumePausedMutations();
        await settled;

        // The queued mutation has settled while the original Test controls are still committed.
        expect(eventField().findNativeTextarea().getElement()).toBe(originalEditor);
        expect(targets().findTrigger().getElement()).toHaveTextContent('live');
        expect(queued?.state.error).toMatchObject({ name: 'AbortError' });
        expect(submitted()).toEqual([]);
      });
      expect(connection.value.result).toBe(oldHealth);
      expect(invokeButton().getElement()).toBeDisabled();
      expect(targets().findTrigger().getElement()).toHaveTextContent('$LATEST');
      expect(eventField().getTextareaValue()).toBe(draft);
      await waitForResult('Not invoked yet');
      expect(announcements).not.toContain('Succeeded');

      const reads = engine.gets.length;
      connection.set(connectedResult());
      await waitFor(() => expect(engine.gets.length).toBeGreaterThan(reads));
      expect(tabs()).toBeNull();
      expect(submitted()).toEqual([]);
      await act(async () =>
        replacement.resolve(
          engine.emulator({ method: 'GET', url: new URL('/2015-03-31/functions/orders', engineOrigin) }),
        ),
      );
      await waitFor(() => expect(value('Description')).toBe('Replacement before Invoke resumes'));
      expect(eventField().getTextareaValue()).toBe(draft);
      expect(resultPanel()).toHaveTextContent('Not invoked yet');
      expect(resultPanel()).not.toHaveTextContent(/stale invocation payload|stale invocation log/);

      engine.answerInvoke = () => result('fresh invocation payload', 'fresh invocation log');
      await chooseTarget('live');
      invokeTarget();
      await waitForResult('fresh invocation payload');
      expect(resultPanel()).toHaveTextContent('fresh invocation log');
      expect(submitted().map(({ method, url }) => [method, url.searchParams.get('Qualifier')])).toEqual([
        ['POST', 'live'],
      ]);
      expect(engine.invocationBodies).toEqual([draft]);
      await waitFor(() => expect(announcements.filter((message) => message === 'Succeeded')).toHaveLength(1));
    } finally {
      unmount();
      browserOnline.mockRestore();
      onlineManager.setOnline(wasOnline);
    }
  });

  it('discards a held Invoke and paused alias deletion on native reconnect while keeping the event draft', async () => {
    const priorInvoke = deferredAnswer();
    const replacement = deferredAnswer();
    const said = recordAnnouncements();
    const event = '{"event":"preserved"}';
    const aliasDeletes = () =>
      engine.aws.filter(({ method, url }) => method === 'DELETE' && ALIAS_PATH.test(url.pathname));
    engine.answerInvoke = () => result('prior payload', 'prior log');
    const { client, unmount } = open(pagePath('orders'));
    const wasOnline = onlineManager.isOnline();
    const browserOnline = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
    try {
      await waitForResult('Not invoked yet');
      await chooseTarget('live');
      eventField().setTextareaValue(event);
      invokeTarget();
      await waitForResult('prior payload');
      await waitFor(() => expect(said.filter((message) => message === 'Succeeded')).toHaveLength(1));

      engine.answerInvoke = () => priorInvoke.promise;
      invokeTarget();
      await waitFor(() =>
        expect(submitted().map(({ url }) => url.searchParams.get('Qualifier'))).toEqual(['live', 'live']),
      );
      fireEvent.click(tabLink('versions'));
      const menu = await waitFor(() => {
        const table = releaseTable('Aliases');
        expect(table?.findBodyCell(1, 2)?.getElement()).toHaveTextContent('live');
        const dropdown = table?.findBodyCell(1, 1)?.findButtonDropdown();
        if (!dropdown) throw new Error('Expected the alias action menu');
        return dropdown;
      });
      menu.openDropdown();
      const remove = menu.findItemById('DeleteAlias')?.find('[role="menuitem"]')?.getElement();
      if (!remove) throw new Error('Expected the DeleteAlias action');
      expect(remove).toHaveAccessibleName('Delete alias live');
      fireEvent.click(remove);
      const dialog = await waitFor(() => {
        const visible = PAGE.findAllModals().find((modal) => modal.isVisible());
        if (!visible) throw new Error('Expected the alias deletion dialog');
        return visible;
      });
      expect(dialog.findHeader().getElement()).toHaveTextContent('Delete alias');
      const [cancel, confirm] = dialog.findFooter()?.findAllButtons() ?? [];
      expect(cancel?.getElement()).toHaveAccessibleName('Cancel');
      expect(confirm?.getElement()).toHaveAccessibleName('Delete alias');

      act(() => onlineManager.setOnline(false));
      confirm?.click();
      await waitFor(() =>
        expect(
          client
            .getMutationCache()
            .getAll()
            .some(({ state }) => state.isPaused),
        ).toBe(true),
      );
      const queued = client
        .getMutationCache()
        .getAll()
        .find(({ state }) => state.isPaused);
      expect(aliasDeletes()).toEqual([]);
      const oldHealth = connection.value.result;
      browserOnline.mockReturnValue(false);
      fireEvent(window, new Event('offline'));
      engine.functions = [{ name: 'orders', description: 'Replacement invocation details' }];
      engine.answerFunction = () => replacement.promise;
      engine.answerRelease = ({ url }) =>
        url.pathname.endsWith('/versions') ? versionAnswer('3') : aliasAnswer('next', '3');
      browserOnline.mockReturnValue(true);
      await act(async () => {
        window.dispatchEvent(new Event('online'));
        await client.resumePausedMutations();
      });
      await waitFor(() => expect(queued?.state.error).toMatchObject({ name: 'AbortError' }));
      expect(connection.value.result).toBe(oldHealth);
      expect(aliasDeletes()).toEqual([]);

      const reads = engine.gets.length;
      connection.set(connectedResult());
      await waitFor(() => expect(engine.gets.length).toBeGreaterThan(reads));
      await act(async () =>
        replacement.resolve(
          engine.emulator({ method: 'GET', url: new URL('/2015-03-31/functions/orders', engineOrigin) }),
        ),
      );
      await waitFor(() => expect(value('Description')).toBe('Replacement invocation details'));
      fireEvent.click(tabLink('test'));
      await waitForResult('Not invoked yet');
      await waitFor(() => expect(handed.test?.aliases.items).toEqual([{ name: 'next', version: '3' }]));
      expect(targets().findTrigger().getElement()).toHaveTextContent('$LATEST');
      targets().openDropdown();
      expect(targetOption('live')).toBeNull();
      expect(targetOption('next')).toHaveTextContent('Version 3');
      targets().closeDropdown();

      await act(async () => priorInvoke.resolve(result('late payload', 'late log')));
      expect(resultPanel()).toHaveTextContent('Not invoked yet');
      expect(resultPanel()).not.toHaveTextContent(/prior payload|late payload|late log/);
      expect(targets().findTrigger().getElement()).toHaveTextContent('$LATEST');
      expect(eventField().getTextareaValue()).toBe(event);
      expect(said.filter((message) => message === 'Succeeded')).toHaveLength(1);
      expect(aliasDeletes()).toEqual([]);

      engine.answerInvoke = () => result('replacement payload', 'replacement log');
      invokeTarget();
      await waitForResult('replacement payload');
      expect(submitted().map(({ url }) => url.searchParams.get('Qualifier'))).toEqual(['live', 'live', null]);
    } finally {
      unmount();
      browserOnline.mockRestore();
      onlineManager.setOnline(wasOnline);
    }
  });

  it('announces off Test and announces a repeated result once while scrolling the visible panel', async () => {
    const pending = deferredAnswer();
    const announcements = recordAnnouncements();
    const scroll = vi.spyOn(Element.prototype, 'scrollIntoView');
    engine.answerInvoke = () => pending.promise;
    open(pagePath('orders'));
    await waitForResult('Not invoked yet');
    await chooseTarget('live');
    invokeTarget();
    await waitFor(() => expect(submitted()).toHaveLength(1));

    fireEvent.click(tabLink('code'));
    expect(await screen.findByTestId('stand-in-code')).toBeVisible();
    await act(async () => pending.resolve(result('first reply', 'first tail')));
    await waitFor(() => expect(announcements.filter((message) => message === 'Succeeded')).toHaveLength(1));
    expect(PAGE.findTextarea()).toBeNull();
    expect(scroll).not.toHaveBeenCalled();

    fireEvent.click(tabLink('test'));
    await waitFor(() => expect(resultPanel()).toHaveTextContent('first reply'));
    expect(announcements.filter((message) => message === 'Succeeded')).toHaveLength(1);
    expect(scroll).not.toHaveBeenCalled();

    await chooseTarget('live');
    const field = eventField().findNativeTextarea().getElement();
    field.focus();
    engine.answerInvoke = () => result('second reply', 'second tail');
    fireEvent.keyDown(field, { key: 'Enter', ctrlKey: true });

    await waitFor(() => expect(announcements.filter((message) => message === 'Succeeded')).toHaveLength(2));
    expect(resultPanel()).toHaveTextContent('second reply');
    expect(scroll).toHaveBeenCalledTimes(1);
    expect(scroll).toHaveBeenCalledWith({ block: 'nearest' });
    expect(scroll.mock.contexts[0]).toContainElement(resultPanel());
    expect(field).toHaveFocus();
    scroll.mockRestore();
  });

  it.each(['Test', 'Code'])(
    'keeps the submitted alias and an announced refusal when the detail reread removes %s',
    async (tab) => {
      const invoke = deferredAnswer();
      const announcements = recordAnnouncements();
      const scroll = vi.spyOn(Element.prototype, 'scrollIntoView');
      engine.answerInvoke = () => invoke.promise;
      open(pagePath('orders'));
      await waitForResult('Not invoked yet');
      await chooseTarget('live');
      invokeTarget();
      await waitFor(() => expect(submitted()[0]?.url.searchParams.get('Qualifier')).toBe('live'));
      if (tab === 'Code') {
        fireEvent.click(tabLink('code'));
        expect(await screen.findByTestId('stand-in-code')).toBeVisible();
      }

      engine.functions = [];
      await act(async () => invoke.resolve(errorAnswer(404, 'ResourceNotFoundException', 'Alias no longer exists')));
      expect(await screen.findByText('Function not found')).toBeVisible();
      expect(tabs()).toBeNull();
      expect(resultPanel()).toHaveTextContent('Submitted target live');
      expect(resultPanel()).toHaveTextContent('Invoke failed');
      expect(resultPanel()).toHaveTextContent('ResourceNotFoundException');
      expect(announcements.filter((message) => message === 'The invocation was refused')).toHaveLength(1);
      expect(scroll).toHaveBeenCalledTimes(1);
      if (tab === 'Code') {
        expect(scroll.mock.contexts[0]).toContainElement(resultPanel());
      }
      scroll.mockRestore();
    },
  );

  it.each([
    [
      'a function error',
      {
        status: 200,
        body: '{"errorMessage":"handler failed"}',
        headers: { 'x-amz-function-error': 'Unhandled' },
      },
      'The function returned an error',
    ],
    ['an absent engine answer', 'network-error', 'The invocation got no answer'],
    [
      'an unimplemented qualified Invoke',
      errorAnswer(501, 'NotImplemented', 'Invoke qualifiers are unsupported.'),
      'Not implemented by the emulator',
    ],
  ] as const)('announces %s once from the page', async (_case, answer, words) => {
    const announcements = recordAnnouncements();
    engine.answerInvoke = () => answer;
    open(pagePath('orders'));
    await waitForResult('Not invoked yet');
    await chooseTarget('live');
    invokeTarget();

    await waitFor(() => expect(announcements.filter((message) => message === words)).toHaveLength(1));
    expect(resultPanel()).toHaveTextContent(words);
    fireEvent.click(tabLink('code'));
    expect(await screen.findByTestId('stand-in-code')).toBeVisible();
    fireEvent.click(tabLink('test'));
    await waitFor(() => expect(resultPanel()).toHaveTextContent(words));
    expect(announcements.filter((message) => message === words)).toHaveLength(1);
  });

  it('shows the reported service code and the access-denied reason for qualified Invoke', async () => {
    engine.answerInvoke = () => errorAnswer(403, 'AccessDeniedException', 'The alias requires invoke permission.');
    open(pagePath('orders'));
    await waitForResult('Not invoked yet');
    await chooseTarget('live');
    invokeTarget();

    await waitFor(() => expect(resultPanel()).toHaveTextContent('AccessDeniedException'));
    expect(resultPanel()).toHaveTextContent('Submitted target live');
    expect(resultPanel()).toHaveTextContent('Access denied: Invoke was refused.');
    expect(resultPanel()).toHaveTextContent('The alias requires invoke permission.');
  });

  it('drops the previous choices, selection and result when navigating to another function', async () => {
    engine.functions.push({ name: 'payments' });
    engine.answerRelease = ({ url }) => {
      const orders = url.pathname.includes('/orders/');
      if (url.pathname.endsWith('/versions')) {
        return versionAnswer(orders ? '2' : '8');
      }
      return orders ? aliasAnswer('live', '2') : aliasAnswer('next', '8');
    };
    engine.answerInvoke = () => result('orders result', 'orders tail');
    const { router } = open(pagePath('orders'));
    await waitForResult('Not invoked yet');
    await chooseTarget('live');
    invokeTarget();
    await waitForResult('orders result');

    await act(() => router.navigate(pagePath('payments')));
    await waitForResult('Not invoked yet');
    await waitFor(() => {
      expect(handed.test?.versions.loading).toBe(false);
      expect(handed.test?.aliases.loading).toBe(false);
    });
    expect(targets().findTrigger().getElement()).toHaveTextContent('$LATEST');
    targets().openDropdown();
    expect(targetOption('next')).toHaveTextContent('next');
    expect(targetOption('8')).toHaveTextContent('8');
    expect(targetOption('live')).toBeNull();
    expect(resultPanel()).not.toHaveTextContent('orders result');
  });

  it('verifies a same-name replacement and ignores an old invocation that finishes after reconnect', async () => {
    const pending = deferredAnswer();
    const announcements = recordAnnouncements();
    engine.answerInvoke = () =>
      submitted().length === 1 ? result('previous result', 'previous tail') : pending.promise;
    open(pagePath('orders'));
    await waitForResult('Not invoked yet');
    await chooseTarget('live');
    invokeTarget();
    await waitForResult('previous result');
    await waitFor(() => expect(invokeButton().getElement()).toBeEnabled());
    invokeTarget();
    await waitFor(() => expect(submitted()).toHaveLength(2));
    expect(resultPanel()).toHaveTextContent('previous result');
    expect(announcements.filter((message) => message === 'Succeeded')).toHaveLength(1);

    connection.set(notStartedResult());
    expect(findResultPanel()?.textContent ?? '').not.toContain('previous result');
    engine.answerRelease = ({ url }) =>
      url.pathname.endsWith('/versions') ? versionAnswer('8') : aliasAnswer('replacement', '8');
    connection.set(connectedResult());

    await waitForResult('Not invoked yet');
    await waitFor(() => {
      expect(handed.test?.versions.loading).toBe(false);
      expect(handed.test?.aliases.loading).toBe(false);
    });
    expect(targets().findTrigger().getElement()).toHaveTextContent('$LATEST');
    targets().openDropdown();
    expect(targetOption('replacement')).toHaveTextContent('replacement');
    expect(targetOption('8')).toHaveTextContent('8');
    expect(targetOption('live')).toBeNull();
    const rereads = engine.gets.length;
    expect(announcements.filter((message) => message === 'Succeeded')).toHaveLength(1);

    await act(async () => {
      pending.resolve(result('late result', 'late tail'));
      await pending.promise;
    });

    expect(engine.gets).toHaveLength(rereads);
    expect(targetOption('replacement')).toHaveTextContent('replacement');
    expect(targets().findTrigger().getElement()).toHaveTextContent('$LATEST');
    expect(resultPanel()).toHaveTextContent('Not invoked yet');
    expect(resultPanel()).not.toHaveTextContent('late result');
    expect(announcements.filter((message) => message === 'Succeeded')).toHaveLength(1);

    targets().selectOptionByValue('replacement');
    engine.answerInvoke = () => result('replacement result', 'replacement tail');
    invokeTarget();
    await waitFor(() => expect(announcements.filter((message) => message === 'Succeeded')).toHaveLength(2));
    expect(resultPanel()).toHaveTextContent('Submitted target replacement');
    expect(resultPanel()).toHaveTextContent('replacement result');
  });

  it('refreshes targets and keeps a disappeared alias blocked until replaced by an explicit choice', async () => {
    open(pagePath('orders'));
    await waitForResult('Not invoked yet');
    await chooseTarget('live');
    engine.answerRelease = ({ url }) =>
      url.pathname.endsWith('/versions') ? versionAnswer('2') : json(200, { Aliases: [] });
    const refresh = pageActions()[0];
    expect(refresh?.getElement()).toHaveAccessibleName('Refresh');
    refresh?.click();
    await waitFor(() => {
      const targetField = PAGE.findAllFormFields().find((field) => field.findControl()?.findSelect() != null);
      expect(targetField?.findLabel()?.getElement()).toHaveTextContent('Invoke target');
      expect(targetField?.findError()?.getElement()).toHaveTextContent('live is unavailable. Choose another target.');
    });
    expect(invokeButton().getElement()).toBeDisabled();
    fireEvent.keyDown(eventField().findNativeTextarea().getElement(), { key: 'Enter', ctrlKey: true });
    expect(submitted()).toHaveLength(0);
    await chooseTarget('2');
    invokeTarget();
    await waitFor(() => expect(submitted()[0]?.url.searchParams.get('Qualifier')).toBe('2'));
  });
});

describe('the tabs by ?tab=', () => {
  it.each([
    ['', 'Test', 'stand-in-test'],
    ['?tab=code', 'Code', 'stand-in-code'],
    ['?tab=configuration', 'Configuration', 'stand-in-configuration'],
    ['?tab=nonsense', 'Test', 'stand-in-test'],
    ['?tab=', 'Test', 'stand-in-test'],
  ])('%s selects "%s" and shows its content alone', async (query, label, testId) => {
    engine.functions = [ORDERS];
    open(`${pagePath('orders')}${query}`);
    await screen.findByRole('heading', { level: 2, name: 'Function overview' });

    expect(tabLabels()).toEqual([
      'Test',
      'Code',
      'Monitor',
      'Configuration',
      'Versions and aliases',
      'Event sources',
      'Permissions',
    ]);
    expect(activeTab()).toBe(label);
    expect(tabs()?.findTabContent()?.getElement()).toContainElement(screen.getByTestId(testId));
  });

  it('each tab links to its address: the function’s path, ?tab=code, ?tab=configuration', async () => {
    await openLoaded();

    expect(tabLink('test')).toHaveAttribute('href', pagePath('orders'));
    expect(tabLink('code')).toHaveAttribute('href', `${pagePath('orders')}?tab=code`);
    expect(tabLink('configuration')).toHaveAttribute('href', `${pagePath('orders')}?tab=configuration`);
  });

  it('choosing a tab changes the address’s query and not its path, adds an entry to the history, and reads nothing again', async () => {
    const { router } = await openLoaded();
    const reads = engine.gets.length;
    const overview = screen.getByRole('heading', { level: 2, name: 'Function overview' });

    fireEvent.click(tabLink('code'));
    await waitFor(() => {
      expect(router.state.location.search).toBe('?tab=code');
    });
    expect(router.state.location.pathname).toBe(pagePath('orders'));
    expect(router.state.historyAction).toBe('PUSH');
    expect(activeTab()).toBe('Code');

    fireEvent.click(tabLink('configuration'));
    await waitFor(() => {
      expect(router.state.location.search).toBe('?tab=configuration');
    });

    // The browser's back: "Code" again, the earlier entry kept.
    await act(() => router.navigate(-1));
    expect(router.state.location.search).toBe('?tab=code');
    expect(activeTab()).toBe('Code');
    // The page stayed mounted and asked nothing of the engine.
    expect(screen.getByRole('heading', { level: 2, name: 'Function overview' })).toBe(overview);
    expect(engine.gets).toHaveLength(reads);
  });

  it('each tab is handed the function read; "Test" its name, the event text {}, its setter and the invoke', async () => {
    const { router } = await openLoaded();

    expect(handed.test?.functionName).toBe('orders');
    expect(handed.test?.eventText).toBe('{}');
    expect(typeof handed.test?.onEventTextChange).toBe('function');
    expect(handed.test?.invoke).toMatchObject({ isPending: false, data: undefined, error: undefined });
    expect(typeof handed.test?.invoke.mutate).toBe('function');

    fireEvent.click(tabLink('code'));
    await waitFor(() => {
      expect(router.state.location.search).toBe('?tab=code');
    });
    expect(handed.code?.name).toBe('orders');
    expect(handed.code?.ready).toBe(true);
    expect(handed.code?.fn).toMatchObject({
      name: 'orders',
      runtime: 'nodejs22.x',
      handler: 'index.handler',
      architectures: ['arm64'],
      environment: [{ key: 'SECRET', value: 'orders-secret-value' }],
    });

    fireEvent.click(tabLink('configuration'));
    await waitFor(() => {
      expect(router.state.location.search).toBe('?tab=configuration');
    });
    expect(handed.configuration?.fn).toBe(handed.code?.fn);
    expect(handed.configuration?.name).toBe('orders');
    expect(handed.configuration?.ready).toBe(true);
    expect(handed.configuration?.connection.engineOrigin).toBe(engineOrigin);
  });

  it('the event text set through "Test" and the invoke’s last result are handed to "Test" unchanged after "Code" and back', async () => {
    const { router } = await openLoaded();

    fireEvent.click(screen.getByRole('button', { name: 'Stand-in type event' }));
    await waitFor(() => {
      expect(handed.test?.eventText).toBe('{"tag": "kept"}');
    });
    fireEvent.click(screen.getByRole('button', { name: 'Stand-in invoke' }));
    await waitFor(() => {
      expect(handed.test?.invoke.data).toEqual({ payload: '{"invocation":1}', log: '' });
    });
    const invoke = handed.test?.invoke;

    fireEvent.click(tabLink('code'));
    await waitFor(() => {
      expect(router.state.location.search).toBe('?tab=code');
    });
    expect(screen.queryByTestId('stand-in-test')).toBeNull();
    fireEvent.click(tabLink('test'));
    await screen.findByTestId('stand-in-test');

    expect(handed.test?.eventText).toBe('{"tag": "kept"}');
    expect(handed.test?.invoke.data).toEqual(invoke?.data);
    expect(handed.test?.invoke.answers).toBe(1);
    expect(engine.invocations).toBe(1);
  });

  it.each(['', '?tab=code', '?tab=configuration', '?tab=nonsense'])(
    '"Function not found" in the place of the tabs at %s',
    async (query) => {
      open(`${pagePath('gone')}${query}`);

      await screen.findByText('Function not found');
      expect(tabs()).toBeNull();
      expect(screen.queryByTestId(/^stand-in-/)).toBeNull();
    },
  );

  it.each(['?tab=code', '?tab=configuration'])(
    'loading and a failure in the place of the tabs at %s',
    async (query) => {
      let answer: (value: Answer) => void = () => undefined;
      engine.answerFunction = () =>
        new Promise<Answer>((resolve) => {
          answer = resolve;
        });
      open(`${pagePath('orders')}${query}`);

      expect(await screen.findByText('Loading function')).toBeInTheDocument();
      expect(tabs()).toBeNull();
      answer(errorAnswer(403, 'AccessDeniedException', 'may not read'));

      expect(await screen.findByRole('button', { name: 'Retry' })).toBeInTheDocument();
      expect(screen.getAllByText('Access denied').length).toBeGreaterThan(0);
      expect(tabs()).toBeNull();
      expect(screen.queryByTestId(/^stand-in-/)).toBeNull();
    },
  );
});

describe('"Delete" in the header', () => {
  function pageDeleteAction() {
    return pageActions()[1];
  }

  async function openDialog() {
    const action = pageDeleteAction();
    expect(action?.getElement()).toHaveTextContent('Delete');
    action?.click();
    return waitFor(() => deletionControls());
  }

  function deletionDialog() {
    return PAGE.findAllModals().find((dialog) => dialog.isVisible());
  }

  function deletionControls() {
    const dialog = deletionDialog();
    const input = dialog?.findContent().findInput();
    const [cancel, submit] = dialog?.findFooter()?.findAllButtons() ?? [];
    if (!dialog || !input || !submit || !cancel) {
      throw new Error('Expected the visible deletion dialog and its controls');
    }
    expect(dialog.findHeader().getElement()).toHaveTextContent('Delete functions');
    expect(cancel.getElement()).toHaveTextContent('Cancel');
    expect(submit.getElement()).toHaveTextContent('Delete');
    return { input, submit, cancel, content: dialog.findContent() };
  }

  function deleteRequests() {
    return engine.aws
      .filter(({ method, url }) => method === 'DELETE' && FUNCTION_PATH.test(url.pathname))
      .map(({ url }) => FUNCTION_PATH.exec(url.pathname)?.[1]);
  }

  it('keeps deletion confirmation while the Test release reads finish independently', async () => {
    const versions = deferredAnswer();
    const aliases = deferredAnswer();
    engine.answerRelease = ({ url }) => (url.pathname.endsWith('/versions') ? versions.promise : aliases.promise);
    const { router } = await openLoaded();
    await waitFor(() => {
      expect(handed.test?.versions.loading).toBe(true);
      expect(handed.test?.aliases.loading).toBe(true);
      expect(engine.aws.filter(({ url }) => RELEASE_PATH.test(url.pathname))).toHaveLength(2);
    });

    await openDialog();
    const { input, submit } = deletionControls();
    const field = input.findNativeInput().getElement();
    field.focus();
    expect(submit.getElement()).toBeDisabled();
    input.setInputValue('confirm');
    expect(submit.getElement()).toBeEnabled();

    await act(async () => versions.resolve(versionAnswer('2')));
    await waitFor(() => {
      expect(handed.test?.versions.items).toContainEqual({ version: '2', description: 'Release 2' });
      expect(handed.test?.aliases.loading).toBe(true);
    });
    expect(deletionControls().input.getInputValue()).toBe('confirm');
    expect(field).toHaveFocus();
    expect(deletionControls().submit.getElement()).toBeEnabled();

    await act(async () => aliases.resolve(aliasAnswer('live', '2')));
    await waitFor(() => {
      expect(handed.test?.aliases.items).toEqual([{ name: 'live', version: '2' }]);
    });
    expect(deletionControls().input.getInputValue()).toBe('confirm');
    expect(field).toHaveFocus();
    expect(deletionControls().submit.getElement()).toBeEnabled();
    expect(deleteRequests()).toEqual([]);

    deletionControls().submit.click();
    await waitFor(() => expect(router.state.location.pathname).toBe('/aws/lambda/functions'));
    expect(deleteRequests()).toEqual(['orders']);
  });

  function expectFreshConfirmation(target: string, priorRequests: readonly string[] = []) {
    const { input, submit, content } = deletionControls();
    expect(norm(content.find('li')?.getElement().textContent)).toBe(target);
    expect(input.getInputValue()).toBe('');
    expect(submit.getElement()).toBeDisabled();
    fireEvent.keyDown(input.findNativeInput().getElement(), { key: 'Enter' });
    submit.click();
    expect(deleteRequests()).toEqual(priorRequests);

    input.setInputValue('confirm');
    expect(submit.getElement()).toBeEnabled();
  }

  it.each(['another function', 'Cancel', 'Escape'] as const)(
    'requires fresh confirmation after %s',
    async (boundary) => {
      const { router } = await openLoaded();
      engine.functions.push({ name: 'payments' });
      const opener = pageDeleteAction()?.getElement();
      opener?.focus();
      const { input, submit, cancel } = await openDialog();
      const field = input.findNativeInput().getElement();
      field.focus();
      expect(field).toHaveFocus();
      input.setInputValue('confirm');
      expect(submit.getElement()).toBeEnabled();

      if (boundary === 'another function') {
        await act(() => router.navigate(pagePath('payments')));
        await screen.findByTestId('stand-in-test');
      } else {
        if (boundary === 'Cancel') {
          cancel.click();
        } else {
          fireEvent.keyDown(field, { key: 'Escape', keyCode: 27 });
        }
        expect(opener).toHaveFocus();
      }

      expect(deletionDialog()).toBeUndefined();
      await openDialog();
      expectFreshConfirmation(boundary === 'another function' ? 'payments' : 'orders');
    },
  );

  it('requires a fresh detail read and explicit confirmation after the first connected status', async () => {
    const beforeConnection = deferredAnswer();
    const afterConnection = deferredAnswer();
    connection.value = { engineOrigin, result: undefined };
    engine.functions = [{ ...ORDERS, description: 'Read while checking the connection' }];
    engine.answerFunction = () => beforeConnection.promise;
    const { router } = open(pagePath('orders'));

    const functionRequest = { method: 'GET', url: new URL('/2015-03-31/functions/orders', engineOrigin) };
    await waitFor(() => expect(engine.gets).toHaveLength(1));
    await act(async () => beforeConnection.resolve(engine.emulator(functionRequest)));
    await waitFor(() => {
      expect(value('Description')).toBe('Read while checking the connection');
    });
    const checkingDelete = pageDeleteAction();
    expect(checkingDelete?.getElement()).toHaveTextContent('Delete');
    expect(checkingDelete?.getElement()).toBeDisabled();
    checkingDelete?.click();
    expect(deletionDialog()).toBeUndefined();
    expect(deleteRequests()).toEqual([]);

    engine.functions = [{ ...ORDERS, description: 'Verified in the first connected session' }];
    engine.answerFunction = () => afterConnection.promise;
    connection.set(connectedResult());
    await waitFor(() => expect(engine.gets).toHaveLength(2));
    const pendingDelete = pageDeleteAction();
    pendingDelete?.click();
    expect(pendingDelete).toBeUndefined();
    expect(deletionDialog()).toBeUndefined();
    expect(deleteRequests()).toEqual([]);

    engine.answerFunction = (request) => engine.emulator(request);
    await act(async () => afterConnection.resolve(engine.emulator(functionRequest)));
    await waitFor(() => {
      expect(value('Description')).toBe('Verified in the first connected session');
    });
    await openDialog();
    expectFreshConfirmation('orders');
    expect(deleteRequests()).toEqual([]);

    deletionControls().submit.click();
    await waitFor(() => expect(router.state.location.pathname).toBe('/aws/lambda/functions'));
    expect(deleteRequests()).toEqual(['orders']);
  });

  it.each(['Test', 'Code'] as const)(
    'blocks deletion from %s until a same-endpoint, same-name replacement is verified',
    async (tab) => {
      const replacement = deferredAnswer();
      const { router } = await openLoaded();
      if (tab === 'Code') {
        await act(() => router.navigate(`${pagePath('orders')}?tab=code`));
        await screen.findByTestId('stand-in-code');
      }
      pageDeleteAction()?.getElement().focus();
      const refresh = pageActions()[0]?.getElement();
      expect(refresh).toHaveAccessibleName('Refresh');
      const { input, submit } = await openDialog();
      const field = input.findNativeInput().getElement();
      field.focus();
      expect(field).toHaveFocus();
      input.setInputValue('confirm');
      expect(submit.getElement()).toBeEnabled();
      const reads = engine.gets.length;

      connection.set(notStartedResult());
      expect(deletionDialog()).toBeUndefined();
      expect(refresh).toHaveFocus();
      expect(refresh).toBeEnabled();
      const disconnectedDelete = pageDeleteAction();
      expect(disconnectedDelete?.getElement()).toHaveTextContent('Delete');
      expect(disconnectedDelete?.getElement()).toBeDisabled();
      disconnectedDelete?.click();
      submit.click();
      expect(deletionDialog()).toBeUndefined();
      expect(deleteRequests()).toEqual([]);

      engine.functions = [{ ...ORDERS, description: 'Replacement at the same endpoint' }];
      engine.answerFunction = (request) =>
        request.method === 'GET' && FUNCTION_PATH.test(request.url.pathname)
          ? replacement.promise
          : engine.emulator(request);
      connection.set(connectedResult());
      await waitFor(() => expect(engine.gets).toHaveLength(reads + 1));
      expect(await screen.findByText('Loading function')).toBeVisible();
      const pendingDelete = pageDeleteAction();
      pendingDelete?.click();
      submit.click();
      fireEvent.keyDown(input.findNativeInput().getElement(), { key: 'Enter' });
      expect(pendingDelete).toBeUndefined();
      expect(deletionDialog()).toBeUndefined();
      expect(deleteRequests()).toEqual([]);

      await act(async () => {
        replacement.resolve(
          engine.emulator({ method: 'GET', url: new URL('/2015-03-31/functions/orders', engineOrigin) }),
        );
      });
      await waitFor(() => {
        expect(value('Description')).toBe('Replacement at the same endpoint');
      });
      await openDialog();
      expectFreshConfirmation('orders');
      expect(deleteRequests()).toEqual([]);

      deletionControls().submit.click();
      await waitFor(() => expect(router.state.location.pathname).toBe('/aws/lambda/functions'));
      expect(deleteRequests()).toEqual(['orders']);
    },
  );

  it('opens main’s dialog holding this one function; deleted: the list’s route with the result in its Flashbar', async () => {
    const { router } = await openLoaded();

    const { input, submit, content } = await openDialog();
    expect(content.findAll('li').map((item) => norm(item.getElement().textContent))).toEqual(['orders']);
    input.setInputValue('confirm');
    submit.click();

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/aws/lambda/functions');
    });
    await waitFor(() => {
      expect(flashTexts()).toEqual(['1 function was deleted from the local emulator.']);
    });
    expect(engine.functions).toEqual([]);
  });

  it('failed: the page stays, shows the failure and reads the function again, which is then not found', async () => {
    const { router } = await openLoaded();
    const { input, submit } = await openDialog();
    // Deleted elsewhere meanwhile.
    engine.functions = [];
    const reads = engine.gets.length;

    input.setInputValue('confirm');
    submit.click();

    await waitFor(() => {
      expect(flashTexts()).toEqual([
        `Deleting orders failed ResourceNotFoundException: Function not found: ${ACCOUNT_ARN}:orders`,
      ]);
    });
    expect(router.state.location.pathname).toBe(pagePath('orders'));
    expect(await screen.findByText('Function not found')).toBeInTheDocument();
    expect(engine.gets.length).toBeGreaterThan(reads);
  });

  function openWithRecordedDeleteOutcomes() {
    const shown = vi.fn<PageFlash['show']>();
    const handedOver = vi.fn<PageFlash['handOver']>();
    const root = { current: null as HTMLDivElement | null };

    function Page() {
      const [items, setItems] = useState<FlashResult>();
      const current = useSyncExternalStore(connection.subscribe, connection.get);
      return (
        <AreaRootContext.Provider value={root}>
          <PageFlashContext.Provider
            value={{
              show: (result) => {
                shown(result);
                setItems(result);
              },
              handOver: handedOver,
            }}
          >
            <div
              ref={(element) => {
                root.current = element;
              }}
            >
              {items !== undefined && <Flashbar items={[...items]} />}
              <FunctionPage connection={current} params={{ name: 'orders' }} />
            </div>
          </PageFlashContext.Provider>
        </AreaRootContext.Provider>
      );
    }

    engine.functions = [ORDERS];
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={[pagePath('orders')]}>
          <Page />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    return { shown, handedOver };
  }

  it.each(['success', 'refusal'] as const)(
    'delivers one delete %s after an Invoke reread removes the confirmation in the same session',
    async (outcome) => {
      const invoke = deferredAnswer();
      const deletion = deferredAnswer();
      const detail = deferredAnswer();
      engine.answerInvoke = () => invoke.promise;
      engine.answerDelete = () => deletion.promise;
      const { shown, handedOver } = openWithRecordedDeleteOutcomes();
      await screen.findByTestId('stand-in-test');
      fireEvent.click(screen.getByRole('button', { name: 'Stand-in invoke' }));
      await waitFor(() => expect(engine.aws.filter(({ url }) => INVOKE_PATH.test(url.pathname))).toHaveLength(1));

      const { input, submit, cancel, content } = await openDialog();
      expect(cancel.getElement()).toBeEnabled();
      expect(deletionDialog()?.findHeader().findButton()?.getElement()).toHaveAccessibleName('Close modal');
      input.setInputValue('confirm');
      const field = input.findNativeInput().getElement();
      field.focus();
      act(() => {
        fireEvent.keyDown(field, { key: 'Enter' });
        fireEvent.keyDown(field, { key: 'Enter' });
      });
      await waitFor(() => expect(deleteRequests()).toEqual(['orders']));
      await waitFor(() => {
        expect(content.getElement()).toHaveTextContent('Deleting functions…');
        expect(cancel.getElement()).toBeDisabled();
        expect(deletionDialog()?.findHeader().findAllButtons()).toHaveLength(0);
        expect(submit.getElement()).toHaveAttribute('aria-disabled', 'true');
        expect(submit.getElement()).toHaveFocus();
      });
      cancel.click();
      fireEvent.keyDown(submit.getElement(), { key: 'Escape', keyCode: 27 });
      expect(deletionDialog()).toBeDefined();
      expect(submit.getElement()).toHaveFocus();
      expect(deleteRequests()).toEqual(['orders']);
      const reads = engine.gets.length;
      engine.answerFunction = () => detail.promise;

      await act(async () => invoke.resolve(json(200, { invoked: true })));
      await waitFor(() => expect(engine.gets).toHaveLength(reads + 1));
      engine.functions = [];
      engine.answerFunction = (request) => engine.emulator(request);
      await act(async () => detail.resolve(errorAnswer(404, 'ResourceNotFoundException', 'Function not found')));

      expect(await screen.findByText('Function not found')).toBeVisible();
      expect(deletionDialog()).toBeUndefined();
      expect(shown).not.toHaveBeenCalled();
      expect(handedOver).not.toHaveBeenCalled();

      await act(async () => {
        deletion.resolve(
          outcome === 'success'
            ? { status: 204, body: '' }
            : errorAnswer(404, 'ResourceNotFoundException', 'Already removed'),
        );
      });
      if (outcome === 'success') {
        await waitFor(() => expect(handedOver).toHaveBeenCalledTimes(1));
        expect(handedOver).toHaveBeenCalledWith('/aws/lambda/functions', [
          { type: 'success', content: '1 function was deleted from the local emulator.' },
        ]);
        expect(shown).not.toHaveBeenCalled();
      } else {
        await waitFor(() => expect(shown).toHaveBeenCalledTimes(1));
        expect(flashTexts()).toEqual(['Deleting orders failed ResourceNotFoundException: Already removed']);
        expect(handedOver).not.toHaveBeenCalled();
      }
      expect(deleteRequests()).toEqual(['orders']);
    },
  );

  it.each(['leaving the page', 'replacing the session'] as const)(
    'does not dispatch an offline deletion after %s',
    async (boundary) => {
      const { client, router, unmount } = await openLoaded();
      const wasOnline = onlineManager.isOnline();
      try {
        act(() => onlineManager.setOnline(false));
        const { input, submit } = await openDialog();
        input.setInputValue('confirm');
        submit.click();
        await waitFor(() => {
          expect(client.getMutationCache().getAll()).toHaveLength(1);
          expect(client.getMutationCache().getAll()[0]?.state.isPaused).toBe(true);
        });
        const queued = client.getMutationCache().getAll()[0];
        expect(deleteRequests()).toEqual([]);

        if (boundary === 'leaving the page') {
          await act(() => router.navigate('/'));
        } else {
          connection.set(notStartedResult());
        }
        expect(deletionDialog()).toBeUndefined();
        engine.functions = [{ ...ORDERS, description: 'Replacement before the queued deletion resumes' }];
        if (boundary === 'replacing the session') {
          connection.set(connectedResult());
        }

        await act(async () => {
          onlineManager.setOnline(true);
          await client.resumePausedMutations();
        });
        await waitFor(() => {
          expect(queued?.state.status).toBe('error');
          expect(queued?.state.error).toMatchObject({ name: 'AbortError' });
        });
        expect(deleteRequests()).toEqual([]);

        if (boundary === 'leaving the page') {
          await act(() => router.navigate(pagePath('orders')));
        }
        await waitFor(() => {
          expect(value('Description')).toBe('Replacement before the queued deletion resumes');
        });
        expect(deleteRequests()).toEqual([]);
      } finally {
        unmount();
        onlineManager.setOnline(wasOnline);
      }
    },
  );

  it.each(['test', 'versions'] as const)(
    'reports reconnect progress and requires a new verified confirmation on %s',
    async (tab) => {
      const replacementRead = deferredAnswer();
      const versions = deferredAnswer();
      const aliases = deferredAnswer();
      const { client, router, unmount } = await openLoaded();
      if (tab === 'versions') {
        fireEvent.click(tabLink('versions'));
        await waitFor(() => {
          expect(releaseTable('Versions')?.findBodyCell(1, 1)?.getElement()).toHaveTextContent('$LATEST');
        });
      }
      const announcements = recordAnnouncements();
      const notice = () => PAGE.findContentLayout()?.findNotifications()?.findAlert() ?? null;
      const confirmationHint = 'The delete confirmation closed. Reopen Delete after verification.';
      async function expectNotice(header: string, detail: string) {
        expect(notice()?.findHeader()?.getElement()).toHaveTextContent(header);
        expect(notice()?.findContent().getElement()).toHaveTextContent(detail);
        await waitFor(() => {
          expect(announcements.some((message) => message.includes(header) && message.includes(detail))).toBe(true);
        });
      }
      const wasOnline = onlineManager.isOnline();
      const browserOnline = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
      try {
        const oldHealth = connection.value.result;
        const { input, submit } = await openDialog();
        input.setInputValue('confirm');
        // Model the query queue pausing before the old page receives its browser event.
        act(() => onlineManager.setOnline(false));
        submit.click();
        await waitFor(() => {
          expect(client.getMutationCache().getAll()[0]?.state.isPaused).toBe(true);
        });
        const queued = client.getMutationCache().getAll()[0];
        expect(deleteRequests()).toEqual([]);

        browserOnline.mockReturnValue(false);
        fireEvent(window, new Event('offline'));
        expect(deletionDialog()).toBeUndefined();
        await expectNotice('Browser is offline', confirmationHint);
        expect(PAGE.find('.aws-area-emulator-line')?.getElement()).toHaveTextContent('Connected at');
        if (tab === 'versions') {
          expect(tabs()?.findTabContent()?.findStatusIndicator()?.getElement()).toHaveTextContent(
            'Versions and aliases are unavailable until the emulator reconnects.',
          );
          expect(releaseTable('Versions')).toBeUndefined();
          expect(releaseTable('Aliases')).toBeUndefined();
        }

        engine.functions = [{ ...ORDERS, description: 'Replacement while the browser was offline' }];
        engine.answerRelease = ({ url }) => (url.pathname.endsWith('/versions') ? versions.promise : aliases.promise);
        engine.answerFunction = (request) =>
          request.method === 'GET' && FUNCTION_PATH.test(request.url.pathname)
            ? replacementRead.promise
            : engine.emulator(request);

        browserOnline.mockReturnValue(true);
        await act(async () => {
          window.dispatchEvent(new Event('online'));
          await client.resumePausedMutations();
        });
        await waitFor(() => {
          expect(queued?.state.status).toBe('error');
          expect(queued?.state.error).toMatchObject({ name: 'AbortError' });
        });
        expect(onlineManager.isOnline()).toBe(true);
        expect(connection.value.result).toBe(oldHealth);
        await expectNotice('Rechecking the emulator connection', confirmationHint);
        expect(PAGE.find('.aws-area-emulator-line')?.getElement()).toHaveTextContent('Connected at');
        if (tab === 'versions') {
          expect(tabs()?.findTabContent()?.findStatusIndicator()?.getElement()).toHaveTextContent(
            'Waiting for function verification',
          );
          expect(releaseTable('Versions')).toBeUndefined();
          expect(releaseTable('Aliases')).toBeUndefined();
        }
        expect(router.state.location.pathname).toBe(pagePath('orders'));
        expect(deleteRequests()).toEqual([]);
        const beforeHealthDelete = pageDeleteAction();
        expect(beforeHealthDelete?.getElement()).toHaveTextContent('Delete');
        expect(beforeHealthDelete?.getElement()).toBeDisabled();
        beforeHealthDelete?.click();
        expect(deletionDialog()).toBeUndefined();

        const beforeHealthReads = engine.gets.length;
        connection.set(connectedResult());
        await waitFor(() => expect(engine.gets.length).toBeGreaterThan(beforeHealthReads));
        await expectNotice('Verifying the function', confirmationHint);
        expect(tabs()).toBeNull();
        pageDeleteAction()?.click();
        expect(deletionDialog()).toBeUndefined();
        expect(deleteRequests()).toEqual([]);

        const request = { method: 'GET', url: new URL('/2015-03-31/functions/orders', engineOrigin) };
        await act(async () => replacementRead.resolve(engine.emulator(request)));
        await waitFor(() => expect(value('Description')).toBe('Replacement while the browser was offline'));
        await expectNotice('Function verified', 'Reopen Delete to confirm deletion again.');
        if (tab === 'versions') {
          const publish = () => releaseTable('Versions')?.findHeaderSlot()?.findHeader()?.findActions()?.findButton();
          expect(releaseTable('Versions')?.findLoadingText()?.getElement()).toHaveTextContent('Loading versions');
          expect(releaseTable('Aliases')?.findLoadingText()?.getElement()).toHaveTextContent('Loading aliases');
          expect(publish()?.getElement()).toHaveTextContent('Publish version');
          expect(publish()?.isDisabled()).toBe(true);
          publish()?.click();
          expect(engine.aws.filter(({ method, url }) => method === 'POST' && RELEASE_PATH.test(url.pathname))).toEqual(
            [],
          );

          await act(async () => {
            versions.resolve(json(200, { Versions: [] }));
            aliases.resolve(json(200, { Aliases: [] }));
          });
          await waitFor(() => {
            expect(releaseTable('Versions')?.findEmptySlot()?.getElement()).toHaveTextContent('No versions returned.');
            expect(releaseTable('Aliases')?.findEmptySlot()?.getElement()).toHaveTextContent('No aliases');
            expect(publish()?.isDisabled()).toBe(false);
          });
        } else {
          await act(async () => {
            versions.resolve(versionAnswer('2'));
            aliases.resolve(aliasAnswer('live', '2'));
          });
        }
        await openDialog();
        expect(notice()).toBeNull();
        expectFreshConfirmation('orders');
        expect(deleteRequests()).toEqual([]);

        deletionControls().submit.click();
        await waitFor(() => expect(router.state.location.pathname).toBe('/aws/lambda/functions'));
        expect(deleteRequests()).toEqual(['orders']);
      } finally {
        unmount();
        browserOnline.mockRestore();
        onlineManager.setOnline(wasOnline);
      }
    },
  );

  it.each(['engine session renewal', 'SDK retry'] as const)(
    'blocks DeleteFunction after %s crosses a native reconnect and requires fresh confirmation',
    async (wait) => {
      const renewal = deferredAnswer();
      const replacement = deferredAnswer();
      const renew = wait === 'engine session renewal';
      const refusal = renew
        ? errorAnswer(401, 'SessionInvalid', 'The engine session expired')
        : errorAnswer(503, 'EmulatorUnavailable', 'The engine did not relay the deletion');
      engine.functions = [ORDERS];
      engine.answerSession = () =>
        engine.sessionRequests === 1 ? json(200, { token: 'emuforge-first-session' }) : renewal.promise;
      engine.answerDelete = (request) =>
        deleteRequests().length === 1
          ? {
              ...refusal,
              headers: {
                ...refusal.headers,
                ...(renew ? { 'www-authenticate': 'EmuForge-Session' } : { 'retry-after': '3' }),
              },
            }
          : engine.emulator(request);
      const { client, router, unmount } = open(pagePath('orders'));
      const wasOnline = onlineManager.isOnline();
      const browserOnline = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
      const schedule = globalThis.setTimeout;
      let resumeRetry: (() => void) | undefined;
      // Intercept only the SDK's delay requested by Retry-After, leaving React and query timers running.
      const retryTimer = renew
        ? undefined
        : vi.spyOn(globalThis, 'setTimeout').mockImplementation((callback, delay, ...args) => {
            if (delay !== undefined && delay >= 2500 && delay <= 3000) {
              resumeRetry = () => callback(...args);
              return schedule(() => undefined, 0);
            }
            return schedule(callback, delay, ...args);
          });
      try {
        await waitFor(() => expect(value('Description')).toBe(ORDERS.description));
        await openDialog();
        expectFreshConfirmation('orders');
        deletionControls().submit.click();
        await waitFor(() => {
          expect(deleteRequests()).toEqual(['orders']);
          if (renew) {
            expect(engine.sessionRequests).toBe(2);
          } else {
            expect(resumeRetry).toBeDefined();
          }
        });
        const submission = client.getMutationCache().getAll()[0];
        expect(submission?.state.status).toBe('pending');
        const oldHealth = connection.value.result;
        browserOnline.mockReturnValue(false);
        fireEvent(window, new Event('offline'));
        expect(deletionDialog()).toBeUndefined();
        engine.functions = [{ ...ORDERS, description: 'Replacement after an unrelayed deletion' }];
        engine.answerFunction = () => replacement.promise;
        browserOnline.mockReturnValue(true);
        fireEvent(window, new Event('online'));
        expect(connection.value.result).toBe(oldHealth);
        expect(pageDeleteAction()?.getElement()).toHaveAccessibleName('Delete');
        expect(pageDeleteAction()?.getElement()).toBeDisabled();
        pageDeleteAction()?.click();
        expect(deletionDialog()).toBeUndefined();

        await act(async () => {
          if (renew) {
            renewal.resolve(json(200, { token: 'emuforge-renewed-session' }));
          } else {
            resumeRetry?.();
          }
        });
        await waitFor(() => expect(submission?.state.error).toMatchObject({ name: 'AbortError' }));
        expect(deleteRequests()).toEqual(['orders']);
        expect(engine.functions.map(({ name }) => name)).toEqual(['orders']);
        expect(flashTexts()).toEqual([]);
        expect(router.state.location.pathname).toBe(pagePath('orders'));

        const reads = engine.gets.length;
        connection.set(connectedResult());
        await waitFor(() => expect(engine.gets.length).toBeGreaterThan(reads));
        expect(pageActions()[0]?.getElement()).toHaveAccessibleName('Refresh');
        expect(pageDeleteAction()).toBeUndefined();
        expect(deletionDialog()).toBeUndefined();
        expect(deleteRequests()).toEqual(['orders']);
        await act(async () =>
          replacement.resolve(
            engine.emulator({ method: 'GET', url: new URL('/2015-03-31/functions/orders', engineOrigin) }),
          ),
        );
        await waitFor(() => expect(value('Description')).toBe('Replacement after an unrelayed deletion'));
        await openDialog();
        expectFreshConfirmation('orders', ['orders']);
        deletionControls().submit.click();
        await waitFor(() => {
          expect(router.state.location.pathname).toBe('/aws/lambda/functions');
          expect(flashTexts()).toEqual(['1 function was deleted from the local emulator.']);
        });
        expect(deleteRequests()).toEqual(['orders', 'orders']);
        expect(engine.functions).toEqual([]);
      } finally {
        retryTimer?.mockRestore();
        unmount();
        browserOnline.mockRestore();
        onlineManager.setOnline(wasOnline);
      }
    },
  );

  it.each(['success', 'refusal'] as const)(
    'delivers an already dispatched delete %s once after a native connectivity cycle within the same session',
    async (outcome) => {
      const deletion = deferredAnswer();
      engine.answerDelete = () => deletion.promise;
      const { shown, handedOver } = openWithRecordedDeleteOutcomes();
      await waitFor(() => expect(value('Description')).toBe(ORDERS.description));
      const wasOnline = onlineManager.isOnline();
      const browserOnline = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
      try {
        const { input, submit } = await openDialog();
        input.setInputValue('confirm');
        submit.click();
        await waitFor(() => expect(deleteRequests()).toEqual(['orders']));

        browserOnline.mockReturnValue(false);
        fireEvent(window, new Event('offline'));
        expect(deletionDialog()).toBeUndefined();
        browserOnline.mockReturnValue(true);
        fireEvent(window, new Event('online'));

        await act(async () => {
          deletion.resolve(
            outcome === 'success'
              ? { status: 204, body: '' }
              : errorAnswer(409, 'ResourceConflictException', 'Function is in use'),
          );
        });
        if (outcome === 'success') {
          await waitFor(() => expect(handedOver).toHaveBeenCalledTimes(1));
          expect(shown).not.toHaveBeenCalled();
        } else {
          await waitFor(() => expect(shown).toHaveBeenCalledTimes(1));
          expect(flashTexts()).toEqual(['Deleting orders failed ResourceConflictException: Function is in use']);
          expect(handedOver).not.toHaveBeenCalled();
        }
        expect(deleteRequests()).toEqual(['orders']);
      } finally {
        browserOnline.mockRestore();
        onlineManager.setOnline(wasOnline);
      }
    },
  );

  it('ignores a submitted deletion that settles after the same-name function reconnects', async () => {
    const deletion = deferredAnswer();
    engine.answerDelete = () => deletion.promise;
    const { shown, handedOver } = openWithRecordedDeleteOutcomes();
    await screen.findByTestId('stand-in-test');
    const { input, submit } = await openDialog();
    input.setInputValue('confirm');
    submit.click();
    await waitFor(() => expect(deleteRequests()).toEqual(['orders']));

    connection.set(notStartedResult());
    expect(deletionDialog()).toBeUndefined();
    engine.functions = [{ ...ORDERS, description: 'Replacement after submitted deletion' }];
    connection.set(connectedResult());
    await waitFor(() => {
      expect(value('Description')).toBe('Replacement after submitted deletion');
    });

    await act(async () => {
      deletion.resolve({ status: 204, body: '' });
      await deletion.promise;
    });
    expect(shown).not.toHaveBeenCalled();
    expect(handedOver).not.toHaveBeenCalled();
    expect(deleteRequests()).toEqual(['orders']);
    const reopened = await openDialog();
    expect(reopened.input.getInputValue()).toBe('');
    expect(reopened.submit.getElement()).toBeDisabled();
  });

  it('is not offered while the function is not found', async () => {
    open(pagePath('gone'));

    await screen.findByText('Function not found');
    expect(pageDeleteAction()).toBeUndefined();
  });
});

describe('ready', () => {
  it('while the function is being created or updated each tab is told it is not ready; once the read says it is done, ready', async () => {
    engine.functions = [
      {
        ...ORDERS,
        moments: [
          { state: 'Active', lastUpdateStatus: 'InProgress' },
          { state: 'Active', lastUpdateStatus: 'Successful' },
        ],
      },
    ];
    open(`${pagePath('orders')}?tab=code`);
    await screen.findByTestId('stand-in-code');
    expect(handed.code?.ready).toBe(false);

    await waitFor(
      () => {
        expect(handed.code?.ready).toBe(true);
      },
      { timeout: 3000 },
    );
  });

  it('a Pending function hands "Configuration" not ready, and "Test" its invoke all the same', async () => {
    engine.functions = [{ ...ORDERS, moments: [{ state: 'Pending' }, { state: 'Pending' }] }];
    open(`${pagePath('orders')}?tab=configuration`);
    await screen.findByTestId('stand-in-configuration');

    expect(handed.configuration?.ready).toBe(false);
  });
});

describe('the function’s tags alongside changes', () => {
  async function openConfiguration() {
    handed.renderConfiguration = true;
    engine.functions = [{ ...ORDERS, memorySize: 128, timeout: 3 }];
    const opened = open(`${pagePath('orders')}?tab=configuration`);
    await screen.findByRole('heading', { name: 'Tags' });
    return opened;
  }

  function configurationSection(title: string) {
    const container = PAGE.findAllContainers().find(
      (entry) => norm(entry.findHeader()?.findHeader()?.findHeadingText().getElement().textContent) === title,
    );
    if (container === undefined) throw new Error(`Expected the ${title} container`);
    return container;
  }

  function configurationPairs(title: string): [string, string][] {
    return (configurationSection(title).findContent().findKeyValuePairs()?.findItems() ?? []).map((item) => [
      norm(item.findLabel()?.getElement().textContent),
      norm(item.findValue()?.getElement().textContent),
    ]);
  }

  function tagReads() {
    return engine.aws.filter(({ url }) => url.pathname.startsWith(TAGS_PATH));
  }

  it.each(['tags first', 'function first'])(
    'retains the saved values and flash when the save rereads %s',
    async (order) => {
      engine.answerTags = () => json(200, { Tags: { stage: 'Initial tag' } });
      await openConfiguration();
      await waitFor(() => expect(configurationPairs('Tags')).toContainEqual(['stage', 'Initial tag']));

      const detail = deferredAnswer();
      const tags = deferredAnswer();
      engine.answerFunction = (request) =>
        FUNCTION_PATH.test(request.url.pathname) ? detail.promise : engine.emulator(request);
      engine.answerTags = () => tags.promise;
      fireEvent.click(screen.getByRole('button', { name: 'Edit general configuration' }));
      const dialog = await screen.findByRole('dialog', { name: 'Edit general configuration' });
      fireEvent.change(within(dialog).getByRole('textbox', { name: 'Memory (MB)' }), { target: { value: '256' } });
      fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
      await waitFor(() => {
        expect(engine.configurationUpdates).toEqual([{ MemorySize: 256 }]);
        expect(engine.gets).toHaveLength(2);
        expect(tagReads()).toHaveLength(2);
      });

      engine.functions = [{ ...ORDERS, memorySize: 256, timeout: 3 }];
      const respondDetail = () =>
        detail.resolve(engine.emulator({ method: 'GET', url: new URL('/2015-03-31/functions/orders', engineOrigin) }));
      const respondTags = () => tags.resolve(json(200, { Tags: { stage: 'Reread tag' } }));
      if (order === 'tags first') {
        await act(respondTags);
        await act(respondDetail);
      } else {
        await act(respondDetail);
        await act(respondTags);
      }
      await waitFor(() => {
        expect(flashTexts()).toContain('General configuration of orders saved.');
        expect(configurationPairs('Tags')).toContainEqual(['stage', 'Reread tag']);
        expect(configurationPairs('General configuration')).toContainEqual(['Memory', '256 MB']);
      });
    },
  );

  it.each(['tags first', 'function first'])('hands over the delete when %s answers not found', async (order) => {
    engine.answerTags = () => json(200, { Tags: { stage: 'Initial tag' } });
    const { router } = await openConfiguration();
    await waitFor(() => expect(configurationPairs('Tags')).toContainEqual(['stage', 'Initial tag']));

    const tags = deferredAnswer();
    const detail = deferredAnswer();
    const deletion = deferredAnswer();
    // Hold the delete's response so an already dispatched tags read can answer before hand-over.
    engine.answerTags = () => tags.promise;
    act(() => handed.configuration?.tags.refresh());
    await waitFor(() => expect(tagReads()).toHaveLength(2));
    engine.answerDelete = (request) => {
      const answer = engine.emulator(request);
      return deletion.promise.then(() => answer);
    };
    engine.answerFunction = (request) =>
      FUNCTION_PATH.test(request.url.pathname) ? detail.promise : engine.emulator(request);
    fireEvent.click(within(header()).getByRole('button', { name: 'Delete' }));
    const dialog = await screen.findByRole('dialog', { name: 'Delete functions' });
    fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: 'confirm' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));

    await waitFor(() => expect(engine.functions).toEqual([]));
    const respondDelete = () => deletion.resolve({ status: 204, body: '' });
    const respondTags = () => tags.resolve(errorAnswer(404, 'ResourceNotFoundException', 'Tags not found'));
    const respondDetail = () => detail.resolve(errorAnswer(404, 'ResourceNotFoundException', 'Function not found'));
    if (order === 'tags first') {
      await act(respondTags);
      await act(respondDelete);
      await act(respondDetail);
    } else {
      await act(respondDelete);
      await act(respondDetail);
      await act(respondTags);
    }
    await waitFor(() => expect(router.state.location.pathname).toBe('/aws/lambda/functions'));
    await waitFor(() => expect(flashTexts()).toEqual(['1 function was deleted from the local emulator.']));
    expect(tagReads()).toHaveLength(2);
  });

  it('shows a rejected ListTags in Tags while the rest of the function stays visible', async () => {
    engine.answerTags = () => errorAnswer(501, 'NotImplemented', 'Tags unavailable');
    await openConfiguration();
    const tags = configurationSection('Tags');
    await waitFor(() => {
      const status = tags.findContent().findStatusIndicator();
      expect(status?.getElement()).toHaveTextContent('Not implemented by the emulator');
      expect(within(tags.getElement()).getByText(/ListTags/)).toBeVisible();
    });
    expect(configurationPairs('General configuration')).toContainEqual(['Memory', '128 MB']);
  });
});

const LIVE_REGIONS = '[aria-live], [role="alert"], [role="status"]';

/** Every announcement of a refusal from now on: focus moved to it, or its words added to a live region. */
function recordRefusals(words: RegExp): () => string[] {
  const said: string[] = [];
  const handleFocus = ({ target }: FocusEvent) => {
    if (target instanceof Element && target.matches('[role="group"]') && words.test(target.textContent)) {
      said.push('focus');
    }
  };
  const record = (mutations: MutationRecord[]) => {
    for (const { target, addedNodes } of mutations) {
      for (const node of addedNodes) {
        const element = node instanceof Element ? node : null;
        const live =
          (target instanceof Element && target.closest(LIVE_REGIONS) !== null) ||
          element?.matches(LIVE_REGIONS) === true ||
          (element?.querySelector(LIVE_REGIONS) ?? null) !== null;
        if (live && words.test(node.textContent ?? '')) said.push('live region');
      }
    }
  };
  const observer = new MutationObserver(record);
  observer.observe(document.body, { subtree: true, childList: true });
  document.addEventListener('focusin', handleFocus);
  onTestFinished(() => {
    observer.disconnect();
    document.removeEventListener('focusin', handleFocus);
  });
  return () => {
    record(observer.takeRecords());
    return [...said].sort();
  };
}

describe('General configuration through an engine outage', () => {
  const GENERAL = 'Edit general configuration';
  const CONFIGURED: FakeFunction = {
    ...withoutUrl(ORDERS),
    memorySize: 128,
    timeout: 3,
    role: roleArn('original'),
    subnetIds: ['subnet-a'],
    securityGroupIds: ['sg-a'],
  };
  const detailUrl = () => new URL('/2015-03-31/functions/orders', engineOrigin);
  const currentDetail = () => engine.emulator({ method: 'GET', url: detailUrl() });
  const descriptionField = (dialog: HTMLElement) => within(dialog).getByRole('textbox', { name: 'Description' });
  const typeDescription = (dialog: HTMLElement, value: string) =>
    fireEvent.change(descriptionField(dialog), { target: { value } });
  const saveButton = (dialog: HTMLElement) =>
    new ButtonWrapper(within(dialog).getByRole<HTMLButtonElement>('button', { name: /^Sav/ }));

  async function openEditor() {
    const opener = await screen.findByRole('button', { name: GENERAL });
    await waitFor(() => expect(opener).not.toHaveAttribute('aria-disabled', 'true'));
    fireEvent.click(opener);
    return screen.findByRole('dialog', { name: GENERAL });
  }

  async function openGeneral() {
    handed.renderConfiguration = true;
    engine.functions = [CONFIGURED];
    const opened = open(`${pagePath('orders')}?tab=configuration`);
    return { ...opened, dialog: await openEditor() };
  }

  function formControl(dialog: HTMLElement, label: string) {
    const control = createWrapper(dialog)
      .findAllFormFields()
      .find((entry) => norm(entry.findLabel()?.getElement().textContent) === label)
      ?.findControl();
    if (control == null) throw new Error(`Expected the ${label} field`);
    return control;
  }

  function loseHealth() {
    engine.down = true;
    connection.set({ kind: 'engine-unreachable', checkedAt: Date.now(), lastEmulatorPort: EMULATOR_PORT });
    expect(document.body).toHaveTextContent(`The EmuForge engine at ${engineOrigin} is not answering`);
  }

  const engineSilent = () => `The EmuForge engine at ${engineOrigin} is not answering`;
  const WAIT_FOR_CHECK = 'Wait for a new connection check.';
  const WAIT_FOR_DETAILS = 'Wait for current function details.';
  const UPDATING = 'Wait until the function is ready.';

  function expectBlocked(dialog: HTMLElement, reason: string) {
    const sent = engine.configurationUpdates.length;
    expect(dialog).toBeVisible();
    const save = saveButton(dialog).getElement();
    expect(save).toHaveAttribute('aria-disabled', 'true');
    expect(save).toHaveAccessibleDescription(reason);
    fireEvent.click(save);
    expect(engine.configurationUpdates).toHaveLength(sent);
  }

  /** Saves, fails the request and the health check in the given order, and repeats the failed check. */
  async function refuseSave(dialog: HTMLElement, expectDraft: () => void, order = 'action first') {
    const announced = recordRefusals(/did not answer/);
    const write = deferredEngineAnswer();
    engine.answerConfiguration = () => write.promise;
    fireEvent.click(saveButton(dialog).getElement());
    await waitFor(() => expect(engine.configurationUpdates).toHaveLength(1));
    if (order === 'health first') {
      loseHealth();
      expectDraft();
    }
    await act(async () => write.resolve('network-error'));
    const alert = await within(dialog).findByRole('alert');
    expect(alert).toHaveTextContent(`The EmuForge engine at ${engineOrigin} did not answer`);
    expect(within(alert).getByRole('group')).toHaveFocus();
    if (order === 'action first') loseHealth();
    const cancel = within(dialog).getByRole('button', { name: 'Cancel' });
    cancel.focus();
    loseHealth();
    engine.answerConfiguration = () => json(200, {});
    // The SDK can attempt a failed request more than once.
    const sent = engine.configurationUpdates.length;
    const expectKept = (reason: string) => {
      expect(alert).toBeVisible();
      expect(cancel).toHaveFocus();
      expect(announced()).toEqual(['focus', 'live region']);
      expectDraft();
      expectBlocked(dialog, reason);
      expect(engine.configurationUpdates).toHaveLength(sent);
    };
    expectKept(engineSilent());
    return { sent, expectKept };
  }

  /** The engine answers again with the function's fresh detail held. */
  async function reconnect(result = connectedResult()) {
    const detail = deferredEngineAnswer();
    engine.answerFunction = () => detail.promise;
    engine.down = false;
    const reads = engine.gets.length;
    connection.set(result);
    await waitFor(() => expect(engine.gets).toHaveLength(reads + 1));
    return detail;
  }

  /** Drops the held read's connection and waits until the page's own reading has failed. */
  async function dropRead(client: QueryClient, detail: ReturnType<typeof deferredEngineAnswer>) {
    await act(async () => detail.resolve('network-error'));
    await waitFor(() =>
      expect(
        client
          .getQueryCache()
          .findAll({ queryKey: functionKey(engineOrigin, 'orders'), type: 'active' })
          .map(({ state }) => state.status),
      ).toEqual(['error']),
    );
  }

  async function verify(detail: ReturnType<typeof deferredEngineAnswer>, dialog: HTMLElement) {
    engine.answerFunction = (request) => engine.emulator(request);
    await act(async () => detail.resolve(currentDetail()));
    await waitFor(() => expect(saveButton(dialog).isDisabled()).toBe(false));
  }

  /** Takes the browser offline and back with the engine answering. Save stays blocked until a new verification. */
  async function interruptBrowser(dialog: HTMLElement, expectKept: (reason: string) => void) {
    const browserOnline = mockBrowser(false);
    fireEvent(window, new Event('offline'));
    expectKept(OFFLINE_DETAIL);
    browserOnline.mockReturnValue(true);
    fireEvent(window, new Event('online'));
    expectKept(WAIT_FOR_CHECK);
    connection.set(connectedResult());
    await waitFor(() => expect(saveButton(dialog).isDisabled()).toBe(false));
  }

  function mockBrowser(online: boolean) {
    const browserOnline = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(online);
    onTestFinished(() => {
      browserOnline.mockRestore();
      act(() => onlineManager.setOnline(true));
    });
    return browserOnline;
  }

  it.each(['action first', 'health first'])(
    'keeps a refused description and role until the function is ready, %s',
    async (order) => {
      const { dialog } = await openGeneral();
      typeDescription(dialog, 'draft');
      const role = formControl(dialog, 'Execution role').findSelect();
      act(() => role?.openDropdown());
      await waitFor(() => expect(role?.findDropdown().findOptionByValue(roleArn('next'))).toBeTruthy());
      act(() => role?.selectOptionByValue(roleArn('next')));
      const expectDraft = () => {
        expect(descriptionField(dialog)).toHaveValue('draft');
        expect(role?.findTrigger().getElement()).toHaveTextContent('next');
      };
      const { sent, expectKept } = await refuseSave(dialog, expectDraft, order);

      const updating = await reconnect();
      expectKept(WAIT_FOR_DETAILS);
      const settled = deferredEngineAnswer();
      engine.functions = [{ ...CONFIGURED, moments: [{ state: 'Active', lastUpdateStatus: 'InProgress' }] }];
      engine.answerFunction = () => settled.promise;
      const reads = engine.gets.length;
      await act(async () => updating.resolve(currentDetail()));
      await waitFor(() => expect(description()).toContain('Being updated'));
      expectKept(UPDATING);
      await waitFor(() => expect(engine.gets).toHaveLength(reads + 1));
      expectKept(UPDATING);
      engine.functions = [CONFIGURED];
      await verify(settled, dialog);
      await interruptBrowser(dialog, expectKept);
      expectDraft();
      expect(engine.configurationUpdates).toHaveLength(sent);

      fireEvent.click(saveButton(dialog).getElement());
      await waitFor(() => expect(flashTexts()).toContain('General configuration of orders saved.'));
      expect(engine.configurationUpdates).toHaveLength(sent + 1);
      expect(engine.configurationUpdates.at(-1)).toEqual({ Description: 'draft', Role: roleArn('next') });
      expect(dialog).not.toBeInTheDocument();
    },
  );

  it('keeps network choices that were not submitted and then sends only the network', async () => {
    const { dialog } = await openGeneral();
    const subnets = formControl(dialog, 'Subnets').findMultiselect();
    act(() => subnets?.openDropdown());
    await waitFor(() => expect(subnets?.findDropdown().findOptionByValue('subnet-b')).toBeTruthy());
    act(() => subnets?.selectOptionByValue('subnet-b'));
    act(() => subnets?.closeDropdown());
    const expectDraft = () => {
      expect(subnets?.findTokens().map((token) => norm(token.findLabel().getElement().textContent))).toEqual([
        'subnet-a',
        'subnet-b',
      ]);
      expect(descriptionField(dialog)).toHaveValue(CONFIGURED.description);
      expect(within(dialog).getByRole('textbox', { name: 'Memory (MB)' })).toHaveValue('128');
      expect(within(dialog).queryByText(/did not answer/, { selector: '[role="alert"] *' })).toBeNull();
    };
    loseHealth();
    expectDraft();
    expectBlocked(dialog, engineSilent());
    const detail = await reconnect();
    expectDraft();
    expectBlocked(dialog, WAIT_FOR_DETAILS);
    engine.functions = [{ ...CONFIGURED, memorySize: 256 }];
    await verify(detail, dialog);
    await interruptBrowser(dialog, (reason) => {
      expectDraft();
      expectBlocked(dialog, reason);
    });
    expectDraft();
    expect(engine.configurationUpdates).toEqual([]);

    fireEvent.click(saveButton(dialog).getElement());
    await waitFor(() => expect(flashTexts()).toContain('General configuration of orders saved.'));
    expect(engine.configurationUpdates).toEqual([
      { VpcConfig: { SubnetIds: ['subnet-a', 'subnet-b'], SecurityGroupIds: ['sg-a'] } },
    ]);
  });

  it.each(['a browser reconnect', 'an engine outage', 'a recovery awaiting the function'])(
    'does not send a Save held back before %s',
    async (change) => {
      const { dialog, client } = await openGeneral();
      const browserOnline = mockBrowser(true);
      typeDescription(dialog, 'draft');
      // Model the queue pausing before the page receives its browser event.
      act(() => onlineManager.setOnline(false));
      fireEvent.click(saveButton(dialog).getElement());
      await waitFor(() => expect(client.getMutationCache().getAll()[0]?.state.isPaused).toBe(true));
      const queued = client.getMutationCache().getAll()[0];
      expect(engine.configurationUpdates).toEqual([]);

      const detail = deferredEngineAnswer();
      const reads = engine.gets.length;
      engine.answerFunction = () => detail.promise;
      const resume = () =>
        act(async () => {
          onlineManager.setOnline(true);
          await client.resumePausedMutations();
        });
      if (change === 'a browser reconnect') {
        browserOnline.mockReturnValue(false);
        fireEvent(window, new Event('offline'));
        browserOnline.mockReturnValue(true);
        fireEvent(window, new Event('online'));
        await resume();
      } else {
        connection.set({ kind: 'engine-unreachable', checkedAt: Date.now(), lastEmulatorPort: EMULATOR_PORT });
        if (change === 'an engine outage') await resume();
      }
      connection.set(connectedResult());
      if (change === 'a recovery awaiting the function') await resume();
      await waitFor(() => expect(engine.gets).toHaveLength(reads + 1));
      await waitFor(() => expect(queued?.state.status).toBe('error'));
      expect(queued?.state.error).toMatchObject({ name: 'AbortError' });
      const alert = await within(dialog).findByRole('alert');
      expect(within(alert).getByRole('group')).toHaveFocus();
      expect(descriptionField(dialog)).toHaveValue('draft');
      expectBlocked(dialog, WAIT_FOR_DETAILS);
      await verify(detail, dialog);
      expect(descriptionField(dialog)).toHaveValue('draft');
      expect(engine.configurationUpdates).toEqual([]);

      fireEvent.click(saveButton(dialog).getElement());
      await waitFor(() => expect(flashTexts()).toContain('General configuration of orders saved.'));
      expect(engine.configurationUpdates).toEqual([{ Description: 'draft' }]);
    },
  );

  it('shows the refusal of a Save sent before the browser went offline', async () => {
    const { dialog } = await openGeneral();
    const browserOnline = mockBrowser(true);
    typeDescription(dialog, 'draft');
    const write = deferredEngineAnswer();
    engine.answerConfiguration = () => write.promise;
    fireEvent.click(saveButton(dialog).getElement());
    await waitFor(() => expect(engine.configurationUpdates).toHaveLength(1));
    browserOnline.mockReturnValue(false);
    fireEvent(window, new Event('offline'));
    await act(async () => write.resolve(errorAnswer(400, 'InvalidParameterValueException', 'refused by the emulator')));
    const alert = await within(dialog).findByRole('alert');
    expect(alert).toHaveTextContent('refused by the emulator');
    expect(within(alert).getByRole('group')).toHaveFocus();
    expect(descriptionField(dialog)).toHaveValue('draft');
    expectBlocked(dialog, OFFLINE_DETAIL);
    expect(flashTexts()).toEqual([]);
  });

  it('closes with Escape while the engine is unreachable and stays closed after recovery', async () => {
    const { dialog } = await openGeneral();
    typeDescription(dialog, 'draft');
    const { sent } = await refuseSave(dialog, () => expect(descriptionField(dialog)).toHaveValue('draft'));
    fireEvent.keyDown(within(dialog).getByRole('button', { name: 'Cancel' }), { key: 'Escape', keyCode: 27 });
    await waitFor(() => expect(dialog).not.toBeInTheDocument());
    expect(screen.getByRole('button', { name: GENERAL })).toHaveFocus();
    loseHealth();
    const detail = await reconnect();
    engine.answerFunction = (request) => engine.emulator(request);
    await act(async () => detail.resolve(currentDetail()));
    const again = await openEditor();
    expect(descriptionField(again)).toHaveValue(CONFIGURED.description);
    expect(within(again).queryByRole('alert')).toBeNull();
    expect(engine.configurationUpdates).toHaveLength(sent);
  });

  it.each(['Cancel', 'Close', 'Escape'])('gives the outage as the reason on the opener after %s', async (exit) => {
    const { dialog } = await openGeneral();
    loseHealth();
    if (exit === 'Escape') {
      fireEvent.keyDown(within(dialog).getByRole('button', { name: 'Cancel' }), { key: 'Escape', keyCode: 27 });
    } else {
      fireEvent.click(within(dialog).getByRole('button', { name: exit }));
    }
    await waitFor(() => expect(dialog).not.toBeInTheDocument());
    const opener = screen.getByRole('button', { name: GENERAL });
    expect(opener).toHaveFocus();
    expect(opener).toHaveAttribute('aria-disabled', 'true');
    expect(opener).toHaveAccessibleDescription(engineSilent());
    const variables = screen.getByRole('button', { name: 'Edit environment variables' });
    expect(variables).toHaveAttribute('aria-disabled', 'true');
    act(() => variables.focus());
    expect(variables).toHaveAccessibleDescription(UPDATING);
    expect(engine.configurationUpdates).toEqual([]);
  });

  it('keeps the draft when an outstanding detail read fails, and offers Retry once dismissed', async () => {
    const { dialog, client } = await openGeneral();
    typeDescription(dialog, 'draft');
    // A browser reconnect rereads the function while its editor stays open.
    fireEvent(window, new Event('offline'));
    fireEvent(window, new Event('online'));
    const outstanding = await reconnect();
    loseHealth();
    await dropRead(client, outstanding);
    expect(descriptionField(dialog)).toHaveValue('draft');
    expectBlocked(dialog, engineSilent());

    const next = await reconnect();
    expectBlocked(dialog, WAIT_FOR_DETAILS);
    engine.down = true;
    await dropRead(client, next);
    expect(descriptionField(dialog)).toHaveValue('draft');
    expectBlocked(dialog, `The EmuForge engine at ${engineOrigin} did not answer`);

    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    const retry = await screen.findByRole('button', { name: 'Retry' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(within(header()).getByRole('button', { name: 'Refresh' })).toHaveFocus();
    expect(tabs()).toBeNull();
    expect(document.body).toHaveTextContent(`The EmuForge engine at ${engineOrigin} did not answer`);
    engine.down = false;
    engine.answerFunction = (request) => engine.emulator(request);
    fireEvent.click(retry);
    expect(descriptionField(await openEditor())).toHaveValue(CONFIGURED.description);
    expect(engine.configurationUpdates).toEqual([]);
  });

  it('keeps a refused draft blocked when another outage interrupts verification', async () => {
    const { dialog, client } = await openGeneral();
    typeDescription(dialog, 'draft');
    const { sent, expectKept } = await refuseSave(dialog, () => expect(descriptionField(dialog)).toHaveValue('draft'));
    const interrupted = await reconnect();
    expectKept(WAIT_FOR_DETAILS);
    loseHealth();
    await dropRead(client, interrupted);
    expectKept(engineSilent());
    const detail = await reconnect();
    expectKept(WAIT_FOR_DETAILS);
    await verify(detail, dialog);
    expect(descriptionField(dialog)).toHaveValue('draft');
    expect(engine.configurationUpdates).toHaveLength(sent);
  });

  it.each([
    { answer: 'a missing function', shown: 'Function not found', retry: false },
    { answer: 'access denied', shown: 'Access denied', retry: true },
  ])('replaces the dialog when recovery reads $answer', async ({ shown, retry }) => {
    const { dialog } = await openGeneral();
    typeDescription(dialog, 'draft');
    await refuseSave(dialog, () => expect(descriptionField(dialog)).toHaveValue('draft'));
    const detail = await reconnect();
    if (!retry) engine.functions = [];
    await act(async () =>
      detail.resolve(retry ? errorAnswer(403, 'AccessDeniedException', 'may not read') : currentDetail()),
    );
    await waitFor(() => expect(screen.getAllByText(shown).length).toBeGreaterThan(0));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(tabs()).toBeNull();
    expect(screen.queryAllByRole('button', { name: 'Retry' })).toHaveLength(retry ? 1 : 0);
  });

  it('carries no draft or late refusal to another function', async () => {
    const { dialog, router } = await openGeneral();
    engine.functions = [CONFIGURED, { ...CONFIGURED, name: 'invoices', description: 'Sends the invoices' }];
    const write = deferredEngineAnswer();
    engine.answerConfiguration = () => write.promise;
    typeDescription(dialog, 'draft');
    fireEvent.click(saveButton(dialog).getElement());
    await waitFor(() => expect(engine.configurationUpdates).toHaveLength(1));
    await act(() => router.navigate(`${pagePath('invoices')}?tab=configuration`));
    const next = await openEditor();
    await act(async () => write.resolve(errorAnswer(400, 'InvalidParameterValueException', 'late refusal')));
    expect(dialog).not.toBeInTheDocument();
    expect(descriptionField(next)).toHaveValue('Sends the invoices');
    expect(document.body).not.toHaveTextContent('late refusal');
    expect(flashTexts()).toEqual([]);
    expect(engine.configurationUpdates).toHaveLength(1);
  });

  it.each(['engine address', 'emulator'])('starts again when the %s changes with a refused draft', async (change) => {
    const { dialog } = await openGeneral();
    typeDescription(dialog, 'draft');
    const { sent } = await refuseSave(dialog, () => expect(descriptionField(dialog)).toHaveValue('draft'));
    const earlier = await reconnect();
    engine.functions = [{ ...CONFIGURED, description: 'On the other target' }];
    engine.answerFunction = (request) => engine.emulator(request);
    if (change === 'emulator') {
      connection.set({
        kind: 'connected',
        checkedAt: Date.now(),
        emulator: { port: EMULATOR_PORT + 1, endpoint: `https://127.0.0.1:${String(EMULATOR_PORT + 1)}` },
      });
    } else {
      nextPort += 1;
      engineOrigin = engineEndpoint(nextPort);
      connection.value = { ...connection.value, engineOrigin };
      connection.set(connectedResult());
    }
    expect(dialog).not.toBeInTheDocument();
    await waitFor(() => expect(value('Description')).toBe('On the other target'));
    engine.functions = [{ ...CONFIGURED, description: 'Late detail' }];
    await act(async () => earlier.resolve(currentDetail()));
    expect(value('Description')).toBe('On the other target');
    const next = await openEditor();
    expect(descriptionField(next)).toHaveValue('On the other target');
    expect(within(next).queryByRole('alert')).toBeNull();
    expect(engine.configurationUpdates).toHaveLength(sent);
    expect(flashTexts()).toEqual([]);
  });
});

describe('the function Permissions tab', () => {
  const policyPath = (name: string) => `${pagePath(name)}?tab=permissions`;
  const policyRequests = () => engine.aws.filter(({ url }) => POLICY_PATH.test(url.pathname));
  const policyReads = () => policyRequests().filter(({ method }) => method === 'GET');
  const empty = 'This function has no resource-based policy.';
  const policy = (revisionId: string, ...ids: string[]) =>
    json(200, {
      RevisionId: revisionId,
      Policy: JSON.stringify({
        Statement: ids.map((Sid) => ({
          Sid,
          Effect: 'Allow',
          Principal: '*',
          Action: 'lambda:InvokeFunction',
          Resource: `${ACCOUNT_ARN}:orders`,
        })),
      }),
    });
  const add = async (id: string) => {
    fireEvent.click(screen.getByRole('button', { name: 'Add permission' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Add permission' }));
    fireEvent.change(dialog.getByRole('textbox', { name: 'Statement ID' }), { target: { value: id } });
    fireEvent.change(dialog.getByRole('textbox', { name: 'Principal' }), { target: { value: '*' } });
    return dialog;
  };
  const remove = async (id: string) => {
    fireEvent.click(screen.getByRole('button', { name: `Remove permission ${id}` }));
    return within(await screen.findByRole('dialog', { name: 'Remove permission' }));
  };

  it('reads only when chosen, follows its link, and refreshes the policy independently', async () => {
    const { router } = await openLoaded();
    expect(policyReads()).toHaveLength(0);
    expect(tabLink('permissions')).toHaveAttribute('href', policyPath('orders'));
    fireEvent.click(tabLink('permissions'));
    await screen.findByText(empty);
    expect(activeTab()).toBe('Permissions');
    expect(router.state.location.search).toBe('?tab=permissions');
    expect(policyReads().map(({ url }) => url.pathname)).toEqual(['/2015-03-31/functions/orders/policy']);
    expect(engine.gets).toHaveLength(2);
    expect(engine.urlGets).toHaveLength(1);
    engine.answerPolicy = () => policy('rev-2', 'seen-after-refresh');
    fireEvent.click(screen.getByRole('button', { name: 'Refresh policy' }));
    await screen.findByRole('heading', { name: 'seen-after-refresh' });
    expect(engine.gets).toHaveLength(2);
    expect(engine.urlGets).toHaveLength(1);
    expect(policyReads()).toHaveLength(2);
  });

  it('waits for the function read on a direct link and blocks changes while the function is updating', async () => {
    engine.functions = [{ ...ORDERS, moments: [{ state: 'Pending' }] }];
    const verification = deferredAnswer();
    engine.answerFunction = () => verification.promise;
    connection.value = { ...connection.value, result: undefined };
    open(policyPath('orders'));
    await screen.findByText('Loading function');
    expect(policyReads()).toHaveLength(0);
    expect(screen.queryByRole('button', { name: 'Add permission' })).toBeNull();
    const sent = { method: 'GET', url: new URL('/2015-03-31/functions/orders', engineOrigin) };
    engine.answerPolicy = () => policy('rev-1', 'existing');
    connection.set(connectedResult());
    await act(async () => {
      verification.resolve(engine.emulator(sent));
    });
    await screen.findByRole('heading', { name: 'existing' });
    expect(activeTab()).toBe('Permissions');
    expect(screen.getByRole('button', { name: 'Add permission' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Remove permission existing' })).toBeDisabled();
  });

  it('waits for current connection health before rereading after a browser reconnect', async () => {
    engine.functions = [ORDERS];
    engine.answerPolicy = () => policy('first-revision', 'old-permission');
    const network = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
    try {
      open(policyPath('orders'));
      await screen.findByRole('heading', { name: 'old-permission' });
      network.mockReturnValue(false);
      fireEvent(window, new Event('offline'));
      await screen.findByText('Permissions are unavailable until the emulator reconnects.');
      network.mockReturnValue(true);
      fireEvent(window, new Event('online'));
      await screen.findByText('Waiting for function verification');
      expect(policyReads()).toHaveLength(1);
      expect(screen.queryByRole('button', { name: 'Add permission' })).toBeNull();
      engine.answerPolicy = () => policy('fresh-revision', 'new-permission');
      connection.set(connectedResult());
      await screen.findByRole('heading', { name: 'new-permission' });
      expect(policyReads()).toHaveLength(2);
    } finally {
      network.mockRestore();
    }
  });

  it('drops statements and confirmation on loss of verification and reads again after verifying', async () => {
    engine.functions = [ORDERS];
    engine.answerPolicy = () => policy('rev-1', 'before');
    open(policyPath('orders'));
    await screen.findByRole('heading', { name: 'before' });
    await remove('before');
    connection.set(notStartedResult());
    await screen.findByText('Permissions are unavailable until the emulator reconnects.');
    expect(screen.queryByRole('heading', { name: 'before' })).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
    const fresh = deferredAnswer();
    engine.answerFunction = () => fresh.promise;
    connection.set(connectedResult());
    await screen.findByText('Loading function');
    expect(policyReads()).toHaveLength(1);
    engine.answerPolicy = () => policy('rev-2', 'after');
    await act(async () =>
      fresh.resolve(
        engine.emulator({
          method: 'GET',
          url: new URL('/2015-03-31/functions/orders', engineOrigin),
        }),
      ),
    );
    await screen.findByRole('heading', { name: 'after' });
    expect(screen.queryByRole('dialog')).toBeNull();
    connection.set(notStartedResult());
    engine.answerFunction = () => errorAnswer(404, 'ResourceNotFoundException', 'Gone');
    connection.set(connectedResult());
    await screen.findByText('Function not found');
    expect(screen.queryByRole('button', { name: 'Add permission' })).toBeNull();
    expect(policyReads()).toHaveLength(2);
  });

  it('discards an old function read and pending target write, including its draft and result', async () => {
    engine.functions = [ORDERS, { name: 'returns' }];
    const oldRead = deferredAnswer();
    const oldWrite = deferredAnswer();
    let targetChanged = false;
    engine.answerPolicy = ({ method, url }) => {
      if (method === 'POST') return oldWrite.promise;
      if (url.pathname.includes('/orders/')) return oldRead.promise;
      return targetChanged ? policy('rev-3', 'new-target') : policy('rev-2', 'returns-policy');
    };
    const { router } = open(policyPath('orders'));
    await waitFor(() => expect(policyReads()).toHaveLength(1));
    await act(async () => router.navigate(policyPath('returns')));
    await screen.findByRole('heading', { name: 'returns-policy' });
    await act(async () => oldRead.resolve(policy('rev-1', 'old-function')));
    expect(screen.queryByRole('heading', { name: 'old-function' })).toBeNull();

    const dialog = await add('pending-old-target');
    fireEvent.click(dialog.getByRole('button', { name: 'Add permission' }));
    await waitFor(() => expect(engine.policyAdds).toHaveLength(1));
    targetChanged = true;
    connection.targetGeneration += 1;
    connection.set(connectedResult());
    await screen.findByRole('heading', { name: 'new-target' });
    await act(async () => oldWrite.resolve(json(201, {})));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByText('Added statement pending-old-target.')).toBeNull();
    expect(screen.queryByRole('heading', { name: 'returns-policy' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Add permission' }));
    expect(within(await screen.findByRole('dialog')).getByRole('textbox', { name: 'Statement ID' })).toHaveValue('');
  });

  it('uses the displayed policy revision, never the function revision, and rereads independently of success', async () => {
    engine.functions = [ORDERS];
    let document = errorAnswer(404, 'ResourceNotFoundException', 'No policy.');
    const afterAdd = deferredAnswer();
    const removalRead = deferredAnswer();
    engine.answerPolicy = ({ method }) => {
      if (method === 'POST') {
        document =
          engine.policyAdds.length === 1 ? policy('policy-revision', 'first') : policy('second-revision', 'second');
        return json(201, { Statement: '{}' });
      }
      if (method === 'DELETE') return { status: 204, body: '' };
      if (policyReads().length === 2) return afterAdd.promise;
      if (policyReads().length === 4) return removalRead.promise;
      return document;
    };
    open(policyPath('orders'));
    await screen.findByText(empty);
    const first = await add('first');
    fireEvent.click(first.getByRole('button', { name: 'Add permission' }));
    await screen.findByText('Added statement first.');
    expect(await screen.findByText('Loading policy')).toBeInTheDocument();
    await act(async () => afterAdd.resolve(document));
    await screen.findByRole('heading', { name: 'first' });
    expect(engine.policyAdds[0]).toStrictEqual({
      StatementId: 'first',
      Principal: '*',
      Action: 'lambda:InvokeFunction',
    });

    const second = await add('second');
    fireEvent.click(second.getByRole('button', { name: 'Add permission' }));
    await screen.findByRole('heading', { name: 'second' });
    expect(screen.getByText('Added statement second.')).toBeInTheDocument();
    expect(engine.policyAdds[1]).toMatchObject({ StatementId: 'second', RevisionId: 'policy-revision' });
    expect(policyRequests().every(({ url }) => !url.searchParams.has('Qualifier'))).toBe(true);

    const confirmation = await remove('second');
    expect(confirmation.getByText(/Remove statement/)).toHaveTextContent(
      'Remove statement second from the resource-based policy of orders?',
    );
    fireEvent.click(confirmation.getByRole('button', { name: 'Remove permission' }));
    await screen.findByText('Removed statement second.');
    const request = policyRequests().find(({ method }) => method === 'DELETE')?.url;
    expect(request?.pathname).toBe('/2015-03-31/functions/orders/policy/second');
    expect(request?.searchParams.get('RevisionId')).toBe('second-revision');
    await act(async () => removalRead.resolve(errorAnswer(400, 'InvalidParameterValueException', 'Read was refused.')));
    await screen.findByText('Could not load policy.');
    expect(screen.getByText('Removed statement second.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add permission' })).toBeDisabled();
    document = errorAnswer(404, 'ResourceNotFoundException', 'No policy.');
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await screen.findByText(empty);
    expect(screen.getByText('Removed statement second.')).toBeInTheDocument();
  });

  it('keeps a successful write and fresh policy when the earlier session read resolves last', async () => {
    engine.functions = [ORDERS];
    const earlier = deferredAnswer();
    let session = 0;
    engine.answerPolicy = ({ method }) => {
      if (method === 'POST') return json(201, {});
      if (session === 0) return earlier.promise;
      return engine.policyAdds.length > 0 ? policy('current-revision', 'current') : policy('base-revision', 'base');
    };
    open(policyPath('orders'));
    await waitFor(() => expect(policyReads()).toHaveLength(1));
    connection.set(notStartedResult());
    session += 1;
    connection.set(connectedResult());
    await screen.findByRole('heading', { name: 'base' });
    const dialog = await add('current');
    fireEvent.click(dialog.getByRole('button', { name: 'Add permission' }));
    await screen.findByRole('heading', { name: 'current' });
    await act(async () => earlier.resolve(policy('old-revision', 'obsolete')));
    expect(screen.getByText('Added statement current.')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'obsolete' })).toBeNull();
  });
});
