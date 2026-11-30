// Request check of EC2's key pairs (issue 740, test-criteria.md, "Request scenarios of EC2"): the request functions
// the key pair screens call, and the emulator asked directly what it holds. The private key material Studio is given
// is never logged or put in an assertion's message.

import { expect, test } from './support/request-check';
import { items, keyPairDirect, openSshPublicKey, textAt } from './services/ec2/ec2';
import { asked, ec2Api, seeded, tagsDirect } from './services/ec2/ec2-requests';

test('studio.ec2-request-key-pairs', async ({ ctx, studio }) => {
  const { port, prefix } = await seeded(ctx, 'rqkeys');
  const api = await ec2Api(studio);
  const tagsOf = (name: string) =>
    tagsDirect(ctx, port, 'DescribeKeyPairs', 'keySet', { 'Filter.1.Name': 'key-name', 'Filter.1.Value.1': name });

  // Created.
  const made = `${prefix}-made`;
  const created = await api.createKeyPair(
    studio.endpoint,
    { name: made, type: 'ed25519', format: 'pem', tags: [{ key: 'Team', value: 'checks' }] },
    studio.signal,
  );
  expect(
    typeof created.privateKey === 'string' && created.privateKey !== '',
    'createKeyPair gives private key material',
  ).toBe(true);
  const direct = await keyPairDirect(ctx, port, made);
  expect(direct?.type, 'the emulator reports a key pair of that name and type').toBe('ed25519');
  expect(await tagsOf(made), 'and of that tag').toEqual({ Team: 'checks' });
  const listed = (await api.listKeyPairs(studio.endpoint, studio.signal)).find((each) => each.name === made);
  expect(
    { id: listed?.id, fingerprint: listed?.fingerprint, type: listed?.type },
    'listKeyPairs gives the ID, fingerprint and type the emulator reports',
  ).toEqual({ id: direct?.id, fingerprint: direct?.fingerprint, type: direct?.type });

  // Imported, with two spaces in a row in its name.
  const imported = `${prefix}-in  two`;
  await api.importKeyPair(studio.endpoint, imported, openSshPublicKey(prefix), studio.signal, [
    { key: 'Team', value: 'imports' },
  ]);
  const names = items((await asked(ctx, port, 'DescribeKeyPairs')).root, 'keySet').map((node) =>
    textAt(node, 'keyName'),
  );
  expect(names, 'the emulator reports the imported key pair under its name').toContain(imported);
  expect(await tagsOf(imported), 'with its tag').toEqual({ Team: 'imports' });
  expect(
    (await api.listKeyPairs(studio.endpoint, studio.signal)).map((each) => each.name),
    'listKeyPairs gives the name with both spaces',
  ).toContain(imported);

  // Deleted.
  await api.deleteKeyPair(studio.endpoint, made, studio.signal);
  await api.deleteKeyPair(studio.endpoint, imported, studio.signal);
  expect(await keyPairDirect(ctx, port, made), 'the emulator reports no key pair of the first name').toBeNull();
  expect(await keyPairDirect(ctx, port, imported), 'nor of the second').toBeNull();
});
