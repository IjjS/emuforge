import { SESv2, type CreateEmailIdentityRequest } from '@aws-sdk/client-sesv2';
import { SignatureV4 } from '@smithy/signature-v4';
import { HttpRequest } from '@smithy/core/protocols';
import { readFileSync } from 'node:fs';
import { request } from 'node:https';
import path from 'node:path';
import { EnvError, expect, type Ctx } from '../../support/check';
import { emulatorDir, readEmulatorFiles } from '../../support/emulator';
import { checkPrefix } from '../../support/service-screens';
import { waitFor } from '../../support/wait';

export const tags = [
  { Key: 'team', Value: 'studio' },
  { Key: 'note', Value: '' },
];

export async function refusal(result: Promise<unknown>) {
  try {
    await result;
  } catch (error) {
    if (
      error instanceof Error &&
      '$metadata' in error &&
      (error.$metadata as { httpStatusCode: number }).httpStatusCode >= 400
    )
      return { code: error.name, message: error.message };
    throw error;
  }
  throw new Error('Expected a service refusal');
}

export function given(ctx: Ctx, port = ctx.emulatorPort) {
  const dir = emulatorDir(ctx.home, port);
  const keys = readEmulatorFiles(dir);
  if (!keys) throw new EnvError('Missing emulator credentials');
  const ca = readFileSync(path.join(dir, 'ca.pem'));
  const credentials = { accessKeyId: keys.accessKeyId, secretAccessKey: keys.secretAccessKey };
  const region = 'us-east-1';
  const client = new SESv2({
    endpoint: 'https://127.0.0.1:' + port,
    region,
    credentials,
    disableHostPrefix: true,
    maxAttempts: 1,
    requestHandler: { httpsAgent: { ca } },
  });
  ctx.own({ dispose: async () => client.destroy() });
  const prefix = checkPrefix(ctx, ctx.id.replace(/^studio\.ses-(request-)?/, ''));
  const domain = prefix + '.example';
  const address = prefix + '+Case@Mail.example';
  const set = prefix + '-set';
  const get = (EmailIdentity: string) => client.getEmailIdentity({ EmailIdentity });
  const removed = new Set<string>();
  const remove = (EmailIdentity: string) => client.deleteEmailIdentity({ EmailIdentity });
  function track(name: string) {
    ctx.own({
      dispose: async () => {
        if (!removed.has(name)) await remove(name);
      },
    });
    return name;
  }
  async function create(name = domain, options: Omit<CreateEmailIdentityRequest, 'EmailIdentity'> = {}) {
    await client.createEmailIdentity({ EmailIdentity: track(name), ...options });
  }
  async function makeSet(ConfigurationSetName = set) {
    ctx.own({
      dispose: async () => {
        if (!removed.has(ConfigurationSetName)) await client.deleteConfigurationSet({ ConfigurationSetName });
      },
    });
    await client.createConfigurationSet({ ConfigurationSetName });
  }
  async function verified(name: string) {
    if (name.includes('@')) await create(name);
    else {
      // Legacy SES Query shares the v2 store. Use the SDK signer with the same loopback target and CA.
      const body = new URLSearchParams({
        Action: 'VerifyDomainIdentity',
        Version: '2010-12-01',
        Domain: track(name),
      }).toString();
      const signer = new SignatureV4({ service: 'ses', region, credentials, sha256: client.config.sha256 });
      const signed = await signer.sign(
        new HttpRequest({
          protocol: 'https:',
          hostname: '127.0.0.1',
          port,
          method: 'POST',
          path: '/',
          body,
          headers: {
            host: '127.0.0.1:' + port,
            'content-type': 'application/x-www-form-urlencoded',
            'content-length': String(Buffer.byteLength(body)),
          },
        }),
      );
      await new Promise<void>((resolve, reject) => {
        const req = request(
          { hostname: '127.0.0.1', port, ca, method: 'POST', path: '/', headers: signed.headers },
          (res) => {
            res
              .on('error', reject)
              .on('end', () =>
                res.statusCode === 200
                  ? resolve()
                  : reject(new Error('VerifyDomainIdentity returned ' + res.statusCode)),
              );
            res.resume();
          },
        );
        req.on('error', reject).end(body);
      });
    }
    const ready = await waitFor(30000, async () => {
      const held = await get(name);
      return held.VerifiedForSendingStatus ? held : undefined;
    });
    if (!ready) throw new EnvError('Sender verification did not complete');
    return ready;
  }
  async function absent(name: string) {
    const missing = await refusal(get(prefix + '-unheld.example'));
    expect((await refusal(get(name))).code).toBe(missing.code);
    removed.add(name);
  }
  return { removed, absent, client, domain, address, set, prefix, get, remove, track, create, makeSet, verified };
}
