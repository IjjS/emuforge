// A pool's clients made outside in the list (S8) and on their page (S10) with the secret shown on request, and
// creating (S9), editing (S11) and deleting a client, with the validity the form refuses and the client whose
// rotation the emulator refuses with the refresh flow, in the built app in front of a real engine and emulator
// (test-criteria.md, issue 134).
//
// `studio.cognito-clients-made-outside-are-listed`, `studio.cognito-client-page-shows-secret-on-request`,
// `studio.cognito-create-client-that-signs-in`, `studio.cognito-create-client-refused-validity`,
// `studio.cognito-edit-client-keeps-what-the-form-does-not-offer`, `studio.cognito-edit-client-with-rotation`,
// `studio.cognito-delete-client`.
//
// Each check names its pools and clients with its own prefix `<p>` and deletes every pool under it, with its
// clients, when it ends (`CognitoSeeded`). A client's secret is compared with the emulator's by equality and is
// never written to a message: a check says only whether the page draws it (`pageShows`). What the emulator holds is
// read directly. Words, direct calls and readers: `services/cognito/cognito.ts`.

import type { Page } from '@playwright/test';

import { expect, startStack, test } from './support';
import type { Ctx } from './support/check';
import { ACTION, addressOf } from './support/frame';
import { Lines } from './support/lines';
import { register } from './support/secrets';
import { checkPrefix } from './support/service-screens';
import {
  ACCESS_VALIDITY_RANGE,
  answered,
  chooseInMultiselect,
  chooseOption,
  chosenIn,
  clientCreated,
  clientDeleted,
  clientDirect,
  clientPath,
  CLIENTS,
  clientSaved,
  clientsDirect,
  clientsPath,
  CognitoSeeded,
  confirmWith,
  countSent,
  CREATE_CLIENT,
  createClientPath,
  DEFAULT_FLOWS,
  DELETE,
  deleteClientHeading,
  dialogHeader,
  dialogOf,
  EDIT,
  EDIT_CLIENT,
  editClientPath,
  errorOf,
  eventually,
  expectEmpty,
  expectFlash,
  expectHeading,
  expectPairValues,
  expectShown,
  finish,
  FLOW_WORDS,
  flowsText,
  HAS_A_SECRET,
  heldClient,
  HIDE,
  listOf,
  NO_CLIENTS,
  NONE,
  open,
  openClient,
  pageShows,
  pairDraws,
  pairValue,
  removeChosen,
  ROTATION_MESSAGE,
  rowsOf,
  SAVE_CHANGES,
  screen,
  SECRET_HIDDEN,
  SHOW,
  shownFlows,
  signIn,
} from './services/cognito/cognito';

const NAME = 'User pool client name';
const FLOWS = 'Authentication flows';
const SECRET = 'Client secret';
const ACCESS_NUMBER = 'Access token validity number';
const ID_NUMBER = 'ID token validity number';
const REFRESH_NUMBER = 'Refresh token validity number';
const ADMIN_FLOW = 'ALLOW_ADMIN_USER_PASSWORD_AUTH';

const USER_PASSWORD = 'Client-Pool-Pass-3!';
register([USER_PASSWORD]);

const sorted = (values: string[] | undefined) => [...(values ?? [])].sort();

/** Waits until S8 shows exactly the clients `want`, whatever their order: each by its name and its client id. */
async function expectClients(page: Page, want: { id: string; name: string }[], what: string): Promise<void> {
  const byId = (a: { id: string }, b: { id: string }) => a.id.localeCompare(b.id);
  await expect
    .poll(
      async () =>
        (await rowsOf(listOf(page).table)).map((row) => ({ id: row['Client ID'] ?? '', name: row.Name ?? '' })).sort(byId),
      { message: what, timeout: 20_000 },
    )
    .toEqual(want.map(({ id, name }) => ({ id, name })).sort(byId));
}

/**
 * Opens the page of the client `clientId` under the name the emulator reports now, follows "Edit" and waits for the
 * form to start from the client: its name entered.
 */
async function toEdit(page: Page, ctx: Ctx, port: number, poolId: string, clientId: string): Promise<void> {
  const direct = await heldClient(ctx, port, poolId, clientId);
  await openClient(page, poolId, { id: clientId, name: direct.ClientName });
  await screen(page).link(EDIT).click(ACTION);
  await expect(page, 'the address of the edit form').toHaveURL(addressOf(editClientPath(poolId, clientId)), {
    timeout: 15_000,
  });
  await expectHeading(page, EDIT_CLIENT);
  await expect(screen(page).input(NAME), 'the form starts from the name').toHaveValue(direct.ClientName, {
    timeout: 15_000,
  });
}

/** Waits until whether the page draws `secret` anywhere is `shown`. */
async function expectSecretShown(page: Page, secret: string, shown: boolean, what: string): Promise<void> {
  await expect.poll(() => pageShows(page, secret), { message: what, timeout: 15_000 }).toBe(shown);
}

test('studio.cognito-clients-made-outside-are-listed', async ({ ctx, page }) => {
  const stack = await startStack(ctx);
  const port = stack.emulatorPort;
  const lines = new Lines(ctx);
  const p = checkPrefix(ctx, 'cg-cls');
  const seeded = new CognitoSeeded(ctx, port, p);
  const pool = await seeded.pool(`${p}-cls-pool`);
  const appA = await seeded.client(pool.id, `${p}-app`);
  const appB = await seeded.client(pool.id, `${p}-app`);
  const web = await seeded.client(pool.id, `${p}-web`);

  await lines.line(
    "Open the pool's User pool clients → each has a row with its name and its client id as the emulator reports them; the two `<p>-app` rows differ by their ids",
    async () => {
      expect(appA.id, 'the two clients of one name have two ids').not.toBe(appB.id);
      const direct = await clientsDirect(ctx, port, pool.id);
      expect(sorted(direct.map((client) => client.id)), 'the clients of the pool, directly').toEqual(
        sorted([appA.id, appB.id, web.id]),
      );
      await open(page, clientsPath(pool.id), CLIENTS);
      await expectClients(page, direct, 'a row for each client, as the emulator reports it');
    },
  );

  await lines.line(
    'Follow `<p>-web` → its page opens at the address of its client id, titled `<p>-web`, and shows the client id, the three default flows by their words and the refresh token validity of 30 days',
    async () => {
      const direct = await heldClient(ctx, port, pool.id, web.id);
      expect(sorted(direct.ExplicitAuthFlows), 'the flows of the client, directly: the three defaults').toEqual(
        sorted(DEFAULT_FLOWS),
      );
      await open(page, clientsPath(pool.id), CLIENTS);
      await listOf(page).link(web.name).click(ACTION);
      await expect(page, "the address of the client's page").toHaveURL(addressOf(clientPath(pool.id, web.id)), {
        timeout: 15_000,
      });
      await expectHeading(page, web.name);
      await expectPairValues(screen(page).main, { 'Client ID': web.id, 'Refresh token validity': '30 days' });
      await expect
        .poll(() => shownFlows(page), { message: 'the three flows, each by its word', timeout: 15_000 })
        .toBe(flowsText(direct.ExplicitAuthFlows ?? []));
    },
  );

  await finish(lines, seeded);
});

// ---------------------------------------------------------------------------------------------------------------

test('studio.cognito-client-page-shows-secret-on-request', async ({ ctx, page }) => {
  const stack = await startStack(ctx);
  const port = stack.emulatorPort;
  const lines = new Lines(ctx);
  const p = checkPrefix(ctx, 'cg-sec');
  const seeded = new CognitoSeeded(ctx, port, p);
  const pool = await seeded.pool(`${p}-sec-pool`);
  const sec = await seeded.client(pool.id, `${p}-sec`, { GenerateSecret: true });
  const plain = await seeded.client(pool.id, `${p}-open`);

  /** The secret the emulator reports for `<p>-sec` now. */
  const reported = async (): Promise<string> => {
    const secret = (await heldClient(ctx, port, pool.id, sec.id)).ClientSecret;
    if (secret === undefined || secret === '') throw new Error('the emulator reports no secret for the client');
    return secret;
  };

  await lines.line(
    'Open `<p>-sec`\'s page → "Client secret" says there is one and no text on the page is the secret; "Show" → the secret is shown and is equal to the one the emulator reports; "Hide" → no text on the page is the secret',
    async () => {
      const s = screen(page);
      const secret = await reported();
      expect(secret === sec.secret, 'the secret the emulator reports is the one it answered when the client was made').toBe(
        true,
      );
      await openClient(page, pool.id, sec);
      await expect(
        pairValue(s.main, SECRET).getByText(SECRET_HIDDEN, { exact: true }),
        '"Client secret" says there is one, hidden',
      ).toBeVisible({ timeout: 15_000 });
      expect(await pageShows(page, secret), 'whether the page draws the secret before "Show"').toBe(false);
      await s.button(SHOW).click(ACTION);
      await expectSecretShown(page, secret, true, 'the page draws the secret the emulator reports after "Show"');
      await expect
        .poll(() => pairDraws(s.main, SECRET, secret), {
          message: '"Client secret" draws exactly the secret the emulator reports',
          timeout: 15_000,
        })
        .toBe(true);
      await s.button(HIDE).click(ACTION);
      await expectSecretShown(page, secret, false, 'the page draws the secret after "Hide"');
    },
  );

  await lines.line(
    '"Show", go to User pool clients and back to the client → the secret is hidden again',
    async () => {
      const s = screen(page);
      const secret = await reported();
      // Within one document: the list, the client by its link, back to the list, the client by its link again.
      await open(page, clientsPath(pool.id), CLIENTS);
      await listOf(page).link(sec.name).click(ACTION);
      await expectHeading(page, sec.name);
      await s.button(SHOW).click(ACTION);
      await expectSecretShown(page, secret, true, 'the page draws the secret after "Show"');
      await page.goBack();
      await expectHeading(page, CLIENTS);
      await listOf(page).link(sec.name).click(ACTION);
      await expectHeading(page, sec.name);
      await expect(s.button(SHOW), '"Show" is offered again').toBeVisible({ timeout: 15_000 });
      await expect(
        pairValue(s.main, SECRET).getByText(SECRET_HIDDEN, { exact: true }),
        '"Client secret" is hidden again',
      ).toBeVisible();
      expect(await pageShows(page, secret), 'whether the page draws the secret after coming back').toBe(false);
    },
  );

  await lines.line('Open `<p>-open`\'s page → "Client secret" says "None" and there is no "Show"', async () => {
    const s = screen(page);
    await openClient(page, pool.id, plain);
    await expectPairValues(s.main, { [SECRET]: NONE });
    await expect(s.button(SHOW), 'no "Show"').toHaveCount(0);
  });

  await finish(lines, seeded);
});

// ---------------------------------------------------------------------------------------------------------------

test('studio.cognito-create-client-that-signs-in', async ({ ctx, page }) => {
  const stack = await startStack(ctx);
  const port = stack.emulatorPort;
  const lines = new Lines(ctx);
  const p = checkPrefix(ctx, 'cg-made');
  const seeded = new CognitoSeeded(ctx, port, p);
  const pool = await seeded.pool(`${p}-made-pool`);
  const username = await seeded.user(pool.id, `${p}-in`);
  await seeded.setPassword(pool.id, username, USER_PASSWORD);
  const name = `${p}-made`;
  const fourFlows = sorted([...DEFAULT_FLOWS, ADMIN_FLOW]);

  /** The one client named `<p>-made` the emulator reports, whole. */
  const made = async () => {
    const named = (await clientsDirect(ctx, port, pool.id)).filter((client) => client.name === name);
    expect(named.length, 'the clients of that name, directly').toBe(1);
    return heldClient(ctx, port, pool.id, named[0]?.id ?? '');
  };

  await lines.line(
    "Open Create user pool client → the emulator's three default flows are chosen and no validity is entered",
    async () => {
      const s = screen(page);
      await open(page, clientsPath(pool.id), CLIENTS);
      await listOf(page).linkButton(CREATE_CLIENT).first().click(ACTION);
      await expect(page, 'the address of Create user pool client').toHaveURL(addressOf(createClientPath(pool.id)), {
        timeout: 15_000,
      });
      await expectHeading(page, CREATE_CLIENT);
      await expect
        .poll(async () => (await chosenIn(s.field(FLOWS))).sort((a, b) => a.tag.localeCompare(b.tag)), {
          message: 'the three default flows are chosen, each by its word',
          timeout: 15_000,
        })
        .toEqual(sorted(DEFAULT_FLOWS).map((flow) => ({ label: FLOW_WORDS[flow], tag: flow })));
      for (const number of [ACCESS_NUMBER, ID_NUMBER, REFRESH_NUMBER]) {
        await expect(s.input(number), `${number}: nothing entered`).toHaveValue('');
      }
    },
  );

  await lines.line(
    'Enter the name `<p>-made`, check "Generate a client secret", add the flow that allows an administrator\'s sign-in with a password, enter an access token validity of 10 minutes, create → the client\'s page opens at the address of its new id with "User pool client `<p>-made` created.", shows the four flows and "10 minutes", says it has a secret, and the result does not hold the secret',
    async () => {
      const s = screen(page);
      await open(page, createClientPath(pool.id), CREATE_CLIENT);
      await s.input(NAME).fill(name, ACTION);
      await s.checkbox('Generate a client secret').setChecked(true, ACTION);
      await chooseInMultiselect(s.field(FLOWS), ADMIN_FLOW);
      await s.input(ACCESS_NUMBER).fill('10', ACTION);
      await chooseOption(s.field(ACCESS_NUMBER), 'minutes');
      await answered(page, 'CreateUserPoolClient', () => s.button(CREATE_CLIENT).click(ACTION));

      const held = await made();
      const secret = held.ClientSecret;
      if (secret === undefined || secret === '') throw new Error('the emulator reports no secret for the new client');
      await expect(page, "the address of the new client's page").toHaveURL(
        addressOf(clientPath(pool.id, held.ClientId)),
        { timeout: 15_000 },
      );
      await expectHeading(page, name);
      await expectFlash(page, 'success', clientCreated(name));
      expect(sorted(held.ExplicitAuthFlows), 'the flows of the new client, directly').toEqual(fourFlows);
      await expect
        .poll(() => shownFlows(page), { message: 'the four flows, each by its word', timeout: 15_000 })
        .toBe(flowsText(held.ExplicitAuthFlows ?? []));
      await expectPairValues(s.main, { 'Access token validity': '10 minutes' });
      await expect(
        pairValue(s.main, SECRET).getByText(SECRET_HIDDEN, { exact: true }),
        'the page says the client has a secret, hidden',
      ).toBeVisible();
      expect(await pageShows(page, secret), 'whether the page, its result included, draws the secret').toBe(false);
    },
  );

  await lines.line(
    'The emulator reports the client with those four flows, the access token validity 10 in minutes and a secret',
    async () => {
      const held = await made();
      expect(
        {
          flows: sorted(held.ExplicitAuthFlows),
          access: held.AccessTokenValidity,
          unit: held.TokenValidityUnits?.AccessToken,
          hasSecret: typeof held.ClientSecret === 'string' && held.ClientSecret !== '',
        },
        'the client, directly',
      ).toEqual({ flows: fourFlows, access: 10, unit: 'minutes', hasSecret: true });
    },
  );

  await lines.line(
    'A sign-in from outside as `<p>-in` through this client (with its secret\'s hash as `SECRET_HASH`, which `probe-9.log` 4 saw accepted) answers tokens that expire in 600 seconds',
    async () => {
      const held = await made();
      const answer = await signIn(ctx, port, pool.id, held.ClientId, username, USER_PASSWORD, held.ClientSecret);
      expect(
        { status: answer.status, tokens: answer.tokens, expiresIn: answer.expiresIn },
        'the sign-in from outside through the new client',
      ).toEqual({ status: 200, tokens: true, expiresIn: 600 });
    },
  );

  await finish(lines, seeded);
});

// ---------------------------------------------------------------------------------------------------------------

test('studio.cognito-create-client-refused-validity', async ({ ctx, page }) => {
  const stack = await startStack(ctx);
  const port = stack.emulatorPort;
  const lines = new Lines(ctx);
  const p = checkPrefix(ctx, 'cg-short');
  const seeded = new CognitoSeeded(ctx, port, p);
  const pool = await seeded.pool(`${p}-short-pool`);
  const name = `${p}-short`;

  await lines.line(
    "On Create user pool client enter the name `<p>-short` and an access token validity of 4 minutes, create → the validity's field says the range (5 minutes to 1 day), the form stays, and the emulator reports no client `<p>-short` in the pool",
    async () => {
      const s = screen(page);
      await open(page, createClientPath(pool.id), CREATE_CLIENT);
      const sent = countSent(page, 'CreateUserPoolClient');
      await s.input(NAME).fill(name, ACTION);
      await s.input(ACCESS_NUMBER).fill('4', ACTION);
      await chooseOption(s.field(ACCESS_NUMBER), 'minutes');
      await s.button(CREATE_CLIENT).click(ACTION);
      await expectShown(errorOf(s.field(ACCESS_NUMBER)), [ACCESS_VALIDITY_RANGE], "the validity's field says the range");
      await expect(s.input(NAME), 'the name stays entered').toHaveValue(name);
      await expect(s.input(ACCESS_NUMBER), 'the validity stays entered').toHaveValue('4');
      await expect(page, 'the form stays').toHaveURL(addressOf(createClientPath(pool.id)));
      await expectHeading(page, CREATE_CLIENT);
      expect(sent(), 'the CreateUserPoolClient calls the form sent').toBe(0);
      expect(
        (await clientsDirect(ctx, port, pool.id)).filter((client) => client.name === name),
        'the clients of that name, directly',
      ).toEqual([]);
    },
  );

  await finish(lines, seeded);
});

// ---------------------------------------------------------------------------------------------------------------

test('studio.cognito-edit-client-keeps-what-the-form-does-not-offer', async ({ ctx, page }) => {
  const stack = await startStack(ctx);
  const port = stack.emulatorPort;
  const lines = new Lines(ctx);
  const p = checkPrefix(ctx, 'cg-ed');
  const seeded = new CognitoSeeded(ctx, port, p);
  const pool = await seeded.pool(`${p}-ed-pool`);
  const client = await seeded.client(pool.id, `${p}-ed`, {
    GenerateSecret: true,
    CallbackURLs: ['https://example.com/cb'],
    AllowedOAuthFlows: ['code'],
    AllowedOAuthScopes: ['openid'],
    AllowedOAuthFlowsUserPoolClient: true,
    SupportedIdentityProviders: ['COGNITO'],
    AuthSessionValidity: 5,
    ExplicitAuthFlows: ['ALLOW_USER_PASSWORD_AUTH'],
  });
  const asMade = await heldClient(ctx, port, pool.id, client.id);
  const renamed = `${p}-ed-2`;
  const bothFlows = sorted(['ALLOW_USER_PASSWORD_AUTH', 'ALLOW_USER_SRP_AUTH']);

  await lines.line(
    'Open its page, "Edit" → the form is titled "Edit user pool client", starts from the client, and says the client has a secret',
    async () => {
      const s = screen(page);
      await toEdit(page, ctx, port, pool.id, client.id);
      await expect(s.input(NAME), 'the name').toHaveValue(client.name);
      await expect
        .poll(async () => (await chosenIn(s.field(FLOWS))).map((flow) => flow.tag), {
          message: "the client's one flow is chosen",
          timeout: 15_000,
        })
        .toEqual(['ALLOW_USER_PASSWORD_AUTH']);
      await expectPairValues(s.main, { [SECRET]: HAS_A_SECRET });
    },
  );

  await lines.line(
    'Change the name to `<p>-ed-2`, add the flow `ALLOW_USER_SRP_AUTH`, enter a refresh token validity of 2 days, save → the client\'s page opens with "User pool client `<p>-ed-2` saved." and shows the name, both flows and "2 days"',
    async () => {
      const s = screen(page);
      await toEdit(page, ctx, port, pool.id, client.id);
      await s.input(NAME).fill(renamed, ACTION);
      await chooseInMultiselect(s.field(FLOWS), 'ALLOW_USER_SRP_AUTH');
      await s.input(REFRESH_NUMBER).fill('2', ACTION);
      await chooseOption(s.field(REFRESH_NUMBER), 'days');
      await answered(page, 'UpdateUserPoolClient', () => s.button(SAVE_CHANGES).click(ACTION));
      await expect(page, "the address of the client's page").toHaveURL(addressOf(clientPath(pool.id, client.id)), {
        timeout: 15_000,
      });
      await expectHeading(page, renamed);
      await expectFlash(page, 'success', clientSaved(renamed));
      const held = await heldClient(ctx, port, pool.id, client.id);
      expect(sorted(held.ExplicitAuthFlows), 'the flows of the client, directly').toEqual(bothFlows);
      await expect
        .poll(() => shownFlows(page), { message: 'both flows, each by its word', timeout: 15_000 })
        .toBe(flowsText(held.ExplicitAuthFlows ?? []));
      await expectPairValues(s.main, { Name: renamed, 'Refresh token validity': '2 days' });
    },
  );

  await lines.line(
    'The emulator reports the name, the two flows and the refresh validity 2 in days, and the callback URL, the code flow, the scope, the session validity 5 and the secret as they were made (the secret equal to the one it reported before)',
    async () => {
      const held = await heldClient(ctx, port, pool.id, client.id);
      expect(
        {
          callbacks: asMade.CallbackURLs,
          oauthFlows: asMade.AllowedOAuthFlows,
          scopes: asMade.AllowedOAuthScopes,
          session: asMade.AuthSessionValidity,
          hasSecret: typeof asMade.ClientSecret === 'string' && asMade.ClientSecret !== '',
        },
        'the client as it was made, directly',
      ).toEqual({
        callbacks: ['https://example.com/cb'],
        oauthFlows: ['code'],
        scopes: ['openid'],
        session: 5,
        hasSecret: true,
      });
      expect(
        {
          name: held.ClientName,
          flows: sorted(held.ExplicitAuthFlows),
          refresh: held.RefreshTokenValidity,
          unit: held.TokenValidityUnits?.RefreshToken,
          callbacks: held.CallbackURLs,
          oauthFlows: held.AllowedOAuthFlows,
          scopes: held.AllowedOAuthScopes,
          session: held.AuthSessionValidity,
          sameSecret: held.ClientSecret === asMade.ClientSecret,
        },
        'the client after the save, directly',
      ).toEqual({
        name: renamed,
        flows: bothFlows,
        refresh: 2,
        unit: 'days',
        callbacks: asMade.CallbackURLs,
        oauthFlows: asMade.AllowedOAuthFlows,
        scopes: asMade.AllowedOAuthScopes,
        session: asMade.AuthSessionValidity,
        sameSecret: true,
      });
    },
  );

  await finish(lines, seeded);
});

// ---------------------------------------------------------------------------------------------------------------

test('studio.cognito-edit-client-with-rotation', async ({ ctx, page }) => {
  const stack = await startStack(ctx);
  const port = stack.emulatorPort;
  const lines = new Lines(ctx);
  const p = checkPrefix(ctx, 'cg-rot');
  const seeded = new CognitoSeeded(ctx, port, p);
  const pool = await seeded.pool(`${p}-rot-pool`);
  const client = await seeded.client(pool.id, `${p}-rot`, { RefreshTokenRotation: { Feature: 'ENABLED' } });
  const renamed = `${p}-rot-2`;
  const asMade = await heldClient(ctx, port, pool.id, client.id);
  expect(
    { rotation: asMade.RefreshTokenRotation?.Feature, flows: sorted(asMade.ExplicitAuthFlows) },
    'the client as it was made, directly: rotation on and the three default flows',
  ).toEqual({ rotation: 'ENABLED', flows: sorted(DEFAULT_FLOWS) });

  await lines.line(
    'Open its page → refresh token rotation "On"; "Edit" → the flows field says "Refresh token rotation is on for this user pool client, and the emulator refuses ALLOW_REFRESH_TOKEN_AUTH with it. Remove that flow to save."',
    async () => {
      const s = screen(page);
      await openClient(page, pool.id, client);
      await expectPairValues(s.main, { 'Refresh token rotation': 'On' });
      await s.link(EDIT).click(ACTION);
      await expectHeading(page, EDIT_CLIENT);
      await expect(s.input(NAME), 'the form starts from the name').toHaveValue(client.name, { timeout: 15_000 });
      await expectShown(errorOf(s.field(FLOWS)), [ROTATION_MESSAGE], 'what the flows field says');
    },
  );

  await lines.line(
    'Change the name to `<p>-rot-2` and save → the same message at the flows field, the form stays, and the emulator still reports the name `<p>-rot`',
    async () => {
      const s = screen(page);
      await toEdit(page, ctx, port, pool.id, client.id);
      const sent = countSent(page, 'UpdateUserPoolClient');
      await s.input(NAME).fill(renamed, ACTION);
      // The message is there from the moment the form opens, so it is no sign that the save has ended: the save
      // reads the client first, and has ended when "Save changes" can be pressed again.
      await answered(page, 'DescribeUserPoolClient', () => s.button(SAVE_CHANGES).click(ACTION));
      await expect(s.button(SAVE_CHANGES), '"Save changes" after the save has ended').toBeEnabled({ timeout: 15_000 });
      await expectShown(errorOf(s.field(FLOWS)), [ROTATION_MESSAGE], 'what the flows field says after the save');
      await expect(s.input(NAME), 'the name stays entered').toHaveValue(renamed);
      await expect(page, 'the form stays').toHaveURL(addressOf(editClientPath(pool.id, client.id)));
      await expectHeading(page, EDIT_CLIENT);
      expect(sent(), 'the UpdateUserPoolClient calls the save sent').toBe(0);
      expect((await heldClient(ctx, port, pool.id, client.id)).ClientName, 'the name of the client, directly').toBe(
        client.name,
      );
    },
  );

  await lines.line(
    "Remove the refresh flow and save → the client's page opens with the saved result; the emulator reports the name `<p>-rot-2`, the two flows left and rotation still `ENABLED`",
    async () => {
      const s = screen(page);
      await toEdit(page, ctx, port, pool.id, client.id);
      await s.input(NAME).fill(renamed, ACTION);
      await removeChosen(s.field(FLOWS), 'ALLOW_REFRESH_TOKEN_AUTH');
      await answered(page, 'UpdateUserPoolClient', () => s.button(SAVE_CHANGES).click(ACTION));
      await expect(page, "the address of the client's page").toHaveURL(addressOf(clientPath(pool.id, client.id)), {
        timeout: 15_000,
      });
      await expectHeading(page, renamed);
      await expectFlash(page, 'success', clientSaved(renamed));
      const held = await heldClient(ctx, port, pool.id, client.id);
      expect(
        { name: held.ClientName, flows: sorted(held.ExplicitAuthFlows), rotation: held.RefreshTokenRotation?.Feature },
        'the client after the save, directly',
      ).toEqual({
        name: renamed,
        flows: sorted(DEFAULT_FLOWS.filter((flow) => flow !== 'ALLOW_REFRESH_TOKEN_AUTH')),
        rotation: 'ENABLED',
      });
    },
  );

  await finish(lines, seeded);
});

// ---------------------------------------------------------------------------------------------------------------

test('studio.cognito-delete-client', async ({ ctx, page }) => {
  const stack = await startStack(ctx);
  const port = stack.emulatorPort;
  const lines = new Lines(ctx);
  const p = checkPrefix(ctx, 'cg-cdel');
  const seeded = new CognitoSeeded(ctx, port, p);
  const pool = await seeded.pool(`${p}-cdel-pool`);
  const c1 = await seeded.client(pool.id, `${p}-c1`);
  const c2 = await seeded.client(pool.id, `${p}-c2`);

  await lines.line(
    'On User pool clients select `<p>-c1`, "Delete" → the dialog names the client and its id; type `delete`, delete → "User pool client `<p>-c1` deleted." is shown, the list shows `<p>-c2` alone, and the emulator reports no client of `<p>-c1`\'s id',
    async () => {
      const s = listOf(page);
      await open(page, clientsPath(pool.id), CLIENTS);
      await expectClients(page, [c1, c2], 'both clients before the delete');
      await s.radio(`${c1.name} (${c1.id})`).check(ACTION);
      await s.button(DELETE).click(ACTION);
      await expectShown(dialogHeader(page), [deleteClientHeading(c1.name)], 'the dialog names the client');
      await expect(
        dialogOf(page).getByText(`Client ID ${c1.id}`, { exact: true }),
        "the dialog names the client's id",
      ).toBeVisible();
      await answered(page, 'DeleteUserPoolClient', () => confirmWith(page, 'delete', DELETE));
      await expectFlash(page, 'success', clientDeleted(c1.name));
      await expect(dialogOf(page), 'the dialog after the delete').toHaveCount(0);
      await expectClients(page, [c2], 'the list after the delete');
      expect(
        await eventually(5_000, () => clientDirect(ctx, port, pool.id, c1.id), (held) => held === null),
        'the client that was deleted, directly',
      ).toBeNull();
    },
  );

  await lines.line(
    'On `<p>-c2`\'s page "Delete", type `delete`, delete → User pool clients opens with "User pool client `<p>-c2` deleted." and "No user pool clients"; the emulator reports no client in the pool',
    async () => {
      await openClient(page, pool.id, c2);
      await screen(page).button(DELETE).click(ACTION);
      await expectShown(dialogHeader(page), [deleteClientHeading(c2.name)], 'the dialog names the client');
      await answered(page, 'DeleteUserPoolClient', () => confirmWith(page, 'delete', DELETE));
      await expect(page, 'User pool clients opens').toHaveURL(addressOf(clientsPath(pool.id)), { timeout: 15_000 });
      await expectHeading(page, CLIENTS);
      await expectFlash(page, 'success', clientDeleted(c2.name));
      await expectEmpty(listOf(page).table, NO_CLIENTS);
      expect(
        await eventually(5_000, () => clientsDirect(ctx, port, pool.id), (held) => held.length === 0),
        'the clients of the pool, directly',
      ).toEqual([]);
    },
  );

  await finish(lines, seeded);
});
