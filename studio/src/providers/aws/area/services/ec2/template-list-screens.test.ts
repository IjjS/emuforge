import { expect, it } from 'vitest';

import { TemplateListPage } from './pages/template-list-page';
import { templateListScreens } from './template-list-screens';

it('answers at the launch templates entry with its title, crumb and active link', () => {
  expect(templateListScreens).toEqual([
    {
      paths: ['/aws/ec2/launch-templates'],
      title: 'Launch templates',
      crumbs: [{ text: 'Launch templates' }],
      navigation: { header: { text: 'EC2', href: '/aws/ec2' }, activeHref: '/aws/ec2/launch-templates' },
      Page: TemplateListPage,
    },
  ]);
});
