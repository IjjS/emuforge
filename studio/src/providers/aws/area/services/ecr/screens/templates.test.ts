import { expect, it } from 'vitest';

import { areaPage, areaPageTitle } from '../../../area-page';
import { screenCrumbs } from '../../../screen-paths';
import { CreateTemplatePage } from '../pages/create-template-page';
import { EditTemplatePage } from '../pages/edit-template-page';
import { TemplatePage } from '../pages/template-page';
import { TemplatesPage } from '../pages/templates-page';
import { CREATE_TEMPLATE_PATH, editTemplatePath, TEMPLATES_PATH, templatePath } from '../template-paths';

const list = 'Repository creation templates';
const detail = 'Repository creation template';
const create = 'Create repository creation template';
const edit = 'Edit repository creation template';
const prefix = 'team/cache';
const linkedList = { text: list, href: TEMPLATES_PATH };

it.each([
  { url: TEMPLATES_PATH, title: list, Page: TemplatesPage, params: {}, crumbs: [{ text: list }] },
  {
    url: CREATE_TEMPLATE_PATH,
    title: create,
    Page: CreateTemplatePage,
    params: {},
    crumbs: [linkedList, { text: create }],
  },
  {
    url: templatePath(prefix),
    title: detail,
    Page: TemplatePage,
    params: { prefix },
    crumbs: [linkedList, { text: prefix }],
  },
  {
    url: editTemplatePath(prefix),
    title: edit,
    Page: EditTemplatePage,
    params: { prefix },
    crumbs: [linkedList, { text: prefix, href: templatePath(prefix) }, { text: edit }],
  },
])(
  'opens $url with its own page, title and ancestors and the template entry active',
  ({ url, title, Page, params, crumbs }) => {
    const page = areaPage(url);
    expect(areaPageTitle(page)).toBe(title);
    expect(page).toMatchObject({
      kind: 'screen',
      service: { crumb: 'ECR', route: '/ecr' },
      params,
      screen: { Page },
      navigation: { header: { text: 'ECR', href: '/aws/ecr' }, activeHref: TEMPLATES_PATH },
    });
    if (page.kind !== 'screen') throw new Error('Expected a registered template screen');
    expect(screenCrumbs(page.screen, page.params)).toEqual(crumbs);
  },
);

it.each(['view', 'edit'])('decodes a prefix once and rejects a malformed escape on %s', (route) => {
  expect(areaPage(`${TEMPLATES_PATH}/${route}/team%252Fcache`)).toMatchObject({
    kind: 'screen',
    params: { prefix: 'team%2Fcache' },
  });
  const malformed = areaPage(`${TEMPLATES_PATH}/${route}/team%2`);
  expect(malformed).toEqual({ kind: 'not-found' });
  expect(areaPageTitle(malformed)).toBe('Page not found');
});
