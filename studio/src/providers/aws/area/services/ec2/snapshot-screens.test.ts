import { expect, it } from 'vitest';

import { snapshotScreens } from './snapshot-screens';

const list = '/aws/ec2/snapshots';

it('gives the list and the form their paths, crumbs and the Snapshots entry', () => {
  expect(snapshotScreens.map(({ paths, title, crumbs }) => ({ paths, title, crumbs }))).toEqual([
    { paths: [list], title: 'Snapshots', crumbs: [{ text: 'Snapshots' }] },
    {
      paths: [`${list}/create`],
      title: 'Create snapshot',
      crumbs: [{ text: 'Snapshots', href: list }, { text: 'Create snapshot' }],
    },
  ]);
  for (const { navigation } of snapshotScreens) {
    expect(navigation).toEqual({ header: { text: 'EC2', href: '/aws/ec2' }, activeHref: list });
  }
});
