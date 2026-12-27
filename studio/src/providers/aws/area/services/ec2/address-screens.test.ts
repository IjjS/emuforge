import { expect, it } from 'vitest';

import { addressScreens } from './address-screens';

const list = '/aws/ec2/addresses';

it('gives the list and the allocate form their paths, titles and crumbs under Elastic IP addresses', () => {
  expect(addressScreens.map(({ paths, title, crumbs, navigation }) => ({ paths, title, crumbs, navigation }))).toEqual([
    {
      paths: [list],
      title: 'Elastic IP addresses',
      crumbs: [{ text: 'Elastic IP addresses' }],
      navigation: { header: { text: 'EC2', href: '/aws/ec2' }, activeHref: list },
    },
    {
      paths: [`${list}/allocate`],
      title: 'Allocate Elastic IP address',
      crumbs: [{ text: 'Elastic IP addresses', href: list }, { text: 'Allocate Elastic IP address' }],
      navigation: { header: { text: 'EC2', href: '/aws/ec2' }, activeHref: list },
    },
  ]);
});
