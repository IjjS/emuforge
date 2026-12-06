import { expect, it } from 'vitest';

import {
  editRepositoryPath,
  imageDigest,
  imagePath,
  isImageDigest,
  isRepositoryName,
  lifecyclePolicyPath,
  repositoryName,
  repositoryPath,
  repositoryPolicyPath,
} from './paths';

it.each([
  [repositoryPath, '/aws/ecr/repositories/detail?name=team%2Fapp'],
  [editRepositoryPath, '/aws/ecr/repositories/edit?name=team%2Fapp'],
  [repositoryPolicyPath, '/aws/ecr/repositories/policy?name=team%2Fapp'],
  [lifecyclePolicyPath, '/aws/ecr/repositories/lifecycle-policy?name=team%2Fapp'],
])('encodes and decodes a repository name in the query of %s', (path, expected) => {
  const address = new URL(path('team/app'), 'http://127.0.0.1');
  expect(address.pathname + address.search).toBe(expected);
  expect(repositoryName(address.searchParams)).toBe('team/app');
});

it('reads an empty name from a query with no name', () => {
  expect(repositoryName(new URLSearchParams('other=team%2Fapp'))).toBe('');
});

it.each(['ab', 'p1/team/app', 'p1.dots_and-dash', 'p1__x', 'p1--x', '9p1', 'a'.repeat(256)])(
  'accepts the repository name %j',
  (name) => expect(isRepositoryName(name)).toBe(true),
);

it.each([
  '',
  'a',
  'a'.repeat(257),
  'P1',
  'p1 x',
  'p1-',
  '-p1',
  'p1//x',
  'p1/',
  '/p1',
  'p1..x',
  'p1.-x',
  'p1_',
  'p1:x',
  'p1-한글',
])('rejects the repository name %j', (name) => expect(isRepositoryName(name)).toBe(false));

it('encodes the repository and image digest independently and reads them back', () => {
  const path = imagePath('a/b', 'sha256:ab');
  expect(path).toBe('/aws/ecr/repositories/image?name=a%2Fb&digest=sha256%3Aab');
  const address = new URL(path, 'http://127.0.0.1');
  expect(repositoryName(address.searchParams)).toBe('a/b');
  expect(imageDigest(address.searchParams)).toBe('sha256:ab');
});

it('reads an empty digest when the query does not give one', () => {
  expect(imageDigest(new URLSearchParams('name=a%2Fb'))).toBe('');
});

it.each([`sha256:${'ab'.repeat(32)}`, 'sha512:ccc', 'a-_+.:ABCDEF'])('accepts the image digest %j', (digest) => {
  expect(isImageDigest(digest)).toBe(true);
});

it.each(['', 'sha256', 'sha256:', ':ab', 'sha256:xyz', 'sha256:ab ', 'not/sha256:ab'])(
  'rejects the image digest %j',
  (digest) => expect(isImageDigest(digest)).toBe(false),
);
