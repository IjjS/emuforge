import { expect, it } from 'vitest';

import { CreateTemplatePage } from './pages/create-template-page';
import { templateCreateScreens } from './template-create-screens';

it('answers below the launch templates list with its title, crumbs and active link', () => {
  expect(templateCreateScreens).toEqual([
    {
      paths: ['/aws/ec2/launch-templates/create'],
      title: 'Create launch template',
      crumbs: [{ text: 'Launch templates', href: '/aws/ec2/launch-templates' }, { text: 'Create launch template' }],
      navigation: { header: { text: 'EC2', href: '/aws/ec2' }, activeHref: '/aws/ec2/launch-templates' },
      Page: CreateTemplatePage,
    },
  ]);
});
