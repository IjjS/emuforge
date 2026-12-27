import { createHmac, generateKeyPairSync, sign } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { secret, type Given } from './direct';
const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
export async function registerAccount(g: Given, AcmeEndpointArn: string) {
  const container = 'emuforge-it-' + g.port + '-' + g.ctx.runId;
  const docker = (...args: string[]) => execFileSync('docker', args, { encoding: 'utf8' }).trim();
  const id = docker('inspect', '-f', '{{.Id}}', container);
  if (
    !id ||
    id !==
      docker(
        'ps',
        '-q',
        '--no-trunc',
        '--filter',
        'label=emuforge-it-run=' + g.ctx.runId,
        '--filter',
        'publish=' + g.port,
      )
  )
    throw Error('Wrong emulator container');
  const directory = (await g.acm.describeAcmeEndpoint({ AcmeEndpointArn })).AcmeEndpoint!.EndpointUrl!;
  const listener = new URL(directory);
  function http(url: string, method: string, body?: string) {
    const u = new URL(url);
    if (
      u.protocol !== 'https:' ||
      u.hostname !== '127.0.0.1' ||
      u.origin !== listener.origin ||
      u.username ||
      u.password ||
      !u.port ||
      u.port === String(g.port)
    )
      throw Error('Unexpected account listener');
    const response = execFileSync(
      'docker',
      [
        'exec',
        '-i',
        container,
        'curl',
        '-q',
        '--silent',
        '--noproxy',
        '*',
        '--proto',
        '=https',
        '--max-redirs',
        '0',
        '--max-time',
        '10',
        '--cacert',
        g.dir + '/ca.pem',
        ...(method === 'HEAD' ? ['--head'] : ['--request', method, '--include']),
        ...(body ? ['--header', 'content-type: application/jose+json', '--data-binary', '@-'] : []),
        u.href,
      ],
      { encoding: 'utf8', input: body ?? '', stdio: 'pipe' },
    );
    const [head, data] = response.split('\r\n\r\n');
    if (!/^HTTP\/\S+ 2\d\d/.test(head!)) throw Error('Account setup failed: ' + method);
    const headers = new Headers();
    for (const line of head!.split('\r\n').slice(1)) {
      const i = line.indexOf(':');
      headers.set(line.slice(0, i), line.slice(i + 1).trim());
    }
    return { headers, data };
  }
  const binding = await g.binding(AcmeEndpointArn);
  const cred = await g.acm.getAcmeExternalAccountBindingCredentials({ AcmeExternalAccountBindingArn: binding });
  const { newNonce, newAccount: url } = JSON.parse(http(directory, 'GET').data!);
  const nonce = secret(http(newNonce, 'HEAD').headers.get('replay-nonce')!);
  const key = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const { kty, crv, x, y } = key.publicKey.export({ format: 'jwk' }),
    jwk = { crv, kty, x, y };
  const ep = encode({ alg: 'HS256', kid: secret(cred.KeyId!), url }),
    pl = encode(jwk);
  const externalAccountBinding = {
    protected: ep,
    payload: pl,
    signature: createHmac('sha256', Buffer.from(secret(cred.MacKey!), 'base64url'))
      .update(ep + '.' + pl)
      .digest('base64url'),
  };
  const header = encode({ alg: 'ES256', jwk, nonce, url });
  const payload = encode({
    termsOfServiceAgreed: true,
    contact: ['mailto:' + g.name() + '@example.test'],
    externalAccountBinding,
  });
  const signature = sign('sha256', Buffer.from(header + '.' + payload), {
    key: key.privateKey,
    dsaEncoding: 'ieee-p1363',
  }).toString('base64url');
  const location = http(url, 'POST', secret(JSON.stringify({ protected: header, payload, signature }))).headers.get(
    'location',
  );
  if (!location) throw Error('No account URL');
  return { url: location, binding };
}
