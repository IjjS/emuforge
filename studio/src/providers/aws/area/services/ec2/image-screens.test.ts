import { expect, it } from 'vitest';

import { imageScreens } from './image-screens';

const list = '/aws/ec2/images';

it('gives the list and both forms their paths, crumbs and the Images (AMIs) entry', () => {
  const parent = { text: 'Images (AMIs)', href: list };
  expect(imageScreens.map(({ paths, title, crumbs }) => ({ paths, title, crumbs }))).toEqual([
    { paths: [list], title: 'Images (AMIs)', crumbs: [{ text: 'Images (AMIs)' }] },
    { paths: [`${list}/register`], title: 'Register image', crumbs: [parent, { text: 'Register image' }] },
    {
      paths: [`${list}/create`],
      title: 'Create image from an instance',
      crumbs: [parent, { text: 'Create image from an instance' }],
    },
  ]);
  for (const { navigation } of imageScreens) {
    expect(navigation).toEqual({ header: { text: 'EC2', href: '/aws/ec2' }, activeHref: list });
  }
});
