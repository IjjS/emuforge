// A service's landing page as a user meets it (test-criteria.md, issue 699, Integration; requirement R1 to R6): the
// services that have one, with the words the requirement gives each, the page's parts under "Resource kinds", and the
// words of the side navigation's mark. Used by `aws-landing.spec.ts`, and by the checks of earlier issues whose
// lines open a service's route (requirement R11).
//
// - The services are the requirement's tables as data (R1.1, R3.1, R6): the route, the introduction and the path of
//   the list that was at the route. Nothing is read from Studio's source. A service's label is read from Home at run
//   time (`labelsByRoute`), since the line asks for the label "as Home lists it".
// - A part is a link under the page's heading "Resource kinds" (`resourceKinds` of `aws-entries.ts`): its name, its
//   address, the text it is described by and the name of the group around it (a region named by the group).
// - The Cloudscape selectors made by `createWrapper()` start with `body `, so they are rooted at the page.

import createWrapper from '@cloudscape-design/components/test-utils/selectors';
import type { Locator, Page } from '@playwright/test';

import { resourceKinds } from './aws-entries';
import { expect } from './check';
import { ACTION, addressOf, heading, providersSection } from './frame';

/** A service with a landing page (requirement R1.1): its route, its introduction (R6) and its list's own path (R3.1). */
export interface LandingService {
  route: string;
  introduction: string;
  list: string;
}

/** The 18 services of requirement R1.1, by the name of the service's folder. */
export const LANDING_SERVICES: Record<string, LandingService> = {
  apigateway: {
    route: '/aws/apigateway',
    introduction: 'APIs that receive HTTP requests and pass them to the code or service behind them.',
    list: '/aws/apigateway/apis',
  },
  cloudformation: {
    route: '/aws/cloudformation',
    introduction: 'Stacks of resources that are created, changed and deleted together from a template.',
    list: '/aws/cloudformation/stacks',
  },
  cloudwatch: {
    route: '/aws/cloudwatch',
    introduction: 'Metrics of your resources, and alarms that watch them.',
    list: '/aws/cloudwatch/alarms',
  },
  dynamodb: {
    route: '/aws/dynamodb',
    introduction: 'Tables of items that are read and written by key.',
    list: '/aws/dynamodb/tables',
  },
  ec2: {
    route: '/aws/ec2',
    introduction: 'Virtual machines, with their volumes, key pairs and security groups.',
    list: '/aws/ec2/instances',
  },
  ecs: {
    route: '/aws/ecs',
    introduction: 'Containers that run as tasks and services on clusters.',
    list: '/aws/ecs/clusters',
  },
  events: {
    route: '/aws/events',
    introduction: 'Event buses that receive events, and rules that route them to targets.',
    list: '/aws/events/event-buses',
  },
  iam: {
    route: '/aws/iam',
    introduction: 'Roles, users and policies that say who may call which operation.',
    list: '/aws/iam/roles',
  },
  kms: {
    route: '/aws/kms',
    introduction: 'Keys that encrypt, decrypt and sign, and the aliases that name them.',
    list: '/aws/kms/keys',
  },
  lambda: {
    route: '/aws/lambda',
    introduction: 'Functions that run your code each time they are invoked.',
    list: '/aws/lambda/functions',
  },
  logs: {
    route: '/aws/logs',
    introduction: 'Log groups and log streams that hold the lines your resources write.',
    list: '/aws/logs/log-groups',
  },
  rds: {
    route: '/aws/rds',
    introduction: 'Relational databases, as DB instances and DB clusters.',
    list: '/aws/rds/instances',
  },
  s3: {
    route: '/aws/s3',
    introduction: 'Buckets, and the objects stored in them.',
    list: '/aws/s3/buckets',
  },
  secretsmanager: {
    route: '/aws/secretsmanager',
    introduction: 'Secrets, such as passwords and keys, stored and read by name.',
    list: '/aws/secretsmanager/secrets',
  },
  sns: {
    route: '/aws/sns',
    introduction: 'Topics that deliver each published message to their subscribers.',
    list: '/aws/sns/topics',
  },
  sqs: {
    route: '/aws/sqs',
    introduction: 'Queues that hold messages until a consumer receives them.',
    list: '/aws/sqs/queues',
  },
  ssm: {
    route: '/aws/ssm',
    introduction: 'Configuration values kept as parameters, and tools that operate on your resources.',
    list: '/aws/ssm/parameters',
  },
  vpc: {
    route: '/aws/vpc',
    introduction: 'Private networks: VPCs with their subnets, route tables and gateways.',
    list: '/aws/vpc/vpcs',
  },
};

/** The heading of the page's parts (R2.10). */
export const RESOURCE_KINDS = 'Resource kinds';

/** The status of a part, and of a navigation entry, without a screen (R2.10, R5). */
export const NO_SCREEN_YET = 'No screen yet';

/**
 * The label Home's "Providers" lists for each service, by the address of its link (`/aws/sqs`), read from Home as it
 * is shown now. Home must be open.
 */
export async function labelsByRoute(page: Page): Promise<Record<string, string>> {
  const links = await providersSection(page)
    .getByRole('link')
    .evaluateAll((els) =>
      els.map((el) => ({
        href: el.getAttribute('href') ?? '',
        text: (el.textContent ?? '').replace(/\s+/g, ' ').trim(),
      })),
    );
  return Object.fromEntries(links.map((link) => [link.href, link.text]));
}

/**
 * A landing page (R2.1 to R2.3, R2.6): the address is the service's `route`, the `h1` is `label`, and the heading
 * "Resource kinds" is shown.
 */
export async function expectLanding(page: Page, route: string, label: string): Promise<void> {
  await expect(page).toHaveURL(addressOf(route));
  await expect(heading(page, label), `the h1 "${label}" at ${route}`).toBeVisible();
  await expect(
    page.getByRole('main').getByRole('heading', { level: 2, name: RESOURCE_KINDS, exact: true }),
    `the heading "${RESOURCE_KINDS}" at ${route}`,
  ).toBeVisible();
}

/** The introduction `text` of a landing page: the text, whole, inside `main` (R6). */
export function introduction(page: Page, text: string): Locator {
  return page.getByRole('main').getByText(text, { exact: true });
}

/** A part of a landing page as shown. */
export interface LandingPart {
  /** The link's text. */
  text: string;
  href: string;
  /** The text the link is described by (`aria-describedby`); empty when it has none. */
  description: string;
  /** The name of the group around the link (a region of the page named by the group); `null` in a service of one. */
  group: string | null;
}

/** The parts under the page's heading "Resource kinds", in document order; never waits. */
export async function landingParts(page: Page): Promise<LandingPart[]> {
  return resourceKinds(page)
    .getByRole('link')
    .evaluateAll((els) =>
      els.map((el) => {
        const clean = (text: string | null | undefined) => (text ?? '').replace(/\s+/g, ' ').trim();
        const described = (el.getAttribute('aria-describedby') ?? '')
          .split(/\s+/)
          .filter((id) => id !== '')
          .map((id) => document.getElementById(id));
        const region = el.closest('section[aria-label], [role="region"][aria-label]');
        return {
          text: clean(el.textContent),
          href: el.getAttribute('href') ?? '',
          description: described.map((target) => clean(target?.textContent)).join(' '),
          group: region === null ? null : region.getAttribute('aria-label'),
        };
      }),
    );
}

/** The part of the landing page whose address is `href`, as a locator. */
export function landingPart(page: Page, href: string): Locator {
  return resourceKinds(page).locator(`a[href="${href}"]`);
}

/** The names of the groups under "Resource kinds", in order: the regions of the page's parts by their names. */
export async function landingGroups(page: Page): Promise<string[]> {
  return resourceKinds(page)
    .getByRole('region')
    .evaluateAll((els) => els.map((el) => el.getAttribute('aria-label') ?? ''));
}

/** The side navigation's header link. */
export function navigationHeader(page: Page): Locator {
  return page.locator(createWrapper().findSideNavigation().findHeaderLink().toSelector()).filter({ visible: true });
}

/**
 * The words a navigation link is described by, as elements: what `aria-describedby` of the link at `href` names (R5.4,
 * R5.5). The link must be in the page.
 */
export async function describedBy(page: Page, link: Locator): Promise<Locator> {
  const ids = ((await link.getAttribute('aria-describedby', ACTION)) ?? '').split(/\s+/).filter((id) => id !== '');
  if (ids.length !== 1) throw new Error(`the link is described by ${String(ids.length)} elements, not one`);
  return page.locator(`[id="${ids[0]}"]`);
}

/**
 * Moves the pointer in steps from where it is to the middle of `target`, as a hand does: the elements between are
 * crossed, never jumped over.
 */
export async function movePointerTo(page: Page, target: Locator): Promise<void> {
  const box = await target.boundingBox(ACTION);
  if (box === null) throw new Error('the element the pointer moves to is not drawn');
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 12 });
}
