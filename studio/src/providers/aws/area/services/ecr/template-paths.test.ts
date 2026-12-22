import { expect, it } from 'vitest';

import { patternParams } from '../../screen-paths';
import {
  EDIT_TEMPLATE_PATH,
  editTemplatePath,
  isTemplatePrefix,
  TEMPLATE_DETAIL_PATH,
  templatePath,
} from './template-paths';

const list = '/aws/ecr/repository-creation-templates';

it.each([
  ['ROOT', 'ROOT'],
  ['root', 'root'],
  ['a', 'a'],
  ['team/cache/', 'team%2Fcache%2F'],
])('addresses %s as one segment in detail and edit links', (prefix, segment) => {
  const detail = templatePath(prefix);
  const edit = editTemplatePath(prefix);
  expect(detail).toBe(`${list}/view/${segment}`);
  expect(edit).toBe(`${list}/edit/${segment}`);
  expect(patternParams(TEMPLATE_DETAIL_PATH, detail)).toEqual({ prefix });
  expect(patternParams(EDIT_TEMPLATE_PATH, edit)).toEqual({ prefix });
});

it.each(['ROOT', 'root', '0', 'a', 'a.b/c_d/e__0/a----b/', 'x'.repeat(256), `${'x'.repeat(255)}/`])(
  'accepts the literal prefix %j',
  (prefix) => expect(isTemplatePrefix(prefix)).toBe(true),
);

it.each([
  '',
  'x'.repeat(257),
  'ROOT/',
  'rooT',
  'root/Team',
  ' root',
  'root ',
  'one two',
  'one\ntwo',
  'root\n',
  '/root',
  'root//nested',
  'root//',
  'root-/nested',
  '.root',
  'root_',
  'root..nested',
  'root___nested',
  'root%2Fnested',
])('rejects the literal prefix %j', (prefix) => expect(isTemplatePrefix(prefix)).toBe(false));
